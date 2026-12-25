import { test, expect } from '@playwright/test';
import { expectWake, mockWakeLock } from './playback.js';
import { selectDemo } from './cartridge.js';
import { useDpad, waitForAnimationFrames } from './playback.js';

test.beforeEach(async ({ page, hasTouch }) => {
  if (hasTouch) await useDpad(page);
});

async function gameplayLayout(page, { touch, safeArea, fullscreen = true, padsHidden = false }) {
  // :fullscreen can change before fullscreenchange moves the controls.
  await expect(page.locator(fullscreen ? ':fullscreen #speed-controls' : '.mobile:not(:fullscreen) #speed-controls')).toHaveCount(1);
  const landscape = touch && await page.evaluate(() => innerWidth > innerHeight);
  await expect(page.locator('.game-presentation.landscape')).toHaveCount(landscape ? 1 : 0);
  const layout = await page.locator(fullscreen ? ':fullscreen' : '.mobile').evaluate((el, fullscreen) => {
    const rect = node => node.getBoundingClientRect().toJSON();
    const hit = node => {
      const { x, y, width, height } = rect(node);
      return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    };
    const video = el.querySelector('#video');
    return {
      viewport: { width: innerWidth, height: innerHeight },
      screen: rect(el.querySelector('.screen')), video: rect(video),
      dpad: el.querySelector('.dpad') && rect(el.querySelector('.dpad')),
      controls: [...el.querySelectorAll('button:not([data-button]), select, input')].filter(node => node.getClientRects().length)
        .map(node => ({ ...rect(node), hit: node.disabled || hit(node), name: node.id })),
      buttons: [...el.querySelectorAll('[data-button]')].filter(node => node.getClientRects().length)
        .map(node => ({ ...rect(node), hit: hit(node), name: node.ariaLabel })),
      scrollWidth: (fullscreen ? el : document.documentElement).scrollWidth,
      scrollHeight: el.scrollHeight, background: getComputedStyle(el).backgroundColor,
    };
  }, fullscreen);
  const { viewport, screen, video, controls, buttons } = layout;
  expect(layout.scrollWidth).toBe(viewport.width);
  expect(layout.scrollHeight).toBe(viewport.height);
  expect(layout.background).toBe('rgb(0, 0, 0)');
  expect(video.width).toBeCloseTo(Math.min(screen.width, screen.height * 256 / 224), 1);
  expect(video.x - screen.x).toBeCloseTo((screen.width - video.width) / 2, 1);
  expect(video.y - screen.y).toBeCloseTo((screen.height - video.height) / 2, 1);
  if (landscape) {
    const { left = 0, top = 0, bottom = 0, right = 0 } = safeArea ?? {};
    const width = viewport.width - left - right, height = viewport.height - top - bottom;
    const gutter = padsHidden ? 44 : height < 220 ? 140 : 92;
    expect(video.width).toBeCloseTo(Math.min(width - 2 * gutter, height * 256 / 224), 1);
    expect(video.x + video.width / 2).toBeCloseTo(left + width / 2, 1);
    expect(video.y + video.height / 2).toBeCloseTo(top + height / 2, 1);
  }
  if (touch) {
    const names = controls.map(control => control.name);
    expect(names).toEqual(expect.arrayContaining([
      'more-controls', 'hold-rewind', 'hold-speed', fullscreen ? 'exit-fullscreen' : 'fullscreen',
    ]));
    const targets = [...buttons, ...controls];
    for (const [index, a] of targets.entries()) {
      for (const b of targets.slice(index + 1)) {
        if (a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y) {
          throw new Error(a.name + ' overlaps ' + b.name);
        }
      }
    }
    // Measure the actual closest edges, including shoulders and both speed holds.
    const gameplay = buttons.filter(b => !/Start|Select/.test(b.name));
    gameplay.push(...controls.filter(c => ['hold-rewind', 'hold-speed'].includes(c.name)));
    if (layout.dpad) gameplay.push(layout.dpad); // Include the diagonal touch surface.
    const usable = viewport.height - (safeArea?.top ?? 0) - (safeArea?.bottom ?? 0);
    // Below six rows, split the remaining pixels above and below Start.
    // Five-row layouts can also have just 4px beside the shoulder.
    let minimum = 12;
    if (landscape && usable < 220) minimum = Math.min(12, (usable - 176) / 2);
    else if (landscape && usable < 276) minimum = Math.min(4, (usable - 220) / 2);
    for (const system of buttons.filter(b => /Start|Select/.test(b.name))) {
      const distances = gameplay.map(b => Math.hypot(
        Math.max(0, b.left - system.right, system.left - b.right),
        Math.max(0, b.top - system.bottom, system.top - b.bottom)));
      expect(Math.min(...distances), system.name).toBeGreaterThanOrEqual(minimum);
      if (landscape ? usable >= 390 : usable >= 800) {
        expect(Math.min(...distances)).toBeGreaterThanOrEqual(20);
        expect(system.top).toBeGreaterThanOrEqual(Math.max(...gameplay.map(b => b.bottom)));
      }
    }
  } else {
    expect(controls.map(control => control.name)).toEqual(['exit-fullscreen', 'more-controls', 'choose-state', 'save-state', 'load-state', 'hold-rewind', 'hold-speed', 'speed-multiplier']);
  }
  expect(video.width / video.height).toBeCloseTo(256 / 224, 3);
  expect(buttons).toHaveLength(touch && !padsHidden ? 12 : 0);
  const insets = safeArea ?? { top: 0, right: 0, bottom: 0, left: 0 };
  for (const r of [video, ...buttons, ...controls]) {
    expect(r.x).toBeGreaterThanOrEqual(insets.left);
    expect(r.right).toBeLessThanOrEqual(viewport.width - insets.right);
    expect(r.y).toBeGreaterThanOrEqual(insets.top);
    expect(r.bottom).toBeLessThanOrEqual(viewport.height - insets.bottom);
    if (r !== video) {
      expect(r.hit, r.name).toBe(true);
      expect(r.width).toBeGreaterThanOrEqual(touch ? 44 : 1);
      expect(r.height).toBeGreaterThanOrEqual(touch ? 44 : 1);
    }
  }
  if (viewport.width > viewport.height) {
    for (const button of buttons) {
      if (/ (?:L|Up|Down|Left|Right|Select)$/.test(button.name)) expect(button.right).toBeLessThanOrEqual(video.x);
      else expect(button.x).toBeGreaterThanOrEqual(video.right);
    }
  } else {
    for (const button of buttons) expect(button.y).toBeGreaterThanOrEqual(video.bottom);
  }
  const middle = (viewport.width + insets.left - insets.right) / 2;
  for (const control of controls) {
    if (!landscape) expect(control.y).toBeGreaterThanOrEqual(video.bottom);
    if (!touch) continue;
    const left = landscape ? video.x : middle, right = landscape ? video.right : middle;
    if (['hold-speed', 'hold-rewind', 'speed-multiplier', 'mute', 'volume', 'fullscreen', 'exit-fullscreen'].includes(control.name)) {
      expect(control.x, control.name).toBeGreaterThanOrEqual(right);
    } else if (['choose-state', 'save-state', 'load-state', 'save-data'].includes(control.name)) {
      expect(control.right, control.name).toBeLessThanOrEqual(left);
    } else expect(control.right <= left || control.x >= right).toBe(true);
  }
  for (const button of buttons) {
    if (button.name === 'SNES Select') expect(button.right).toBeLessThanOrEqual(middle);
    if (button.name === 'SNES Start') expect(button.x).toBeGreaterThanOrEqual(middle);
  }
  return layout;
}

