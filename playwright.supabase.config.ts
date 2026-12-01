import { execSync } from 'node:child_process';
import { defineConfig, devices } from '@playwright/test';

// The app in Supabase mode against the local stack (`npx supabase start` + `npx supabase functions serve`). Emails land in
// the stack's Mailpit inbox, where the tests read the confirmation and reset links. Port 4180 is an allowed redirect.
const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const env = `VITE_BACKEND=supabase VITE_SUPABASE_URL=${status.API_URL} VITE_SUPABASE_KEY=${status.ANON_KEY}`;

export default defineConfig({
  testDir: 'tests/e2e-supabase',
  timeout: 60_000,
  workers: 1,
  use: { ...devices['Pixel 7'], baseURL: 'http://127.0.0.1:4180/', channel: process.env.CI ? undefined : 'chrome' },
  webServer: {
    command: `${env} npx vite build --outDir dist-e2e-sb && npx vite preview --outDir dist-e2e-sb --host 127.0.0.1 --port 4180 --strictPort`,
    url: 'http://127.0.0.1:4180/',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
