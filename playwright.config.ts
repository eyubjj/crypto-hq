import { defineConfig } from '@playwright/test';

/**
 * E2E runs against `vite preview` of an already-built dist/ (npm run build first).
 * Traces, videos and failure screenshots are OFF so a typed passcode can never be captured.
 * Only the list reporter is used (it does not print fill() values).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  globalTeardown: './tests/e2e/teardown.ts',
  use: {
    baseURL: 'http://localhost:4317/crypto-hq/',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    colorScheme: 'dark',
  },
  webServer: {
    command: 'npx vite preview --port 4317 --strictPort',
    url: 'http://localhost:4317/crypto-hq/',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
    { name: 'iphone', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  ],
});
