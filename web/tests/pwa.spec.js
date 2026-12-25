import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildServiceWorker } from '../../tools/build-web.mjs';
import { createWebTestServer } from '../../tools/serve-web-tests.mjs';
import { selectDemo } from './cartridge.js';

const dist = new URL('../dist/', import.meta.url);
const prefix = '/snes-rust/';
const diagnostic = readFileSync(new URL('../../tests/roms/smoke.bin', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseAssets = ['index.html', 'app.js', 'snes_wasm.wasm', 'shionari.sfc'];
const siblingCache = 'nes-rust-neo:app-shell:sibling-test';

test.use({ serviceWorkers: 'allow' });

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    const instantiate = WebAssembly.instantiate;
    window.playedFrames = 0;
    WebAssembly.instantiate = async (...args) => {
      const { instance } = await instantiate(...args);
      window.pwaCore = instance.exports;
      return { instance: { exports: { ...pwaCore, run_frame(mask) {
        playedFrames++;
        return pwaCore.run_frame(mask);
      } } } };
    };
  });
});

async function startServer(directory) {
  const server = createWebTestServer({ prefix, directory });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

async function openControlledRelease(page, url) {
  await page.goto(url);
  await expect(page.locator('#status')).toHaveText('Ready');
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toBe(url);
  const response = await page.reload();
  expect(response.fromServiceWorker()).toBe(true);
  await expect(page.locator('#status')).toHaveText('Ready');
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(url + 'service-worker.js');
}

async function playDiagnostic(page, remembered = false) {
  if (remembered) {
    await expect(page.locator('#current-game')).toHaveText('diagnostic.sfc');
    await expect(page.locator('#load-state')).toBeEnabled();
  } else {
    await page.locator('#rom').setInputFiles({
      name: 'diagnostic.sfc', mimeType: 'application/octet-stream', buffer: diagnostic,
    });
  }
  await expect(page.locator('#status')).toHaveText('Playing');
  await page.keyboard.down('ArrowRight');
  try {
    await expect.poll(() => page.evaluate(() => pwaCore.peek(0x11))).toBe(1);
  } finally {
    await page.keyboard.up('ArrowRight');
  }
}

function sramMarker(page, value) {
  return page.evaluate(value => {
    const sram = new Uint8Array(pwaCore.memory.buffer, pwaCore.sram_buffer(), pwaCore.sram_len());
    if (value !== undefined) sram[3] = value;
    return sram[3];
  }, value);
}

test.describe('touch PWA', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('an offline relaunch restores touch preferences even without a cartridge or checkpoint', async ({ page, context }) => {
    const site = await startServer();
    try {
      const url = site.origin + prefix;
      await openControlledRelease(page, url);
      await page.locator('#more-controls').tap();
      await page.getByRole('switch', { name: 'Keep screen awake while playing' }).tap();
      await page.getByLabel('Directional input').selectOption('floating');
      await page.getByLabel('Slide input').uncheck();
      await page.getByLabel('Adjacent button combinations').uncheck();
      await page.close();
      await context.setOffline(true);
      const reopened = await context.newPage();
      expect((await reopened.goto(url)).fromServiceWorker()).toBe(true);
      await expect(reopened.locator('#status')).toHaveText('Ready');
      await expect(reopened.getByLabel('Directional input')).toHaveValue('floating');
      await expect(reopened.getByLabel('Slide input')).not.toBeChecked();
      await expect(reopened.getByLabel('Adjacent button combinations')).not.toBeChecked();
      await expect(reopened.locator('[data-pair]:visible')).toHaveCount(0);
      await expect(reopened.getByRole('group', { name: 'Floating joystick' })).toBeVisible();
      await expect(reopened.locator('#joystick')).toHaveCSS('user-select', 'none');
      await expect(reopened.locator('#current-game')).not.toHaveCSS('user-select', 'none');
      await reopened.locator('#more-controls').tap();
      await expect(reopened.getByRole('switch', { name: 'Keep screen awake while playing' })).toHaveAttribute('aria-checked', 'false');
      await reopened.getByLabel('Slide input').check();
      await reopened.keyboard.press('Escape');
      await playDiagnostic(reopened);
      const face = await reopened.locator('.face-buttons').boundingBox();
      const cdp = await context.newCDPSession(reopened);
      const y = face.y + face.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: face.x - 8, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: face.x + 22, y }] });
      await expect.poll(() => reopened.evaluate(() => pwaCore.peek(0x11))).toBe(0x40); // Y
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => reopened.evaluate(() => pwaCore.peek(0x11))).toBe(0);
    } finally {
      await site.close();
    }
  });
});

