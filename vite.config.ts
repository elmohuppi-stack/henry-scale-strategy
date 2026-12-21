import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // Simulation tests run whole ship days; on a busy machine a single one can pass 5 s (the default)
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
