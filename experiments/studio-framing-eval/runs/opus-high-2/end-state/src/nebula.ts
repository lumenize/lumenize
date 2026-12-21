/**
 * nebula.ts — the scaffolded bootstrap. The ONE framework file the Studio engine may
 * extend (per-type conflict resolvers, first-run resource bootstrap). Components
 * import `{ client, store }` from here; NebulaClient never appears in component code.
 *
 * The page names no scope: the client takes it from its first token, which the platform host's
 * refresh mints for this page's host. The Galaxy's serve injects `<meta name="nebula-scope">` into
 * the shell (the ontology version this app was built against, whether it is the dev Star, the
 * Studio origin a framed page reports to, and the build the page was served) and
 * `<meta name="lumenize-origin">`. This file passes the ontology version; the factory reads the
 * platform's origin, the Studio origin and the build itself.
 *
 * `main.ts` imports this file for the store it hands `@lumenize/ui`, so every page has a client,
 * the seed's included. `@lumenize/resources/frontend` is a private workspace
 * package (not on npm), so it is VENDORED into the container image at image build, and the
 * container's `/workspace` IS the Galaxy's source tree (a FUSE mount of the DO's VFS — there is no
 * push step).
 */
import { createNebulaClient, textMerge } from '@lumenize/resources/frontend';

interface NebulaScope {
  // ABSENT until a build lands an ontology. An app with no resources never needs one and boots
  // without it; a call naming one of the app's types rejects with InvalidArgumentError.
  ontologyVersion?: string;
}

function readInjectedScope(): NebulaScope {
  const content = document
    .querySelector('meta[name="nebula-scope"]')
    ?.getAttribute('content');
  if (!content) throw new Error('nebula-scope meta missing — serving layer did not inject scope');
  return JSON.parse(content) as NebulaScope;
}

const { ontologyVersion } = readInjectedScope();

// With no session, the factory sends a top-level page to log in and brings it back here, and a
// page framed in Studio tells Studio instead; `ready` rejects either way.
export const { client, store, ready } = createNebulaClient({ ontologyVersion });

// main.ts imports this module, so the app mounts only once `ready` resolves, with `client.claims`
// set. With no session the factory has already acted on it, and this module never finishes
// loading, so the app never mounts: every component may read `client.claims.sub` at setup.
await ready.catch(() => new Promise<never>(() => { /* never settles */ }));

// A recipe's pages are long-form writing, which the same person may edit from two devices.
// On a conflict, merge each page's text rather than let one device's writing replace the other's;
// the short fields keep this device's value.
type RecipePages = Record<string, string | undefined>;
client.resources.onTransactionResourceResolution('Recipe', (_id, resolution) => {
  if (resolution.kind !== 'conflict-pending') return;
  const server = resolution.server.value as { pages?: RecipePages } & Record<string, unknown>;
  const local = resolution.local.value as { pages?: RecipePages } & Record<string, unknown>;
  const base = (resolution.base.value ?? {}) as { pages?: RecipePages };
  const pages: RecipePages = { ...server.pages };
  for (const key of new Set([...Object.keys(server.pages ?? {}), ...Object.keys(local.pages ?? {})])) {
    pages[key] = textMerge(server.pages?.[key] ?? '', local.pages?.[key] ?? '', base.pages?.[key] ?? '');
  }
  return { kind: 'use-this', value: { ...server, ...local, pages } };
});
