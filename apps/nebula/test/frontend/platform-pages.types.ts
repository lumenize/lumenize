/**
 * A type test, checked by `npm run type-check` and run by nothing: a link names a page that is
 * declared, a page reads only what it declares, and every declared page has a screen. Each refused line sits beside a twin that compiles.
 * The compiler cannot see a path written as text in a template; `npm run audit:urls` does.
 *
 * Mutation: widen `platformUrl`'s page to `string`, or `ScreenTable`'s key, and the marker above
 * each line it then lets through reds the type-check as an unused `@ts-expect-error`.
 */
import { pageQuery, platformUrl, scopeUrl } from '../../../nebula-studio-ui/src/view-state';
import type { ScreenTable } from '../../../nebula-studio-ui/src/auth/routes';

const signup = platformUrl('signup');
// @ts-expect-error — a path is not a page's name
const path = platformUrl('/auth/login?create');
// @ts-expect-error — no page has this name
const misspelled = platformUrl('sign-up');

const everywhere = platformUrl('logout', { everywhere: true });
// @ts-expect-error — the logout page reads no `return_to`
const wrongQuery = platformUrl('logout', { return_to: 'https://acme.lumenize.dev/' });
// @ts-expect-error — Home reads nothing from its query
const noQuery = platformUrl('home', { everywhere: true });

const report = platformUrl('report', { token: 'abc' });
// @ts-expect-error — the report page is no use without its link's token
const noToken = platformUrl('report');

const returnTo = pageQuery('login', 'return_to');
// @ts-expect-error — the login page declares no `everywhere`
const notDeclared = pageQuery('login', 'everywhere');

const settings = scopeUrl('acme.crm', { dialog: 'app' });
// @ts-expect-error — no dialog has this name
const wrongDialog = scopeUrl('acme.crm', { dialog: 'settings' });

declare const screens: ScreenTable;
const all: ScreenTable = { ...screens };
const { logout, ...withoutLogout } = screens;
// @ts-expect-error — the logout page has no screen
const oneMissing: ScreenTable = withoutLogout;

void [signup, path, misspelled, everywhere, wrongQuery, noQuery, report, noToken, returnTo, notDeclared, settings, wrongDialog, all, logout, oneMissing];
