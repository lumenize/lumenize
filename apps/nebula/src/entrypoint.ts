/**
 * Nebula Worker entrypoint — three steps, each falling through to the next (ADR-021, ADR-022):
 *
 *  1. **The platform host's own routes.** On `platform.lumenize.dev`, `/` and every path under
 *     `/auth/` go to the `PlatformHost` entrypoint through its self-referencing binding: login and
 *     signup, Home, a link's page and its consume, acceptance, logout and the refresh.
 *  2. **The routes every host answers by path.** `/_version`, `/pictures`, `/files/{id}` and `/gateway/*`; and
 *     `/auth/*`, which every host but the platform host answers with a 404, so a page step's
 *     single-page fallback never answers it with a 200. On a scope's host or a persona's,
 *     `/gateway/{id}` is a Client's upgrade to the node that host spells, which hosts it.
 *  3. **A page chosen by host.** The apex redirects to the platform host, which is TEMP: ADR-021
 *     puts a landing page for user-developers there. The platform host serves the auth app's
 *     static files; a universe or galaxy host serves Studio; a Star's or persona's host serves
 *     its galaxy's built app through the page track (`page-forward.ts`). A page loads without a
 *     session, so this step never asks the Registry whether a host's scope exists.
 *
 * Every page answer carries the `Content-Security-Policy` that `pageContentSecurityPolicy` builds
 * for it, which names each source the page may load from and call. Its `frame-ancestors` is
 * `'none'` on the platform host, a universe page and Studio, and the galaxy's Studio origin on a
 * Star's or persona's host, so no page can be framed to trick a click out of Home or Studio.
 *
 * Beside `fetch` it answers mail: the zone the deployment names in `PERSONA_MAIL_DOMAIN` sends every
 * message to its `email` handler, which accepts a persona's invite and turns the rest away.
 */

import { env } from 'cloudflare:workers';
import { parseId, hostedUpgrade, acceptPersonaInvite, AUTH_LINK_HEADER } from '@lumenize/mesh/auth';
import { scopeLifecycleHooks } from './scope-lifecycle-hooks';
import { defineRoutes } from '@lumenize/mesh';
import { createRouter } from './route-pipeline';
import { deploymentOrigin, hostOrigin, parseHost, pageContentSecurityPolicy, type HostTarget, type PolicyPage } from '@lumenize/mesh/client';
import { NO_APP_STYLE_HASH } from './serve';
import { handlePictureUpload, servePicture } from './profile-pictures';
import { serveFile, storeFile } from './files';
import { forwardPage } from './page-forward';
import { LUMENIZE_ORIGIN_META } from '@lumenize/mesh/client';

// --- Build stamp -----------------------------------------------------------------------
// These globals are injected ONLY by a real `wrangler deploy` via Wrangler `--define`
// (deploy.sh / deploy:test-worker). vitest-plugin, `wrangler dev`, and the bench
// worker's local-spawn inject NONE. entrypoint.ts is imported by the baseline app, the
// bench worker, and every test app — so a handler reading a BARE `__GIT_SHA__` would fail
// type-check (TS2304) and throw `ReferenceError` at request time, breaking the whole suite
// + dev loop. Read through `typeof`-guarded helpers that return a dev sentinel when absent.
declare const __GIT_SHA__: string;
declare const __DIRTY__: string;

/** The git SHA this bundle was built from, or `'dev'` for any non-deploy (unstamped) run. */
function buildSha(): string {
  return typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev';
}

/** Whether the deploy was cut from a dirty tree. `true` in dev (numbers never reproducible). */
function buildDirty(): boolean {
  return typeof __DIRTY__ !== 'undefined' ? __DIRTY__ === 'dirty' : true;
}

