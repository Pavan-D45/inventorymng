/**
 * Browser tests (npm run test:e2e). Playwright starts the API and the built
 * website on ports and a database of their own, opens a real browser, and
 * clicks through the shop's day.
 *
 *   npm run test:e2e                         in Chrome, which must be installed
 *   npm run test:e2e -- --headed             watch it happen
 *   E2E_BROWSER=msedge (or firefox, webkit)  another browser; webkit is Safari's engine
 */
import { randomBytes } from 'node:crypto';
import { defineConfig } from '@playwright/test';

// To run it twice at the same time (two browsers, say): E2E_PART=1, 2... gives
// each run its own ports and database.
const part = Number(process.env.E2E_PART ?? 0);
const API_PORT = String(4300 + part);
const WEB_PORT = String(5300 + part);

// Made once per run; the workers and the server inherit it from this process.
process.env.E2E_ADMIN_PASSWORD ??= randomBytes(12).toString('base64url');

const webOutDir = `dist/e2e-${part}`;

const browser = process.env.E2E_BROWSER ?? 'chrome';
const isInstalledBrowser = browser === 'chrome' || browser === 'msedge';

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  // The tests are one story in one shop: they run in order, and stop at the first problem.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    ...(isInstalledBrowser
      ? { browserName: 'chromium' as const, channel: browser }
      : { browserName: browser as 'firefox' | 'webkit' }),
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  },
  webServer: [
    {
      name: 'api',
      command: 'npx tsx --env-file-if-exists=.env scripts/e2e.ts serve',
      cwd: '../backend',
      env: { PORT: API_PORT, LOG_LEVEL: 'warn', NODE_ENV: 'test' },
      url: `http://localhost:${API_PORT}/api/health`,
      timeout: 120_000,
      stdout: 'pipe',
    },
    {
      name: 'website',
      command: `npx vite build --logLevel warn --outDir ${webOutDir} && npx vite preview --outDir ${webOutDir} --port ${WEB_PORT} --strictPort`,
      cwd: '../admin-web',
      env: { API_URL: `http://localhost:${API_PORT}` },
      url: `http://localhost:${WEB_PORT}`,
      timeout: 120_000,
    },
  ],
});
