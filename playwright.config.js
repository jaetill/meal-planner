// Browser tests for the required `e2e-test` check (platform ADR-0055).
// Runs against the production build, because that is what ships.
// Nothing outside localhost is ever contacted: tests answer every other request.

import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4173/';

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: url, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
