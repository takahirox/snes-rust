import { defineConfig } from '@playwright/test';
const port = Number(process.env.SNES_TEST_PORT ?? 8080);
export default defineConfig({
  testDir: './tests', timeout: 30000, workers: 1,
  // Keep request interception and network assertions deterministic in the emulator suite.
  use: { baseURL: `http://127.0.0.1:${port}`, browserName: 'chromium', serviceWorkers: 'block' },
  webServer: { command: `node ../tools/serve-web-tests.mjs ${port}`, url: `http://127.0.0.1:${port}`, reuseExistingServer: false, timeout: 10000 },
});
