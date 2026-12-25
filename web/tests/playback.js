import { expect } from '@playwright/test';

// Exercise all twelve individual touch targets with a saved D-pad choice.
export function useDpad(page) {
  return page.addInitScript(() => {
    const key = 'snes-rust:directional-input';
    if (localStorage.getItem(key) === null) localStorage.setItem(key, 'dpad');
  });
}

export function setTabHidden(page, hidden) {
  return page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

export function waitForAnimationFrames(page) {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

// Hardware/replay checks drive frames directly and need the exact reset origin.
// Pause in the same task as Reset so no animation frame can run in between.
export async function resetAndPause(page) {
  const afterReset = await page.evaluate(() => {
    document.getElementById('reset').click();
    const state = document.getElementById('status').textContent;
    document.getElementById('play').click();
    return state;
  });
  expect(afterReset).toBe('Playing');
  await expect(page.locator('#status')).toHaveText('Paused');
}

// Model delayed grants and releases separately so tests can suspend playback
// on either side of a browser operation and detect even transient duplicates.
export function mockWakeLock(page, mode = 'grant') {
  return page.addInitScript(mode => {
    const probe = window.wake = { mode, requests: [], releases: 0, live: 0, peak: 0, errors: [] };
    window.addEventListener('unhandledrejection', e => probe.errors.push(String(e.reason)));
    const api = {
      async request(type) {
        probe.requests.push(type);
        if (probe.mode === 'deny') throw new DOMException('Denied', 'NotAllowedError');
        if (probe.mode === 'delay') await new Promise(resolve => { probe.grant = resolve; });
        const lock = new EventTarget();
        lock.released = false;
        probe.peak = Math.max(probe.peak, ++probe.live);
        probe.revoke = () => {
          if (lock.released) return;
          lock.released = true;
          probe.live--;
          lock.dispatchEvent(new Event('release'));
        };
        const revoke = probe.revoke;
        lock.release = async () => {
          probe.releases++;
          if (probe.mode === 'failRelease') throw new Error('Release failed');
          if (probe.mode === 'delayRelease') await new Promise(resolve => { probe.finish = resolve; });
          revoke();
        };
        return lock;
      },
    };
    if (mode === 'insecure') Object.defineProperty(window, 'isSecureContext', { value: false });
    Object.defineProperty(navigator, 'wakeLock', { value: mode === 'unsupported' ? undefined : api });
  }, mode);
}

export async function expectWake(page, requests, live, releases) {
  expect(await page.evaluate(() => ({
    requests: wake.requests, live: wake.live, releases: wake.releases, duplicate: wake.peak > 1, errors: wake.errors,
  }))).toEqual({ requests: Array(requests).fill('screen'), live, releases, duplicate: false, errors: [] });
}
