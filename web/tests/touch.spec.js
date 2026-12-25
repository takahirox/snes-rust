import { delayLocalFileRead, selectDemo } from './cartridge.js';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { setTabHidden, useDpad, waitForAnimationFrames } from './playback.js';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 740 } });
const masks = { Up: 0x800, Down: 0x400, Left: 0x200, Right: 0x100, A: 0x80, B: 0x8000, X: 0x40, Y: 0x4000, L: 0x20, R: 0x10, Start: 0x1000, Select: 0x2000 };
// Extend the original MIT smoke guest with a test-only subroutine that copies
// BOTH auto-read bytes to WRAM. The shipped fixture and Wasm are unchanged.
const probe = Buffer.from(readFileSync(new URL('../../tests/roms/smoke.bin', import.meta.url)));
const readHigh = Buffer.from([0xad, 0x19, 0x42, 0x85, 0x11]);
const offset = probe.indexOf(readHigh);
if (offset < 0 || probe.indexOf(readHigh, offset + 1) !== -1) throw new Error('Smoke controller probe moved');
probe.set([0x20, 0x00, 0x9e, 0xea, 0xea], offset); // JSR $9e00, NOP, NOP.
probe.set([0xad, 0x18, 0x42, 0x85, 0x12, 0xad, 0x19, 0x42, 0x85, 0x11, 0x60], 0x1e00);
const controller = page => page.evaluate(() => testCore.peek(0x12) | testCore.peek(0x11) << 8);
async function boot(page, diagnostic = true) {
  await page.addInitScript(() => {
    const instantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = async (...args) => { const result = await instantiate(...args); window.testCore = result.instance.exports; return result; };
    Object.defineProperty(navigator, 'getGamepads', { value: () => window.testPads ?? [] });
  });
  await page.goto('/'); await expect(page.locator('#demo')).toBeEnabled();
  if (diagnostic) {
    await page.locator('#rom').setInputFiles({ name: 'controller-probe.sfc', mimeType: 'application/octet-stream', buffer: probe });
    await expect(page.locator('#status')).toHaveText('Playing');
  } else await selectDemo(page);
  await expect(page.locator('#status')).toHaveText('Playing');
}
async function bootWithDpad(page, diagnostic = true) {
  await useDpad(page);
  await boot(page, diagnostic);
}
async function fingers(page) {
  const session = await page.context().newCDPSession(page), points = new Map();
  const send = type => session.send('Input.dispatchTouchEvent', { type, touchPoints: [...points].map(([id, p]) => ({ id, ...p })) });
  return {
    async start(id, x, y, radius = 1) {
      points.set(id, { x, y, radiusX: radius, radiusY: radius });
      await send('touchStart');
    },
    async down(name, id = 1, horizontal = 0.5, vertical = 0.5) {
      const button = name === 'Stick' ? page.locator('#joystick') :
        ['Speed', 'Rewind'].includes(name) ? page.locator('#hold-' + name.toLowerCase()) : page.getByRole('button', { name: `SNES ${name}`, exact: true });
      const r = await button.boundingBox();
      await this.start(id, r.x + r.width * horizontal, r.y + r.height * vertical);
    },
    async move(id, x, y) { points.set(id, { x, y }); await send('touchMove'); },
    async up(id = 1) { const point = points.get(id); points.delete(id); await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id, ...point }] }); },
    async cancel() { points.clear(); await send('touchCancel'); },
  };
}
async function layout(page) {
  const result = await page.evaluate(() => {
    const rect = element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const playerActions = [...document.querySelectorAll('.mobile button:not([data-button]), .mobile select, .mobile input')]
      .filter(el => el.getClientRects().length);
    const hitTarget = element => {
      const r = rect(element);
      return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    };
    return { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.querySelector('.mobile').scrollHeight,
      screen: rect(document.querySelector('canvas')),
      actions: playerActions.map(action => ({ ...rect(action), label: action.id || action.textContent.trim() })),
      buttons: [...document.querySelectorAll('[data-button]')].map(button => ({ ...rect(button), label: button.ariaLabel, hit: hitTarget(button) })) };
  });
  expect(result.scrollWidth).toBe(result.width);
  expect(result.scrollHeight).toBe(result.height);
  expect(result.buttons).toHaveLength(12);
  for (const r of [result.screen, ...result.actions, ...result.buttons]) {
    expect(r.x, r.label).toBeGreaterThanOrEqual(0); expect(r.y, r.label).toBeGreaterThanOrEqual(0);
    expect(r.right, r.label).toBeLessThanOrEqual(result.width); expect(r.bottom, r.label).toBeLessThanOrEqual(result.height);
  }
  for (const button of result.buttons) { expect(button.hit, button.label).toBe(true); expect(button.width).toBeGreaterThanOrEqual(44); expect(button.height).toBeGreaterThanOrEqual(44); }
  expect(result.screen.width/result.screen.height).toBeCloseTo(256/224, 3);
  return result;
}

async function center(page, selector) {
  const r = await page.locator(selector).boundingBox();
  return [r.x + r.width / 2, r.y + r.height / 2];
}

// Wait for each edge to reach the guest, without inserting a tap delay.
const expectMask = (page, mask) => expect.poll(() => controller(page), { intervals: [10] }).toBe(mask);

test('blank starts above both pads slide independently in compact portrait and fullscreen landscape', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await bootWithDpad(page);
  const touch = await fingers(page);
  for (const fullscreen of [false, true]) {
    if (fullscreen) {
      await page.setViewportSize({ width: 568, height: 320 });
      await page.locator('#fullscreen').tap();
      await expect(page.locator(':fullscreen .face-buttons')).toBeVisible();
    }
    await waitForAnimationFrames(page);
    const face = await page.locator('.face-buttons').boundingBox();
    const pad = await page.locator('.dpad').boundingBox();
    const blank = [face.x + face.width * .75, face.y - 6];
    const outside = [pad.x + pad.width * .25, pad.y - 6];
    const a = await center(page, '[aria-label="SNES A"]');
    const up = await center(page, '[aria-label="SNES Up"]');
    const move = async (id, point, mask) => {
      await touch.move(id, ...point);
      await expectMask(page, mask);
    };
    await touch.start(1, ...blank, 24);
    await waitForAnimationFrames(page);
    expect(await controller(page)).toBe(0);
    await touch.up();
    await touch.start(1, ...blank, 24);
    await touch.start(2, ...outside, 24);
    await waitForAnimationFrames(page);
    expect(await controller(page)).toBe(0);
    await move(1, a, masks.A);
    await move(1, blank, 0);
    await move(1, a, masks.A);
    await move(1, await center(page, '[data-pair="AB"]'), masks.A | masks.B);
    await move(1, await center(page, '[aria-label="SNES B"]'), masks.B);
    await move(2, up, masks.B | masks.Up);
    await move(2, [pad.x + 5, pad.y + 5], masks.B | masks.Up | masks.Left);
    await move(2, await center(page, '.dpad'), masks.B);
    await move(2, await center(page, '[aria-label="SNES Left"]'), masks.B | masks.Left);
    await move(2, outside, masks.B);
    await move(2, up, masks.B | masks.Up);
    await move(1, up, masks.Up);
    await move(2, a, 0);
    await move(1, a, masks.A);
    await touch.up(2);
    await expectMask(page, masks.A);
    await touch.cancel();
    await expectMask(page, 0);
  }
});

for (const style of ['fixed', 'floating']) test(`${style} joystick owns a neutral gutter start with Slide input off`, async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(style => {
    localStorage.setItem('snes-rust:directional-input', style);
    localStorage.setItem('snes-rust:slide-input', 'false');
  }, style);
  await boot(page);
  const touch = await fingers(page);
  const stick = page.locator('#joystick'), box = await stick.boundingBox();
  const [cx, y] = await center(page, '#joystick');
  const x = box.x + box.width + 16;
  const face = await page.locator('.face-buttons').boundingBox();
  await touch.start(1, x, y, 24);
  await touch.down('Stick', 2, .1);
  await touch.move(2, cx + 40, y);
  await waitForAnimationFrames(page);
  expect(await controller(page)).toBe(0);
  await touch.up(2);
  await touch.start(2, face.x - 16, y, 24);
  await touch.move(2, ...await center(page, '[aria-label="SNES A"]'));
  await waitForAnimationFrames(page);
  expect(await controller(page)).toBe(0);
  await touch.up(2);
  if (style === 'fixed') {
    await touch.move(1, x, y - 40);
    await waitForAnimationFrames(page);
    expect(await controller(page)).toBe(0);
    await touch.move(1, cx - 40, y);
    await expectMask(page, masks.Left);
    expect(await center(page, '.stick-base')).toEqual([cx, y]);
    await touch.move(1, x, y);
    await expectMask(page, masks.Right);
    await touch.move(1, cx, y);
  } else {
    for (const [dx, dy, bits] of [[1, 0, 0x100], [1, 1, 0x500], [0, 1, 0x400], [-1, 1, 0x600],
      [-1, 0, 0x200], [-1, -1, 0xa00], [0, -1, 0x800], [1, -1, 0x900]]) {
      await touch.move(1, x + dx * 24, y + dy * 24);
      await expectMask(page, bits);
    }
    const knob = await stick.locator('.stick-knob').boundingBox();
    expect(knob.x + knob.width).toBeLessThanOrEqual(box.x + box.width);
    await touch.move(1, x, y);
  }
  await expectMask(page, 0);
  await touch.up();
  await expect(stick).not.toHaveClass(/active/);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('wide contacts cannot trade gameplay, picture and utility ownership or click on lift', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await bootWithDpad(page);
  const touch = await fingers(page);
  const face = await page.locator('.face-buttons').boundingBox();
  const canvas = await page.locator('#video').boundingBox();
  const y = face.y + face.height / 2;
  const a = await center(page, '[aria-label="SNES A"]');
  const left = await center(page, '[aria-label="SNES Left"]');
  await page.evaluate(() => {
    window.clicks = [];
    document.addEventListener('click', event => clicks.push(event.target.id));
  });
  // The gutter extends beyond the grid item but never onto the picture.
  await touch.start(1, face.x - 16, y, 32);
  await touch.move(1, ...a);
  await expectMask(page, masks.A);
  await touch.move(1, ...await center(page, '#more-controls'));
  await expectMask(page, 0);
  await touch.up();
  for (const [point, bits] of [
    [[canvas.x + canvas.width - 2, y], 0],
    [[face.x - 12, face.y - 60], 0],
    [await center(page, '#save-state'), 0],
    [await center(page, '#hold-speed'), 0],
    [await center(page, '.right-controls .shoulder'), masks.R],
    [await center(page, '.left-controls .system'), masks.Select],
  ]) {
    await touch.start(1, ...point, 32);
    for (const target of [a, left]) {
      await touch.move(1, ...target);
      await waitForAnimationFrames(page);
      expect(await controller(page), String(point)).toBe(bits);
    }
    await touch.up();
    await expectMask(page, 0);
  }
  expect(await page.evaluate(() => clicks)).toEqual([]);
  await expect(page.locator('#hold-speed')).toHaveAttribute('aria-pressed', 'false');
});

