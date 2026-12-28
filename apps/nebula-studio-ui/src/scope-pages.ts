/**
 * Our own pages on a scope's host, declared as Mesh declares the platform host's (`PLATFORM_PAGES`).
 * It imports nothing, so `scripts/audit-urls.mjs` loads it straight into Node.
 */
export const SCOPE_PAGES = {
  /** What the host is for: an account's page, an app's Studio, or a Star's app. */
  main: '/',
} as const;

export type ScopePage = keyof typeof SCOPE_PAGES;