function crtState(page) {
  return page.evaluate(() => {
    const lit = pixels => pixels.some((value, index) => index % 4 !== 3 && value > 0);
    const box = element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    };
    const source = document.getElementById('video');
    const canvas = document.querySelector('.crt-display');
    const gl = canvas?.getContext('webgl');
    const sourceSize = [source.width, source.height];
    const canvasSize = canvas ? [canvas.width, canvas.height] : null;
    const drawingBufferSize = gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null;
    const sourceBox = box(source);
    const canvasBox = canvas ? box(canvas) : null;
    const ratio = Math.min(devicePixelRatio, 2);
    const expectedSize = sourceBox.slice(2).map(size => Math.round(size * ratio));
    const output = new Uint8Array(drawingBufferSize ? drawingBufferSize[0] * drawingBufferSize[1] * 4 : 0);
    if (output.length) gl.readPixels(0, 0, ...drawingBufferSize, gl.RGBA, gl.UNSIGNED_BYTE, output);
    return {
      fullscreen: Boolean(document.fullscreenElement), playback: document.getElementById('status').textContent,
      mode: document.getElementById('display').value, fallback: document.getElementById('display-status').textContent,
      sourceLit: lit(source.getContext('2d').getImageData(0, 0, ...sourceSize).data), outputLit: lit(output),
      sourceSize, expectedSize, canvasSize, drawingBufferSize, sourceBox, canvasBox,
      visible: Boolean(canvasBox?.[2] && canvasBox[3] && canvas.checkVisibility({ visibilityProperty: true })),
      geometryMatches: sourceBox.every((value, index) => value === canvasBox?.[index]),
      sizeMatches: expectedSize.every((size, index) => size === canvasSize?.[index] && size === drawingBufferSize?.[index]),
      contextLost: gl?.isContextLost() ?? null, glError: gl?.getError() ?? null,
    };
  });
}

async function renderedPixels(page, mode, testInfo) {
  if (mode === 'pixel') {
    await expect(page.locator('.crt-display')).toBeHidden();
    await expect.poll(() => page.locator('#video').evaluate(canvas =>
      canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 !== 3 && v > 0)
    )).toBe(true);
  } else {
    let state;
    try {
      await expect.poll(async () => {
        state = await crtState(page);
        return state;
      }).toMatchObject({
        mode: 'crt', visible: true, geometryMatches: true, sizeMatches: true,
        contextLost: false, glError: 0, sourceLit: true, outputLit: true,
      });
    } catch (error) {
      if (!state) throw error;
      const body = JSON.stringify(state);
      await testInfo.attach('fullscreen-crt-readback', { body, contentType: 'application/json' });
      throw new Error(`CRT readback state ${body}`, { cause: error });
    }
  }
}

