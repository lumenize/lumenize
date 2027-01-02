/**
 * Every page the platform host serves, declared once. The router's `GET` rows, the dev server's
 * pages and the table that gives each page its screen are all made from this list, and a link names
 * a page here rather than spelling its path. So a new page is one line, and a link to a page nobody
 * declared does not compile.
 *
 * It imports nothing, so a page's bundle takes in nothing else with it.
 */

/** Default URL prefix for all auth routes */
export const AUTH_PREFIX = '/auth';

/** Each page's name and its path. */
export const PLATFORM_PAGES = {
  /**
   * Where a login with nowhere else to go lands. It serves the page `home` does, which from here
   * takes someone with one place to go straight to it.
   */
  arrival: '/',
  /** Home, which shows whoever opens it everything they can enter, and stays. */
  home: '/home',
  login: `${AUTH_PREFIX}/login`,
  signup: `${AUTH_PREFIX}/signup`,
  emails: `${AUTH_PREFIX}/emails`,
  /** The page an emailed link opens. The `POST` on the same path is its consume. */
  magicLink: `${AUTH_PREFIX}/magic-link`,
  /** "I didn't ask for this", which every letter with a link but an invitation's also links to. */
  report: `${AUTH_PREFIX}/report`,
  logout: `${AUTH_PREFIX}/logout`,
} as const;

export type PlatformPage = keyof typeof PLATFORM_PAGES;

/** What a page reads from its query, for the pages that read anything. A flag is on or absent. */
export interface PlatformPageQuery {
  /** The whole URL a login sends the person back to. */
  login: { return_to?: string };
  /**
   * A signup link's token. Without one, the page asks for an email. `no_access_to` is the whole URL of
   * the page someone new was after when they signed in, which the form tells them they cannot open.
   */
  signup: { token?: string; no_access_to?: string };
  /** The emailed link's token. */
  magicLink: { token: string };
  /** The token of the link the person never asked for. */
  report: { token: string };
  /** `everywhere` arrives with ending the session on every device already chosen. */
  logout: { everywhere?: boolean };
}

/**
 * The query a link to `P` takes, as the last argument of the call that spells it. A page that reads
 * nothing takes none, and one that is no use without its query, as `magicLink` is without a token,
 * must be given it.
 */
export type PlatformPageQueryArgs<P extends PlatformPage> = P extends keyof PlatformPageQuery
  ? (object extends PlatformPageQuery[P] ? [query?: PlatformPageQuery[P]] : [query: PlatformPageQuery[P]])
  : [];

/**
 * The URL of a page on the platform host at `origin`, with what that page declares for its query.
 * An empty `origin` gives the path alone, for a caller already on that host.
 */
export function platformPageUrl<P extends PlatformPage>(origin: string, page: P, ...[query]: PlatformPageQueryArgs<P>): string {
  const q = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value === true) q.set(name, '1');
    else if (value) q.set(name, String(value));
  }
  const search = q.toString();
  return `${origin}${PLATFORM_PAGES[page]}${search ? `?${search}` : ''}`;
}

/** The page declared at `pathname`, matched exactly, as the router's rows are. */
export function platformPageAt(pathname: string, pages: Record<string, string> = PLATFORM_PAGES): PlatformPage | undefined {
  return (Object.keys(pages) as PlatformPage[]).find((page) => pages[page] === pathname);
}

/** Whether the platform host's own router answers `pathname`: a page, or anything under `/auth/`. */
export function isPlatformRoute(pathname: string, pages: Record<string, string> = PLATFORM_PAGES): boolean {
  return platformPageAt(pathname, pages) !== undefined
    || (pathname.startsWith(`${AUTH_PREFIX}/`) && pathname.length > AUTH_PREFIX.length + 1);
}
