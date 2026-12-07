import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://roomsir:roomsir@localhost:5432/roomsir_cc_test',
      ADMIN_URL: 'http://localhost:5174',
      CC_ENVIRONMENT: 'development',
      CC_ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
      CC_COLLECT_ORIGINS: 'http://localhost:4173,http://localhost:5173',
    },
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
