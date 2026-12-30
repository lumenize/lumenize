/**
 * Which auth screen a path renders — the whole of the SPA's routing, as one pure function.
 *
 * ⚠️ **A named function rather than a `v-if` chain in the shell.** The order of a `v-if` /
 * `v-else-if` chain is a decision expressed in template syntax, where no mutation can flip it and no
 * test can see it (`calibration.md` § *You will put a decision in a framework's syntax*). Here the
 * mapping is data, so it lives somewhere a test can assert it and a mutation can break it.
 *
 * Every screen is a page on the platform host, and `PLATFORM_PAGES` in `@lumenize/mesh/client` holds
 * their paths. Home is two of them: `home`, and `arrival`, where a login lands.
 */
import { PLATFORM_PAGES, platformPageAt, type HostTarget, type PlatformPage } from '@lumenize/mesh/client';

export type AuthScreen =
  | { screen: 'home' }
  | { screen: 'login' }
  | { screen: 'signup' }
  | { screen: 'emails' }
  | { screen: 'magic-link' }
  | { screen: 'report' }
  | { screen: 'logout' }
  | { screen: 'unknown' };

/** A screen for every page the platform host serves, so a page declared with none does not compile. */
export type ScreenTable = Record<PlatformPage, AuthScreen>;

const SCREENS: ScreenTable = {
  arrival: { screen: 'home' },
  home: { screen: 'home' },
  login: { screen: 'login' },
  signup: { screen: 'signup' },
  emails: { screen: 'emails' },
  magicLink: { screen: 'magic-link' },
  report: { screen: 'report' },
  logout: { screen: 'logout' },
};

/**
 * The screens that show the avatar menu: the ones a signed-in person opens from another page, and
 * which would otherwise have no way back. Home links everywhere itself, and the rest sign someone in.
 */
export function showsAccountMenu(route: AuthScreen): boolean {
  return route.screen === 'emails' || route.screen === 'logout';
}

/**
 * What the tab of `screen` shows: our mark, the picture of the app at `opener`, or nothing. `opener` is
 * the page the person came from, or for the login, the page it goes back to.
 *
 * Only our own user-developers go to Home, to signup, and to a login that Studio, an account's page or
 * nobody asked for. A page opened from another platform page may be a step further from an app, as logging
 * out from the email addresses is, so it shows nothing.
 */
export function screenIcon(screen: AuthScreen['screen'], opener: HostTarget | undefined): 'mark' | 'app' | 'none' {
  if (screen === 'home' || screen === 'signup') return 'mark';
  if (screen !== 'login' && screen !== 'emails' && screen !== 'logout') return 'none';
  if (opener?.kind === 'persona' || (opener?.kind === 'scope' && opener.scope.split('.').length === 3)) return 'app';
  if (opener?.kind === 'scope') return 'mark';
  return screen === 'login' && !opener ? 'mark' : 'none';
}

/**
 * Whether a visit to `pathname` may be taken straight to the one place the person can go. Only the
 * page a login lands on does that; Home is an address someone chose, so it stays.
 */
export function mayGoStraightIn(pathname: string): boolean {
  return pathname === PLATFORM_PAGES.arrival;
}

export function screenForPath(pathname: string): AuthScreen {
  const page = platformPageAt(pathname);
  return page ? SCREENS[page] : { screen: 'unknown' };
}
