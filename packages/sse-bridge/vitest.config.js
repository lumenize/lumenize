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
      // SPIKE: the official MCP SDK over the same pattern.
      {
        plugins: [cloudflareTest({
          isolatedStorage: false,
          wrangler: { configPath: './test/for-docs-mcp/wrangler.jsonc' },
        })],
        test: {
          name: 'mcp',
          include: ['test/for-docs-mcp/**/*.test.ts'],
          testTimeout: 15000,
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
