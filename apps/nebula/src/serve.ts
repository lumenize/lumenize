/**
 * serve.ts — the `/app/*` static serve, encoded ONCE as a pure function so the store
 * can be Galaxy's SQLite VFS today and anything later (the `getFile` seam).
 *
 * The config is shaped like the Workers Assets stanza (`directory`,
 * `not_found_handling`) so there is ONE serving convention to learn: the same
 * match-first/SPA-fallback behavior Assets applies to the Studio SPA (every path not in
 * `run_worker_first`, scope-first `/{scope}` above all). Only the features
 * needed now are implemented — an unsupported config value THROWS rather than
 * silently no-oping. (One stated divergence: Assets manages Studio's caching via
 * ETags; this file implements the caching pin below — same effect, different
 * mechanism.)
 *
 * Behavior (the match-first rule):
 *  - a real file serves as itself, with its content type;
 *  - a miss — including any path with no file and any directory-ish path — serves
 *    `index.html` with 200 (`single-page-application`), so client-side routing owns
 *    deep links;
 *  - every serve of `index.html` (direct or fallback) gets
 *    `<base href="{config.base}">` prepended into `<head>` via `HTMLRewriter` — the
 *    scaffold builds with vite `base: './'`, and the injected element is what makes
 *    ONE build valid at any mount prefix (relative asset URLs resolve against it,
 *    not against the document's deep-link path).
 *
 * Caching pin (both tiers):
 *  - `index.html` and every unhashed file: `Cache-Control: no-store` — the un-hashed
 *    entry point names every hashed asset, and it differs per serve (the injected
 *    `<base>`), so a cached copy is a stale-names machine.
 *  - vite's content-hashed assets (`assets/name-{hash}.ext`): `public,
 *    max-age=31536000, immutable` — a content change changes the NAME.
 *
 * Containment (the route is deliberately ungated, so this is its ONE security
 * property): `getFile` reads a VFS that also holds the full source tree and git
 * objects. Traversal shapes (`..%2f`, `..%5c`, a leading `//`) survive WHATWG
 * pathname normalization, so the DECODED path is re-resolved segment-by-segment
 * here and anything escaping `directory` answers the SPA fallback — never outside
 * bytes.
 */

import { platformPageUrl } from '@lumenize/mesh/client';

/** Shaped like the Workers Assets stanza, plus the mount prefix the serve is at. */
export interface ServeAppConfig {
  /** VFS directory holding the built app (the stanza's `directory` analogue). */
  directory: string;
  /** Only `'single-page-application'` is implemented; any other value throws. */
  not_found_handling: 'single-page-application';
  /**
   * The public path prefix this serve is mounted at — `/app/{u}.{g}.{s}/` — which is
   * also exactly the injected `<base href>` value. Must end with `/`.
   */
  base: string;
  /** The platform host's origin: where the menu on the page for a missing app links, and the one
   *  other origin that may read whether there is an app. */
  platformOrigin: string;
  /** The app's picture, a path the picture route returned, which the browser's tab shows. Absent while the
   *  app has none, and then the tab shows none: an app's own people never meet our mark there. */
  icon?: string;
}

/** The store seam — Galaxy's `ws.fs.readFile` today, anything later. `null` = no file. */
export type GetFile = (path: string) => Promise<Uint8Array | string | null>;

const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  map: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  txt: 'text/plain; charset=utf-8',
  woff: 'font/woff',
  woff2: 'font/woff2',
  wasm: 'application/wasm',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';
const NO_STORE = 'no-store';