test('face slides repeat across guest reads, hold through jitter and switch through only adjacent pairs', async ({ page }) => {
  await boot(page);
  await expect(page.getByLabel('Directional input')).toHaveValue('fixed');
  await expect(page.getByLabel('Slide input')).toBeChecked();
  await expect(page.getByLabel('Adjacent button combinations')).toBeChecked();
  const touch = await fingers(page);
  const neutral = await center(page, '.face-buttons');
  const [x, y] = await center(page, '[aria-label="SNES A"]');
  const move = async (point, mask) => {
    await touch.move(1, ...point);
    await expectMask(page, mask);
  };
  await touch.start(1, ...neutral);
  await expectMask(page, 0);
  for (let i = 0; i < 4; i++) {
    await move([x, y], masks.A);
    await move(neutral, 0);
  }
  await move([x, y], masks.A);
  await waitForAnimationFrames(page);
  expect(await controller(page)).toBe(masks.A);
  await move([x - 22.5, y], masks.A);
  await move([x - 24, y], 0);
  await move([x - 22.5, y], 0);
  await move([x - 21, y], masks.A);
  for (const [pair, second] of [['AB', 'B'], ['YB', 'Y'], ['XY', 'X'], ['XA', 'A']]) {
    const point = await center(page, `[data-pair="${pair}"]`);
    await move(point, masks[pair[0]] | masks[pair[1]]);
    await move(await center(page, `[aria-label="SNES ${second}"]`), masks[second]);
  }
  await move(await center(page, '[data-pair="AB"]'), masks.A | masks.B);
  await move(neutral, 0);
  await touch.up();
});

test('compact diamond and two-row pair targets fit between their actual neighbors', async ({ page }) => {
  await boot(page);
  const touch = await fingers(page);
  for (const [width, height] of [[424, 320], [480, 204]]) {
    await page.setViewportSize({ width, height });
    await waitForAnimationFrames(page);
    if (height === 204) await page.locator('#fullscreen').tap();
    await waitForAnimationFrames(page);
    const neutral = await center(page, '.face-buttons');
    const group = page.locator('.face-buttons');
    await group.evaluate(el => el.addEventListener('pointerdown', event => {
      window.faceId = event.pointerId;
    }, { once: true }));
    await touch.start(1, ...neutral);
    // Sweep the painted masks synchronously. Actual guest reads below
    // sample individual transitions on separate emulated frames.
    const observed = await group.evaluate(el => {
      const r = el.getBoundingClientRect(), seen = new Set();
      for (let x = r.left; x < r.right; x += 4) {
        for (let y = r.top; y < r.bottom; y += 4) {
          window.dispatchEvent(new PointerEvent('pointermove', { pointerId: faceId, clientX: x, clientY: y }));
          seen.add([...el.querySelectorAll('.pressed')].reduce((mask, button) => mask | Number(button.dataset.button), 0));
        }
      }
      return [...seen];
    });
    const { X, Y, A, B } = masks;
    expect(new Set(observed)).toEqual(new Set([0, X, Y, A, B, X | Y, X | A, Y | B, A | B]));
    for (const pair of ['XY', 'XA', 'YB', 'AB']) {
      const [a, b] = pair;
      const first = await center(page, `[aria-label="SNES ${a}"]`);
      const second = await center(page, `[aria-label="SNES ${b}"]`);
      const midpoint = first.map((n, i) => (n + second[i]) / 2);
      const marker = page.locator(`[data-pair="${pair}"]`);
      await expect(marker).toBeInViewport({ ratio: 1 });
      const r = await marker.boundingBox();
      expect(r.width).toBeGreaterThanOrEqual(16);
      expect([r.x + r.width / 2, r.y + r.height / 2]).toEqual(midpoint);
      await touch.move(1, ...first);
      await expectMask(page, masks[a]);
      await touch.move(1, ...midpoint);
      await expectMask(page, masks[a] | masks[b]);
      await touch.move(1, ...neutral);
      await expectMask(page, 0);
    }
    await touch.up();
  }
});

test('face preferences apply independently in Controls and More, persist and clear active contacts', async ({ page }) => {
  await boot(page);
  const touch = await fingers(page);
  const slide = page.getByLabel('Slide input'), pairs = page.getByLabel('Adjacent button combinations');
  const pair = await center(page, '[data-pair="AB"]');
  const a = await center(page, '[aria-label="SNES A"]');
  const b = await center(page, '[aria-label="SNES B"]');
  await touch.down('A');
  await expectMask(page, masks.A);
  await slide.uncheck();
  await expectMask(page, 0);
  await touch.up();
  await page.evaluate(() => scrollTo(0, 0));
  for (const [point, bits] of [[pair, masks.A | masks.B], [a, masks.A]]) {
    await touch.start(1, ...point);
    await expectMask(page, bits);
    await touch.move(1, ...b);
    await expectMask(page, bits);
    await touch.move(1, 5, 5);
    await expectMask(page, bits);
    await touch.up();
    await expectMask(page, 0);
  }
  await page.locator('#more-controls').tap();
  await expect(slide).not.toBeChecked();
  await pairs.uncheck();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-pair]:visible')).toHaveCount(0);
  await touch.start(1, ...pair);
  await touch.move(1, ...a);
  await waitForAnimationFrames(page);
  expect(await controller(page)).toBe(0);
  await touch.up();
  await page.locator('#fullscreen').tap();
  await page.locator(':fullscreen #more-controls').tap();
  await expect(pairs).not.toBeChecked();
  await slide.check();
  await page.keyboard.press('Escape');
  await touch.down('A');
  await expectMask(page, masks.A);
  await touch.move(1, ...pair);
  await expectMask(page, 0);
  await touch.move(1, ...b);
  await expectMask(page, masks.B);
  await touch.up();
  await page.locator('#exit-fullscreen').tap();
  await expect(page.locator('.toolbar #slide-input')).toBeChecked();
  await expect(page.locator('#status')).toHaveText('Playing');
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Playing');
  await expect(slide).toBeChecked();
  await expect(pairs).not.toBeChecked();
});

test('two face pairs, stick, shoulders and speed release independently', async ({ page }) => {
  await boot(page);
  const touch = await fingers(page);
  const { X, Y, A, B, Right, L, R } = masks;
  await touch.start(1, ...await center(page, '[data-pair="XY"]'));
  await touch.start(2, ...await center(page, '[data-pair="AB"]'));
  await touch.down('Stick', 3, .9);
  await touch.down('L', 4);
  await touch.down('R', 5);
  await touch.down('Speed', 6);
  await expectMask(page, X | Y | A | B | Right | L | R);
  await touch.move(1, ...await center(page, '[data-pair="XA"]'));
  await expectMask(page, X | A | B | Right | L | R);
  await touch.up(2);
  await expectMask(page, X | A | Right | L | R);
  await touch.up(4);
  await touch.up(1);
  await expectMask(page, Right | R);
  await expect(page.locator('#hold-speed')).toHaveAttribute('aria-pressed', 'true');
  await touch.cancel();
  await expectMask(page, 0);
  await expect(page.locator('#hold-speed')).toHaveAttribute('aria-pressed', 'false');
});

test('face capture never trades input or clicks with management, directions or neighboring controls', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await boot(page);
  const touch = await fingers(page);
  const group = page.locator('.face-buttons');
  await group.evaluate(el => {
    window.clicks = [];
    document.addEventListener('click', event => clicks.push(event.target.id));
    el.addEventListener('pointerdown', event => { window.faceId = event.pointerId; });
  });
  const a = await center(page, '[aria-label="SNES A"]');
  const volume = await page.locator('#volume').inputValue();
  await touch.down('A');
  await expectMask(page, masks.A);
  expect(await group.evaluate(el => el.hasPointerCapture(faceId))).toBe(true);
  for (const selector of ['.right-controls .system', '.left-controls .system', '#hold-speed', '#hold-rewind',
    '#joystick', '#volume', '#save-state', '#load-state', '#fullscreen', '#more-controls']) {
    await touch.move(1, ...await center(page, selector));
    await expectMask(page, 0);
    await expect(page.locator(':is(#hold-speed, #hold-rewind)[aria-pressed=true]')).toHaveCount(0);
  }
  await touch.move(1, ...a);
  await expectMask(page, masks.A);
  await touch.move(1, ...await center(page, '#more-controls'));
  await touch.up();
  await expectMask(page, 0);
  await expect(page.locator('#volume')).toHaveValue(volume);
  expect(await page.evaluate(() => clicks)).toEqual([]);
  await touch.down('Start');
  await touch.move(1, ...a);
  await expectMask(page, masks.Start);
  await touch.up();
  await touch.down('A');
  await expectMask(page, masks.A);
  await group.evaluate(el => el.releasePointerCapture(faceId));
  await touch.move(1, ...await center(page, '[data-pair="AB"]'));
  await expectMask(page, 0);
  await touch.up();
});

