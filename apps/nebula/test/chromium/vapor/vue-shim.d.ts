/**
 * A `.vue` file as `tsc` sees it from the `chromium` tests: the project compiles each one as Vapor
 * (`features.vapor` in `vitest.config.js`), and `vapor-constructs.test.ts` hands one to `createApp`
 * on purpose, so the type admits both.
 */
declare module '*.vue' {
  import type { Component, VaporComponent } from 'vue';
  const component: VaporComponent & Component;
  export default component;
}
