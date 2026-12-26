import { defineConfig } from 'vitest/config';
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  test: {
    dangerouslyIgnoreUnhandledErrors: true,
    projects: [
      // Unit tests - Node environment (Browser, cookie-utils)
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['test/unit/**/*.test.ts'],
          setupFiles: ['./test/unit/setup.ts'],
        },
      },

      // Integration tests - Core testing library functionality
      {
        plugins: [cloudflareTest({
          wrangler: { configPath: './test/integration/wrangler.jsonc' },
        })],
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          testTimeout: 2000,
          globals: true,
        },
      },
      
      // The for-docs mini-app behind website/docs/testing/usage.md. Its own
      // config file is the vitest.config.js that page shows, so it runs as a
      // project of its own, rooted in its directory.
      './test/for-docs/usage/vitest.config.js',
    ],
    coverage: {
      provider: 'istanbul',
      reporter: ['text', 'html', 'lcov', 'json-summary'],
      include: [
        '**/src/**',
        '**/test/integration/test-worker-and-dos.ts'
      ],
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/build/**',
        '**/*.config.*',
        '**/scratch/**',
        '**/test/for-docs/**',
        '**/test/**/*.test.ts'
      ],
      skipFull: false,
      all: false,
    },
  },
});