test('joystick maps eight sectors with radial and angular hysteresis', async ({ page }) => {
  await page.goto('/');
  const vectors = await page.evaluate(async () => {
    const { joystickMask } = await import('/app.js');
    const at = (degrees, previous) => {
      const angle = degrees * Math.PI / 180;
      return joystickMask(30 * Math.cos(angle), 30 * Math.sin(angle), previous);
    };
    let held = 0;
    const radial = [0, 11.99, 12, 8, 7.99, 10, -20, 20, 0].map(x => held = joystickMask(x, 0, held));
    const angular = [22, 27.49, 27.51, 17.51, 17.49, 179, -155, -152, -90, 90].map(a => held = at(a, held));
    const sweep = Array.from({ length: 720 }, (_, degree) => held = at(degree, held));
    return { radial, angular, sweep: [...new Set(sweep)], axes: Array.from({ length: 8 }, (_, i) => at(i * 45)) };
  });
  const { Right, Down, Left, Up } = masks;
  expect(vectors.radial).toEqual([0, 0, Right, Right, 0, 0, Left, Right, 0]);
  expect(vectors.angular).toEqual([Right, Right, Right | Down, Right | Down, Right, Left, Left, Left | Up, Up, Down]);
  expect(vectors.axes).toEqual([Right, Right | Down, Down, Left | Down, Left, Left | Up, Up, Right | Up]);
  expect(vectors.sweep).toEqual(vectors.axes); // No extra masks, including opposing directions.
});

for (const style of ['fixed', 'floating']) test(`${style} joystick captures one finger alongside speed and A`, async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await boot(page);
  await page.locator('#directional-input').selectOption(style);
  const stick = page.locator('#joystick'), speed = page.locator('#hold-speed');
  await expect(stick).toHaveAccessibleName(new RegExp(style + ' joystick', 'i'));
  const touch = await fingers(page);
  const box = await stick.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const floating = style === 'floating';
  await touch.down('Stick', 1, .25);
  await expect(stick).toHaveClass(/active/);
  const base = await stick.locator('.stick-base').boundingBox();
  expect(base.x + base.width / 2).toBeCloseTo(x - (floating ? box.width / 4 : 0), 0);
  await expect.poll(() => controller(page)).toBe(floating ? 0 : masks.Left);
  await touch.down('Stick', 2, .9); // No stealing or opposing directions.
  await touch.up(2);
  await touch.move(1, x + 40, y - 40);
  await expect.poll(() => controller(page)).toBe(masks.Up | masks.Right);
  await touch.down('Speed', 2);
  await touch.down('A', 3);
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  const start = await page.locator('.right-controls .system').boundingBox();
  await touch.move(1, start.x + 22, start.y + 22);
  await expect.poll(() => controller(page)).toBe(masks.Right | masks.A);
  const knob = await stick.locator('.stick-knob').boundingBox();
  expect(knob.x + knob.width).toBeLessThanOrEqual(box.x + box.width + 1);
  await touch.up();
  await expect.poll(() => controller(page)).toBe(masks.A);
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  await expect(stick).not.toHaveClass(/active/);
  await expect(stick.locator('.stick-knob')).toBeVisible({ visible: !floating });
  await touch.down('Stick', 1, .8);
  await touch.move(1, x, y);
  await expect.poll(() => controller(page)).toBe(masks.A | (floating ? masks.Left : 0));
  await touch.up(3);
  await touch.move(1, x - 40, y);
  await expect.poll(() => controller(page)).toBe(masks.Left);
  await touch.cancel();
  await expect.poll(() => controller(page)).toBe(0);
  await expect(speed).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('directional input follows the player through More, fullscreen, hidden pads and reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bootWithDpad(page);
  const touch = await fingers(page);
  const select = page.getByRole('combobox', { name: 'Directional input' });
  const more = page.locator('#more-controls');
  const stick = page.locator('#joystick');
  await expect(select).toHaveValue('dpad');
  await touch.down('Left');
  await expect.poll(() => controller(page)).toBe(masks.Left);
  await select.selectOption('fixed');
  await expect.poll(() => controller(page)).toBe(0);
  await touch.up();
  await page.setViewportSize({ width: 480, height: 320 });
  await waitForAnimationFrames(page);
  await touch.down('Stick', 1, .9);
  await expect.poll(() => controller(page)).toBe(masks.Right);
  await more.click();
  await expect.poll(() => controller(page)).toBe(0);
  await touch.up();
  await expect(page.locator('#play-options #directional-input')).toHaveValue('fixed');
  await expect(page.locator('#save-data-dialog')).toBeHidden(); // No tap on the newly exposed Save data.
  await page.keyboard.press('Escape');
  await touch.down('Stick', 1, .1);
  await expect.poll(() => controller(page)).toBe(masks.Left);
  await page.locator('#fullscreen').click();
  await expect(page.locator(':fullscreen #joystick')).toBeVisible();
  await expect.poll(() => controller(page)).toBe(0);
  await touch.up();
  await more.tap();
  await page.locator(':fullscreen #play-options #directional-input').selectOption('floating');
  await page.getByRole('button', { name: 'Hide touch pads' }).tap();
  await expect(stick).toBeHidden();
  await page.evaluate(() => { window.testPads = [{ mapping: 'standard', axes: [1, 0], buttons: [] }]; });
  await expect.poll(() => controller(page)).toBe(masks.Right);
  await page.evaluate(() => { window.testPads = []; });
  await more.tap();
  await page.getByRole('button', { name: 'Show touch pads' }).tap();
  await expect(page.locator(':fullscreen #joystick')).toHaveAccessibleName('Floating joystick');
  await touch.down('Stick');
  await touch.move(1, 300, 15);
  await expect(stick).toHaveClass(/pressed/);
  await page.locator('#exit-fullscreen').click();
  await expect(page.locator('.toolbar #directional-input')).toHaveValue('floating');
  await expect.poll(() => controller(page)).toBe(0);
  await touch.up();
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Playing');
  await expect(stick).toHaveAccessibleName('Floating joystick');
  await expect(select).toHaveValue('floating');
  await select.selectOption('dpad');
  await expect(page.locator('.dpad')).toBeVisible();
});

for (const [opener, menu] of [
  ['#save-data', '#save-data-dialog'], ['#help summary', '.controls-reference'], ['#change-cartridge', '#cartridge-picker'],
]) test(`opening ${menu} clears held joystick, face and speed input`, async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await boot(page);
  await page.locator('#directional-input').selectOption('fixed');
  const touch = await fingers(page), speed = page.locator('#hold-speed');
  await page.locator(opener).evaluate(el => el.focus({ preventScroll: true }));
  await touch.down('Stick', 1, .9);
  await touch.down('Speed', 2);
  await touch.start(3, ...await center(page, '[data-pair="AB"]'));
  await expectMask(page, masks.Right | masks.A | masks.B);
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator(menu)).toBeVisible();
  await expect(speed).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => controller(page)).toBe(0);
  await touch.move(1, 10, 10);
  await waitForAnimationFrames(page);
  expect(await controller(page)).toBe(0);
  await touch.cancel();
});

for (const hold of ['Speed', 'Rewind']) test(`releasing ${hold} after opening More does not tap the dialog`, async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await boot(page);
  const touch = await fingers(page), button = page.locator('#hold-' + hold.toLowerCase());
  const options = page.locator('#play-options');
  await expect(button).toBeEnabled();
  await page.locator('#more-controls').focus();
  await touch.down(hold);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(options).toBeVisible();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await options.evaluate(el => el.addEventListener('click', () => { window.dialogTapped = true; }));
  await touch.up();
  await waitForAnimationFrames(page);
  await expect(options).toBeVisible();
  expect(await page.evaluate(() => Boolean(window.dialogTapped))).toBe(false);
});

for (const hold of ['Speed', 'Rewind']) test(`${hold} releases when capture is revoked before the first move`, async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await boot(page);
  await page.locator('#directional-input').selectOption('fixed');
  const touch = await fingers(page), button = page.locator('#hold-' + hold.toLowerCase());
  const screen = await page.locator('#video').boundingBox();
  await expect(button).toBeEnabled();
  await touch.down('Stick', 1, .9);
  await expect.poll(() => controller(page)).toBe(masks.Right);
  await button.evaluate(el => el.addEventListener('pointerdown', e => el.releasePointerCapture(e.pointerId), { once: true }));
  await touch.down(hold, 2);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await touch.move(2, screen.x + screen.width / 2, screen.y + screen.height / 2);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await touch.up(2);
  // Speed leaves the stick held, while entering rewind clears gameplay input.
  await expect.poll(() => controller(page)).toBe(hold === 'Speed' ? masks.Right : 0);
  await touch.up();
  await expect.poll(() => controller(page)).toBe(0);
});

test('lifting on another element without moving releases only that Speed contact', async ({ page }) => {
  await boot(page);
  const touch = await fingers(page), speed = page.locator('#hold-speed');
  await touch.down('Speed');
  await speed.evaluate(el => el.addEventListener('pointerdown', e => {
    document.querySelector('#video').setPointerCapture(e.pointerId);
  }, { once: true }));
  await touch.down('Speed', 2);
  await touch.up(2);
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  await touch.up();
  await expect(speed).toHaveAttribute('aria-pressed', 'false');
});