const insets = { left: 44, right: 44, top: 8, bottom: 21 };
for (const { viewport, touch, safeArea, rotate, capture } of [
  { viewport: { width: 1280, height: 900 }, touch: false, capture: 'desktop' },
  { viewport: { width: 320, height: 740 }, touch: true, capture: 'portrait' },
  { viewport: { width: 375, height: 667 }, touch: true, rotate: { width: 424, height: 320 } },
  { viewport: { width: 667, height: 320 }, touch: true, safeArea: insets, capture: 'landscape' },
]) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
    test('gameplay fullscreen fits Pixel and CRT, restores the player, and keeps touch targets in bounds', async ({ page }, testInfo) => {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      const session = await page.context().newCDPSession(page);
      if (safeArea) await session.send('Emulation.setSafeAreaInsetsOverride', { insets: safeArea });
      if (rotate) await mockWakeLock(page);
      await page.goto('/');
      await selectDemo(page);
      await expect(page.locator('#status')).toHaveText('Playing');
      await renderedPixels(page, 'crt', testInfo);
      await page.keyboard.press('KeyX', { delay: 100 });
      if (capture) await page.waitForTimeout(1800); // Let Shionari's title animation settle.
      const scale = capture ? '3' : '1';
      await page.locator('#scale').selectOption(scale);
      const video = page.locator('#video'), enter = page.locator('#fullscreen'), exit = page.locator('#exit-fullscreen');
      const label = enter.locator('.fullscreen-label');
      if (touch) await page.evaluate(() => scrollTo(0, 0));
      const normal = await video.boundingBox();
      for (const mode of ['crt', 'pixel']) {
        await page.locator('#display').selectOption(mode);
        if (touch) await page.evaluate(() => scrollTo(0, 0));
        await renderedPixels(page, mode, testInfo);
        if (capture) await page.screenshot({ path: testInfo.outputPath(`${capture}-${mode}-player.png`), scale: 'css' });
        if (touch) await enter.tap();
        else { await enter.focus(); await page.keyboard.press('Enter'); }
        const presentation = page.locator(':fullscreen');
        await expect(presentation).toHaveAttribute('id', 'game-presentation');
        await expect(presentation.locator('header, .toolbar, .game-entry')).toHaveCount(0);
        for (const chrome of await page.locator('header, .toolbar, .game-entry').all()) {
          await expect(chrome).toHaveJSProperty('inert', true);
        }
        await expect(video).toBeFocused();
        await expect(label).toHaveText('Exit fullscreen');
        await gameplayLayout(page, { touch, safeArea });
        await renderedPixels(page, mode, testInfo);
        if (capture) await page.screenshot({ path: testInfo.outputPath(`${capture}-${mode}-fullscreen.png`), scale: 'css' });
        if (rotate && mode === 'crt') {
          for (const { width, height } of [rotate, viewport]) {
            // A fullscreen Chromium window cannot be resized by Playwright.
            // Rotate the emulated device metrics while keeping the element fullscreen.
            const landscape = width > height;
            await session.send('Emulation.setDeviceMetricsOverride', {
              width, height, screenWidth: width, screenHeight: height, mobile: true, deviceScaleFactor: 2,
              screenOrientation: { type: landscape ? 'landscapePrimary' : 'portraitPrimary', angle: landscape ? 90 : 0 },
            });
            await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height]);
            await expect(presentation).toHaveAttribute('id', 'game-presentation');
            await gameplayLayout(page, { touch });
            await renderedPixels(page, mode, testInfo);
            await expectWake(page, 1, 1, 0);
          }
        }
        if (touch) {
          await page.keyboard.press('Tab'); await expect(exit).toBeFocused();
          await expect(exit).toHaveCSS('outline-style', 'solid');
          await exit.tap();
        } else await page.keyboard.press('Escape');
        await expect(presentation).toHaveCount(0);
        await expect(page.locator(touch ? '.mobile #speed-controls' : '.toolbar #speed-controls')).toHaveCount(1);
        await expect(touch ? video : enter).toBeFocused();
        await expect(label).toHaveText('Fullscreen');
        await expect(page.locator('#status')).toHaveText('Playing');
        if (rotate) await expectWake(page, 1, 1, 0);
        await expect(page.locator('#scale')).toHaveValue(scale);
        expect(await video.boundingBox()).toEqual(normal);
        await renderedPixels(page, mode, testInfo);
        await expect(page.locator('#display')).toHaveValue(mode);
      }
      expect(errors).toEqual([]);
    });
  });
}

