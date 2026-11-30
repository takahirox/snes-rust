import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { selectDemo } from './cartridge.js';
import { setTabHidden } from './playback.js';

const fixture = readFileSync(new URL('../../tests/roms/smoke.bin', import.meta.url));
const preference = 'snes-rust:volume';

async function boot(page, audioStartDelay = 0) {
  await page.addInitScript(delay => {
    let frame, time = performance.now(), fieldCost = 0, work = 0;
    window.requestAnimationFrame = callback => { frame = callback; return 1; };
    const instantiate = WebAssembly.instantiate;
    window.speedProbe = { fields: 0, mask: 0, starts: 0, stops: 0 };
    WebAssembly.instantiate = async (...args) => {
      const result = await instantiate(...args), core = window.speedCore = result.instance.exports;
      return { instance: { exports: { ...core, run_frame(mask) {
        speedProbe.fields++; speedProbe.mask = mask; work += fieldCost;
        return core.run_frame(mask);
      } } } };
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => window.testPads ?? [] });
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () { return window.speedGain = createGain.call(this); };
    const start = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (when = 0, ...args) {
      speedProbe.starts++;
      return start.call(this, when + delay, ...args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) { speedProbe.stops++; return stop.apply(this, args); };
    window.advanceSpeedClock = (count, interval, cost) => {
      const actualNow = performance.now;
      const start = speedProbe.fields, guest = speedCore.peek(0x10); // Smoke guest's NMI counter.
      fieldCost = cost;
      performance.now = () => time + work;
      try { for (let i = 0; i < count; i++) { time += interval; work = 0; frame(time); } }
      finally { performance.now = actualNow; fieldCost = 0; }
      return { fields: speedProbe.fields - start, guest: (speedCore.peek(0x10) - guest) & 255 };
    };
  }, audioStartDelay);
  await page.goto('/'); await expect(page.locator('#status')).toHaveText('Ready');
  await page.locator('#rom').setInputFiles({ name: 'speed.sfc', mimeType: 'application/octet-stream', buffer: fixture });
  await expect(page.locator('#status')).toHaveText('Playing');
  await advance(page, 8);
}

function advance(page, count = 1, interval = 1000 / 60, cost = 0) {
  return page.evaluate(args => advanceSpeedClock(...args), [count, interval, cost]);
}

function pad(page, buttons, mapping = 'standard') {
  return page.evaluate(({ buttons, mapping }) => {
    window.testPads = [{ mapping, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: buttons.includes(i) })) }];
  }, { buttons, mapping });
}

test('speed holds scale real guest fields, drop stalled work and remember the multiplier', async ({ page }) => {
  await boot(page);
  const select = page.locator('#speed-multiplier'), hold = page.locator('#hold-speed');
  await expect(select.locator('option')).toHaveText(['0.25×', '0.5×', '0.75×', '1.5×', '2×', '3×', '4×', '8×']);
  await expect(select).toHaveValue('2');
  await page.locator('#display').selectOption('pixel');
  for (const [multiplier, fields] of [['0.5', 15], ['2', 60], ['4', 120]]) {
    await select.selectOption(multiplier);
    await expect(hold).toHaveAttribute('aria-pressed', 'false');
    await expect(hold.locator(multiplier === '0.5' ? '.slow-speed' : '.fast-speed')).toBeVisible();
    expect(await advance(page, 30)).toEqual({ fields: 30, guest: 30 });
    await select.focus();
    await page.keyboard.down('f');
    await expect(page.locator('#video')).toBeFocused();
    await expect(hold).toHaveAttribute('aria-pressed', 'true');
    expect(await advance(page, 1, 2000)).toEqual({ fields: 0, guest: 0 });
    expect(await advance(page, 30)).toEqual({ fields, guest: fields });
    await page.keyboard.up('f');
    await expect(hold).toHaveAttribute('aria-pressed', 'false');
    expect(await advance(page, 1, 2000)).toEqual({ fields: 0, guest: 0 });
    expect(await advance(page, 30)).toEqual({ fields: 30, guest: 30 });
  }
  await select.selectOption('8');
  await page.keyboard.down('f'); await advance(page);
  expect(await advance(page, 1, 60_000)).toEqual({ fields: 8, guest: 8 });
  expect(await advance(page, 1, 60_000, 10)).toEqual({ fields: 2, guest: 2 });
  expect(await advance(page, 1, 1)).toEqual({ fields: 0, guest: 0 });
  await page.keyboard.up('f');
  await expect(page.locator('#display')).toHaveValue('pixel');
  await page.reload();
  await expect(select).toHaveValue('8');
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
});