test('joystick releases on lost capture, focus, suspension, rewind, pause and style or layout changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  const touch = await fingers(page), stick = page.locator('#joystick');
  const select = page.locator('#directional-input');
  await select.selectOption('fixed');
  await stick.evaluate(el => el.addEventListener('pointerdown', e => { window.stickId = e.pointerId; }));
  for (const loss of ['capture', 'cancel']) {
    await touch.down('Stick', 1, .9);
    await touch.down('B', 2);
    await expect.poll(() => controller(page)).toBe(masks.Right | masks.B);
    if (loss === 'capture') await stick.evaluate(el => el.releasePointerCapture(window.stickId));
    // CDP touchCancel cancels all fingers. Dispatch just the stick's cancellation here.
    else await stick.evaluate(el => el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: window.stickId })));
    await touch.move(1, 12, 12);
    await expect.poll(() => controller(page)).toBe(masks.B);
    await touch.cancel();
  }
  for (const action of ['blur', 'hidden', 'rewind', 'pause', 'switch', 'rotate']) {
    await touch.down('Stick', 1, .9);
    await touch.start(3, ...await center(page, '[data-pair="AB"]'));
    await expect.poll(() => controller(page), { message: action }).toBe(masks.Right | masks.A | masks.B);
    if (action === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    if (action === 'hidden') await setTabHidden(page, true);
    if (action === 'rewind') {
      await touch.down('Rewind', 2);
      await expect(page.locator('#hold-rewind')).toHaveAttribute('aria-pressed', 'true');
      await touch.up(2);
    }
    if (action === 'pause') {
      await page.locator('#play').click();
      await expect(stick).toHaveAttribute('aria-disabled', 'true');
    }
    if (action === 'switch') await select.selectOption('floating');
    if (action === 'rotate') await page.setViewportSize({ width: 844, height: 390 });
    await expect(stick).not.toHaveClass(/active/);
    if (action === 'hidden') await setTabHidden(page, false);
    if (action === 'pause') await page.locator('#play').click();
    await touch.move(1, 40, 40);
    await touch.move(3, ...await center(page, '[aria-label="SNES X"]'));
    await expect.poll(() => controller(page)).toBe(0);
    await touch.up(3);
    await touch.up();
    if (action === 'switch') await select.selectOption('fixed');
  }
  const session = await page.context().newCDPSession(page);
  await touch.down('Stick', 1, .9);
  await touch.down('Speed', 2);
  await expect.poll(() => controller(page)).toBe(masks.Right);
  await expect(page.locator('#hold-speed')).toHaveAttribute('aria-pressed', 'true');
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 44, right: 44, top: 8, bottom: 21 } });
  await expect.poll(() => controller(page)).toBe(0);
  await expect(page.locator('#hold-speed')).toHaveAttribute('aria-pressed', 'false');
  await touch.cancel();
});

for (const style of ['fixed', 'floating']) test(`${style} joystick and speed release when safe insets swap sides`, async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const session = await page.context().newCDPSession(page);
  const setInsets = (left, right) => session.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { left, right, top: 0, bottom: 0 },
  });
  await setInsets(44, 0);
  await boot(page);
  await page.locator('#directional-input').selectOption(style);
  const touch = await fingers(page), stick = page.locator('#joystick'), speed = page.locator('#hold-speed');
  const box = await stick.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await touch.down('Stick');
  await touch.move(1, x + 40, y);
  await touch.down('Speed', 2);
  await expect.poll(() => controller(page)).toBe(masks.Right);
  await expect(speed).toHaveAttribute('aria-pressed', 'true');

  await setInsets(0, 44);
  await waitForAnimationFrames(page);
  expect(await stick.boundingBox()).toEqual({ ...box, x: box.x - 44 });
  await expect(stick).not.toHaveClass(/active/);
  await expect(speed).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => controller(page)).toBe(0);
  await touch.move(1, x - 44, y); // The old contact cannot steer from the previous center.
  await waitForAnimationFrames(page);
  expect(await controller(page)).toBe(0);
  await touch.cancel();
});

test('invalid or blocked control preferences use touch defaults and failed writes keep the live choice', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('snes-rust:directional-input', 'analog');
    localStorage.setItem('snes-rust:slide-input', 'no');
    localStorage.setItem('snes-rust:adjacent-buttons', '0');
  });
  await page.reload();
  const select = page.getByLabel('Directional input');
  await expect(select).toHaveValue('fixed');
  await expect(page.getByLabel('Slide input')).toBeChecked();
  await expect(page.getByLabel('Adjacent button combinations')).toBeChecked();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Ready');
  await expect(select).toHaveValue('fixed');
  await expect(page.getByLabel('Slide input')).toBeChecked();
  await expect(page.getByLabel('Adjacent button combinations')).toBeChecked();
  await select.selectOption('floating');
  await page.getByLabel('Slide input').uncheck();
  await page.locator('#more-controls').tap();
  await expect(select).toHaveValue('floating');
  await expect(page.getByLabel('Slide input')).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('#joystick')).toBeVisible();
});

test('all twelve touch buttons reach real guest auto-read registers with their SNES bits', async ({ page }) => {
  await bootWithDpad(page); const touch = await fingers(page); await layout(page);
  await page.locator('#change-cartridge').tap(); await page.locator('h1').tap();
  await expect(page.locator('#cartridge-picker')).toBeHidden();
  await expect(page.locator('#status')).toHaveText('Playing');
  for (const [name, mask] of Object.entries(masks)) {
    await touch.down(name); await expect.poll(() => controller(page), { message: name }).toBe(mask);
    await touch.up(); await expect.poll(() => controller(page)).toBe(0);
  }
});

test('touch speed holds alongside guest input and releases on cancellation in both player modes', async ({ page }) => {
  await boot(page); const touch = await fingers(page);
  const speed = page.locator('#hold-speed'), multiplier = page.locator('#speed-multiplier');
  await multiplier.selectOption('0.5');
  for (const fullscreen of [false, true]) {
    if (fullscreen) await page.locator('#fullscreen').tap();
    const controls = page.locator(fullscreen ? ':fullscreen #speed-controls' : '.mobile:not(:fullscreen) #speed-controls');
    await expect(controls).toBeVisible();
    await expect(multiplier).toHaveValue('0.5');
    await touch.down('Speed');
    await expect(speed).toHaveAttribute('aria-pressed', 'true');
    await touch.down('R', 2);
    await expect.poll(() => controller(page)).toBe(masks.R);
    await touch.up();
    await expect(speed).toHaveAttribute('aria-pressed', 'false');
    await touch.down('Speed');
    await expect(speed).toHaveAttribute('aria-pressed', 'true');
    await touch.cancel();
    await expect(speed).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => controller(page)).toBe(0);
  }
});

for (const fullscreen of [false, true]) test(`landscape fullscreen=${fullscreen} keeps direction and speed independent through release, cancellation and blur`, async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer.getChannelData(0).some(sample => sample !== 0)) window.rate = this.playbackRate.value;
      return start.apply(this, args);
    };
  });
  await bootWithDpad(page);
  if (fullscreen) {
    // With unchanged emulated screen dimensions, even the frame before
    // the app handles fullscreenchange must have the final hit targets.
    const right = page.getByRole('button', { name: 'SNES Right', exact: true });
    const before = await right.evaluate(button => {
      window.addEventListener('fullscreenchange', () => {
        window.transitionTop = button.getBoundingClientRect().top;
      }, { capture: true, once: true });
      return button.getBoundingClientRect().top;
    });
    await page.locator('#fullscreen').tap();
    await expect.poll(() => page.evaluate(() => window.transitionTop)).toBe(before);
    expect((await right.boundingBox()).y).toBe(before);
  }
  await page.locator('#right-tools #speed-multiplier').selectOption('3');
  const touch = await fingers(page), speed = page.locator('#hold-speed');
  const rate = () => page.evaluate(() => window.rate);
  for (const first of [1, 2, 'cancel', 'blur']) {
    await touch.down('Right');
    await touch.down('Speed', 2);
    await expect.poll(rate).toBe(3);
    await expect.poll(() => controller(page)).toBe(masks.Right);
    const frame = await page.evaluate(() => testCore.peek(0x10));
    await expect.poll(() => page.evaluate(() => testCore.peek(0x10))).not.toBe(frame);
    expect(await controller(page)).toBe(masks.Right);
    await expect(speed).toHaveAttribute('aria-pressed', 'true');
    if (first === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else if (first === 'cancel') await touch.cancel();
    else {
      await touch.up(first);
      await expect.poll(() => controller(page)).toBe(first === 1 ? 0 : masks.Right);
      await expect(speed).toHaveAttribute('aria-pressed', String(first === 1));
      await touch.up(3 - first);
    }
    await expect(speed).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(rate).toBe(1);
    await expect.poll(() => controller(page)).toBe(0);
    if (first === 'blur') await touch.cancel();
  }
  await touch.down('Rewind');
  await expect(page.locator('#hold-rewind')).toHaveAttribute('aria-pressed', 'true');
  await touch.up();
  await expect(page.locator('#hold-rewind')).toHaveAttribute('aria-pressed', 'false');
  await touch.down('A');
  await expect.poll(() => controller(page)).toBe(masks.A);
  await touch.up();
});

