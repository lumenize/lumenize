/**
 * A page declared in `PLATFORM_PAGES` is served by the platform host with nothing else to add, and a
 * link to it is spelled from the same list. It asks what a table holds and what a function returns,
 * so it needs no running system. The dev server's half is `apps/nebula/test/offline/dev-server-pages.test.ts`,
 * and whether each page draws is the `/live` scenario `every-page-has-a-way-out`.
 */
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { buildAuthRouteTable } from '../../src/auth/router';
import { PLATFORM_PAGES, isPlatformRoute, platformPageUrl } from '../../src/auth/platform-pages';
import { recordingHooks } from './test-worker-and-dos';

const withOneMore = { ...PLATFORM_PAGES, status: '/status' };
const pageRows = (pages?: Record<string, string>) =>
  buildAuthRouteTable(env as any, recordingHooks, pages).filter((r) => r.method === 'GET').map((r) => r.path);

describe('the platform host\'s pages', () => {
  // Mutation: write the rows out by hand again, and the added page has none.
  it('a page added to the list gets a row, and no GET row comes from anywhere else', () => {
    expect(pageRows(), 'every declared page has a row').toEqual(Object.values(PLATFORM_PAGES));
    expect(pageRows(withOneMore), 'the added page has a row').toContain('/status');
  });

  // Mutations: drop the list from `isPlatformRoute`, and `/home` is nobody's; drop the prefix, and
  // the refresh is.
  it('the platform host answers its pages and what is under /auth/, and nothing else', () => {
    expect(['/', '/home', '/auth/login', '/auth/refresh-token'].filter((p) => !isPlatformRoute(p)), 'its own').toEqual([]);
    expect(['/auth', '/auth/', '/homes', '/status', '/authx/login'].filter((p) => isPlatformRoute(p)), "not its own").toEqual([]);
    expect(isPlatformRoute('/status', withOneMore), 'the added page').toBe(true);
  });

  it('spells a page\'s link with what that page reads from its query', () => {
    const P = 'https://platform.lumenize.dev';
    expect(platformPageUrl(P, 'home')).toBe(`${P}/home`);
    expect(platformPageUrl(P, 'login', { return_to: 'https://crm.acme.lumenize.dev/?tab=mary&size=phone' }))
      .toBe(`${P}/auth/login?return_to=https%3A%2F%2Fcrm.acme.lumenize.dev%2F%3Ftab%3Dmary%26size%3Dphone`);
    expect(platformPageUrl(P, 'logout', { everywhere: true })).toBe(`${P}/auth/logout?everywhere=1`);
    // A flag that is off, or absent, leaves the URL without a query.
    expect(platformPageUrl(P, 'logout', { everywhere: false })).toBe(`${P}/auth/logout`);
    expect(platformPageUrl('', 'logout', { everywhere: undefined })).toBe('/auth/logout');
  });
});
