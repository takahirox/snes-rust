import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { selectDemo } from './cartridge.js';
import { expectWake, mockWakeLock, setTabHidden } from './playback.js';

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
        const ok = core.run_frame(mask);
        if (window.stereo) {
          const pcm = new Float32Array(core.memory.buffer, core.audio_buffer(), core.audio_len());
          for (let i = 0; i < pcm.length; i += 2) {
            pcm[i] = ++stereo.sample / 65536;
            pcm[i + 1] = -pcm[i];
          }
        }
        return ok;
      } } } };
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => window.testPads ?? [] });
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () { return window.speedGain = createGain.call(this); };
    const start = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (when = 0, ...args) {
      speedProbe.starts++;
      const rate = this.playbackRate.value;
      const left = this.buffer.getChannelData(0);
      speedProbe.rate = rate;
      speedProbe.audible = left.some(value => value !== 0);
      speedProbe.lead = when + this.buffer.duration / rate - this.context.currentTime;
      if (window.stereo && rate > 1) {
        const right = this.buffer.getChannelData(1);
        stereo.blocks.push({ duration: this.buffer.duration / rate,
          valid: left.every((value, i) => value === stereo.sample-- / 65536 && right[i] === -value) });
      }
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
  await expect(page.locator('#status')).toHaveText('Playing');
  await expect(select).toHaveValue('8');
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
  await advance(page, 17);
  expect(await page.evaluate(() => speedProbe.starts)).toBe(0);
  await page.keyboard.down('r');
  await expect.poll(() => page.evaluate(() => window.speedGain?.context.state)).toBe('running');
  await advance(page);
  expect(await page.evaluate(() => speedProbe.audible)).toBe(true);
  await page.keyboard.up('r');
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
    const during = await page.evaluate(() => speedProbe);
    expect(during.starts).toBeGreaterThan(starts);
    expect(during.rate).toBe(Number(await select.inputValue()));
    await expect(page.locator('#display')).toHaveValue('crt');
    await page.keyboard.up('Space'); await advance(page, 4);
    await expect(hold).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => speedProbe.starts)).toBeGreaterThan(during.starts);
    expect(await page.evaluate(() => speedProbe.rate)).toBe(1);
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

test('every multiplier schedules game PCM at its selected pitch with bounded lead', async ({ page }) => {
  await boot(page, 60);
  await expect.poll(() => page.evaluate(() => speedGain.context.state)).toBe('running');
  await page.keyboard.down('f');
  for (const rate of [.25, .5, .75, 1.5, 2, 3, 4, 8]) {
    await page.locator('#speed-multiplier').selectOption(String(rate));
    const starts = await page.evaluate(() => speedProbe.starts);
    await advance(page, 14);
    const sound = await page.evaluate(() => speedProbe);
    expect(sound.starts).toBeGreaterThan(starts);
    expect(sound.audible).toBe(true);
    expect(sound.rate).toBe(rate);
    expect(sound.lead).toBeLessThanOrEqual(.151);
    expect(sound.starts - sound.stops).toBeLessThanOrEqual(12);
  }
  await page.keyboard.up('f');
});

const screen = page => page.locator('#video').evaluate(canvas => canvas.toDataURL());
const guest = page => page.evaluate(() => speedCore.peek(0x10));
const rewind = page => page.locator('#hold-rewind');

test('wake lock follows muted speed changes, paused rewind, history exhaustion and a blocked commit', async ({ page }) => {
  await mockWakeLock(page);
  await boot(page);
  await page.locator('#mute').click();
  for (const rate of ['2', '0.5']) {
    await page.locator('#speed-multiplier').selectOption(rate);
    await page.keyboard.down('f');
    await advance(page, 16);
    await expectWake(page, 1, 1, 0);
    await page.keyboard.up('f');
  }
  await page.keyboard.down('r');
  await advance(page);
  await expectWake(page, 1, 1, 0);
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks);
    navigator.locks.request = async (...args) => {
      await new Promise(resolve => { window.commitRewind = resolve; });
      return request(...args);
    };
  });
  await page.keyboard.up('r');
  await advance(page, 3);
  await expectWake(page, 1, 0, 1);
  await page.evaluate(() => { delete navigator.locks.request; commitRewind(); });
  await expect(rewind(page)).toHaveAttribute('aria-pressed', 'false');
  await expectWake(page, 2, 1, 1);
  await page.locator('#play').click();
  await expectWake(page, 2, 0, 2);
  await page.keyboard.down('r');
  await expectWake(page, 2, 0, 2);
  await advance(page);
  await expectWake(page, 3, 1, 2);
  await advance(page, 12, 60);
  await expectWake(page, 3, 0, 3);
  await page.keyboard.up('r');
  await expect(rewind(page)).toHaveAttribute('aria-pressed', 'false');
  await expectWake(page, 3, 0, 3);
});

