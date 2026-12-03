import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // relative asset paths, so the build works at a domain root or under a sub-path
  build: { target: 'es2020', sourcemap: true },
  // Unit tests run in browser-only mode (no database), like `VITE_BACKEND=local` in .env.local.
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts'], setupFiles: ['tests/unit/setup.ts'], env: { VITE_BACKEND: 'local' } },
});
