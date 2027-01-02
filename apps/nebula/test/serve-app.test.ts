/**
 * serve.ts — the pure `/app/*` static serve, against a fake `getFile` (the seam is
 * the point: these tests pin the whole serving contract before any Galaxy branch
 * exists). The vitest-plugin lane (the `unit` project) so the real workerd `HTMLRewriter`
 * performs the `<base>` injection — jsdom has no HTMLRewriter, which is why this
 * cannot be a Node unit test.
 */
import { describe, it, expect } from 'vitest';
import { serveApp, noAppResponse, NOTHING_BUILT_TEXT, NO_APP_STYLE_HASH, type ServeAppConfig, type GetFile } from '../src/serve';

const BASE = '/app/acme.crm.dev/';
const CONFIG: ServeAppConfig = {
  directory: '/dist',
  not_found_handling: 'single-page-application',
  base: BASE,
  platformOrigin: 'https://platform.lumenize.dev',
};

const FILES: Record<string, string> = {
  '/dist/index.html': '<!doctype html><html><head><title>t</title></head><body></body></html>',
  '/dist/assets/index-AbCdEf12.js': 'console.log("app")',
  '/dist/assets/index-ZyXwVu98.css': 'body{}',
  '/dist/favicon.ico': 'ICON',
  // The workspace holds the SOURCE TREE too — the bytes containment must never serve.
  '/src/secret.ts': 'const apiShape = "workspace source";',
};
// FILESYSTEM-FAITHFUL: a real store (`ws.fs.readFile`) resolves `.`/`..` in the path it
// is handed — an exact-string fake is the SAFE SHAPE that lets a pass-through resolver
// look contained (`/dist/../src/secret.ts` would "miss"). Resolve dots exactly the way
// a filesystem would, so an escaping path genuinely reaches the outside bytes.
const getFile: GetFile = async (path) => {
  const stack: string[] = [];
  for (const seg of path.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { stack.pop(); continue; }
    stack.push(seg);
  }
  return FILES['/' + stack.join('/')] ?? null;
};

const req = (path: string, method = 'GET') =>
  new Request(`https://nebula.example${path}`, { method });