test('rewind previews actual fields and reversed stereo intervals, commits on release and stops at oldest', async ({ page }) => {
  await boot(page, 60);
  await page.locator('#mute').click();
  await page.evaluate(() => { window.stereo = { sample: 0, blocks: [] }; });
  await advance(page);
  const history = [];
  for (let i = 0; i < 3; i++) {
    if (i) await advance(page, 8);
    history.push({ image: await screen(page), counter: await guest(page) });
  }
  expect(new Set(history.map(item => item.image)).size).toBe(3);
  await advance(page, 4);
  const live = await guest(page);
  await page.locator('#mute').click();
  await page.keyboard.down('f');
  await page.keyboard.down('r');
  await advance(page);
  await expect(rewind(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#hold-speed')).toHaveAttribute('aria-pressed', 'false');
  expect(await screen(page)).toBe(history[2].image);
  expect(await guest(page)).toBe(live);
  await advance(page, 1, 29);
  expect(await screen(page)).toBe(history[2].image);
  await advance(page, 1, 1);
  expect(await screen(page)).toBe(history[1].image);
  const blocks = await page.evaluate(() => stereo.blocks);
  expect(blocks).toHaveLength(2);
  for (const [i, block] of blocks.entries()) {
    expect(block.valid).toBe(true);
    expect(block.duration).toBeCloseTo((i + 1) * .03, 3);
  }
  await page.keyboard.up('r');
  await expect(rewind(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#hold-speed')).toHaveAttribute('aria-pressed', 'true');
  expect(await guest(page)).toBe(history[1].counter);
  expect(await screen(page)).toBe(history[1].image);
  await page.keyboard.up('f');
  await pad(page, [6, 7]);
  await advance(page);
  expect(await screen(page)).toBe(history[0].image);
  await advance(page, 6, 60);
  const oldest = await screen(page);
  await advance(page, 4, 60);
  expect(await screen(page)).toBe(oldest);
  expect(await page.evaluate(() => speedProbe.starts - speedProbe.stops)).toBe(0);
  await pad(page, []); await advance(page);
  await expect(rewind(page)).toBeDisabled();
  expect(await screen(page)).toBe(oldest);
  await pad(page, [4, 5]); await advance(page, 4);
  expect(await page.evaluate(() => speedProbe.mask)).toBe(0x30);
  expect(await page.evaluate(() => speedProbe.rate)).toBe(1);
});

test('paused fullscreen rewind preserves live SRAM on write failure, then synchronizes only on release', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => { new Uint8Array(speedCore.memory.buffer, speedCore.sram_buffer(), speedCore.sram_len())[3] = 77; });
  await advance(page, 10);
  await page.locator('#play').click();
  const stored = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('snes-rust:sram:'));
    return key && atob(JSON.parse(localStorage.getItem(key)).data).charCodeAt(3);
  });
  await expect.poll(stored).toBe(77);
  const live = await screen(page);
  await page.locator('#fullscreen').click();
  await expect(page.locator(':fullscreen #hold-rewind')).toBeEnabled();
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('snes-rust:sram:')) {
        Storage.prototype.setItem = set;
        throw new Error('denied');
      }
      return set.call(this, key, value);
    };
  });
  for (const fail of [true, false]) {
    await rewind(page).hover(); await page.mouse.down();
    await advance(page, 4, 60);
    const earlier = await screen(page);
    expect(earlier).not.toBe(live);
    expect(await stored()).toBe(77);
    await page.mouse.up();
    await expect(rewind(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await screen(page)).toBe(fail ? live : earlier);
    expect(await stored()).toBe(fail ? 77 : 0);
    await expect(page.locator('#status')).toHaveText('Paused');
    if (fail) await expect(page.locator('#error')).toContainText('denied');
  }
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('snes-rust:sram:')))).toHaveLength(1);
});

test('a small byte budget evicts whole intervals including partial PCM, and reset clears history', async ({ page }) => {
  // Two full smoke intervals fit in 90 KiB. Four more fields of PCM push
  // the oldest one out even though all three compressed snapshots would fit.
  await page.route('**/app.js', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('56 * 1024 * 1024', '90 * 1024');
    await route.fulfill({ response, body });
  });
  await boot(page);
  await advance(page, 1);
  const expected = await screen(page);
  await advance(page, 12);
  await page.keyboard.down('r');
  await advance(page, 6, 60);
  expect(await screen(page)).toBe(expected);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(rewind(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await screen(page)).not.toBe(expected);
  await page.keyboard.up('r');
  await page.locator('#reset').click();
  await expect(rewind(page)).toBeDisabled();
});