function contentType(rel: string): string {
  const ext = rel.slice(rel.lastIndexOf('.') + 1).toLowerCase();
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

/** vite content-hashes bundled files under `assets/` — the name IS the version. */
function isHashedAsset(rel: string): boolean {
  return /(^|\/)assets\/[^/]*-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/.test(rel);
}

/**
 * Resolve the DECODED relative path inside `directory`, segment by segment. The
 * containment is STRUCTURAL: the result is always `directory` + resolved segments,
 * with every `.`/`..` consumed HERE — so the path handed to `getFile` never carries
 * a dot segment for the store's own resolver (a real filesystem resolves `..`) to
 * walk outside `directory` with. Returns `null` only for shapes that are not a
 * path at all (backslash separators — the `..%5c` escape spelling — and an
 * un-decodable percent sequence); the caller answers the SPA fallback, so a
 * traversal probe is indistinguishable from a deep link.
 */
function containedPath(directory: string, rawRel: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawRel);
  } catch {
    return null;
  }
  // A backslash is never a legitimate separator in a vite artifact path; treating it
  // as one (Windows-style) is exactly the `..%5c` escape shape.
  if (decoded.includes('\\')) return null;
  const stack: string[] = [];
  for (const seg of decoded.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      stack.pop(); // popping an empty stack is a no-op — the join below stays rooted
      continue;
    }
    stack.push(seg);
  }
  const root = directory.replace(/\/+$/, '');
  return stack.length === 0 ? `${root}/index.html` : `${root}/${stack.join('/')}`;
}

/**
 * Lets the platform host's pages read what a Star's host has to show: 200 for the app's page, 404 for
 * the page that says there is none, and in a `Link` header the picture of the app, which a login for that
 * app shows in the browser's tab. No other site may read it. The value is the same for every asker, so an
 * answer needs no `Vary`, and it allows no credentials.
 */
function readableByPlatform(page: Response, { platformOrigin, icon }: Pick<ServeAppConfig, 'platformOrigin' | 'icon'>): Response {
  page.headers.set('Access-Control-Allow-Origin', platformOrigin);
  if (icon) {
    page.headers.set('Link', `<${icon}>; rel="icon"`);
    page.headers.set('Access-Control-Expose-Headers', 'Link');
  }
  return page;
}

/** The app's picture as a page names it. It goes first in the page's head, and a browser takes the last
 *  icon it finds, so one that the app's own page names wins. */
const iconLink = (icon: string | undefined): string => (icon ? `<link rel="icon" href="${icon}">` : '');

function injectHead(response: Response, { base, icon }: Pick<ServeAppConfig, 'base' | 'icon'>): Response {
  return new HTMLRewriter()
    .on('head', {
      element(el) {
        el.prepend(`<base href="${base}">${iconLink(icon)}`, { html: true });
      },
    })
    .transform(response);
}

function fileResponse(
  body: Uint8Array | string,
  rel: string,
  cacheControl: string,
  head: boolean,
): Response {
  const headers = new Headers({
    'Content-Type': contentType(rel),
    'Cache-Control': cacheControl,
  });
  return new Response(head ? null : (body as BodyInit), { status: 200, headers });
}

/** What a person reads on an app's page before its first build has landed. */
export const NOTHING_BUILT_TEXT = 'Nothing is built here yet.';

/** What a person reads on a tenant Star's page, which serves nothing until the app is published. */
export const NOT_PUBLISHED_TEXT = "This app isn't published here yet.";

/** Why a Star's host has no app to show, and what its page says. */
const NO_APP = {
  unbuilt: { title: 'Not built yet', heading: NOTHING_BUILT_TEXT, detail: "This app's first build will appear on this page once it finishes." },
  unpublished: { title: 'Not published yet', heading: NOT_PUBLISHED_TEXT, detail: 'It will appear on this page once it is.' },
};

const NO_APP_STYLE = `
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 28rem; padding: 2rem; text-align: center; }
h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
p { margin: 0; opacity: 0.7; }
details { position: fixed; top: 1rem; right: 1.25rem; }
summary { display: grid; place-items: center; width: 1.75rem; height: 1.75rem; border: 1px solid; border-radius: 50%; cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
nav { position: absolute; right: 0; top: 2.25rem; display: grid; width: 13rem; padding: 0.25rem; border: 1px solid; border-radius: 0.5rem; background: Canvas; }
a { padding: 0.375rem 0.75rem; color: inherit; text-decoration: none; }
a:hover { text-decoration: underline; }
`;

/**
 * The `style-src` source that allows the one `<style>` block of the page below, the only inline
 * style this serve writes: the SHA-256 of the block's text, which a browser checks before it
 * applies the block. `serve-app.test.ts` fails when the block changes and this does not.
 */
