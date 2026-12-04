import { defineConfig, devices } from '@playwright/test';

export const WEB_PORT = 3100;
export const API_PORT = 3101;

/**
 * End-to-end tests run against production builds (`pnpm build` first):
 * global-setup creates a throwaway PostgreSQL database, then starts the API
 * and `next start` on dedicated ports so a running dev server is never touched.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    // Uses system Chrome when present (CHROME_PATH), else Playwright's bundled Chromium.
    launchOptions: process.env['CHROME_PATH'] ? { executablePath: process.env['CHROME_PATH'] } : {},
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
});