test('mouse, keyboard and standard RT holds compose and clear across interruptions', async ({ page }) => {
  await boot(page);
  const hold = page.locator('#hold-speed'), select = page.locator('#speed-multiplier');
  const active = (pressed, reason) => expect(hold, reason).toHaveAttribute('aria-pressed', String(pressed));
  const guestMask = expected => expect(page.evaluate(() => speedProbe.mask)).resolves.toBe(expected);
  await pad(page, [5]); await advance(page); await active(false); await guestMask(0x10);
  await pad(page, [7], ''); await advance(page); await active(false); await guestMask(0);
  await select.focus();
  await hold.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await hold.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2); await page.mouse.down(); await active(true, 'mouse down');
  await expect(page.locator('#video')).toBeFocused();
  await page.keyboard.down('x'); await pad(page, [5, 7]); await advance(page, 2);
  await guestMask(0x10 | 0x80);
  await page.mouse.move(1, 1); await page.mouse.up(); await active(true, 'RT still held after outside mouse release');
  await pad(page, [5]); await advance(page, 2); await active(false); await guestMask(0x10 | 0x80);
  await page.keyboard.up('x');

  await select.focus(); await pad(page, [5, 7]); await advance(page); await active(true, 'RT pressed from the speed selector');
  await expect(page.locator('#video')).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await active(false); await advance(page, 2); await active(false); await guestMask(0x10);
  await pad(page, [5]); await advance(page); await pad(page, [5, 7]); await advance(page); await active(true, 'fresh RT press after blur');
  await setTabHidden(page, true); await active(false);
  expect(await advance(page, 1, 60_000)).toEqual({ fields: 0, guest: 0 });
  await setTabHidden(page, false); await advance(page); await active(false);
  await pad(page, []); await advance(page);

  await page.locator('#save-state').click(); await expect(page.locator('#save-status')).toHaveText('State saved.');
  await page.keyboard.down('f'); await active(true, 'keyboard hold before loading a state');
  await page.locator('#load-state').click(); await expect(page.locator('#save-status')).toHaveText('State loaded.'); await active(false);
  await page.keyboard.up('f');
  await page.keyboard.down('f'); await active(true, 'keyboard hold before reset');
  await page.locator('#reset').click(); await active(false);
  await page.keyboard.up('f');
  await page.keyboard.down('f'); await active(true, 'keyboard hold before pause');
  await page.locator('#play').click(); await active(false);
  await page.keyboard.up('f');
  await page.keyboard.press('f'); await pad(page, [7]);
  await expect(hold).toBeDisabled();
  await expect(page.locator('#status')).toHaveText('Paused');
  expect(await advance(page)).toEqual({ fields: 0, guest: 0 });
  await page.locator('#play').click(); await advance(page); await active(false);
  await pad(page, []); await advance(page);
  await page.keyboard.down('f'); await active(true, 'keyboard hold before replacing the cartridge');
  await selectDemo(page);
  await expect(page.locator('#current-game')).toContainText('Shionari');
  await expect(page.locator('#status')).toHaveText('Playing'); await active(false);
  await page.keyboard.up('f');
});

test('speed changes flush real audio, preserve the volume and mute preference, and retain CRT', async ({ page }) => {
  // Web Audio keeps its own clock. Schedule playback beyond the test timeout
  // so the queued sources are still pending when the keyboard hold starts.
  await boot(page, 60);
  await page.locator('#volume').fill('37');
  const select = page.locator('#speed-multiplier'), hold = page.locator('#hold-speed');
  await select.selectOption('4');
  await expect.poll(() => page.evaluate(() => speedGain.context.state)).toBe('running');
  const checkSound = async muted => {
    await advance(page, 8);
    const { starts, stops, saved } = await page.evaluate(key => ({ ...speedProbe, saved: localStorage.getItem(key) }), preference);
    expect(starts).toBeGreaterThan(0);
    await hold.focus(); await page.keyboard.down('Space');
    await expect(hold).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => speedProbe.stops)).toBeGreaterThan(stops);
    const { fields } = await advance(page, 125, 1000 / 60, 20);
    expect(fields).toBeGreaterThan(0);
    expect(await page.evaluate(() => speedCore.audio_len())).toBeGreaterThan(0);
    expect(await page.evaluate(() => speedProbe.starts)).toBe(starts);
    await expect(page.locator('#display')).toHaveValue('crt');
    await page.keyboard.up('Space'); await advance(page, 4);
    await expect(hold).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => speedProbe.starts)).toBeGreaterThan(starts);
    expect(await page.evaluate(key => localStorage.getItem(key), preference)).toBe(saved);
    await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', String(muted));
    await expect.poll(() => page.evaluate(() => speedGain.gain.value)).toBeCloseTo(muted ? 0 : .37, 2);
  };
  await checkSound(false);
  await page.locator('#mute').click();
  await select.selectOption('0.5');
  await checkSound(true);
  await page.locator('#mute').click();
  await expect(page.locator('#volume')).toHaveValue('37');
});