test.describe('short portrait before cartridge insertion', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [width, height] of [[320, 400], [360, 420], [320, 370]]) {
    test(`More, Fullscreen and Insert cartridge have separate tap targets at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      const insert = page.locator('#change-cartridge');
      await expect(insert).toBeEnabled();
      const { screen } = await gameplayLayout(page, { touch: true, fullscreen: false });
      const box = await insert.boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(screen.left);
      expect(box.x + box.width).toBeLessThanOrEqual(screen.right);
      if (screen.height >= box.height) {
        expect(box.y).toBeGreaterThanOrEqual(screen.top);
        expect(box.y + box.height).toBeLessThanOrEqual(screen.bottom);
      } else {
        expect(box.y).toBeGreaterThanOrEqual(height);
      }
      await page.locator('#more-controls').tap();
      await expect(page.locator('#play-options')).toBeVisible();
      await page.locator('#play-options').getByRole('button', { name: 'Close' }).tap();
      await page.locator('#fullscreen').tap();
      await page.locator(':fullscreen #exit-fullscreen').tap();
      await expect(page.locator(':fullscreen')).toHaveCount(0);
      await insert.tap();
      await expect(page.locator('#cartridge-picker')).toBeVisible();
    });
  }
});

test.describe('320×568 portrait', () => {
  const viewport = { width: 320, height: 568 };
  test.use({ viewport, hasTouch: true, isMobile: true });
  test('touch state controls work in portrait and the compact exit restores the fullscreen button', async ({ page }) => {
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    const enter = page.getByRole('button', { name: 'Fullscreen', exact: true });
    await enter.tap();
    const presentation = page.locator(':fullscreen');
    await expect(presentation).toHaveAttribute('id', 'game-presentation');
    await presentation.locator('#save-state').tap();
    await expect(presentation.locator('#save-status')).toHaveText('State saved.');
    await presentation.locator('#choose-state').tap();
    await presentation.getByRole('button', { name: 'New state' }).tap();
    await expect(presentation.locator('#load-state')).toBeDisabled();
    await gameplayLayout(page, { touch: true });
    await presentation.getByRole('button', { name: 'Exit fullscreen', exact: true }).tap();
    await expect(presentation).toHaveCount(0);
    await expect(enter).toBeVisible();
    expect(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]))
      .toEqual([viewport.width, viewport.width]);
    await expect(enter.locator('.fullscreen-icon')).toBeVisible();
  });
});

for (const viewport of [{ width: 500, height: 250 }, { width: 424, height: 320 }, { width: 360, height: 300 }]) {
  test.describe(`${viewport.width}×${viewport.height} landscape safe area`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });
    test('keeps the video and twelve 44px targets inside the insets before, during and after fullscreen', async ({ page }) => {
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
      await page.goto('/');
      await selectDemo(page);
      await expect(page.locator('#status')).toHaveText('Playing');
      const geometry = { touch: true, safeArea: insets };
      const presentation = page.locator(':fullscreen');
      await gameplayLayout(page, { ...geometry, fullscreen: false });
      await page.locator('#fullscreen').tap();
      await expect(presentation).toHaveAttribute('id', 'game-presentation');
      await gameplayLayout(page, geometry);
      if (viewport.height === 250) {
        await presentation.locator('#save-state').tap();
        await presentation.locator('#more-controls').tap();
        await expect(presentation.locator('#save-status')).toHaveText('State saved.');
        await presentation.locator('#choose-state').tap();
        await presentation.getByRole('button', { name: /^Select state from/ }).tap();
        await page.keyboard.press('Escape');
        await expect(presentation.locator('#more-controls')).toBeFocused();
        await presentation.locator('#load-state').tap();
        await expect(presentation.locator('#save-status')).toContainText('State loaded.');
        await gameplayLayout(page, geometry);
      }
      await page.locator('#exit-fullscreen').tap();
      await expect(presentation).toHaveCount(0);
      await gameplayLayout(page, { ...geometry, fullscreen: false });
    });
  });
}

test.describe('landscape touch fullscreen', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  async function checkMoreFocusAndShortcuts(page) {
    const close = page.locator('#play-options').getByRole('button', { name: 'Close', exact: true });
    await expect(close).toBeFocused();
    // The dialog must still block gameplay if focus leaves its controls.
    await close.blur();
    await expect(page.locator('body')).toBeFocused();
    for (const [key, id] of [['f', 'hold-speed'], ['r', 'hold-rewind']]) {
      const hold = page.locator('#' + id);
      await expect(hold).toBeEnabled();
      await page.keyboard.down(key);
      await waitForAnimationFrames(page); // Rewind starts on the next frame.
      await expect(hold).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.up(key);
    }
  }

  test('both joysticks occupy the entire D-pad slot without moving any other target', async ({ page }) => {
    const session = await page.context().newCDPSession(page);
    await page.goto('/');
    await expect(page.locator('#status')).toHaveText('Ready');
    // Exercise layout without scrolling to the toolbar or opening a modal over the hit targets.
    const choose = style => page.locator('#directional-input').evaluate((select, style) => {
      select.value = style;
      select.dispatchEvent(new Event('change'));
    }, style);
    const geometry = () => page.locator('.mobile :is(#video, button, select, input):visible:not(.dpad *)')
      .evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    for (const [width, height, safeArea] of [
      [390, 844], [844, 390, insets], [375, 812], [812, 375], [360, 640], [640, 360], [480, 204],
    ]) {
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: safeArea ?? { left: 0, right: 0, top: 0, bottom: 0 } });
      await page.setViewportSize({ width, height });
      await waitForAnimationFrames(page);
      for (const fullscreen of [false, true]) {
        if (fullscreen) await page.locator('#fullscreen').tap();
        const { dpad } = await gameplayLayout(page, { touch: true, fullscreen, safeArea });
        const original = await geometry();
        for (const style of ['fixed', 'floating']) {
          await choose(style);
          const stick = page.locator('#joystick');
          await expect(stick).toHaveAttribute('aria-disabled', 'true');
          await expect(page.locator('.dpad')).toBeHidden();
          expect(await stick.evaluate(el => el.getBoundingClientRect().toJSON())).toEqual(dpad);
          expect(await geometry()).toEqual(original);
          expect(await stick.evaluate(el => {
            const box = el.getBoundingClientRect();
            return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
          })).toBe(true);
        }
        await choose('dpad');
      }
      await page.locator('#exit-fullscreen').tap();
      await expect(page.locator(':fullscreen')).toHaveCount(0);
    }
  });

  test('normal touch play fits the safe viewport across rotation and browser chrome changes', async ({ page }) => {
    const session = await page.context().newCDPSession(page);
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    for (const [width, height, safeArea] of [
      [390, 844], [844, 390], [844, 320], [844, 390, insets],
      [375, 812], [812, 375], [360, 640], [640, 360], [480, 204],
    ]) {
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: safeArea ?? { left: 0, right: 0, top: 0, bottom: 0 } });
      await page.setViewportSize({ width, height });
      await waitForAnimationFrames(page);
      const { controls, video } = await gameplayLayout(page, { touch: true, fullscreen: false, safeArea });
      if (height > 204) {
        expect(controls.map(c => c.name)).toEqual(expect.arrayContaining([
          'save-state', 'load-state', 'choose-state', 'speed-multiplier', 'mute', 'volume',
        ]));
        if (height > width) expect(video.width).toBeGreaterThan(width - 24);
      } else {
        await page.locator('#more-controls').tap();
        await expect(page.locator('#play-options #volume')).toBeVisible();
        await page.keyboard.press('Escape');
      }
      expect(await page.evaluate(() => scrollY)).toBe(0);
    }
    await page.locator('#change-cartridge').tap();
    await expect(page.locator('#cartridge-picker')).toBeInViewport();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  });

  for (const [width, height] of [[844, 390], [480, 204]]) {
    test(`resuming after a scrolled reload brings the player back at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await selectDemo(page);
      await expect(page.locator('#status')).toHaveText('Playing');
      const scrollBelowPlayer = async () => {
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await waitForAnimationFrames(page);
        expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
        await expect(page.locator('#change-cartridge')).toBeInViewport();
      };
      await scrollBelowPlayer();
      await page.reload();
      await expect(page.locator('#status')).toHaveText('Playing');
      await waitForAnimationFrames(page);
      await gameplayLayout(page, { touch: true, fullscreen: false });
      await scrollBelowPlayer();
    });
  }

  test('More fits the longest directional input choice in normal and fullscreen play', async ({ page }) => {
    await page.goto('/');
    await selectDemo(page);
    const select = page.locator('#play-options #directional-input');
    for (const fullscreen of [false, true]) {
      if (fullscreen) {
        await page.locator('#fullscreen').tap();
        await expect(page.locator(':fullscreen #more-controls')).toBeVisible();
      }
      await page.locator('#more-controls').tap();
      await select.selectOption('floating');
      for (const [width, height] of [[812, 375], [390, 844], [640, 360], [360, 640], [480, 204]]) {
        if (fullscreen) await resizeFullscreen(page, width, height);
        else await page.setViewportSize({ width, height });
        await waitForAnimationFrames(page);
        await select.scrollIntoViewIfNeeded();
        await expect(select).toBeInViewport({ ratio: 1 });
        const sizes = await select.evaluate(el => {
          // Measure the browser's intrinsic width, including its native dropdown arrow.
          const copy = el.cloneNode(true);
          copy.style.position = 'absolute';
          copy.style.width = 'max-content';
          el.after(copy);
          const required = copy.clientWidth;
          copy.remove();
          return { required, actual: el.clientWidth };
        });
        expect(sizes.actual, `${width}×${height} fullscreen=${fullscreen}`).toBeGreaterThanOrEqual(sizes.required);
        for (const label of await page.locator('#play-options #touch-settings label:has(input)').all()) {
          // Tap the text, away from the checkbox itself.
          const input = label.locator('input');
          const checked = await input.isChecked();
          await label.tap();
          await expect(input).toBeChecked({ checked: !checked });
        }
      }
      await page.keyboard.press('Escape');
      await expect(page.locator('#play-options')).toBeHidden();
    }
  });

  test('More keeps Display available and focused across roomy touch layouts', async ({ page }) => {
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    const more = page.locator('#more-controls'), display = page.locator('#play-options #display');
    const video = page.locator('#video'), picture = await video.boundingBox();
    await more.press('Enter');
    await expect(display).toBeVisible();
    await display.selectOption('pixel');
    await display.focus();
    expect(await video.boundingBox()).toEqual(picture);
    for (const [width, height] of [[390, 844], [375, 812], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await waitForAnimationFrames(page);
      await expect(display).toBeFocused();
      await expect(display).toBeInViewport({ ratio: 1 });
    }
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(page.locator('.toolbar #display')).toHaveValue('pixel');
    expect(await video.boundingBox()).toEqual(picture);
  });

  test('compact tools keep Start clear of holds and use spare space for volume', async ({ page }) => {
    const session = await page.context().newCDPSession(page);
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    for (const [width, height, moreBeside, safeArea] of [
      [667, 320], [360, 640], [280, 568], [740, 300, 'play'],
      [667, 300, 'save-state'], [812, 321, 'save-state', { left: 44, right: 44, top: 0, bottom: 21 }],
    ]) {
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: safeArea ?? { left: 0, right: 0, top: 0, bottom: 0 } });
      await page.setViewportSize({ width, height });
      await waitForAnimationFrames(page);
      for (const fullscreen of [false, true]) {
        if (fullscreen) await page.locator('#fullscreen').tap();
        const { controls, video } = await gameplayLayout(page, { touch: true, fullscreen, safeArea });
        if (width === 360) expect(video.width).toBe(344);
        if (moreBeside) {
          expect(controls.map(c => c.name)).toEqual(expect.arrayContaining([
            'choose-state', 'save-state', 'load-state', 'speed-multiplier', 'mute', 'volume',
          ]));
          await expect(page.locator('#left-tools #more-controls')).toBeVisible();
          expect(controls.find(c => c.name === 'volume').width).toBeGreaterThanOrEqual(58);
          const row = id => controls.find(c => c.name === id).y;
          expect(row('more-controls')).toBe(row(moreBeside));
          if (moreBeside === 'play') {
            expect(controls.map(c => c.name)).toEqual(expect.arrayContaining(['play', 'save-data']));
          } else {
            expect(row('more-controls')).toBe(row('load-state'));
          }
        }
      }
      await page.locator('#exit-fullscreen').tap();
      await expect(page.locator(':fullscreen')).toHaveCount(0);
    }
  });

  test('a failed local replacement shows the error after scrolling to Insert cartridge', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 320 });
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    const video = page.locator('#video'), picture = await video.boundingBox();
    const name = await page.locator('#current-game').textContent();
    await page.locator('#change-cartridge').tap();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#open-local').tap();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await (await chooser).setFiles({ name: 'bad.sfc', mimeType: 'application/octet-stream', buffer: Buffer.from([1, 2, 3]) });
    await expect(page.locator('#status')).toHaveText('Paused');
    await expect(page.locator('#error')).toContainText('Expected a 32 KiB');
    await expect(page.locator('#error')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.fullscreen-feedback')).toHaveCSS('opacity', '1');
    await expect(page.locator('#current-game')).toHaveText(name);
    expect(await video.boundingBox()).toEqual(picture);
  });

  test('the fitted picture stays fixed through state, sound and profile changes', async ({ page }) => {
    await page.goto('/');
    const enter = page.locator('#fullscreen');
    await enter.tap();
    await expect(page.locator(':fullscreen #placeholder')).toBeVisible();
    await expect(page.locator('#save-state')).toBeDisabled();
    await gameplayLayout(page, { touch: true });
    await page.locator('#exit-fullscreen').tap();
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    await page.locator('#play').tap();
    await enter.tap();
    await gameplayLayout(page, { touch: true });
    const video = page.locator('#video'), picture = await video.boundingBox();
    const mute = page.locator('#mute'), volume = page.locator('#volume');
    await volume.press('ArrowLeft');
    await mute.tap();
    await expect(mute).toHaveAccessibleName('Unmute');
    await expect(volume).toHaveValue('0');
    await mute.tap();
    await expect(volume).toHaveValue('99');
    await page.locator('#speed-multiplier').selectOption('0.25');
    await page.locator('#save-state').tap();
    await expect(page.locator('#save-status')).toHaveText('State saved.');
    await expect(page.locator('#state-target')).not.toHaveText('New state');
    expect(await video.boundingBox()).toEqual(picture);
    await page.locator('#choose-state').tap();
    await page.getByRole('button', { name: /^Select state from/ }).tap();
    await expect(page.locator('#choose-state')).toBeFocused();
    await page.locator('#load-state').tap();
    await expect(page.locator('#save-status')).toHaveText('State loaded.');
    expect(await video.boundingBox()).toEqual(picture);
    const more = page.locator('#more-controls');
    await more.tap();
    await page.locator('#play-options #display').selectOption('pixel');
    await page.keyboard.press('Escape');
    await page.locator('#left-tools #play').tap();
    await expect(page.locator('#status')).toHaveText('Playing');
    await page.locator('#left-tools #play').tap();
    const profiles = page.locator('#save-data');
    await expect(profiles).toContainText('Save 1');
    await profiles.tap();
    await page.locator('#duplicate-save-profile').tap();
    await expect(profiles).toContainText('Save 2');
    await expect(page.locator('#load-state')).toBeDisabled();
    await profiles.tap();
    await page.getByRole('button', { name: 'Save 1', exact: true }).tap();
    await expect(page.locator('#save-data-dialog')).toBeHidden();
    await expect(profiles).toBeFocused();
    await expect(page.locator('#load-state')).toBeEnabled();
    await expect(page.locator('#status')).toHaveText('Paused');
    expect(await video.boundingBox()).toEqual(picture);
    await page.locator('#exit-fullscreen').tap();
    await expect(page.locator('.toolbar #display')).toHaveValue('pixel');
    await expect(page.locator('#right-tools #volume')).toHaveValue('99');
    await expect(page.locator('#right-tools #speed-multiplier')).toHaveValue('0.25');
    await expect(page.locator('#left-tools #save-data')).toContainText('Save 1');
  });

  test('More retains a restore failure and allows a safe retry', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#status')).toHaveText('Ready');
    await page.evaluate(() => {
      const getItem = Storage.prototype.getItem;
      window.restoreStorage = () => { Storage.prototype.getItem = getItem; };
      Storage.prototype.getItem = () => { throw new DOMException('Storage unavailable', 'SecurityError'); };
    });
    await selectDemo(page);
    await expect(page.locator('#error')).toContainText('Save could not be restored');
    await page.locator('#fullscreen').tap();
    const more = page.locator('#more-controls');
    await expect(more).toHaveAccessibleName(/check messages/);
    const video = page.locator('#video'), picture = await video.boundingBox();
    await expect(page.locator('.fullscreen-feedback')).toHaveCSS('opacity', '0');
    await more.tap();
    await expect(page.locator('#play-options #error')).toContainText('Save could not be restored');
    await page.evaluate(() => restoreStorage());
    await page.locator('#retry-save').tap();
    await expect(page.locator('#status')).toHaveText('Playing');
    await expect(page.locator('#error')).toBeEmpty();
    await checkMoreFocusAndShortcuts(page);
    await page.getByRole('button', { name: 'Close', exact: true }).tap();
    await expect(more).toHaveAccessibleName('More controls');
    expect(await video.boundingBox()).toEqual(picture);
  });

  async function enterDemoFullscreen(page) {
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    await page.locator('#fullscreen').tap();
  }

  async function resizeFullscreen(page, width, height) {
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setDeviceMetricsOverride', {
      width, height, mobile: true, deviceScaleFactor: 1,
    });
  }

  for (const dismiss of ['Escape', 'Close']) {
    test(`state picker ${dismiss} focuses More when resizing hides the trigger`, async ({ page }) => {
      await enterDemoFullscreen(page);
      await page.locator('#left-tools #choose-state').tap();
      await resizeFullscreen(page, 500, 250);
      await expect(page.locator('#play-options:not([open]) #choose-state')).toHaveCount(1);
      if (dismiss === 'Escape') await page.keyboard.press('Escape');
      else await page.locator('#close-state-picker').tap();
      await expect(page.locator('#state-picker')).toBeHidden();
      await expect(page.locator(':fullscreen #more-controls')).toBeFocused();
    });

    test(`Save data ${dismiss} restores the profile button after rotation`, async ({ page }) => {
      await enterDemoFullscreen(page);
      await page.locator('#left-tools #save-data').tap();
      await resizeFullscreen(page, 390, 844);
      await expect(page.locator(':fullscreen #left-tools #save-data')).toHaveCount(1);
      if (dismiss === 'Escape') await page.keyboard.press('Escape');
      else await page.getByRole('button', { name: 'Close save data' }).tap();
      await expect(page.locator('#save-data-dialog')).toBeHidden();
      await expect(page.locator(':fullscreen #save-data')).toBeFocused();
    });
  }

  test('More regains focus when the open state picker moves its trigger to the gutter', async ({ page }) => {
    await page.setViewportSize({ width: 500, height: 250 });
    await enterDemoFullscreen(page);
    await page.locator('#more-controls').tap();
    await page.locator('#play-options #choose-state').tap();
    await resizeFullscreen(page, 844, 390);
    await expect(page.locator('#left-tools #choose-state')).toHaveCount(1);
    await page.locator('#new-state').tap();
    await checkMoreFocusAndShortcuts(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#more-controls')).toBeFocused();
  });

  test('narrow gutters stack quick controls with the touch pads hidden', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 400 });
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    await page.locator('#fullscreen').tap();
    await page.locator('#more-controls').tap();
    await page.locator('#toggle-pads').tap();
    await gameplayLayout(page, { touch: true, padsHidden: true });
    for (const id of ['save-state', 'load-state', 'mute', 'volume', 'speed-multiplier']) {
      await expect(page.locator('.fullscreen-controls #' + id)).toBeVisible();
    }
    // Four rows at the minimum gutter width fit the buttons but neither slider nor rate.
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 310, height: 200, mobile: true, deviceScaleFactor: 1,
    });
    await expect(page.locator('#play-options #speed-multiplier')).toHaveCount(1);
    await expect(page.locator('#play-options #volume')).toHaveCount(1);
    for (const id of ['save-state', 'load-state', 'mute', 'exit-fullscreen']) {
      await expect(page.locator('.fullscreen-controls #' + id)).toBeVisible();
    }
    await gameplayLayout(page, { touch: true, padsHidden: true });
  });

  test('safe area and rotation redistribute controls without resetting settings', async ({ page }) => {
    const session = await page.context().newCDPSession(page);
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    await page.locator('#fullscreen').tap();
    const more = page.locator('#more-controls');
    await expect(page.locator('.fullscreen-controls #toggle-pads')).toBeVisible();
    for (const [width, height, angle, left, right] of [
      [844, 390, 90, 44, 12], [812, 375, 270, 12, 44], [640, 360, 90, 0, 0],
      [720, 450, 90, 0, 0], [540, 425, 270, 0, 0], [568, 320, 90, 0, 0],
      [620, 250, 90, 0, 0], [576, 250, 90, 0, 0], [500, 250, 270, 44, 44], [480, 225, 90, 0, 0],
    ]) {
      const safeArea = { left, right, top: 0, bottom: height <= 250 ? 21 : 0 };
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: safeArea });
      await session.send('Emulation.setDeviceMetricsOverride', {
        width, height, screenWidth: width, screenHeight: height, mobile: true, deviceScaleFactor: 1,
        screenOrientation: { type: angle === 90 ? 'landscapePrimary' : 'landscapeSecondary', angle },
      });
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      await waitForAnimationFrames(page);
      await gameplayLayout(page, { touch: true, safeArea });
      if (width === 620 || width === 576) await expect(page.locator('.fullscreen-controls #save-state')).toBeVisible();
      if (width >= 640 || width === 540) {
        if (width === 540) await expect(page.locator('#play-options #toggle-pads')).toHaveCount(1);
        for (const id of ['choose-state', 'save-state', 'load-state', 'mute', 'volume', 'speed-multiplier']) {
          await expect(page.locator('.fullscreen-controls #' + id)).toBeVisible();
        }
      } else if (width === 568 || width === 620) {
        await expect(page.locator('#right-tools #mute')).toBeVisible();
        await expect(page.locator('#right-tools #volume')).toBeVisible();
      } else {
        await expect(page.locator('#volume')).toBeHidden();
        await more.tap();
        const menu = page.locator('#play-options');
        await expect(menu.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
        expect(await menu.evaluate(dialog => [...dialog.querySelectorAll('button, select, input')]
          .filter(node => node.getClientRects().length)
          .every(node => {
            // The entire enclosing label activates a checkbox.
            const target = node.type === 'checkbox' ? node.closest('label') : node;
            const box = target.getBoundingClientRect();
            return box.height >= 44 && box.width >= 44;
          }))).toBe(true);
        await page.locator('#volume').press('Home');
        if (width === 500) {
          await page.locator('#mute').tap();
          await expect(page.locator('#volume')).toHaveValue('100');
          await page.locator('#speed-multiplier').selectOption('3');
        }
        await page.keyboard.press('Escape');
        await expect(more).toBeFocused();
      }
    }
    await page.locator('#exit-fullscreen').tap();
    await expect(page.locator(':fullscreen')).toHaveCount(0);
    await expect(page.locator('#speed-multiplier')).toHaveValue('3');
  });
});