describe('serveApp — match-first + SPA fallback', () => {
  it('a real file serves as itself with its content type; hashed assets are immutable', async () => {
    const js = await serveApp(req(`${BASE}assets/index-AbCdEf12.js`), CONFIG, getFile);
    expect(js!.status).toBe(200);
    expect(js!.headers.get('Content-Type')).toContain('text/javascript');
    expect(js!.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(await js!.text()).toBe('console.log("app")');

    const css = await serveApp(req(`${BASE}assets/index-ZyXwVu98.css`), CONFIG, getFile);
    expect(css!.headers.get('Content-Type')).toContain('text/css');
    expect(css!.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('an UNHASHED real file (a public/ copy) serves no-store', async () => {
    const ico = await serveApp(req(`${BASE}favicon.ico`), CONFIG, getFile);
    expect(ico!.status).toBe(200);
    expect(ico!.headers.get('Cache-Control')).toBe('no-store');
  });

  it('the app root serves index.html no-store WITH the injected <base>', async () => {
    const res = await serveApp(req(BASE), CONFIG, getFile);
    expect(res!.status).toBe(200);
    expect(res!.headers.get('Content-Type')).toContain('text/html');
    expect(res!.headers.get('Cache-Control')).toBe('no-store');
    const html = await res!.text();
    expect(html).toContain(`<base href="${BASE}">`);
    // Prepended INTO head — before the title, so relative URLs resolve against it.
    expect(html.indexOf('<base')).toBeLessThan(html.indexOf('<title>'));
  });

  it('a miss — a deep link — serves index.html (SPA fallback) with the <base> injected', async () => {
    const res = await serveApp(req(`${BASE}invoices/42`), CONFIG, getFile);
    expect(res!.status).toBe(200);
    expect(res!.headers.get('Content-Type')).toContain('text/html');
    expect(await res!.text()).toContain(`<base href="${BASE}">`);
  });

  it('a missing ASSET-looking path also serves index.html', async () => {
    const res = await serveApp(req(`${BASE}assets/gone-12345678.js`), CONFIG, getFile);
    expect(res!.status).toBe(200);
    expect(res!.headers.get('Content-Type')).toContain('text/html');
  });

  it('HEAD serves headers with no body', async () => {
    const res = await serveApp(req(`${BASE}assets/index-AbCdEf12.js`, 'HEAD'), CONFIG, getFile);
    expect(res!.status).toBe(200);
    expect(res!.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(await res!.text()).toBe('');
  });

  // MUTATIONS: leave the icon out of the page, or out of the header. Put it after what the app's own page
  // names. Name one where the app has none.
  it('names the app\'s picture as its icon, in the page and in a header, and no icon where it has none', async () => {
    const icon = '/pictures/0b7e6f3c-0d4e-4a57-9a53-8f1f6f0f2c11.png';
    const empty: GetFile = async () => null;
    for (const files of [getFile, empty]) {
      const res = await serveApp(req(BASE), { ...CONFIG, icon }, files);
      expect(res!.headers.get('Link')).toBe(`<${icon}>; rel="icon"`);
      expect(res!.headers.get('Access-Control-Expose-Headers')).toBe('Link');
      expect(await res!.text()).toContain(`<link rel="icon" href="${icon}">`);
      const without = await serveApp(req(BASE), CONFIG, files);
      expect(without!.headers.get('Link')).toBeNull();
      expect(await without!.text()).not.toContain('rel="icon"');
    }
    const own: GetFile = async (path) => (path.endsWith('index.html') ? '<html><head><link rel="icon" href="own.svg"></head></html>' : null);
    const page = await (await serveApp(req(BASE), { ...CONFIG, icon }, own))!.text();
    expect(page.indexOf(icon), 'a browser takes the last icon, so the app\'s own wins').toBeLessThan(page.indexOf('own.svg'));
  });

  it('a favicon.ico the app does not have is a 404, not the app\'s page', async () => {
    const res = await serveApp(req(`${BASE}favicon.ico`), CONFIG, async (path) => (path.endsWith('favicon.ico') ? null : getFile(path)));
    expect(res!.status).toBe(404);
  });

  it('a path outside the base returns null (caller falls through)', async () => {
    expect(await serveApp(req('/acme.crm'), CONFIG, getFile)).toBeNull();
  });

  it('no index.html at all (nothing built yet) → 404, never a throw', async () => {
    const empty: GetFile = async () => null;
    const res = await serveApp(req(BASE), CONFIG, empty);
    expect(res!.status).toBe(404);
  });

  it('nothing built yet says so on a page, for a deep link too, and a HEAD carries no body', async () => {
    const empty: GetFile = async () => null;
    for (const path of [BASE, `${BASE}tasks/42`]) {
      const res = await serveApp(req(path), CONFIG, empty);
      expect(res!.headers.get('Content-Type')).toContain('text/html');
      expect(res!.headers.get('Cache-Control')).toBe('no-store');
      const page = await res!.text();
      expect(page).toContain(NOTHING_BUILT_TEXT);
      expect(page).toContain('href="https://platform.lumenize.dev/home"');
      // The page's one inline block is allowed by its hash in the policy, so the two must agree.
      const style = /<style>([\s\S]*?)<\/style>/.exec(page)![1];
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(style));
      expect(NO_APP_STYLE_HASH).toBe(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`);
    }
    // Studio's preview frames this page, and Studio holds the menu around it.
    const framed = await serveApp(new Request(req(BASE), { headers: { 'Sec-Fetch-Dest': 'iframe' } }), CONFIG, empty);
    const inFrame = await framed!.text();
    expect(inFrame).toContain(NOTHING_BUILT_TEXT);
    expect(inFrame).not.toContain('<nav>');
    const head = await serveApp(new Request(req(BASE), { method: 'HEAD' }), CONFIG, empty);
    expect(head!.status).toBe(404);
    expect(await head!.text()).toBe('');
  });

  it('Home alone may read whether there is an app: the page, and each page that says there is none, name its origin', async () => {
    const empty: GetFile = async () => null;
    // The asker's own origin decides nothing, so a request from another site shows the value is fixed.
    const ask = (method: string) => new Request(req(BASE, method), { headers: { Origin: 'https://evil.example' } });
    for (const method of ['HEAD', 'GET']) {
      const answers = {
        app: await serveApp(ask(method), CONFIG, getFile),
        unbuilt: await serveApp(ask(method), CONFIG, empty),
        unpublished: noAppResponse(ask(method), 'unpublished', CONFIG),
      };
      expect(Object.entries(answers).map(([what, r]) => [what, r!.status, r!.headers.get('Access-Control-Allow-Origin'), r!.headers.has('Access-Control-Allow-Credentials')]),
        `what a ${method} from another site is answered`).toEqual([
        ['app', 200, 'https://platform.lumenize.dev', false],
        ['unbuilt', 404, 'https://platform.lumenize.dev', false],
        ['unpublished', 404, 'https://platform.lumenize.dev', false],
      ]);
    }
    const asset = await serveApp(req(`${BASE}assets/index-AbCdEf12.js`), CONFIG, getFile);
    expect(asset!.headers.has('Access-Control-Allow-Origin'), 'an asset names no origin').toBe(false);
  });

  it('an unsupported not_found_handling THROWS rather than silently no-oping', async () => {
    const bad = { ...CONFIG, not_found_handling: 'none' as never };
    await expect(serveApp(req(BASE), bad, getFile)).rejects.toThrow(/unsupported not_found_handling/);
  });
});

describe('serveApp — containment (the route is ungated; this is its ONE security property)', () => {
  // The VFS also holds the full source tree + git objects: every traversal shape must
  // resolve inside `directory` or answer index.html — NEVER outside bytes.
  it.each([
    ['encoded dot-dot slash', `${BASE}..%2fsrc%2fsecret.ts`],
    ['encoded dot-dot backslash', `${BASE}..%5csrc%5csecret.ts`],
    ['plain dot-dot beyond root', `${BASE}a/../../src/secret.ts`],
    ['double-encoded', `${BASE}%252e%252e%2fsrc%2fsecret.ts`],
    ['leading double slash', `//app/acme.crm.dev/../src/secret.ts`],
  ])('%s never yields workspace source', async (_name, path) => {
    const res = await serveApp(req(path), CONFIG, getFile);
    if (res === null) return; // fell outside the base entirely — nothing served
    const text = await res.text();
    expect(text).not.toContain('workspace source');
    // What IS served is the SPA fallback (or a real in-dist file) — inside bytes only.
    expect([200, 404]).toContain(res.status);
  });

  it('a traversal that stays INSIDE the directory still resolves (a/../ is a legal no-op)', async () => {
    const res = await serveApp(req(`${BASE}a/../favicon.ico`), CONFIG, getFile);
    expect(res!.status).toBe(200);
    expect(await res!.text()).toBe('ICON');
  });
});