test('sliding from a gap across Start never claims a nearby button or hold', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await boot(page);
  const touch = await fingers(page);
  const start = await page.locator('.right-controls .system').boundingBox();
  const pressed = page.locator('.touch-controls .pressed, #speed-controls [aria-pressed="true"]');
  // Chromium may adjust the target across these small gaps while keeping
  // the original pointer coordinates outside the button.
  for (const [name, x, y] of [['X', .5, -.06], ['R', .5, 1.04], ['Speed', .5, 1.04], ['Rewind', 1.02, .5]]) {
    await touch.down(name, 1, x, y);
    await expect(pressed, name).toHaveCount(0);
    await touch.move(1, start.x + start.width / 2, start.y + start.height / 2);
    await expect(pressed, name).toHaveCount(0);
    await touch.up();
    expect(await page.evaluate(() => getSelection().isCollapsed)).toBe(true);
  }
  await touch.down('X', 1, .5, .05);
  await expect.poll(() => controller(page)).toBe(masks.X);
  await touch.cancel();
  await expect.poll(() => controller(page)).toBe(0);
});

for (const fullscreen of [false, true]) {
  test(`slides from the picture, state picker or speed selector cannot activate neighbors (fullscreen=${fullscreen})`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await boot(page);
    if (fullscreen) {
      await page.locator('#fullscreen').tap();
      await expect(page.locator(':fullscreen #save-state')).toBeVisible();
    }
    await page.locator('.state-controls').evaluate(controls => {
      window.stateClicks = [];
      controls.addEventListener('click', event => window.stateClicks.push(event.target.closest('button').id));
    });
    await page.locator('#save-state').tap();
    await expect(page.locator('#save-status')).toHaveText('State saved.');
    const session = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
    // Keep each slide short enough for Chromium to generate a compatibility click.
    async function slide(from, to, start, end) {
      const hits = await page.evaluate(points => points.map(({ x, y }) =>
        document.elementFromPoint(x, y).closest('button, canvas, select, input')?.id ?? 'gap'), [start, end]);
      expect(hits).toEqual([from, to]);
      await touch('touchStart', start);
      await page.waitForTimeout(800);
      await touch('touchMove', end);
      await touch('touchEnd');
      await waitForAnimationFrames(page);
    }
    await slide('video', 'load-state', { x: 115, y: 120 }, { x: 109, y: 120 });
    await slide('video', 'gap', { x: 115, y: 120 }, { x: 113, y: 120 });
    await slide('choose-state', 'save-state', { x: 24, y: 94 }, { x: 24, y: 100 });
    expect(await page.evaluate(() => window.stateClicks)).toEqual(['save-state']);
    await page.locator('#choose-state').tap();
    await expect(page.locator('#state-picker')).toBeVisible();
    await page.locator('#close-state-picker').tap();
    await page.locator('#load-state').tap();
    await expect(page.locator('#save-status')).toHaveText('State loaded.');

    // Lifting in these gaps can send a click to the volume slider or fullscreen button.
    await slide('speed-multiplier', 'gap', { x: 603, y: 48 }, { x: 603, y: 50 });
    expect.soft(await page.locator('#volume').inputValue()).toBe('100');
    await slide('speed-multiplier', 'gap', { x: 577, y: 26 }, { x: 573, y: 26 });
    expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(fullscreen);
    await page.locator('#speed-multiplier').tap();
    await expect(page.locator('#speed-multiplier:open')).toBeVisible();
  });

  test(`tool gaps reject adjusted taps and volume drags (fullscreen=${fullscreen})`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await boot(page);
    if (fullscreen) {
      await page.locator('#fullscreen').tap();
      await expect(page.locator('#fullscreen')).toHaveAttribute('aria-label', 'Exit fullscreen');
    }
    await waitForAnimationFrames(page);
    const session = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
    const save = page.locator('#save-state'), play = page.locator('#play'), volume = page.locator('#volume');
    for (const button of [save, play]) {
      const r = await button.boundingBox();
      const x = r.x + r.width + 2, y = r.y + r.height / 2;
      await touch('touchStart', { x, y });
      await page.waitForTimeout(800); // Long press, then lift just inside the button.
      await touch('touchMove', { x: x - 5, y });
      await touch('touchEnd');
    }
    // The gap below the slider is only 2px tall. Start on its slider side.
    const r = await volume.boundingBox();
    async function drag(y) {
      const x = r.x + r.width - 8;
      await touch('touchStart', { x, y });
      for (let i = 1; i <= 5; i++) await touch('touchMove', { x: x - (r.width - 16) * i / 5, y });
      await touch('touchEnd');
    }
    await drag(r.y + r.height + 0.5);
    await waitForAnimationFrames(page);
    await expect(page.locator('#load-state')).toBeDisabled();
    await expect(page.locator('#status')).toHaveText('Playing');
    await expect(volume).toHaveValue('100');

    await drag(r.y + r.height / 2);
    await expect(volume).toHaveValue('0');
    await volume.press('ArrowRight');
    await expect(volume).toHaveValue('1');
    await save.tap();
    await expect(page.locator('#save-status')).toHaveText('State saved.');
    await play.tap();
    await expect(page.locator('#status')).toHaveText('Paused');
    await play.press('Enter');
    await expect(page.locator('#status')).toHaveText('Playing');
  });
}

test('touches just inside and below the speed holds never press Start or Select', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 320 });
  await boot(page);
  const touch = await fingers(page);
  for (const fullscreen of [false, true]) {
    if (fullscreen) {
      await page.locator('#fullscreen').tap();
      await expect(page.locator('#fullscreen')).toHaveAttribute('aria-label', 'Exit fullscreen');
    }
    await waitForAnimationFrames(page);
    for (const name of ['Rewind', 'Speed']) {
      const hold = page.locator('#hold-' + name.toLowerCase());
      await expect(hold).toBeEnabled();
      await touch.down(name, 1, .5, .95);
      await expect(hold).toHaveAttribute('aria-pressed', 'true');
      await touch.up();
      await expect(hold).toHaveAttribute('aria-pressed', 'false');
      // A small overshoot must land in empty space.
      await touch.down(name, 1, .5, 1.05);
      await waitForAnimationFrames(page);
      await expect(page.locator('.system.pressed')).toHaveCount(0);
      expect(await controller(page)).toBe(0);
      await touch.up();
    }
  }
  await touch.down('Start');
  await expect.poll(() => controller(page)).toBe(masks.Start);
  await touch.up();
});

