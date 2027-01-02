/**
 * THE URL — read in one place, written by one function (ADR-017; `.claude/rules/ui-routing.md`).
 *
 * What a person is LOOKING AT rides the URL: the scope in the HOST (`crm.acme.lumenize.dev` is
 * `acme.crm`, ADR-021), the overlays in the query (`?profile`, `?transcript={postId}`,
 * `?create`, `?app`, `?about`), and the preview's tabs and size (`?tab=mary&size=phone`). An overlay someone would send a
 * link to has the URL as its ONLY opener: a button navigates, Back closes, a reload keeps it, and
 * the page renders it from the URL — or declines it when the state does not allow. What a person
 * is DOING — a menu, a confirmation, a toast, work in flight — never touches the URL.
 *
 * Two kinds of move, deliberately distinct:
 *  - `navigate` changes view state in the SAME document through the History API — no request, no
 *    reload. Our own `pushState` fires no event (by spec), so this writer updates `viewState`
 *    itself; the browser's own moves (Back, Forward) fire `popstate`, and the one listener below
 *    re-reads. Two paths in, one reactive source out.
 *  - `leaveTo` goes to ANOTHER document — into an app, to login, to Home. A different scope is a
 *    different socket and token, and the auth screens are a different bundle, so a full load is
 *    the honest move. It exists so those moves are visible and countable, not scattered.
 *
 * Nothing outside this file touches `location` or `history`, and a link names a page declared in
 * `PLATFORM_PAGES` or `SCOPE_PAGES` rather than spelling its path; `npm run audit:urls` proves both.
 * The decision of which overlays exist is `parseOverlay`, and of which tabs are open
 * `parsePreviewTabs`, pure functions a test can flip.
 */
import { readonly, shallowRef } from 'vue';
import {
  deploymentOriginOfPage, hostOrigin, isPersonaSlug, isValidSlug, parseHost, platformPageUrl,
  type HostTarget, type PlatformPage, type PlatformPageQuery, type PlatformPageQueryArgs,
} from '@lumenize/mesh/client';
import { SCOPE_PAGES } from './scope-pages';

/** Every overlay the shell knows. `transcript` carries the first post of the turn whose stream it shows. */
export interface Overlay {
  profile: boolean;
  transcript?: string;
  create: boolean;
  /** An app's settings — its tenants, and the app's own delete. */
  app: boolean;
  /** The form that fills the `_About` of this page's own mesh node: its name, picture and description. */
  about: boolean;
}

/**
 * The preview's tab in view, and the width it is drawn at. Every persona the cast holds has a tab, so
 * the URL names only the one in view, by its slug and never a token (ADR-017).
 */
export interface PreviewTabs {
  /** The persona slug in view; absent is `Me`, the person's own session. */
  tab?: string;
  /** The width the preview is drawn at; absent is the whole pane, a desktop's. */
  size?: PreviewSize;
}

/** The narrower widths the preview can be drawn at, each a device's: `?size=phone`. */
export const PREVIEW_SIZES = ['tablet', 'phone'] as const;
export type PreviewSize = typeof PREVIEW_SIZES[number];

/** The URL as view state. Derive from it with `computed`; never read `location` directly. */
export interface ViewState {
  pathname: string;
  /** The whole query, for a page that reads a parameter no overlay carries (`return_to`). */
  search: string;
  overlay: Overlay;
  tabs: PreviewTabs;
}

/** What `navigate` may change: overlays, and the preview's tabs. */
export type ViewPatch = Partial<Overlay> & Partial<PreviewTabs>;

const FLAGS = ['profile', 'create', 'app', 'about'] as const;
/** A dialog a link may open over the page it goes to. */
export type Dialog = typeof FLAGS[number];

/** The overlays a URL's query names. Unknown parameters are ignored, not errors. */
export function parseOverlay(search: string): Overlay {
  const q = new URLSearchParams(search);
  return {
    profile: q.has('profile'),
    transcript: q.get('transcript') ?? undefined,
    create: q.has('create'),
    app: q.has('app'),
    about: q.has('about'),
  };
}

/**
 * The preview's tabs a URL's query names. Only a persona slug counts, since each one is spelled into
 * a host Studio frames: `?tab=evil.example%2Fx%23` names no tab, rather than a frame on another site.
 */
export function parsePreviewTabs(search: string): PreviewTabs {
  const q = new URLSearchParams(search);
  const tab = q.get('tab') ?? '';
  const size = PREVIEW_SIZES.find((s) => s === q.get('size'));
  return { tab: isPersonaSlug(tab) ? tab : undefined, ...(size ? { size } : {}) };
}