/**
 * `GET /_version?sha=<expected>` — a public, side-effect-free build-COMPARE endpoint that
 * never DISCLOSES the deployed SHA (nor buildTime, nor any dependency list). The caller
 * SUBMITS the SHA it expects; the worker replies `{ match, dirty }` after a plain compare
 * against the bundle-baked `__GIT_SHA__`. Because nothing sensitive leaves the worker, the
 * route is public and identical on prod and the bench worker — no Bearer gate, no public/
 * gated split. Its two callers are the client's staleness guard and the deploy
 * self-check; `{ match: true }` doubles as the liveness signal. Runs at the Worker HTTP
 * boundary before any DO dispatch (reads only the `--define` globals — no DO/storage/mesh).
 * Returns `undefined` for any other path so the caller falls through to the normal routing.
 */
function handleVersion(request: Request): Response | undefined {
  const url = new URL(request.url);
  if (url.pathname !== '/_version') return undefined;
  const expected = url.searchParams.get('sha');
  // A missing/empty ?sha never spuriously matches the dev sentinel or a real SHA.
  const match = expected != null && expected.length > 0 && expected === buildSha();
  return Response.json({ match, dirty: buildDirty() });
}

/**
 * Every binding a Client of this Worker may name, and how each is checked before a scope's node
 * sends the call on. A binding left out, the Registry or the email sender among them, is refused at
 * the Gateway. `hostedUpgrade` opens a page's socket on the route marked `hosts` for its tier.
 */
defineRoutes({
  UNIVERSE: { tier: 'universe', hosts: true },
  GALAXY: { tier: 'galaxy', hosts: true },
  STAR: { tier: 'star', hosts: true },
  PROFILE: 'unscoped',
  AUTH_FACADE: 'worker',
});

/** `response`, carrying the policy for `page` as this request's host serves it. */
function withPolicy(response: Response, page: PolicyPage, url: URL, deployment: string): Response {
  const out = new Response(response.body, response);
  out.headers.set('Content-Security-Policy', pageContentSecurityPolicy(page, url.origin, deployment));
  return out;
}

function isHtml(response: Response): boolean {
  return (response.headers.get('Content-Type') ?? '').includes('text/html');
}

/** The assets layer's answer, or a 404 where this Worker has no assets binding (a test worker). */
async function assets(request: Request): Promise<Response> {
  const binding = (env as Env & { ASSETS?: Fetcher }).ASSETS;
  return binding ? binding.fetch(request) : new Response('Not Found', { status: 404 });
}

/** Studio, for a universe or galaxy host: its single-page app, carrying the deployment's origin. */
async function studioPage(request: Request, deployment: string): Promise<Response> {
  const res = await assets(request);
  if (!isHtml(res)) return res;
  return new HTMLRewriter().on('head', {
    element(el) { el.prepend(`<meta name="${LUMENIZE_ORIGIN_META}" content="${deployment}">`, { html: true }); },
  }).transform(res);
}

/**
 * The last step: the page a host serves. The only step where the host decides what is shown.
 */
async function servePage(request: Request, url: URL, target: HostTarget | null, deployment: string): Promise<Response> {
  if (target === null) return new Response('Not Found', { status: 404 });
  switch (target.kind) {
    case 'apex':
      // TEMP → target = a landing page for user-developers, served here (ADR-021). Until it is
      // built the apex sends a visitor on to the platform host, where login and Home are.
      return Response.redirect(`${hostOrigin({ kind: 'platform' }, deployment, url.origin)}${url.pathname}${url.search}`, 302);
    case 'platform': {
      // Every page here is a route the platform entrypoint serves, so what reaches this step is the
      // auth app's static files; an HTML answer would be a single-page fallback no route claimed.
      const res = await assets(request);
      return isHtml(res) ? new Response('Not Found', { status: 404 }) : withPolicy(res, { kind: 'platform' }, url, deployment);
    }
    case 'scope':
    case 'persona': {
      const parsed = parseId(target.scope);
      if (parsed.tier !== 'star') return withPolicy(await studioPage(request, deployment), { kind: 'studio' }, url, deployment);
      const galaxy = `${parsed.universe}.${parsed.galaxy}`;
      const res = await forwardPage(request, env.GALAXY, { binding: 'GALAXY', instanceName: galaxy, scope: target.scope });
      const framedBy = hostOrigin({ kind: 'scope', scope: galaxy }, deployment, url.origin);
      return withPolicy(res, { kind: 'app', framedBy, inlineStyleHashes: [NO_APP_STYLE_HASH] }, url, deployment);
    }
  }
}

