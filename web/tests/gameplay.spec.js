import { test, expect } from '@playwright/test';

// Chromium touch emulation doesn't consistently open native long-press UI.
// Check both CSS and whether the browser would be allowed to act on each event.
async function checkGestures(page, selectors, blocked) {
  for (const selector of selectors) {
    const result = await page.locator(selector).evaluate(element => {
      const prevented = type => !element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
      return {
        selectionDisabled: getComputedStyle(element).userSelect === 'none',
        selectstart: prevented('selectstart'), dragstart: prevented('dragstart'), contextmenu: prevented('contextmenu'),
      };
    });
    expect(result, selector).toEqual({
      selectionDisabled: blocked, selectstart: blocked, dragstart: blocked, contextmenu: blocked,
    });
  }
}

test('desktop play controls suppress native gestures but help, cartridges and settings stay selectable', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#change-cartridge')).toBeEnabled();
  await checkGestures(page, ['#video', '#placeholder', '.toolbar', '#play', '#hold-speed svg', '#fullscreen'], true);
  await checkGestures(page, ['#current-game', '#status', '#volume', '#speed-multiplier', '#display'], false);
  await page.locator('#help summary').click();
  const heading = page.getByRole('heading', { name: 'Keyboard' });
  await heading.dblclick({ position: { x: 10, y: 8 } });
  expect(await page.evaluate(() => getSelection().toString())).toBe('Keyboard');
  await page.keyboard.press('Escape');
  await page.locator('#change-cartridge').click();
  await checkGestures(page, ['#cartridge-title', '#demo span'], false);
  await page.keyboard.press('Escape');
  await page.locator('#fullscreen').click();
  await expect(page.locator(':fullscreen #speed-controls')).toBeVisible();
  await checkGestures(page, ['#video', '#exit-fullscreen', '#hold-rewind'], true);
  await checkGestures(page, ['#speed-multiplier', '.fullscreen-feedback #error'], false);
});

test.describe('touch gameplay', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('rotation and fullscreen protect pad and tool gaps while More keeps errors selectable', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#change-cartridge')).toBeEnabled();
    await checkGestures(page, ['.game-presentation', '#video', '#left-tools', '#right-tools', '.dpad',
      '.face-buttons', '.left-controls .system', '#hold-speed', '#hold-rewind'], true);
    await expect(page.locator('.game-presentation')).toHaveCSS('touch-action', 'auto');
    await page.locator('#directional-input').selectOption('floating');
    await page.locator('#rom').setInputFiles({ name: 'bad.sfc', mimeType: 'application/octet-stream', buffer: Buffer.from([1]) });
    await expect(page.locator('#error')).toContainText('Expected a 32 KiB');
    await page.setViewportSize({ width: 640, height: 360 });
    await page.locator('#fullscreen').tap();
    await expect(page.locator(':fullscreen #joystick')).toBeVisible();
    await checkGestures(page, ['.game-presentation', '.screen', '#joystick', '.right-controls', '#more-controls'], true);
    await page.locator('#more-controls').tap();
    await expect(page.locator('#play-options #error')).toBeVisible();
    await checkGestures(page, ['#options-title', '#play-options #error', '#directional-input', '#state-picker-title'], false);
    await page.locator('#error').dblclick({ position: { x: 8, y: 8 } });
    expect(await page.evaluate(() => getSelection().toString().trim())).not.toBe('');
  });
});
