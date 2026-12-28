---
paths:
  - "apps/nebula-studio-ui/**"
---

# UI Routing — the URL is read in one place and written by one function

[ADR-017](../../docs/adr/017-the-url-is-the-view-state.md) says WHAT rides the URL. This file says how,
so that there is one way.

**`apps/nebula-studio-ui/src/view-state.ts` is the ONLY file that touches `location`, `history`, or
`popstate`.** A component MUST reach the URL through what it exports and nothing else:

- **`viewState`** — the URL as a reactive view-state object; read it with `computed`. It is the only
  reader, so every screen in both SPAs (Studio and the auth screens) agrees on what the URL says.
- **`navigate(patch, { replace })`** — the only same-document writer. History API, so no request and no
  reload; opening pushes an entry so Back closes; closing goes back over an entry this page pushed.
  Our own `pushState` fires no event, which is why this writer updates `viewState` itself and one
  `popstate` listener covers the browser's own moves — two paths in, one reactive source out.
- **`pageQuery(page, name)`** — a value this page's own URL carries, by the name the page declares for
  it: `pageQuery('login', 'return_to')`.
- **`takeToken(page)`** — the token of the emailed link a page was opened with, `takeToken('signup')`.
  Reading it drops it from the URL in place, with no history entry, so no page can read one and leave it
  there. `pageQuery` does not take that name.
- **`leaveTo(url, { replace })`** — the only cross-document move (into an app, to login, to Home). A
  full load on purpose: a different scope is a different socket and token, and the auth screens are a
  different bundle. It exists so those moves stay visible and countable. `replace` drops the page being
  left from the history, for a page nobody should come Back to: a wait that is over.
- **`platformUrl(page, query)`, `scopeUrl(scope, { page, dialog })` and `personaUrl(scope, persona)`**
  — spell another page's URL. The first two take a declared page's name, never a path (below). The
  host is the scope (ADR-021), so on `lumenize.dev`, `scopeUrl('acme.crm')` is
  `https://crm.acme.lumenize.dev/`, and `personaUrl('acme.crm.dev', 'mary')` is the host of the
  persona's own tab, `https://mary--dev.crm.acme.lumenize.dev/`; `pageScope` is the scope this
  page's own host spells.

**A page is declared once, and a link names it.** The platform host's pages are `PLATFORM_PAGES` in
`packages/mesh/src/auth/platform-pages.ts`, which the Worker's router, the dev server and the screen
table in `src/auth/routes.ts` are all made from. Our own pages on a scope's host are `SCOPE_PAGES` in
`apps/nebula-studio-ui/src/scope-pages.ts`. A new page MUST be added to the list of the host that serves it.

- **A link MUST name its page**, and MUST NOT spell its path: `platformUrl('logout', { everywhere: true })`
  is `https://platform.lumenize.dev/auth/logout?everywhere=1`. A page declares what it reads from its
  query in `PlatformPageQuery`, so a value the page never reads does not compile either, and the page reads it back through `pageQuery`.
- **A page whose path holds a value is declared with its place marked,** `setup: '/setup/:app'`, and a
  link hands the value over: `scopeUrl('acme', { page: 'setup', app: 'crm' })` is
  `https://acme.lumenize.dev/setup/crm`. `setupApp(pathname)` reads it back. It answers `null` for
  anything that is no slug, since the page spells a host from it.
- **A dialog opened by a link is named the same way:** `scopeUrl('acme.crm', { dialog: 'app' })` is the
  app's page with its settings open.
- **A URL the server hands over is the exception.** A link's `redirect` goes to `leaveTo` whole.

**The module stores nothing.** Where a person was when they left for a login rides the login's
`return_to`: the page names itself, the login page hands it to `email-magic-link`, which checks it and
stores it with the link, and the link's page sends the person back.

`npm run audit:urls` (in `apps/nebula-studio-ui`) is the proof, and MUST run after touching routing. It fails on each of these:

- **A touch of the URL outside `view-state.ts`:** any read of a `location` part, the host and origin included, any `location` or `history` move, and any `popstate` listener.
- **An address of ours written as text where a link goes:** a path from the root, whether or not a page is declared there, or an address on our own domain. A link goes in an `href`, in an argument of `leaveTo`, `platformUrl` or `scopeUrl`, and in a move of `location`. The compiler cannot see `href="/auth/login"` in a template, or in the HTML `apps/nebula/src/serve.ts` writes. This check also reads the client code that sends a page to sign in or out. A `fetch` to a route is no link, so it is left alone.

`@lumenize/ui` is built into Studio's bundle and a generated app's alike, and no `view-state.ts` serves both, so the audit does not read it. Its one touch of `location` is `ToastList.vue`'s `location.reload()`, which loads the same URL again. A shared component MUST NOT read or move the URL any other way.

Vue Router is held until routes multiply — a dependency for a few `/auth/` pages and a few query
flags (`workflow.md` § *Dependencies*). The module is the pattern until then, and a generated app is the
likelier first adopter, since the codegen model knows the router cold.
