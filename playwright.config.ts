import { defineConfig, devices } from '@playwright/test';

// E2E runs the built app in browser-only mode (VITE_API_URL empty: data stays in localStorage).
// BASE_URL points the tests at another server instead (used once to check the old single-file page behaves the same).
const external = process.env.BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: {
    ...devices['Pixel 7'],
    baseURL: external || 'http://127.0.0.1:4179/',
    // Locally, use the installed Google Chrome; CI installs Playwright's Chromium.
    channel: process.env.CI ? undefined : 'chrome',
  },
  webServer: external ? undefined : {
    command: 'VITE_BACKEND=apps-script VITE_API_URL= npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --host 127.0.0.1 --port 4179 --strictPort',
    url: 'http://127.0.0.1:4179/',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