/** The query string with `patch` applied: `false` or `undefined` removes a parameter. */
export function withView(search: string, patch: ViewPatch): string {
  const q = new URLSearchParams(search);
  for (const k of FLAGS) {
    if (!(k in patch)) continue;
    if (patch[k]) q.set(k, ''); else q.delete(k);
  }
  if ('transcript' in patch) {
    if (patch.transcript) q.set('transcript', patch.transcript); else q.delete('transcript');
  }
  if ('tab' in patch) {
    if (patch.tab) q.set('tab', patch.tab); else q.delete('tab');
  }
  if ('size' in patch) {
    if (patch.size) q.set('size', patch.size); else q.delete('size');
  }
  // `profile=` reads worse than `profile`, and the parser treats both alike.
  const s = q.toString().replace(/=(?=&|$)/g, '');
  return s ? `?${s}` : '';
}

/** True when `patch` opens something (as opposed to only closing). */
export function opensSomething(patch: ViewPatch): boolean {
  return Object.values(patch).some((v) => v !== false && v !== undefined);
}

const hasWindow = typeof window !== 'undefined';
const read = (): ViewState => ({
  pathname: hasWindow ? location.pathname : '/',
  search: hasWindow ? location.search : '',
  overlay: parseOverlay(hasWindow ? location.search : ''),
  tabs: parsePreviewTabs(hasWindow ? location.search : ''),
});

// ── The host: which page this is, and how to spell another one ──────────────────────────────────
// A page's host never changes under it, so these are read once. The deployment's origin comes from
// the `lumenize-origin` meta the serving layer puts on every page; the port is this page's own.
const deployment = deploymentOriginOfPage();

/** What this page's host is — a scope's, the platform host, or neither. */
export const pageHost: HostTarget | null = hasWindow && deployment ? parseHost(location.host, deployment) : null;

/** The scope this page's host spells, or `undefined` off a scope host. */
export const pageScope: string | undefined = pageHost?.kind === 'scope' ? pageHost.scope : undefined;

/** The origin of another of this deployment's hosts, on this page's port. */
const originOf = (target: Parameters<typeof hostOrigin>[0]): string =>
  hostOrigin(target, deployment ?? '', hasWindow ? location.origin : undefined);

/**
 * A page of ours on `scope`'s own host, with `dialog` open over it: `scopeUrl('acme.crm', { dialog: 'app' })`.
 * The one page whose path holds a value takes it here: `scopeUrl('acme', { page: 'setup', app: 'crm' })`.
 */
export function scopeUrl(scope: string, to: { dialog?: Dialog } | { page: 'setup'; app: string } = {}): string {
  const path = 'page' in to ? SCOPE_PAGES.setup.replace(':app', to.app) : `${SCOPE_PAGES.main}${to.dialog ? `?${to.dialog}` : ''}`;
  return `${originOf({ kind: 'scope', scope })}${path}`;
}

/**
 * The app a path names on the setup page: `crm` for `/setup/crm`, `null` when what stands there is
 * no slug, and `undefined` for any other page's path. The slug is spelled into a host the page sends
 * a person to, so nothing else may pass: `/setup/example%2Fx.evil` would name another site.
 */
export function setupApp(pathname: string): string | null | undefined {
  const before = SCOPE_PAGES.setup.slice(0, SCOPE_PAGES.setup.indexOf(':'));
  if (!pathname.startsWith(before)) return undefined;
  try {
    const app = decodeURIComponent(pathname.slice(before.length));
    return isValidSlug(app) ? app : null;
  } catch {
    return null; // a broken escape, as in `/setup/%`
  }
}

/**
 * The host `scope` spells, `crm.acme.lumenize.dev` for `acme.crm`, or `null` when one of its
 * labels is no slug, as a half-typed address often is. It never throws, so a form can show it on
 * every keystroke. In Chromium `new URL` throws on a host holding a `%`, and spells a space as
 * `%20`; Node throws on both. A computed that throws during render removes the whole component in
 * a production build.
 */
export function scopeHost(scope: string): string | null {
  if (!scope.split('.').every(isValidSlug)) return null;
  return new URL(scopeUrl(scope)).host;
}

/** The app on the host of `persona` in the Star `scope`: `mary--dev.crm.acme.lumenize.dev`. */
export function personaUrl(scope: string, persona: string): string {
  return `${originOf({ kind: 'persona', persona, scope })}${SCOPE_PAGES.main}`;
}

/**
 * A page on the platform host, where every session's routes and pages live, with what that page
 * declares for its query: `platformUrl('login', { return_to })`. A link that says "Home" names
 * `home` and not `arrival`, which sends someone with one place to go straight there.
 */
export function platformUrl<P extends PlatformPage>(page: P, ...query: PlatformPageQueryArgs<P>): string {
  return platformPageUrl(originOf({ kind: 'platform' }), page, ...query);
}

