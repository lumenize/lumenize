import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-pool-workers';

export default defineConfig({
  test: {
    projects: [
      // The client's half, in Node.
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['test/unit/**/*.test.ts'],
        },
      },
      // The Worker's half and the documented example, in workerd.
      {
        plugins: [cloudflareTest({
          isolatedStorage: false, // WebSockets to a Durable Object need it
          wrangler: { configPath: './test/for-docs/wrangler.jsonc' },
        })],
        test: {
          name: 'workers',
          include: ['test/integration/**/*.test.ts', 'test/for-docs/**/*.test.ts'],
          testTimeout: 10000,
        },
      },
    ],
    coverage: {
      provider: 'istanbul',
      reporter: ['text', 'html', 'lcov', 'json-summary'],
      include: ['**/src/**'],
      exclude: ['**/node_modules/**', '**/dist/**', '**/test/**'],
    },
  },
});
