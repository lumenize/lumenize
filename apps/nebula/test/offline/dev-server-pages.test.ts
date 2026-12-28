/**
 * The dev server answers each page the platform host serves, from the one list both read. It asks a
 * function about a table, so it needs no running system, and it is in the `offline` project because
 * `vite.config.ts` loads vite's plugins, which a workerd isolate cannot. The Worker's half is
 * `packages/mesh/test/auth/platform-pages.test.ts`.
 */
import { describe, it, expect } from 'vitest';
import { PLATFORM_PAGES } from '@lumenize/mesh/client';
import { servesAuthApp } from '../../../nebula-studio-ui/vite.config';

const ask = (path: string, { method = 'GET', host = 'platform.lumenize.localhost:5174' } = {}) => ({ method, url: path, headers: { host } });

describe("the dev server's pages", () => {
  // Mutation: leave a page out of what the function matches, and it is named here.
  it('serves every declared page, a query included, and a page added to the list', () => {
    expect(Object.values(PLATFORM_PAGES).filter((path) => !servesAuthApp(ask(path))), 'declared and not served').toEqual([]);
    expect(servesAuthApp(ask('/auth/magic-link?token=t')), 'a page with a query').toBe(true);
    expect(servesAuthApp(ask('/status')), 'a page nobody declared').toBe(false);
    expect(servesAuthApp(ask('/status'), { ...PLATFORM_PAGES, status: '/status' }), 'a page added to the list').toBe(true);
  });

  it("leaves the API's routes, and every other host, to what answers them", () => {
    expect(servesAuthApp(ask('/auth/magic-link', { method: 'POST' })), "the link's consume").toBe(false);
    expect(servesAuthApp(ask('/auth/refresh-token', { method: 'GET' })), 'a route that is no page').toBe(false);
    expect(servesAuthApp(ask('/', { host: 'acme.lumenize.localhost:5174' })), "an account's page").toBe(false);
  });
});
