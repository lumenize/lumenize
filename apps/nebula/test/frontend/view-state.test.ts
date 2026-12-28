/**
 * The pure decisions of the routing module (`apps/nebula-studio-ui/src/view-state.ts`): which
 * overlays a query names. No running system is involved, so this is one place `/live` is not the
 * default tier (`live.md`); the live half is `studio-overlays-by-url`.
 *
 * Retired with the browser-held return-to, `validReturnTo` and `returnTarget`: where a person was
 * now rides the login's `return_to`, which the server checks where it stores it
 * (`hosts-and-frames` limb 7, and `studio-overlays-by-url` limb 8 across browsers).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { LUMENIZE_ORIGIN_META } from '@lumenize/mesh/client';
import { parseOverlay, parsePreviewTabs, setupApp, withView } from '../../../nebula-studio-ui/src/view-state';

describe('parseOverlay / parsePreviewTabs / withView', () => {
  it('round-trips every overlay and ignores unknown parameters', () => {
    const q = withView('?utm=1', { profile: true, transcript: 'm1' });
    expect(q).toBe('?utm=1&profile&transcript=m1');
    expect(parseOverlay(q)).toEqual({ profile: true, transcript: 'm1', create: false, app: false, about: false });
    expect(withView(q, { profile: false, transcript: undefined })).toBe('?utm=1');
    // An app's settings ride the URL like any other overlay a person would link to.
    expect(withView('', { app: true })).toBe('?app');
    expect(parseOverlay('?app').app).toBe(true);
    expect(withView('?app&create', { app: false })).toBe('?create');
    // So does the form for this page's name, which the page may put there itself.
    expect(withView('?tab=sally', { about: true })).toBe('?tab=sally&about');
    expect(parseOverlay('?about').about).toBe(true);
    expect(withView('?about&profile', { about: false })).toBe('?profile');
  });

  // The preview's tabs: the one in view and the closed ones ride the URL as slugs, and an empty
  // list leaves the URL. Mutation: drop the empty-list branch, and `closed=` stays behind.
  it('round-trips the preview size, and takes only a size it knows', () => {
    expect(parsePreviewTabs('?size=phone')).toEqual({ tab: undefined, closed: [], size: 'phone' });
    expect(parsePreviewTabs('?size=watch')).toEqual({ tab: undefined, closed: [] });
    expect(withView('?tab=mary', { size: 'tablet' })).toBe('?tab=mary&size=tablet');
    expect(withView('?tab=mary&size=tablet', { size: undefined })).toBe('?tab=mary');
  });

  it('round-trips the preview tabs, as slugs joined by a comma', () => {
    const q = withView('?profile', { tab: 'sally', closed: ['gerry', 'olga'] });
    expect(q).toBe('?profile&tab=sally&closed=gerry,olga');
    expect(parsePreviewTabs(q)).toEqual({ tab: 'sally', closed: ['gerry', 'olga'] });
    expect(withView(q, { tab: undefined, closed: [] })).toBe('?profile');
    expect(parsePreviewTabs('')).toEqual({ tab: undefined, closed: [] });
  });

  // Each slug becomes a host Studio frames, so only a persona slug counts. Mutation: take the URL's
  // tab as given, and the first case frames evil.example.
  it('names no tab the URL spells as anything but a persona slug', () => {
    expect(parsePreviewTabs('?tab=evil.example%2Fx%23')).toEqual({ tab: undefined, closed: [] });
    expect(parsePreviewTabs('?tab=x%40evil.example%2F&closed=sally,evil.example%3F,ed')).toEqual({ tab: undefined, closed: ['sally'] });
  });
});

// In-lane, since each asks a parser one question. `waiting-page` opens the page itself.
describe('setupApp', () => {
  it('reads the app a setup page is for, and nothing on another page', () => {
    expect(setupApp('/setup/crm')).toBe('crm');
    expect(setupApp('/')).toBeUndefined();
    expect(setupApp('/setup')).toBeUndefined();
  });

  it('names no app where the path holds anything but one slug', () => {
    // Each would be spelled into a host the page sends a person to: another site's, a tenant's, or
    // none at all.
    expect(setupApp('/setup/example%2Fx.evil')).toBeNull();
    expect(setupApp('/setup/crm.dev')).toBeNull();
    expect(setupApp('/setup/%')).toBeNull();
    expect(setupApp('/setup/')).toBeNull();
  });
});

describe('scopeHost', () => {
  // The module reads the deployment's origin from the page's meta as it loads, so each test puts
  // the meta on the page and loads a fresh copy.
  async function load() {
    const meta = document.createElement('meta');
    meta.name = LUMENIZE_ORIGIN_META;
    meta.content = 'https://lumenize.dev';
    document.head.appendChild(meta);
    vi.resetModules();
    return import('../../../nebula-studio-ui/src/view-state');
  }
  afterEach(() => { document.head.querySelectorAll(`meta[name="${LUMENIZE_ORIGIN_META}"]`).forEach((m) => m.remove()); });

  it('spells the host of a valid address, the labels in reverse', async () => {
    const { scopeHost } = await load();
    expect(scopeHost('acme.crm')).toMatch(/^crm\.acme\.lumenize\.dev(:\d+)?$/);
    expect(scopeHost('acme')).toMatch(/^acme\.lumenize\.dev(:\d+)?$/);
  });

  // `new URL` throws on a host holding a space or a `%`, and a computed that throws during render
  // removes the whole form in a production build. Mutation: drop the slug check, and the first
  // row throws instead of answering null.
  it('answers null for an address no host can spell, and never throws', async () => {
    const { scopeHost } = await load();
    expect(scopeHost('Northwind T'), 'a space').toBeNull();
    expect(scopeHost('a%b'), 'a percent sign').toBeNull();
    expect(scopeHost('acme.'), 'an empty label').toBeNull();
    expect(scopeHost('Acme'), 'a capital letter, which no slug holds').toBeNull();
    expect(scopeHost(''), 'nothing typed yet').toBeNull();
  });
});
