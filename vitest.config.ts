import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/**/tests/**/*.test.{ts,tsx}', 'packages/**/tests/**/*.test.ts'],
    environment: 'node',
    // Keep subprocess integration tests responsive on shared workstations and CI.
    maxWorkers: 4,
    restoreMocks: true,
  },
});