for (const unavailable of ['missing', 'rejected']) {
  test(`fullscreen ${unavailable} leaves the normal player usable`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(unavailable => {
      Element.prototype.requestFullscreen = unavailable === 'missing' ? undefined :
        () => Promise.reject(new DOMException('Fullscreen denied', 'NotAllowedError'));
    }, unavailable);
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    const video = page.locator('#video'), normal = await video.boundingBox();
    await page.locator('#fullscreen').click();
    const warning = page.locator('#fullscreen-status');
    await expect(warning).toHaveText('Fullscreen unavailable. Try another browser.');
    await expect(warning).toBeInViewport({ ratio: 1 });
    await expect(page.locator(':fullscreen')).toHaveCount(0);
    await expect(video).toBeVisible();
    expect(await video.boundingBox()).toEqual(normal);
    await page.locator('#play').click();
    const status = page.locator('#status');
    await expect(status).toHaveText('Paused');
    expect(await status.isVisible()).toBe(true);
    await expect(warning).toBeEmpty();
    if (unavailable === 'rejected') {
      await page.locator('#fullscreen').click();
      await expect(warning).toBeInViewport({ ratio: 1 });
      await expect(warning).toBeEmpty({ timeout: 6000 });
      await expect(status).toBeVisible();
      await expect(status).toHaveText('Paused');
    }
  });
}