export const NO_APP_STYLE_HASH = "'sha256-khJfO8EQOCGANmtkxmLaSQHy8kYAJogCsvmPXbppKPA='";

/**
 * The avatar menu as plain HTML, since this page runs no script: the links `AccountMenu.vue` holds
 * on our own pages. It links to `home` and not `arrival`, which would send someone with one place
 * to go back here.
 */
const accountMenu = (platformOrigin: string) => `<details data-testid="account-menu">
<summary title="Menu" aria-label="Menu"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></summary>
<nav>
<a href="${platformPageUrl(platformOrigin, 'home')}" data-testid="menu-home">Lumenize home</a>
<a href="${platformPageUrl(platformOrigin, 'emails')}" data-testid="menu-emails">Email addresses</a>
<a href="${platformPageUrl(platformOrigin, 'logout')}" data-testid="menu-logout">Log out</a>
</nav>
</details>
`;

/**
 * The answer on a Star's host with no app to serve: still a 404, with a page that says why and
 * holds a way out. Studio's preview frames the same page, and Studio around it has a menu of its
 * own, so a framed answer carries none: a browser marks that request `Sec-Fetch-Dest: iframe`. The
 * page carries no colors of its own and follows the browser's light or dark scheme, since it is
 * neither Studio's surface nor the app's.
 */
export function noAppResponse(request: Request, why: keyof typeof NO_APP, shows: Pick<ServeAppConfig, 'platformOrigin' | 'icon'>): Response {
  const { title, heading, detail } = NO_APP[why];
  const framed = request.headers.get('Sec-Fetch-Dest') === 'iframe';
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
${iconLink(shows.icon)}<style>${NO_APP_STYLE}</style>
</head>
<body>
${framed ? '' : accountMenu(shows.platformOrigin)}<main>
<h1>${heading}</h1>
<p>${detail}</p>
</main>
</body>
</html>
`;
  return readableByPlatform(new Response(request.method === 'HEAD' ? null : page, {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': NO_STORE },
  }), shows);
}

/**
 * Serve one GET/HEAD request for the built app. Returns `null` when the request
 * path is not under `config.base` (composability — the caller falls through), a
 * 404 only when the app has no `index.html` at all (nothing was ever built —
 * pre-first-build; the route stays well-defined), and a 200 otherwise.
 */
export async function serveApp(
  request: Request,
  config: ServeAppConfig,
  getFile: GetFile,
): Promise<Response | null> {
  if (config.not_found_handling !== 'single-page-application') {
    throw new Error(
      `serveApp: unsupported not_found_handling ${JSON.stringify(config.not_found_handling)} — ` +
      `only 'single-page-application' is implemented`,
    );
  }
  if (!config.base.endsWith('/')) {
    throw new Error(`serveApp: config.base must end with '/' (got ${JSON.stringify(config.base)})`);
  }
  const head = request.method === 'HEAD';
  const { pathname } = new URL(request.url);
  if (pathname !== config.base.slice(0, -1) && !pathname.startsWith(config.base)) return null;
  const rawRel = pathname.startsWith(config.base) ? pathname.slice(config.base.length) : '';

  const serveIndex = async (): Promise<Response | null> => {
    const root = config.directory.replace(/\/+$/, '');
    const index = await getFile(`${root}/index.html`);
    if (index === null) return noAppResponse(request, 'unbuilt', config);
    return injectHead(readableByPlatform(fileResponse(index, 'index.html', NO_STORE, head), config), config);
  };

  const filePath = containedPath(config.directory, rawRel);
  if (filePath === null) return serveIndex(); // traversal probe ≡ deep link: never outside bytes
  const rel = filePath.slice(config.directory.replace(/\/+$/, '').length + 1);
  if (rel === 'index.html') return serveIndex();

  const body = await getFile(filePath);
  // A browser asks every page for this one, and an app's page is no icon.
  if (body === null && rel === 'favicon.ico') return new Response('Not Found', { status: 404 });
  if (body === null) return serveIndex(); // SPA fallback — deep links land on the app
  return fileResponse(body, rel, isHashedAsset(rel) ? IMMUTABLE : NO_STORE, head);
}