for (const [width, height] of [[360, 640], [667, 320]]) {
  test(`system button gaps reject adjusted touch targets at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    const touch = await fingers(page);
    for (const fullscreen of [false, true]) {
      if (fullscreen) {
        await page.locator('#fullscreen').tap();
        await expect(page.locator('#fullscreen')).toHaveAttribute('aria-label', 'Exit fullscreen');
      }
      await waitForAnimationFrames(page);
      // In the 12px gaps, Chromium can redirect these contacts to the nearest button.
      // Touch about 9px below Select toward the pad and 4px above Start toward Rewind.
      for (const style of ['dpad', 'fixed', 'floating']) {
        await page.locator('#directional-input').selectOption(style, { force: true });
        for (const [name, vertical] of [['Select', 1.2], ['Start', -.1]]) {
          await touch.down(name, 1, .5, vertical);
          const frame = await page.evaluate(() => testCore.peek(0x10));
          await expect.poll(() => page.evaluate(() => testCore.peek(0x10))).not.toBe(frame);
          const context = `${name} gap, ${style}, fullscreen=${fullscreen}`;
          expect.soft(await controller(page), context).toBe(0);
          // A floating stick can claim the contact without emitting any direction.
          expect.soft(await page.locator('#joystick.active').count(), context).toBe(0);
          await touch.up();
          await touch.down(name);
          await expect.poll(() => controller(page)).toBe(masks[name]);
          await touch.up();
          await expect.poll(() => controller(page)).toBe(0);
        }
      }
    }
  });
}

test('Start and Select stay readable while pressed and after a tap', async ({ page }) => {
  await boot(page);
  const touch = await fingers(page);
  const contrast = button => button.evaluate(el => {
    const luminance = rgb => {
      const [r, g, b] = rgb.match(/\d+/g).map(value => {
        const c = Number(value) / 255;
        return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const { color, backgroundColor } = getComputedStyle(el);
    const [dark, light] = [luminance(color), luminance(backgroundColor)].sort((a, b) => a - b);
    return (light + .05) / (dark + .05);
  });
  for (const [width, height] of [[360, 640], [667, 320]]) {
    await page.setViewportSize({ width, height });
    for (const fullscreen of [false, true]) {
      if (fullscreen) {
        await page.locator('#fullscreen').tap();
        await expect(page.locator(':fullscreen #exit-fullscreen')).toBeVisible();
      }
      await waitForAnimationFrames(page);
      for (const name of ['Start', 'Select']) {
        const button = page.getByRole('button', { name: `SNES ${name}` });
        await touch.down(name);
        await expect(button).toHaveClass(/pressed/);
        expect(await contrast(button), `${name} pressed`).toBeGreaterThanOrEqual(4.5);
        await touch.up();
        await expect(button).not.toHaveClass(/pressed/);
        expect(await contrast(button), `${name} after tap`).toBeGreaterThanOrEqual(4.5);
      }
    }
    await page.locator('#exit-fullscreen').tap();
    await expect(page.locator(':fullscreen')).toHaveCount(0);
  }
});

test('thumb edges and multi-button chords never press a system button by accident', async ({ page }) => {
  await bootWithDpad(page);
  const touch = await fingers(page);
  for (const [width, height] of [[390, 844], [844, 390], [640, 360]]) {
    await page.setViewportSize({ width, height });
    await waitForAnimationFrames(page);
    const compact = width === 640;
    for (const [name, system] of [[compact ? 'Up' : 'Down', 'Select'], [compact ? 'X' : 'B', 'Start']]) {
      // Start the contact about two pixels inside the edge nearest the system row.
      await touch.down(name, 1, 0.5, compact ? .05 : .95);
      await expect.poll(() => controller(page)).toBe(masks[name]);
      await touch.up();
      await expect.poll(() => controller(page)).toBe(0);
      await touch.down(system);
      await expect.poll(() => controller(page)).toBe(masks[system]);
      await touch.up();
    }
    await touch.down('A'); await touch.down('B', 2);
    await expect.poll(() => controller(page)).toBe(masks.A | masks.B);
    await touch.up(1); await expect.poll(() => controller(page)).toBe(masks.B);
    await touch.cancel(); await expect.poll(() => controller(page)).toBe(0);
  }
});

test('rotation releases held directions and speed without resetting the player', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await bootWithDpad(page);
  const touch = await fingers(page), speed = page.locator('#hold-speed');
  await page.locator('#speed-multiplier').selectOption('3');
  await page.locator('#mute').tap();
  await touch.down('Right'); await touch.down('Speed', 2);
  await expect.poll(() => controller(page)).toBe(masks.Right);
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(speed).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => controller(page)).toBe(0);
  await touch.cancel();
  await expect(page.locator('#speed-multiplier')).toHaveValue('3');
  await expect(page.locator('#mute')).toHaveAccessibleName('Unmute');
});

test('a gamepad leaves touch controls visible until explicitly hidden and works with pads hidden', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 320 });
  await bootWithDpad(page);
  await page.locator('#fullscreen').tap();
  await page.evaluate(() => { window.testPads = [{ mapping: 'standard', axes: [-1, 0], buttons: [] }]; });
  await expect.poll(() => controller(page)).toBe(masks.Left);
  const dpad = page.locator(':fullscreen .dpad'), video = page.locator('#video');
  await expect(dpad).toBeVisible();
  const picture = await video.boundingBox();
  await page.locator('#more-controls').tap();
  await page.getByRole('button', { name: 'Hide touch pads' }).tap();
  await expect(dpad).toBeHidden();
  expect((await video.boundingBox()).width).toBeGreaterThan(picture.width);
  await page.keyboard.down('KeyZ');
  await expect.poll(() => controller(page)).toBe(masks.Left | masks.B);
  await page.keyboard.up('KeyZ');
  await page.locator('#more-controls').tap();
  await page.getByRole('button', { name: 'Show touch pads' }).tap();
  await expect(dpad).toBeVisible();
  expect(await video.boundingBox()).toEqual(picture);
});

test('Reset releases captured touch and keyboard input, then accepts all twelve buttons without Play', async ({ page }) => {
  await bootWithDpad(page); const touch = await fingers(page);
  await page.keyboard.down('ArrowRight'); await touch.down('B');
  await expect.poll(() => controller(page)).toBe(0x100 | 0x8000);
  await page.locator('#reset').click();
  await expect(page.locator('#status')).toHaveText('Playing');
  await expect(page.locator('#play')).toHaveText('Pause');
  await expect(page.locator('[data-button].pressed')).toHaveCount(0);
  await expect.poll(() => controller(page)).toBe(0);
  await touch.up(); await page.keyboard.up('ArrowRight');
  for (const [name, mask] of Object.entries(masks)) {
    await touch.down(name); await expect.poll(() => controller(page), { message: name }).toBe(mask);
    await touch.up(); await expect.poll(() => controller(page)).toBe(0);
  }
  await page.evaluate(() => { window.testPads = [{ mapping: 'standard', axes: [1, 0], buttons: [] }]; });
  await expect.poll(() => controller(page)).toBe(0x100);
  await page.evaluate(() => { window.testPads = []; });
  await expect.poll(() => controller(page)).toBe(0);
});

test('multi-touch diagonals, shoulders and independent keyboard/gamepad overlap', async ({ page }) => {
  await bootWithDpad(page); const touch = await fingers(page);
  await page.locator('#video').tap(); await page.keyboard.down('ArrowRight');
  await touch.down('Right'); await touch.down('A', 2); await touch.down('L', 3);
  await expect.poll(() => controller(page)).toBe(0x100 | 0x80 | 0x20);
  await touch.up(); await expect.poll(() => controller(page)).toBe(0x100 | 0x80 | 0x20); // Keyboard still holds Right.
  await page.keyboard.up('ArrowRight'); await expect.poll(() => controller(page)).toBe(0x80 | 0x20);
  await page.evaluate(() => { window.testPads = [{ mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 1 || i === 5 })) }]; });
  await touch.up(2); await touch.up(3); await expect.poll(() => controller(page)).toBe(0x80 | 0x10);
  await page.evaluate(() => { window.testPads = []; });
  await touch.down('Up');
  const dpad = await page.locator('.dpad').boundingBox();
  await touch.move(1, dpad.x + 10, dpad.y + 10); await expect.poll(() => controller(page)).toBe(0x800 | 0x200);
  await touch.down('B', 2); await expect.poll(() => controller(page)).toBe(0x800 | 0x200 | 0x8000);
  await touch.cancel(); await expect.poll(() => controller(page)).toBe(0);
  // Two pointers can also hold the same bit; releasing one retains the other.
  await touch.down('A'); await touch.down('A', 2); await touch.up();
  await expect.poll(() => controller(page)).toBe(0x80); await touch.up(2);
  await expect.poll(() => controller(page)).toBe(0);
});

test('outside release, cancellation, lost capture, blur, visibility and focus release input', async ({ page }) => {
  await boot(page); const touch = await fingers(page);
  await touch.down('B'); await touch.move(1, 2, 2); await touch.up(); await expect.poll(() => controller(page)).toBe(0);
  await touch.down('L'); await touch.cancel(); await expect.poll(() => controller(page)).toBe(0);
  await page.keyboard.down('ArrowRight'); await touch.down('A');
  await expect.poll(() => controller(page)).toBe(masks.Right | masks.A);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect.poll(() => controller(page)).toBe(0); await touch.up(); await page.keyboard.up('ArrowRight');
  await touch.down('R'); await page.evaluate(() => {
    const b = document.querySelector('[data-button="16"]');
    // Releasing real capture exercises the platform-generated lost event.
    for (let id = 1; id < 30; id++) if (b.hasPointerCapture(id)) b.releasePointerCapture(id);
  });
  await expect.poll(() => controller(page)).toBe(0); await touch.up();
  await page.getByRole('button', { name: 'SNES Start', exact: true }).focus(); await page.keyboard.down('Space');
  await expect.poll(() => controller(page)).toBe(0x1000);
  await page.locator('#video').tap(); await page.keyboard.up('Space'); await expect.poll(() => controller(page)).toBe(0);
  await page.keyboard.down('ArrowLeft'); await touch.down('Select');
  await expect.poll(() => controller(page)).toBe(masks.Left | masks.Select);
  await setTabHidden(page, true);
  await expect(page.locator('#status')).toHaveText('Suspended');
  await expect(page.locator('#play')).toHaveText('Pause');
  await expect(page.locator('[data-button].pressed')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'SNES Select', exact: true })).toBeDisabled();
  const frame = await page.evaluate(() => testCore.peek(0x10));
  await waitForAnimationFrames(page);
  expect(await page.evaluate(() => testCore.peek(0x10))).toBe(frame);
  await setTabHidden(page, false);
  // The guest sees both releases before the original physical inputs are released.
  await page.keyboard.down('ArrowLeft'); // Auto-repeat from the key still held at suspension.
  await expect.poll(() => page.evaluate(() => testCore.peek(0x10))).not.toBe(frame);
  await expect.poll(() => controller(page)).toBe(0);
  await touch.up(); await page.keyboard.up('ArrowLeft');
  await page.keyboard.down('ArrowRight'); await touch.down('B');
  await page.evaluate(() => {
    window.testPads = [{ mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 5 })) }];
  });
  await expect.poll(() => controller(page)).toBe(masks.Right | masks.B | masks.R);
  await page.evaluate(() => { window.testPads = []; }); await touch.up(); await page.keyboard.up('ArrowRight');
  await expect.poll(() => controller(page)).toBe(0);
  await expect(page.locator('#status')).toHaveText('Playing');
  await expect(page.locator('#play')).toHaveText('Pause');
});

test('visibility suspension preserves controller focus and blocks input until playback resumes', async ({ page }) => {
  await boot(page);
  const button = page.getByRole('button', { name: 'SNES B', exact: true });
  await button.focus();
  await page.keyboard.down('Space');
  await expect.poll(() => controller(page)).toBe(masks.B);

  await setTabHidden(page, true);
  await expect(button).toBeFocused();
  await expect(button).toBeDisabled();
  await expect(button).not.toHaveClass(/pressed/);
  await page.keyboard.up('Space');
  await page.keyboard.down('Enter');
  await expect(button).not.toHaveClass(/pressed/);

  await setTabHidden(page, false);
  await expect(button).toBeFocused();
  await expect(button).toBeEnabled();
  await expect.poll(() => controller(page)).toBe(0);
  await page.keyboard.up('Enter');
  await page.keyboard.down('Space');
  await expect.poll(() => controller(page)).toBe(masks.B);
  await page.keyboard.up('Space');
  await expect.poll(() => controller(page)).toBe(0);
});

test('a replacement committed while hidden retains controller focus and resumes with released input', async ({ page }) => {
  await boot(page, false);
  const releaseRead = await delayLocalFileRead(page);
  await page.locator('#rom').setInputFiles({ name: 'controller-probe.sfc', mimeType: 'application/octet-stream', buffer: probe });
  await expect(page.locator('#status')).toHaveText('Loading controller-probe.sfc…');
  const button = page.getByRole('button', { name: 'SNES B', exact: true });
  await button.focus();
  await page.keyboard.down('Space');
  await expect(button).toHaveClass(/pressed/);

  await setTabHidden(page, true);
  await expect(button).toBeFocused();
  await releaseRead();
  await expect(page.locator('#current-game')).toHaveText('controller-probe.sfc');
  await expect(page.locator('#status')).toHaveText('Suspended');
  await expect(button).toBeFocused();
  await expect(button).toBeDisabled();
  await expect(button).not.toHaveClass(/pressed/);
  await page.keyboard.up('Space');
  await page.keyboard.down('Enter');
  await expect(button).not.toHaveClass(/pressed/);
  await waitForAnimationFrames(page);
  expect(await page.evaluate(() => testCore.peek(0x10))).toBe(0);

  await setTabHidden(page, false);
  await expect(button).toBeFocused();
  await expect(button).toBeEnabled();
  await expect.poll(() => page.evaluate(() => testCore.peek(0x10))).not.toBe(0);
  expect(await controller(page)).toBe(0);
  await page.keyboard.up('Enter');
  await page.keyboard.down('Space');
  await expect.poll(() => controller(page)).toBe(masks.B);
  await page.keyboard.up('Space');
  await expect.poll(() => controller(page)).toBe(0);
});

for (const viewport of [{ width: 320, height: 740 }, { width: 375, height: 667 }, { width: 360, height: 640 }, { width: 390, height: 844 }, { width: 667, height: 320 }, { width: 844, height: 390 }, { width: 568, height: 320 }, { width: 424, height: 320 }, { width: 400, height: 320 }]) {
  test(`touch layout and live resize preserve geometry/SRAM at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport); await bootWithDpad(page); const touch = await fingers(page);
    let result = await layout(page);
    if (viewport.width > viewport.height) {
      const left = result.buttons.find(b => b.label === 'SNES Left'), right = result.buttons.find(b => b.label === 'SNES A');
      expect(left.right).toBeLessThanOrEqual(result.screen.x); expect(right.x).toBeGreaterThanOrEqual(result.screen.right);
    }
    await page.evaluate(() => { new Uint8Array(testCore.memory.buffer, testCore.sram_buffer(), testCore.sram_len())[3] = 0x79; });
    await touch.down('A'); await expect.poll(() => controller(page)).toBe(0x80);
    const counter = await page.evaluate(() => testCore.peek(0x10));
    await page.setViewportSize(viewport.width > viewport.height ? { width: 320, height: 740 } : { width: 667, height: 320 });
    await expect.poll(() => controller(page)).toBe(0); await touch.up();
    await expect(page.locator('#status')).toHaveText('Playing'); await layout(page);
    expect(await page.evaluate(() => new Uint8Array(testCore.memory.buffer, testCore.sram_buffer(), testCore.sram_len())[3])).toBe(0x79);
    await expect.poll(() => page.evaluate(() => testCore.peek(0x10))).not.toBe(counter);
    await page.locator('#play').tap(); await expect(page.locator('#status')).toHaveText('Paused'); await layout(page);
    await page.locator('#play').tap(); await expect(page.locator('#status')).toHaveText('Playing');
  });
}