for (const viewport of [{ width: 320, height: 740 }, { width: 424, height: 320 }]) {
  test.describe(`${viewport.width}×${viewport.height} fullscreen fallback`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });
    test('the warning and all twelve touch targets fit without scrolling', async ({ page }) => {
      await page.addInitScript(() => { Element.prototype.requestFullscreen = undefined; });
      await page.goto('/');
      await selectDemo(page);
      await expect(page.locator('#status')).toHaveText('Playing');
      const enter = page.locator('#fullscreen');
      await expect(enter).toBeInViewport({ ratio: 1 });
      await enter.tap();
      const warning = page.locator('#fullscreen-status');
      await expect(warning).toHaveText('Fullscreen unavailable. Try another browser.');
      await expect(warning).toBeInViewport({ ratio: 1 });
      await expect(page.locator(':fullscreen')).toHaveCount(0);
      const buttons = page.locator('[data-button]');
      await expect(buttons).toHaveCount(12);
      for (const button of await buttons.all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        await expect(button).toBeEnabled();
        expect(await button.evaluate(el => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }), await button.getAttribute('aria-label')).toBe(true);
      }
      expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
      await expect(page.locator('#play')).toHaveText('Pause');
    });
  });
}

test('Escape returns keyboard focus to the scrolled fullscreen button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto('/');
  const enter = page.locator('#fullscreen');
  await expect(enter).not.toBeInViewport();
  await enter.focus();
  await expect(enter).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await expect(page.locator(':fullscreen')).toHaveAttribute('id', 'game-presentation');
  await page.keyboard.press('Escape');
  await expect(page.locator(':fullscreen')).toHaveCount(0);
  await expect(enter).toBeFocused();
  await expect(enter).toBeInViewport({ ratio: 1 });
  await expect(enter).toHaveCSS('outline-style', 'solid');
});