/** Whether `url`, relative or whole, is on the host this page came from. */
export function onThisHost(url: string): boolean {
  return new URL(url, location.href).origin === location.origin;
}

/**
 * The page that linked here, as far as a browser tells: its origin, `https://dev.crm.acme.lumenize.dev/`,
 * or `undefined` for a page opened by an emailed link or a typed address.
 */
export function openedFrom(): string | undefined {
  return (hasWindow && document.referrer) || undefined;
}

/** Which of this deployment's hosts `url` is on, or `undefined` for a page that is not ours. */
export function hostOf(url: string): HostTarget | undefined {
  if (!deployment) return undefined;
  try { return parseHost(new URL(url).host, deployment) ?? undefined; } catch { return undefined; }
}

/** The scope whose host `url` is on, a persona's host there included. `undefined` for any other page. */
export function scopeAt(url: string | undefined): string | undefined {
  const target = url === undefined ? undefined : hostOf(url);
  return target?.kind === 'scope' || target?.kind === 'persona' ? target.scope : undefined;
}

/** This page's whole URL, fragment included — what a login is asked to return to. */
export function currentUrl(): string {
  return hasWindow ? location.href : '';
}

const state = shallowRef<ViewState>(read());

/** The current URL as view state — the ONLY reader. Reactive; derive with `computed`. */
export const viewState = readonly(state);

/**
 * A value this page's URL carries, by the name `_page` declares for it, so a link and the page it
 * opens cannot come to spell one differently: `pageQuery('login', 'return_to')`. A flag that is on
 * reads as a string, and one that is off as `undefined`. A link's `token` is read by {@link takeToken}.
 */
export function pageQuery<P extends keyof PlatformPageQuery>(_page: P, name: Exclude<keyof PlatformPageQuery[P] & string, 'token'>): string | undefined {
  return new URLSearchParams(state.value.search).get(name) ?? undefined;
}

/** The pages an emailed link opens. */
type LinkPage = { [P in keyof PlatformPageQuery]: 'token' extends keyof PlatformPageQuery[P] ? P : never }[keyof PlatformPageQuery];

/**
 * The token of the emailed link this page was opened with, or `undefined` for a page opened without
 * one. Reading it drops it from the URL in place, so neither the history, a reload nor a shared screen
 * carries it. The caller holds the only copy.
 */
export function takeToken(_page: LinkPage): string | undefined {
  const q = new URLSearchParams(location.search);
  const token = q.get('token') ?? undefined;
  q.delete('token');
  const s = q.toString();
  history.replaceState(null, '', location.pathname + (s ? `?${s}` : '') + location.hash);
  state.value = read();
  return token;
}

/** Entries this page pushed above the URL it arrived on — what `navigate` may `back()` over. */
let pushed = 0;

/**
 * Change the view in the SAME document — the ONLY same-document writer. Opening pushes a history
 * entry so Back closes it; closing goes back over an entry this page pushed, and otherwise
 * rewrites in place (a direct arrival at `?profile` has no entry of ours beneath it). `replace`
 * rewrites in place whatever the patch does — for a state the page derives rather than a person
 * chooses, such as the empty account's create form, where Back over a pushed entry would only
 * reopen it, and for the preview's tabs, which a person moves between rather than opens.
 */
export function navigate(patch: ViewPatch, opts: { replace?: boolean } = {}): void {
  const next = withView(location.search, patch);
  if (next === location.search) return;
  const url = location.pathname + next + location.hash;
  if (opts.replace) {
    history.replaceState(null, '', url);
  } else if (opensSomething(patch)) {
    history.pushState(null, '', url);
    pushed++;
  } else if (pushed > 0) {
    pushed--;
    history.back(); // popstate re-reads the URL
    return;
  } else {
    history.replaceState(null, '', url);
  }
  state.value = read();
}

/**
 * Go to ANOTHER document — the ONLY cross-document move. A full load, on purpose (see above). Where
 * a person was when they left for a login rides the login's `return_to`, which the server checks and
 * stores with the link, so nothing here remembers it.
 *
 * `replace` is for a page that leaves by itself. Its own entry goes, so Back from where it went
 * returns to the page before it, and not to a page that would send the person on again.
 */
export function leaveTo(url: string, { replace = false }: { replace?: boolean } = {}): void {
  if (replace) location.replace(url);
  else location.assign(url);
}

if (hasWindow) {
  window.addEventListener('popstate', () => {
    state.value = read();
    // Back past our last pushed entry lands on the page's own URL — nothing of ours is left above it.
    if (!opensSomething(state.value.overlay)) pushed = 0;
  });
}