for (const viewport of [{ width: 320, height: 568 }, { width: 320, height: 740 }, { width: 375, height: 667 }, { width: 360, height: 640 }, { width: 412, height: 640 }]) {
  test(`demo selection and save feedback keep every touch control in view at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport); await bootWithDpad(page, false); await layout(page);
    await page.locator('#play').tap(); await expect(page.locator('#status')).toHaveText('Paused'); await layout(page);
    await page.locator('#play').tap(); await expect(page.locator('#status')).toHaveText('Playing'); await layout(page);
    await page.locator('#save-state').tap();
    await expect(page.locator('#save-status')).toHaveText('State saved.');
    await expect(page.locator('#save-status')).toBeInViewport({ ratio: 1 });
    await layout(page);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}

test('CRT fallback guidance fits the initial 375×667 portrait viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl' ? null : getContext.call(this, kind, ...args);
    };
  });
  await bootWithDpad(page);
  await expect(page.locator('#display')).toHaveValue('pixel');
  const guidance = page.getByText(/Using Pixel\. Select CRT to retry\./);
  await expect(guidance).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await layout(page);
});

test('combined CRT and sound failures keep 360×640 portrait playback usable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl' ? null : getContext.call(this, kind, ...args);
    };
    AudioContext.prototype.resume = () => Promise.reject(new DOMException('Activation denied', 'NotAllowedError'));
  });
  await bootWithDpad(page, false);
  await expect(page.locator('#display')).toHaveValue('pixel');
  const canvas = page.locator('#video');
  const audioGuidance = page.locator('#audio-status');
  const displayGuidance = page.locator('#display-status');
  await expect(audioGuidance).toHaveText(/Sound unavailable.*Adjust volume or unmute to retry/);
  await expect(displayGuidance).toHaveText(/Using Pixel\. Select CRT to retry\./);
  await expect(canvas).toBeInViewport({ ratio: 1 });
  const { width, height } = await canvas.boundingBox();
  expect(Math.round(height)).toBeGreaterThanOrEqual(120);
  expect(width / height).toBeCloseTo(256 / 224, 3);
  for (const button of await page.locator('[data-button]').all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await displayGuidance.scrollIntoViewIfNeeded();
  await expect(audioGuidance).toBeInViewport({ ratio: 1 });
  await expect(displayGuidance).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#status')).toHaveText('Playing');
});

test('save restore retry fits the initial 412×915 portrait viewport', async ({ page }) => {
  await useDpad(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.addInitScript(() => {
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (!window.allowSaveRead && key.startsWith('snes-rust:sram:')) {
        throw new DOMException('Storage unavailable', 'SecurityError');
      }
      return getItem.call(this, key);
    };
  });
  await page.goto('/');
  await expect(page.locator('#status')).toHaveText('Ready');
  await page.locator('#rom').setInputFiles({ name: 'controller-probe.sfc', mimeType: 'application/octet-stream', buffer: probe });
  const warning = page.getByRole('alert');
  await expect(warning).toHaveText(/Save could not be restored.*Retry restoring the save/);
  await expect(warning).toBeInViewport({ ratio: 1 });
  await layout(page);
  await page.locator('#more-controls').tap();
  const retry = page.getByRole('button', { name: 'Retry restoring save' });
  await expect(retry).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.evaluate(() => { window.allowSaveRead = true; });
  await retry.tap();
  await expect(page.locator('#status')).toHaveText('Playing');
  await expect(retry).toBeHidden();
});

for (const [width, buttons] of [[667, ['A']], [424, ['Right', 'Y']]]) {
  test(`landscape Help dismisses on a controller tap that reaches the guest at ${width}×320`, async ({ page }) => {
    await page.setViewportSize({ width, height: 320 });
    await bootWithDpad(page);
    const help = page.locator('summary');
    const reference = page.locator('.controls-reference');
    const touch = await fingers(page);
    for (const button of buttons) {
      await help.tap();
      await expect(reference).toBeVisible();
      await page.evaluate(() => scrollTo(0, 0));
      await layout(page);
      await touch.down(button);
      await expect(reference).toBeHidden();
      await expect.poll(() => controller(page)).toBe(masks[button]);
      await touch.up();
      await expect.poll(() => controller(page)).toBe(0);
    }
    await expect(page.locator('#status')).toHaveText('Playing');
    await layout(page);
  });
}

test('gameplay keys work after closing More beside Save and Load in both player modes', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 300 });
  await boot(page);
  const more = page.locator('#more-controls');
  for (const fullscreen of [false, true]) {
    if (fullscreen) {
      await page.locator('#fullscreen').tap();
      await expect(page.locator(':fullscreen #more-controls')).toBeVisible();
    }
    await more.press('Enter');
    await expect(page.locator('#play-options')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    if (fullscreen) await expect(page.locator(':fullscreen #more-controls')).toBeFocused();
    await page.keyboard.down('ArrowRight');
    await expect.poll(() => controller(page)).toBe(masks.Right);
    await page.keyboard.up('ArrowRight');
    await expect.poll(() => controller(page)).toBe(0);
  }
});

test('short landscape Help scrolls by keyboard and gameplay resumes from its toggle after dismissal', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 280 });
  await boot(page);
  const help = page.locator('summary');
  const reference = page.locator('.controls-reference');
  const hints = reference.getByText(/export and import backups/);
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(reference).toBeVisible();
  await expect(hints).not.toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(reference).toBeFocused();
  await page.keyboard.down('ArrowDown');
  await expect.poll(() => reference.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await controller(page)).toBe(0);
  await page.keyboard.up('ArrowDown');
  await page.keyboard.press('End');
  await expect(hints).toBeInViewport({ ratio: 1 });
  for (const key of ['Escape', 'Enter']) {
    await page.keyboard.press(key);
    await expect(reference).toBeHidden();
    await expect(help).toBeFocused();
    await page.keyboard.down('ArrowRight');
    await expect.poll(() => controller(page), { message: `ArrowRight after ${key}` }).toBe(masks.Right);
    await page.keyboard.up('ArrowRight');
    await expect.poll(() => controller(page)).toBe(0);
    if (key === 'Escape') {
      await page.keyboard.down('Enter');
      await expect(reference).toBeVisible();
      expect(await controller(page)).toBe(0);
      await page.keyboard.up('Enter');
    }
  }
});

test('tabbing out of Help leaves playback controls unobscured at 424×320', async ({ page }) => {
  await page.setViewportSize({ width: 424, height: 320 });
  await boot(page);
  const help = page.locator('summary');
  const reference = page.getByRole('group', { name: 'Player help' });
  await help.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(reference).toBeFocused();
  await expect(reference).toBeVisible();

  for (const control of [
    page.getByRole('link', { name: 'GitHub' }),
    page.locator('#video'),
    ...await page.locator('.mobile :is(button, select, input):visible:enabled').all(),
  ]) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }

  await page.keyboard.press('Tab');
  for (const name of ['Reset', 'Pause']) {
    if (name === 'Pause') {
      await page.locator('#more-controls').press('Enter');
      await expect(page.locator('#play-options [autofocus]')).toBeFocused();
      await page.keyboard.press('Tab');
    }
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeFocused();
    await expect(button).toHaveCSS('outline-style', 'solid');
    expect(await button.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), `${name} is unobscured`).toBe(true);
  }
  await expect(reference).toBeHidden();
});

test('Shionari title advances into its real story with mobile A touch', async ({ page }) => {
  await bootWithDpad(page, false); const touch = await fingers(page);
  const scene = () => page.evaluate(async () => {
    const bytes = new Uint8Array(testCore.memory.buffer, testCore.framebuffer() + 16*256*4, 128*256*4);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].join(',');
  });
  await page.waitForTimeout(1200); const title = await scene();
  await touch.down('A'); await expect.poll(scene).not.toBe(title); await touch.up();
  await page.waitForTimeout(1000); expect(await scene()).not.toBe(title);
  await page.setViewportSize({ width: 667, height: 320 });
  await waitForAnimationFrames(page); await layout(page);
  await page.locator('#play').tap(); await expect(page.locator('#status')).toHaveText('Paused');
  await page.locator('#play').tap(); await expect(page.locator('#status')).toHaveText('Playing');
});


for (const viewport of [{ width: 844, height: 390 }, { width: 568, height: 320 }, { width: 424, height: 320 }]) {
  test(`safe-area insets preserve landscape geometry and controls at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const session = await page.context().newCDPSession(page);
    const insets = { left: 44, right: 44, top: 8, bottom: 21 };
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
    await bootWithDpad(page);
    const status = page.locator('#save-status');
    for (const saved of [false, true]) {
      if (saved) {
        await page.locator('#save-state').tap();
        await expect(status).toHaveText('State saved.');
        await expect(status).toBeInViewport({ ratio: 1 });
      }
      const result = await layout(page);
      const items = [result.screen, ...result.actions, ...result.buttons];
      if (saved) {
        items.push(await status.evaluate(element => {
          const { x, y, right, bottom } = element.getBoundingClientRect();
          return { x, y, right, bottom, label: element.id };
        }));
      }
      for (const r of items) {
        expect(r.x, r.label).toBeGreaterThanOrEqual(insets.left);
        expect(r.right, r.label).toBeLessThanOrEqual(viewport.width - insets.right);
        expect(r.y, r.label).toBeGreaterThanOrEqual(insets.top);
        expect(r.bottom, r.label).toBeLessThanOrEqual(viewport.height - insets.bottom);
      }
    }
    expect(await page.locator('meta[name="viewport"]').getAttribute('content')).toContain('viewport-fit=cover');
  });
}

