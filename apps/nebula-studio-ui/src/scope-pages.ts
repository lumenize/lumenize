/**
 * Our own pages on a scope's host, declared as Mesh declares the platform host's (`PLATFORM_PAGES`).
 * A page whose path holds a value names it with a colon, as a route does: `/setup/:app` is
 * `acme.lumenize.dev/setup/crm`. It imports nothing, so `scripts/audit-urls.mjs` loads it straight
 * into Node.
 */
export const SCOPE_PAGES = {
  /** What the host is for: an account's page, an app's Studio, or a Star's app. */
  main: '/',
  /** On an account's host alone: the wait for a new app of the account's, named by its slug. */
  setup: '/setup/:app',
} as const;
