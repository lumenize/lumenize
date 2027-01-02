/**
 * The `Content-Security-Policy` each page answer carries.
 *
 * The Worker sets it, so a page's own HTML has no say: an app's `index.html` cannot widen it with
 * a `<meta>`, since a browser enforces every policy a page carries and a second one only narrows.
 * It starts from `default-src 'self'` and names each source a page is known to need. A new source
 * is a change to this file.
 */

import { hostOrigin } from './hosts';

/**
 * Which page is answered:
 *
 * - `platform`: Home and the auth screens, on the platform host.
 * - `studio`: Studio, on a universe's or a galaxy's host.
 * - `app`: a galaxy's built app, on a Star's or a persona's host. `framedBy` is the one origin
 *   that may frame it, its galaxy's Studio. `inlineStyleHashes` are the `'sha256-…'` sources of
 *   the `<style>` blocks our own serve step writes into a page it answers there.
 */
export type PolicyPage =
  | { kind: 'platform' }
  | { kind: 'studio' }
  | { kind: 'app'; framedBy: string; inlineStyleHashes?: readonly string[] };

/** Where Studio and an app's page may load a Google Fonts stylesheet from, and the font files it names. */
const GOOGLE_FONTS_STYLES = 'https://fonts.googleapis.com';
const GOOGLE_FONTS_FILES = 'https://fonts.gstatic.com';

/**
 * Cloudflare's Web Analytics script, which its edge adds to every HTML answer of a proxied zone.
 * The source ends in `/`, so it allows only addresses beneath that one path. The script reports to
 * `/cdn-cgi/rum` on the page's own host, so it needs no source in `connect-src`.
 */
const CLOUDFLARE_ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js/';

/**
 * The policy for `page`, served at `pageOrigin` by the deployment at `deployment`.
 *
 * Every page loads script, styles, fonts and pictures from its own host, calls the platform host
 * for its session (ADR-022), and opens its socket on its own host. Every page may also load
 * Cloudflare's Web Analytics script. Beyond that:
 *
 * - **An app's page may build a function from a string** (`'unsafe-eval'`), on every Star. Studio's
 *   agent runs code in a dev Star's page that way, and a tenant Star's page carries the same
 *   policy so an app runs published under what it was tested under.
 * - **Studio and an app's page may load Google Fonts,** by name. The platform host's pages use the
 *   system font, so theirs name no outside source of styles.
 * - **Studio frames only hosts beneath its own**, which are its dev Star's and its personas'.
 * - **Our own pages may call any host of the deployment**, since Home and Studio probe an app's
 *   host until its certificate answers, and Home asks an app whether it has something to show.
 *
 * @example pageContentSecurityPolicy({ kind: 'studio' }, 'https://crm.acme.lumenize.dev', 'https://lumenize.dev')
 */
export function pageContentSecurityPolicy(page: PolicyPage, pageOrigin: string, deployment: string): string {
  const here = new URL(pageOrigin);
  const port = here.port ? `:${here.port}` : '';
  const platform = hostOrigin({ kind: 'platform' }, deployment, pageOrigin);
  const socket = `${here.protocol === 'https:' ? 'wss:' : 'ws:'}//${here.host}`;
  const everyHost = `${here.protocol}//*.${new URL(deployment).hostname}${port}`;
  const beneathHere = `${here.protocol}//*.${here.host}`;
  const app = page.kind === 'app';
  const googleFonts = page.kind !== 'platform';

  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", CLOUDFLARE_ANALYTICS_SCRIPT, ...(app ? ["'unsafe-eval'"] : [])]],
    ['style-src', ["'self'", ...(googleFonts ? [GOOGLE_FONTS_STYLES] : []), ...(app ? page.inlineStyleHashes ?? [] : [])]],
    ['font-src', ["'self'", ...(googleFonts ? [GOOGLE_FONTS_FILES] : [])]],
    ['img-src', ["'self'", 'data:', 'blob:']],
    ['connect-src', ["'self'", platform, socket, ...(app ? [] : [everyHost])]],
    ['frame-src', [page.kind === 'studio' ? beneathHere : app ? "'self'" : "'none'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', [app ? page.framedBy : "'none'"]],
  ];
  return directives.map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ');
}