test('fullscreen entry/exit release virtual input and preserve running guest geometry', async ({ page }) => {
  await bootWithDpad(page); const touch = await fingers(page);
  await touch.down('B'); await expect.poll(() => controller(page)).toBe(0x8000);
  await page.locator('#fullscreen').click();
  await expect(page.locator(':fullscreen')).toHaveAttribute('id', 'game-presentation');
  await expect.poll(() => controller(page)).toBe(0); await touch.up();
  await expect(page.locator('#video')).toBeFocused();
  const chooseState = page.locator(':fullscreen #choose-state');
  await chooseState.press('Enter');
  await page.getByRole('button', { name: 'New state', exact: true }).press('Enter');
  await expect(chooseState).toBeFocused();
  const frame = await page.evaluate(() => testCore.peek(0x10));
  await page.keyboard.down('ArrowRight');
  await expect.poll(() => page.evaluate(() => testCore.peek(0x10))).not.toBe(frame);
  expect(await controller(page)).toBe(0);
  await page.keyboard.up('ArrowRight');
  await page.locator('#video').tap();
  await page.evaluate(() => { window.testPads = [{ mapping: 'standard', axes: [1, 0], buttons: [] }]; });
  await expect.poll(() => controller(page)).toBe(masks.Right);
  await page.evaluate(() => { window.testPads = []; });
  await expect.poll(() => controller(page)).toBe(0);
  await touch.down('Right'); await touch.down('A', 2);
  await expect.poll(() => controller(page)).toBe(masks.Right | masks.A);
  await touch.cancel(); await expect.poll(() => controller(page)).toBe(0);
  await touch.down('B'); await expect.poll(() => controller(page)).toBe(masks.B);
  await setTabHidden(page, true);
  await expect(page.locator('[data-button].pressed')).toHaveCount(0);
  await expect(page.locator(':fullscreen')).toHaveAttribute('id', 'game-presentation');
  await setTabHidden(page, false);
  await expect.poll(() => controller(page)).toBe(0); await touch.up();
  await expect(page.locator(':fullscreen')).toHaveAttribute('id', 'game-presentation');
  await expect(page.locator('#video')).toBeFocused();
  await touch.down('A'); await expect.poll(() => controller(page)).toBe(masks.A);
  await page.locator('#exit-fullscreen').click();
  await expect(page.locator(':fullscreen')).toHaveCount(0);
  await expect.poll(() => controller(page)).toBe(0); await touch.up();
  await expect(page.locator('#video')).toBeFocused();
  await touch.down('Start'); await expect.poll(() => controller(page)).toBe(masks.Start);
  await touch.up(); await expect.poll(() => controller(page)).toBe(0);
  await expect(page.locator('#status')).toHaveText('Playing'); await layout(page);
});

test('portrait fullscreen save feedback leaves a held D-pad direction in place', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await bootWithDpad(page);
  await page.locator('#fullscreen').tap();
  const fullscreen = page.locator('#game-presentation:fullscreen');
  const down = fullscreen.getByRole('button', { name: 'SNES Down', exact: true });
  const original = await down.boundingBox();
  await fullscreen.locator('#save-state').tap();
  const status = fullscreen.locator('#save-status');
  await expect(status).toHaveText('State saved.');
  await expect(status).toBeInViewport({ ratio: 1 });
  const position = await down.boundingBox();
  const touch = await fingers(page);
  await touch.down('Down');
  await expect.poll(() => controller(page)).toBe(masks.Down);
  const x = position.x + position.width / 2, y = position.y + 10;
  await touch.move(1, x, y);
  await expect(status).toBeEmpty({ timeout: 5000 });
  await touch.move(1, x + 2, y);
  await waitForAnimationFrames(page);
  expect(await controller(page)).toBe(masks.Down);
  expect(position).toEqual(original);
  expect(await down.boundingBox()).toEqual(original);
  await touch.up();
  await expect.poll(() => controller(page)).toBe(0);
});

test('compact landscape fullscreen keeps the entire D-pad button active and supports diagonals', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 300 });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 44, right: 44, top: 8, bottom: 21 } });
  await bootWithDpad(page);
  await page.locator('#fullscreen').tap();
  await expect(page.locator(':fullscreen')).toHaveAttribute('id', 'game-presentation');
  const touch = await fingers(page);
  const left = await page.getByRole('button', { name: 'SNES Left', exact: true }).boundingBox();
  await touch.down('Left', 1, 0.9);
  await expect.poll(() => controller(page)).toBe(masks.Left);
  const dpad = await page.locator('.dpad').boundingBox();
  await touch.move(1, dpad.x + 10, dpad.y + 10);
  await expect.poll(() => controller(page)).toBe(masks.Left | masks.Up);
  // Left stays held as the pointer returns from the diagonal to its original top edge.
  await touch.move(1, left.x + left.width * 0.9, Math.ceil(left.y));
  await expect.poll(() => controller(page)).toBe(masks.Left);
  await touch.cancel();
  await expect.poll(() => controller(page)).toBe(0);
});

for (const touch of [false, true]) {
  test.describe(touch ? 'touch fullscreen exit' : 'desktop fullscreen exit', () => {
    test.use({ hasTouch: touch, isMobile: touch, viewport: touch ? { width: 320, height: 740 } : { width: 1280, height: 900 } });
    test('Enter reaches the guest as Start immediately after pointer-initiated fullscreen', async ({ page }) => {
      await boot(page);
      const enter = page.locator('#fullscreen'), presentation = page.locator(':fullscreen');
      const exit = presentation.getByRole('button', { name: 'Exit fullscreen', exact: true });
      // Touch-capable devices expose the Exit button and can also use a mouse.
      for (const exitMethod of touch ? ['tap', 'escape', 'click'] : ['escape']) {
        if (touch && exitMethod !== 'click') await enter.tap();
        else await enter.click();
        await expect(presentation).toHaveAttribute('id', 'game-presentation');
        if (exitMethod === 'escape') await page.keyboard.press('Escape');
        else if (exitMethod === 'tap') await exit.tap();
        else await exit.click();
        await expect(presentation).toHaveCount(0);
        await page.keyboard.down('Enter');
        try {
          await expect.poll(() => controller(page)).toBe(masks.Start);
          await expect(presentation).toHaveCount(0);
          await expect(page.locator('#video')).toBeFocused();
          await expect(page.locator('#status')).toHaveText('Playing');
        } finally {
          await page.keyboard.up('Enter');
        }
        await expect.poll(() => controller(page)).toBe(0);
      }

      const mute = page.getByRole('button', { name: 'Mute', exact: true });
      await mute.focus();
      const frame = await page.evaluate(() => testCore.peek(0x10));
      await page.keyboard.down('Enter');
      try {
        await expect(page.getByRole('button', { name: 'Unmute', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => page.evaluate(() => testCore.peek(0x10))).not.toBe(frame);
        expect(await controller(page)).toBe(0);
      } finally {
        await page.keyboard.up('Enter');
      }
    });
  });
}
