import { defineConfig } from 'vitest/config';

// Tests against the local Supabase stack. Needs Docker, `npx supabase start` and `npx supabase functions serve`.
export default defineConfig({
  test: {
    environment: 'jsdom', // the page's modules are imported to compare results with applyOp
    include: ['tests/db/**/*.test.ts'],
    setupFiles: ['tests/unit/setup.ts'],
    env: { VITE_BACKEND: 'local' },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