/**
 * The routes every host answers by path, as ONE table — the Registry's routes-and-steps convention
 * (`createRouter`, this Worker's copy of the runner Mesh's auth routes use). `/_version` is the
 * FIRST row, so it cannot be reordered behind a future handler. The gateway row answers everything
 * under its prefix: a Client's upgrade on a scope's host or a persona's, and 404 on any other, so
 * the runner's ran-out-of-steps 500 stays what it means.
 */
const router = createRouter([
  { path: '/_version', steps: [(request) => handleVersion(request)] },
  // Profile pictures (`profile-pictures.ts`): the upload derives whose from the verified bearer;
  // the serve is public by design — an <img> carries no credential, and `picture` is a public field.
  { path: '/pictures', method: 'PUT', steps: [(request) => handlePictureUpload(request, env)] },
  { path: '/pictures/:key', method: 'GET', steps: [(_request, state) => servePicture(state.params.key, env)] },
  // A file's bytes (`files.ts`): each row checks a file ticket a mesh node signed, and wakes no node.
  { path: '/files/:id', method: 'PUT', steps: [(request, state) => storeFile(request, env, state.params.id)] },
  { path: '/files/:id', method: 'GET', steps: [(request, state) => serveFile(request, env, state.params.id)] },
  {
    path: '/gateway/*',
    steps: [async (request) => {
      // A Client's upgrade reaches the node its host spells, so only a scope's host or a persona's
      // has one to reach.
      const url = new URL(request.url);
      const target = parseHost(url.host, deploymentOrigin(env));
      if (target?.kind !== 'scope' && target?.kind !== 'persona') return new Response('Not Found', { status: 404 });
      return hostedUpgrade(request, target.scope, env);
    }],
  },
  // `/auth/*` answers only on the platform host, which step 1 already took.
  { path: '/auth', steps: [() => new Response('Not Found', { status: 404 })] },
  { path: '/auth/*', steps: [() => new Response('Not Found', { status: 404 })] },
]);

export default {
  async fetch(request: Request) {
    const url = new URL(request.url);
    const deployment = deploymentOrigin(env);
    const target = parseHost(url.host, deployment);
    if (target?.kind === 'platform' && (url.pathname === '/' || url.pathname === '/home' || url.pathname.startsWith('/auth/'))) {
      // ⚠️ The body crosses the binding READ, never as this request's stream. A route that answers
      // without reading its body — Home's summary, a refusal before the parse — would otherwise
      // leave the binding pulling this stream after the answer went out, which throws "Can't read
      // from request stream after response has been sent" and takes a local `wrangler dev` down
      // with it. Every body on these routes is a small JSON object. A GET or HEAD goes without the
      // body it may carry, which no browser sends and `new Request` refuses to copy.
      const forwarded = request.body === null ? request
        : request.method === 'GET' || request.method === 'HEAD'
          ? new Request(request.url, { method: request.method, headers: request.headers })
          : new Request(request, { body: await request.arrayBuffer() });
      return env.PLATFORM_HOST.fetch(forwarded);
    }
    return (await router(request)) ?? await servePage(request, url, target, deployment);
  },

  /**
   * A message to the persona mail domain, whose catch-all rule names this Worker. A persona is a
   * member of an environment Star with nobody behind its address, so its invite is accepted here,
   * from the link the sender put in the message's header (`acceptPersonaInvite` decides, and says
   * what it trusts). Mail for any other address at the domain is rejected, so its sender hears that
   * no such mailbox exists; mail for a persona that carries nothing to accept is dropped.
   */
  async email(message: ForwardableEmailMessage) {
    const outcome = await acceptPersonaInvite(env, scopeLifecycleHooks, {
      to: message.to, link: message.headers.get(AUTH_LINK_HEADER),
    });
    if (outcome.outcome === 'not-a-persona') message.setReject('No such address');
  },
};
