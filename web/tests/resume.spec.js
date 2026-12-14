import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { savedSramByte, sramKey } from './cartridge.js';

const buffer = readFileSync(new URL('../../tests/roms/smoke.bin', import.meta.url));
const session = page => page.evaluate(() => JSON.parse(localStorage.getItem('snes-rust:session')));
const status = page => page.locator('#status');
const snapshot = page => page.evaluate(() => {
  if (!machine.save_snapshot()) throw new Error('Snapshot failed');
  return [...new Uint8Array(machine.memory.buffer, machine.snapshot_buffer(), machine.snapshot_len())];
});
const checkpoint = page => page.evaluate(async () => [...(await (await import('/saves.js')).readCheckpoint()).snapshot]);
const manual = page => page.evaluate(async () => {
  const { historyPage, readState } = await import('/saves.js');
  const { entries } = await historyPage(JSON.parse(localStorage.getItem('snes-rust:session')));
  return Promise.all(entries.map(async ({ key }) => ({ key, bytes: [...await readState(key)] })));
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const instantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = async (...args) => {
      const result = await instantiate(...args);
      window.machine = result.instance.exports;
      return result;
    };
    let frame, time;
    window.requestAnimationFrame = callback => { frame = callback; };
    window.playFields = count => {
      time ??= performance.now();
      for (let i = 0; i < count; i++) frame(time += 16.64);
    };
  });
  await page.goto('/');
  await expect(status(page)).toHaveText('Ready');
  await page.locator('#rom').setInputFiles({ name: 'session.sfc', mimeType: 'application/octet-stream', buffer });
  await expect(status(page)).toHaveText('Playing');
});

test('resume restores recent play, native profile and manual target independently, including New state', async ({ page }) => {
  await page.locator('#save-data').click();
  await page.locator('#new-save-profile').click();
  await expect(page.locator('#save-data')).toContainText('Save 2');
  await page.evaluate(() => {
    new Uint8Array(machine.memory.buffer, machine.sram_buffer(), machine.sram_len())[3] = 79;
    playFields(10);
  });
  await page.locator('#save-state').click();
  await expect(page.locator('#save-status')).toHaveText('State saved.');
  const slots = await manual(page);
  const { hash, profile, target } = await session(page);
  expect(slots).toHaveLength(1);
  expect(target).toEqual(slots[0].key);
  await page.evaluate(() => playFields(24));
  await page.locator('#play').click();
  const recent = await snapshot(page);
  expect(recent).not.toEqual(slots[0].bytes);
  await expect.poll(() => checkpoint(page)).toEqual(recent);
  await expect.poll(() => savedSramByte(page, sramKey(hash, profile))).toBe(79);
  await page.reload();
  await expect(status(page)).toHaveText('Paused');
  await expect(page.locator('#save-data')).toContainText('Save 2');
  await expect(page.locator('#load-state')).toBeEnabled();
  await expect(page.locator('#hold-rewind')).toBeDisabled();
  expect(await snapshot(page)).toEqual(recent);
  expect(await manual(page)).toEqual(slots);
  await page.locator('#choose-state').click();
  await page.locator('#new-state').click();
  await page.reload();
  await expect(status(page)).toHaveText('Paused');
  await expect(page.locator('#state-target')).toHaveText('New state');
  await page.locator('#choose-state').click();
  await page.getByRole('button', { name: /^Select state from/ }).click();
  expect(await snapshot(page)).toEqual(recent);
  await page.locator('#load-state').click();
  await expect(page.locator('#save-status')).toContainText('State loaded.');
  await expect.poll(() => checkpoint(page)).toEqual(slots[0].bytes);
  await page.evaluate(async key => (await import('/saves.js')).removeState(key), target);
  await page.reload();
  await expect(status(page)).toHaveText('Paused');
  await expect(page.locator('#state-target')).toHaveText('New state');
  await expect(page.locator('#load-state')).toBeDisabled();
  expect(await snapshot(page)).toEqual(slots[0].bytes);
  expect(await manual(page)).toEqual([]);
});

test('periodic checkpoint survives an aborted replacement and cannot roll back newer SRAM', async ({ page }) => {
  const initial = await snapshot(page);
  await expect.poll(() => checkpoint(page)).toEqual(initial);
  await page.evaluate(() => playFields(310));
  await expect.poll(() => checkpoint(page)).not.toEqual(initial);
  const periodic = await checkpoint(page);
  const { hash, profile } = await session(page);
  const key = sramKey(hash, profile);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (args[1] === 'resume') this.transaction.abort();
      else return put.apply(this, args);
    };
    playFields(18);
  });
  await page.locator('#play').click();
  await expect(page.locator('#save-status')).toContainText('Automatic resume could not be saved');
  expect(await checkpoint(page)).toEqual(periodic);
  await page.reload();
  await expect(status(page)).toHaveText('Paused');
  expect(await snapshot(page)).toEqual(periodic);
  await page.evaluate(key => {
    const record = JSON.parse(localStorage.getItem(key));
    record.data = btoa('Z'.repeat(2048));
    localStorage.setItem(key, JSON.stringify(record));
  }, key);
  await page.reload();
  await expect(status(page)).toHaveText('Paused');
  await expect(page.locator('#save-status')).toContainText('current save data');
  expect(await savedSramByte(page, key)).toBe(90);
  expect(await page.evaluate(() => new Uint8Array(machine.memory.buffer, machine.sram_buffer(), machine.sram_len())[3])).toBe(90);
  expect(await page.evaluate(hash => JSON.parse(localStorage.getItem('snes-rust:save-profiles:' + hash)).profiles.length, hash)).toBe(1);
});