test('Chromium sees an installable release; demos, local cartridges, SRAM and states work offline', async ({ page, context }) => {
  const site = await startServer();
  const url = site.origin + prefix;
  try {
    await openControlledRelease(page, url);
    const cdp = await context.newCDPSession(page);
    const { manifest, data, errors } = await cdp.send('Page.getAppManifest');
    expect(errors).toEqual([]);
    expect(manifest).toMatchObject({
      id: url, scope: url, startUrl: url,
      icons: [
        { url: url + 'icon-192.png', sizes: '192x192' },
        { url: url + 'icon-512.png', sizes: '512x512' },
      ],
    });
    const manifestSource = JSON.parse(data);
    expect(manifestSource.display).toBe('standalone');
    expect(manifestSource.orientation).toBeUndefined();
    expect(manifestSource.icons.map(icon => icon.purpose)).toEqual(['any maskable', 'any maskable']);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);
    const iconSizes = await page.evaluate(async () => {
      const paths = ['icon-192.png', 'icon-512.png', document.querySelector('link[rel=apple-touch-icon]').href];
      return Promise.all(paths.map(async path => {
        const image = await createImageBitmap(await (await fetch(path)).blob());
        return [image.width, image.height];
      }));
    });
    expect(iconSizes).toEqual([[192, 192], [512, 512], [180, 180]]);
    const cacheKeys = await page.evaluate(() => caches.keys());
    expect(cacheKeys).toHaveLength(1);
    const cachedAssets = () => page.evaluate(async key => {
      return (await (await caches.open(key)).keys()).map(request => request.url).sort();
    }, cacheKeys[0]);
    const expectedAssets = readdirSync(dist).filter(name => name !== 'service-worker.js').sort().map(name => url + name);
    expect(await cachedAssets()).toEqual(expectedAssets);

    await context.setOffline(true);
    await page.goto(url + '?offline');
    await expect(page.locator('#status')).toHaveText('Ready');
    for (const id of ['demo', 'demo-yonaki']) {
      await selectDemo(page, id);
      await expect(page.locator('#status')).toHaveText('Playing');
      const frameLimit = 360;
      // Advance the cartridge loaded by the player without waiting on animation callbacks.
      const rendered = await page.evaluate(limit => {
        for (let frame = 1; frame <= limit; frame++) {
          if (!pwaCore.run_frame(0)) throw new Error(`Guest execution failed on frame ${frame}`);
          const pixels = new Uint8Array(pwaCore.memory.buffer, pwaCore.framebuffer(), pwaCore.framebuffer_len());
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i] || pixels[i + 1] || pixels[i + 2]) return true;
          }
        }
        return false;
      }, frameLimit);
      expect(rendered, `${id} should render within ${frameLimit} guest frames`).toBe(true);
    }
    await page.locator('#play').click();
    await expect(page.locator('#status')).toHaveText('Paused');
    await page.reload();
    await expect(page.locator('#current-game')).toContainText('Yonaki');
    await expect(page.locator('#status')).toHaveText('Paused');
    await playDiagnostic(page);
    await sramMarker(page, 0x79);
    await page.locator('#play').click();
    await page.locator('#save-state').click();
    await expect(page.locator('#save-status')).toHaveText('State saved.');
    await page.reload();
    await expect(page.locator('#status')).toHaveText('Paused');
    await expect(page.locator('#current-game')).toHaveText('diagnostic.sfc');
    await expect(page.locator('#load-state')).toBeEnabled();
    expect(await sramMarker(page)).toBe(0x79);
    await page.locator('#choose-state').click();
    await page.getByRole('button', { name: /^Select state from/ }).click();
    await page.locator('#load-state').click();
    await expect(page.locator('#save-status')).toHaveText('State loaded.');
    expect(await sramMarker(page)).toBe(0x79);
    expect(await cachedAssets()).toEqual(expectedAssets);
    expect(await page.evaluate(() => caches.keys())).toEqual(cacheKeys);
  } finally {
    await site.close();
  }
});

function diskHashes(directory) {
  return Object.fromEntries(releaseAssets.map(name => [name, digest(readFileSync(join(directory, name)))]));
}

async function servedHashes(page) {
  return page.evaluate(async names => Object.fromEntries(await Promise.all(names.map(async name => {
    const response = await fetch(name);
    if (!response.ok) throw new Error(`Could not fetch ${name}`);
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
    return [name, Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')];
  }))), releaseAssets);
}

function updateUntilSettled(page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return new Promise((resolve, reject) => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker.addEventListener('statechange', () => {
          if (['installed', 'redundant'].includes(worker.state)) resolve(worker.state);
        });
      }, { once: true });
      registration.update().catch(reject);
    });
  });
}