test.describe('normal portrait keyboard focus', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  test('Tab reaches visible tools, the controller and the remaining page actions', async ({ page }) => {
    await page.goto('/');
    await selectDemo(page);
    await expect(page.locator('#status')).toHaveText('Playing');
    await expect(page.locator('#video')).toBeFocused();
    await expect(page.locator('#load-state')).toBeDisabled();
    for (const id of [
      'fullscreen', 'more-controls', 'mute', 'volume', 'hold-rewind', 'hold-speed',
      'speed-multiplier', 'play', 'save-data', 'choose-state', 'save-state',
    ]) {
      await page.keyboard.press('Tab');
      await expect(page.locator(`#${id}`)).toBeFocused();
    }
    const touchButtons = page.locator('.touch-controls button');
    await expect(touchButtons).toHaveCount(12);
    for (const button of await touchButtons.all()) {
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
    }
    for (const id of ['reset', 'scale', 'display', 'directional-input', 'slide-input', 'adjacent-buttons', 'change-cartridge']) {
      await page.keyboard.press('Tab');
      await expect(page.locator('#' + id)).toBeFocused();
    }
    await page.locator('#fullscreen').tap();
    await expect(page.locator(':fullscreen')).toHaveAttribute('id', 'game-presentation');
    await page.locator('#exit-fullscreen').tap();
    await expect(page.locator(':fullscreen')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible();
    await expect(page.locator('#video')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#fullscreen')).toBeFocused();
  });

  test('keyboard activation of Exit returns focus to the Fullscreen button', async ({ page }) => {
    await page.goto('/');
    const enter = page.getByRole('button', { name: 'Fullscreen', exact: true });
    const presentation = page.locator(':fullscreen');
    await enter.focus();
    await page.keyboard.press('Enter');
    await expect(presentation).toHaveAttribute('id', 'game-presentation');
    await expect(page.locator('#video')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(presentation.getByRole('button', { name: 'Exit fullscreen', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(presentation).toHaveCount(0);
    await expect(enter).toBeFocused();
  });
});

test.describe('normal short landscape keyboard focus', () => {
  test.use({ viewport: { width: 424, height: 320 }, hasTouch: true, isMobile: true });
  test('the canvas focus ring is rendered over Pixel and CRT', async ({ page }) => {
    await page.goto('/');
    await selectDemo(page);
    await renderedPixels(page, 'crt');
    await page.locator('#more-controls').tap();
    await page.locator('#play-options #play').tap();
    await page.keyboard.press('Escape');
    await expect(page.locator('#status')).toHaveText('Paused');
    const video = page.locator('#video');
    const link = page.getByRole('link', { name: 'GitHub' });
    const edgePixel = async () => {
      const screenshot = await video.screenshot({ scale: 'css' });
      return page.evaluate(async png => {
        const bytes = Uint8Array.from(atob(png), byte => byte.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
        context.drawImage(image, 0, 0);
        return [...context.getImageData(Math.floor(image.width / 2), 1, 1, 1).data];
      }, screenshot.toString('base64'));
    };
    const focusColor = [0x30, 0x6e, 0x59, 0xff];
    for (const mode of ['pixel', 'crt']) {
      await page.locator('#display').selectOption(mode);
      await renderedPixels(page, mode);
      await link.focus();
      expect(await edgePixel(), `${mode} unfocused edge`).not.toEqual(focusColor);
      await page.keyboard.press('Tab');
      await expect(video).toBeFocused();
      expect(await edgePixel(), `${mode} focused edge`).toEqual(focusColor);
    }
  });
});
