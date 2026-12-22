import { defineConfig, devices } from '@playwright/test'

// Browser tests against the demo sign-in (data stays in the browser; no API or Supabase needed).
// `npm run test:e2e` runs them; `npm run screenshots` saves full-page screenshots to e2e/screenshots.
const PORT = 5180

export default defineConfig({
  testDir: './e2e',
  testIgnore: process.env.PW_SCREENSHOTS ? undefined : '**/screenshots.spec.ts',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npx vite --mode e2e --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