test('a two-build update rejects mixed bytes, waits for the open game and preserves user data', async ({ page, context }, testInfo) => {
  const directory = testInfo.outputPath('release');
  cpSync(dist, directory, { recursive: true });
  const site = await startServer(pathToFileURL(directory + '/'));
  const url = site.origin + prefix;
  try {
    await openControlledRelease(page, url);
    const original = diskHashes(directory);
    expect(await servedHashes(page)).toEqual(original);
    const [oldCache] = await page.evaluate(() => caches.keys());
    await page.evaluate(async key => {
      await (await caches.open(key)).put('/nes-rust-neo/index.html', new Response('sibling release'));
    }, siblingCache);
    await page.locator('#display').selectOption('pixel');
    await playDiagnostic(page);
    await sramMarker(page, 0x48);
    await page.locator('#save-state').click();
    await expect(page.locator('#save-status')).toHaveText('State saved.');

    const html = join(directory, 'index.html');
    const app = join(directory, 'app.js');
    const wasm = join(directory, 'snes_wasm.wasm');
    const rom = join(directory, 'shionari.sfc');
    const originalSize = readFileSync(rom).length;
    // Use a distinct MIT fixture for the replacement demo in the test-only release.
    const updatedRom = Buffer.from(diagnostic);
    updatedRom.write('PWA UPDATE', 0x7fc0, 'ascii');
    updatedRom.fill(0, 0x7fdc, 0x7fe0);
    const checksum = updatedRom.reduce((sum, byte) => sum + byte, 510) & 0xffff;
    updatedRom.writeUInt16LE(checksum ^ 0xffff, 0x7fdc);
    updatedRom.writeUInt16LE(checksum, 0x7fde);
    writeFileSync(rom, updatedRom);
    writeFileSync(html, readFileSync(html, 'utf8').replace('Experimental SNES emulator', 'Update test release'));
    writeFileSync(app, readFileSync(app, 'utf8').replace(
      `size: ${originalSize}, hash: '${original['shionari.sfc']}'`,
      `size: ${updatedRom.length}, hash: '${digest(updatedRom)}'`,
    ));
    // Append a valid Wasm custom section named B. The emulator still runs.
    writeFileSync(wasm, Buffer.concat([readFileSync(wasm), Buffer.from([0, 2, 1, 66])]));
    buildServiceWorker(directory);
    const updated = diskHashes(directory);
    for (const name of releaseAssets) expect(updated[name], name).not.toBe(original[name]);

    // Simulate an inconsistent deploy with an HTTP 200, same size and wrong bytes.
    writeFileSync(rom, diagnostic);
    expect(await updateUntilSettled(page)).toBe('redundant');
    expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting)).toBeNull();
    await context.setOffline(true);
    expect(await servedHashes(page)).toEqual(original);
    await expect(page.locator('#status')).toHaveText('Playing');
    await context.setOffline(false);

    writeFileSync(rom, updatedRom);
    expect(await updateUntilSettled(page)).toBe('installed');
    expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state)).toBe('installed');
    expect(await servedHashes(page)).toEqual(original);
    await expect(page).toHaveTitle('snes-rust · Experimental SNES emulator');
    await expect(page.locator('#status')).toHaveText('Playing');
    const frames = await page.evaluate(() => playedFrames);
    await expect.poll(() => page.evaluate(() => playedFrames)).toBeGreaterThan(frames);

    // Wait outside the app scope so this tab cannot keep the old worker alive.
    const outside = await context.newPage();
    await outside.goto(site.origin + '/outside');
    await page.close();
    await expect.poll(() => outside.evaluate(async old => {
      const registration = await navigator.serviceWorker.getRegistration('/snes-rust/');
      return registration.active?.state === 'activated' && !(await caches.has(old));
    }, oldCache)).toBe(true);
    expect(await outside.evaluate(async key => {
      return (await (await caches.open(key)).match('/nes-rust-neo/index.html')).text();
    }, siblingCache)).toBe('sibling release');

    await context.setOffline(true);
    const reopened = await context.newPage();
    const navigation = await reopened.goto(url + 'index.html?offline');
    expect(navigation.fromServiceWorker()).toBe(true);
    await expect(reopened.locator('#status')).toHaveText('Playing');
    await expect(reopened).toHaveTitle('snes-rust · Update test release');
    expect(await servedHashes(reopened)).toEqual(updated);
    await expect(reopened.locator('#display')).toHaveValue('pixel');
    await playDiagnostic(reopened, true);
    expect(await sramMarker(reopened)).toBe(0x48);
    await reopened.locator('#choose-state').click();
    await expect(reopened.getByRole('button', { name: /^Select state from/ })).toBeVisible();
    await reopened.keyboard.press('Escape');
    await selectDemo(reopened);
    await expect(reopened.locator('#status')).toHaveText('Playing');
    await expect(reopened.locator('#current-game')).toHaveText('潮鳴りの密室 / Shionari no Misshitsu');
  } finally {
    await site.close();
  }
});
