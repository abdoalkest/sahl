import { defineConfig, devices } from '@playwright/test';

/**
 * The browser test runs against the real API and the real web app, started
 * here, on the database DATABASE_URL names. It is not a mock: the point is to
 * catch the things a component test cannot — a form that posts the wrong field,
 * a cookie the browser refuses, a redirect that lands on a blank page.
 *
 * Locally it reuses servers you already have running. In CI it starts both and
 * fails if either does not answer.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    locale: 'ar-EG',
    timezoneId: 'Africa/Cairo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run -w apps/api dev',
      url: 'http://127.0.0.1:4000/api/v1/health/live',
      /* The unit suite already leaves the API running in CI, and locally you
         usually have it up too. Either way, use what is there. */
      reuseExistingServer: true,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      /* Bound to 127.0.0.1 explicitly: vite otherwise listens on whatever
         localhost resolves to, which on a CI runner can be ::1 and then the
         readiness check on 127.0.0.1 never answers. */
      command: 'npm run -w apps/web dev -- --host 127.0.0.1',
      url: 'http://127.0.0.1:5173',
      /* The unit suite already leaves the API running in CI, and locally you
         usually have it up too. Either way, use what is there. */
      reuseExistingServer: true,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
