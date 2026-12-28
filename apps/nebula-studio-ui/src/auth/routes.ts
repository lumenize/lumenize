/**
 * Which auth screen a path renders — the whole of the SPA's routing, as one pure function.
 *
 * ⚠️ **A named function rather than a `v-if` chain in the shell.** The order of a `v-if` /
 * `v-else-if` chain is a decision expressed in template syntax, where no mutation can flip it and no
 * test can see it (`calibration.md` § *You will put a decision in a framework's syntax*). Here the
 * mapping is data, so it lives somewhere a test can assert it and a mutation can break it.
 *
 * Every screen is a page on the platform host. Home is at `/home`, and at the root, where a login
 * lands; the rest are under `/auth/`.
 */
export type AuthScreen =
  | { screen: 'home' }
  | { screen: 'login' }
  | { screen: 'signup' }
  | { screen: 'emails' }
  | { screen: 'magic-link' }
  | { screen: 'logout' }
  | { screen: 'unknown' };

const SCREENS: Record<string, AuthScreen> = {
  '/': { screen: 'home' },
  '/home': { screen: 'home' },
  '/auth/login': { screen: 'login' },
  '/auth/signup': { screen: 'signup' },
  '/auth/emails': { screen: 'emails' },
  '/auth/magic-link': { screen: 'magic-link' },
  '/auth/logout': { screen: 'logout' },
};

/**
 * The screens that show the avatar menu: the ones a signed-in person opens from another page, and
 * which would otherwise have no way back. Home links everywhere itself, and the rest sign someone in.
 */
export function showsAccountMenu(route: AuthScreen): boolean {
  return route.screen === 'emails' || route.screen === 'logout';
}

/**
 * Whether a visit to `pathname` may be taken straight to the one place the person can go. Only the
 * root does that; `/home` is an address someone chose, so it stays.
 */
export function mayGoStraightIn(pathname: string): boolean {
  return pathname === '/';
}

export function screenForPath(pathname: string): AuthScreen {
  const path = pathname.replace(/\/+$/, '') || '/';
  return SCREENS[path] ?? { screen: 'unknown' };
}
