import { defineConfig } from 'vitest/config';

// TEMP → target=no flag. Node 24 has Temporal only behind --harmony-temporal; Node 26 and the
// workerd `temporal` compatibility flag have it outright. Drop execArgv at the Node bump.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    execArgv: ['--harmony-temporal'],
  },
});
