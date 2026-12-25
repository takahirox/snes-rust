import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { delayLocalFileRead } from './cartridge.js';
import { expectWake, mockWakeLock, setTabHidden, waitForAnimationFrames } from './playback.js';

const rom = { name: 'smoke.sfc', mimeType: 'application/octet-stream',
  buffer: readFileSync(new URL('../../tests/roms/smoke.bin', import.meta.url)) };
const setting = page => page.getByRole('switch', { name: 'Keep screen awake while playing' });
const transition = (page, type) => page.evaluate(type =>
  window.dispatchEvent(new PageTransitionEvent(type, { persisted: true })), type);

async function boot(page, mode) {
  await mockWakeLock(page, mode);
  await page.goto('/');
  await expect(page.locator('#status')).toHaveText('Ready');
  await expectWake(page, 0, 0, 0);
  await page.locator('#rom').setInputFiles(rom);
  await expect(page.locator('#status')).toHaveText('Playing');
}

test('More changes the default-on preference during muted play and remembers explicit Off', async ({ page }) => {
  await boot(page);
  await page.locator('#mute').click();
  await page.locator('#more-controls').click();
  await expect(setting(page)).toBeChecked();
  await expect(page.locator('#wake-status')).toHaveText('Wake lock active');
  await waitForAnimationFrames(page);
  await expectWake(page, 1, 1, 0);
  await setting(page).press('Space');
  await expect(setting(page)).not.toBeChecked();
  await expect(page.locator('#status')).toHaveText('Playing');
  await expectWake(page, 1, 0, 1);
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Playing');
  await page.locator('#more-controls').click();
  await expect(setting(page)).not.toBeChecked();
  await expectWake(page, 0, 0, 0);
  await setting(page).click();
  await expectWake(page, 1, 1, 0);
  await page.evaluate(() => localStorage.setItem('snes-rust:keep-awake', 'invalid'));
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Playing');
  await expectWake(page, 1, 1, 0);
});

test('visibility and BFCache follow actual playback through a pending cartridge read and pause', async ({ page }) => {
  await boot(page);
  const finish = await delayLocalFileRead(page);
  await page.locator('#rom').setInputFiles(rom);
  await page.waitForFunction(() => window.releaseLocalFileRead);
  await expectWake(page, 1, 1, 0);
  await setTabHidden(page, true);
  await setTabHidden(page, false);
  await waitForAnimationFrames(page);
  await expectWake(page, 1, 0, 1);
  await finish();
  await expect(page.locator('#play')).toBeEnabled();
  await expectWake(page, 2, 1, 1);
  await transition(page, 'pagehide');
  await setTabHidden(page, true);
  await setTabHidden(page, false);
  await expectWake(page, 2, 0, 2);
  await transition(page, 'pageshow');
  await expectWake(page, 3, 1, 2);
  await page.locator('#play').click();
  await setTabHidden(page, true);
  await transition(page, 'pagehide');
  await transition(page, 'pageshow');
  await setTabHidden(page, false);
  await expectWake(page, 3, 0, 3);
});

test('stale grants are released and rapid playback or setting changes serialize behind release', async ({ page }) => {
  await boot(page, 'delay');
  const play = page.locator('#play');
  await play.click();
  await play.click();
  await expectWake(page, 1, 0, 0);
  await page.evaluate(() => { wake.mode = 'delayRelease'; wake.grant(); });
  await expectWake(page, 1, 1, 1);
  await page.locator('#more-controls').click();
  await setting(page).click();
  await setting(page).click();
  await expectWake(page, 1, 1, 1);
  await page.evaluate(() => { wake.mode = 'delay'; wake.finish(); });
  await expectWake(page, 2, 0, 1);
  await setting(page).click();
  await page.evaluate(() => wake.grant());
  await expectWake(page, 2, 0, 2);
  await setting(page).click();
  await setTabHidden(page, true);
  await page.evaluate(() => { wake.mode = 'grant'; wake.grant(); });
  await expectWake(page, 3, 0, 3);
  await setTabHidden(page, false);
  await expectWake(page, 4, 1, 3);
});

test('denial and revocation wait for a new interaction, failed release retains the live handle', async ({ page }) => {
  await boot(page, 'deny');
  const status = page.locator('#wake-status');
  await expect(status).toContainText('unavailable');
  await waitForAnimationFrames(page);
  await expectWake(page, 1, 0, 0);
  await page.evaluate(() => { wake.mode = 'grant'; });
  await page.keyboard.press('x');
  await expect(status).toHaveText('Wake lock active');
  await page.evaluate(() => wake.revoke());
  await waitForAnimationFrames(page);
  await expect(status).toContainText('unavailable');
  await expectWake(page, 2, 0, 0);
  await page.locator('#video').click();
  await expectWake(page, 3, 1, 0);
  await page.evaluate(() => { wake.mode = 'failRelease'; });
  await page.locator('#play').click();
  await expect(status).toContainText('Could not release');
  await page.locator('#play').click();
  await expectWake(page, 3, 1, 1);
  await page.evaluate(() => { wake.mode = 'grant'; });
  await transition(page, 'pagehide');
  await expectWake(page, 3, 0, 2);
});

for (const mode of ['unsupported', 'insecure']) {
  test(`${mode} wake lock leaves playback and settings usable`, async ({ page }) => {
    await boot(page, mode);
    await page.locator('#more-controls').click();
    await expect(page.locator('#wake-status')).toContainText('unavailable');
    await setting(page).click();
    await expect(setting(page)).not.toBeChecked();
    await expect(page.locator('#status')).toHaveText('Playing');
    await expectWake(page, 0, 0, 0);
  });
}
