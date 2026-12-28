# Mesh 1.0.0-alpha.1

**Status:** a holding file, like `roadmap-backlog.md` and [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), for what must be done or decided before `@lumenize/mesh` 1.0.0-alpha.1 is published. Not a build commitment as a whole: each item becomes a task file of its own, or joins one, when it starts. Work starts after Nebula pre-alpha ships and after [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) (Larry, 2026-12-05). It does not wait for [roadmap-on-demand.md](roadmap-on-demand.md), whose items start one at a time. It could start once pre-alpha shipped, since [mesh-is-built-on-the-scope-tree.md](archive/mesh-is-built-on-the-scope-tree.md) landed 2026-10-08, and the npm publish in [roadmap-pre-alpha.md](roadmap-pre-alpha.md)'s close-out waits for it.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number.

## Objective

**An adopter can install `@lumenize/mesh`, read its docs, and run a multi-tenant app on it without anything from Nebula.**

After `mesh-is-built-on-the-scope-tree.md`, Nebula runs on Mesh 1.0, but an adopter on their own would find routes serving Nebula's pages, scope deletions whose teardown only Nebula's Worker runs, website docs describing 0.26, and labels that only fit an app builder. RM33 to RM42 close that gap, and RM43 and RM44 change how Mesh's calls behave, which costs less before the first 1.0 publish than after. RM37, RM41 and RM42 must be decided before the publish, and the rest must land. There is no RM38: the Registry stays raw (`mesh-is-built-on-the-scope-tree.md` D13).

**No item here risks a schema change.** They are docs, configuration, and adopter-facing work Nebula does not need: adding a step that serves an adopter's login page changes what a route serves and nothing anyone stores. Anything that could need a schema change went into `mesh-is-built-on-the-scope-tree.md`, before the wipe (its § *What waits for mesh-1-alpha*). Every built app carries the Client's code, so an item here changes the wire, and the exports a generated app imports, only by addition.

## RM33: The website docs rewrite

**Goal:** `website/docs` describes Mesh 1.0, and the `@check-example` checker covers every page again.

- **What it rewrites:** `docs/mesh`, `docs/auth`, `docs/debug/index.mdx`, and the package table in `docs/introduction.md`, which still lists `@lumenize/auth` as current, `@lumenize/rpc` as the foundation of `@lumenize/testing`, and no row for Mesh's `/auth`, whose `@lumenize/nebula-auth` row was dropped when that package became it.
- **What it removes:** the checker exclusion `mesh-is-built-on-the-scope-tree.md`'s D8 adds to `website/scripts/check-examples.mjs` and `website/docusaurus.config.ts`, labelled `TEMP → target: the Mesh 1.0-alpha docs rewrite`. The run passes with it gone.
- **It lands before RM36 deletes `packages/auth`,** since `docs/auth` and `docs/debug/index.mdx` carry `@check-example` blocks that name its files.
- **It draws on § *Docs ideas*,** the running list at the end of this file.
- **What it teaches that 0.26 did not:** scoped and unscoped nodes, with `ScopedMeshDO` and `UnscopedMeshDO`; Mesh's `/auth` entry points; and the for-docs mini-apps' document nodes, which `mesh-is-built-on-the-scope-tree.md` ports as unscoped nodes with their own share lists.
- **The security page's admin checks come in both kinds** (Larry, 2026-10-08). `GatePairDO` is a scoped node named by its workspace, guarded by `requireDominionHere`, so another workspace's founder is refused by passage. `TeamDocDO` is unscoped: it records the workspace it is created in and checks `hasDominionOver` against it. `UserProfileDO`, named by a person's `sub`, is owner-only. The page shows the bare `scopeAdmin` bit nowhere as an admin check, since anyone who claims a workspace holds it there.

## RM34: Mesh's default auth UI

**Goal:** an adopter who supplies no pages still gets working ones.

- **Hosted pages on the platform host.** Login, magic link, signup, acceptance and consent, log out, and the Home picker. Every adopter needs them, because sessions live on the platform host (ADR-022) and no page in an adopter's app can set those cookies. They sit behind RM39's seam, so an app that supplies its own, as Nebula does with Studio's, keeps them.
- **An avatar-menu component for scoped pages.** Switch scope, pending invites, my profile, and log out, using `MeshClient`'s session. Home offers the same actions for a tab no page sent; Studio's avatar menu already opens *My profile*.
- **Open: what the component is built in.** Nebula is Vue, and an adopter may not be. Vue's `defineCustomElement` is one way to ship one component to both.
- **Open: theming.** Under ADR-020 a surface declares one theme, so an adopter's brand reaches these pages as configuration.

## RM35: Tier labels and tier count

**Goal:** an adopter can name the tiers for what their app is, and use fewer of them.

- **Decided:** Universe, Galaxy and Star, with `universeGalaxyStarId`, stay Mesh's names in code (`mesh-is-built-on-the-scope-tree.md` D18). What never varies is the guarantee: lateral movement is refused by construction.
- **Open: the labels people see.** Nebula's copy says Account, App and Tenant. "App" only fits an adopter who builds apps; a more common shape is an umbrella account whose second tier is a billing unit within it. How an adopter sets the labels is open, environment variables being one candidate. They are deployment configuration, never a value stored per scope, which would be a Registry column.
- **Open: fewer tiers.** Some adopters will ignore the lowest tier and run two. Whether that already works by never creating a Star, or needs Mesh to say so, is for this item to check.
- **Starts with an audit** of where Account, App and Tenant appear in copy, in Nebula and in Mesh's default UI.

## RM36: The npm deprecations, and `packages/auth` leaving the repo

**Goal:** a user of a retired package is told what replaces it, and `@lumenize/auth`'s source leaves the repo.

- `@lumenize/auth`, pointing at `@lumenize/mesh/auth`.
- `@lumenize/fetch`, which nobody runs in production; its suites are skipped, never deleted, in case streaming revives it.
- Larry runs `npm deprecate`, or says to. Checked by `npm view @lumenize/auth deprecated` and `npm view @lumenize/fetch deprecated`, each naming what replaces it.
- **`packages/auth` is deleted** (`mesh-is-built-on-the-scope-tree.md` D9), after RM33. Nothing outside it imports it by then. Its `test/e2e-email` is the only test that sends real mail through Cloudflare Email Sending, since Nebula and Mesh's browser Worker both use Resend, so it moves onto Mesh's auth with a `send_email` binding first.
- **The backlog's `## @lumenize/auth` section loses its package.** Each row moves to Mesh's auth or is deleted with it, among them the MCP OAuth row, the OIDC row, the verified-claims header row, the rotation-policy question, and *#sendEmail swallows a failed send*. `grep -nE 'packages/auth|@lumenize/auth\b' tasks/roadmap-backlog.md` finds the rows outside that section too.
- **The `LUMENIZE_AUTH_*` names go with it,** from `scripts/audit-test-mode.sh` and the guidance that cites them: `grep -rnE 'LUMENIZE_AUTH_' scripts .github .claude docs/adr` then finds only dated history.

## RM37: The version and the dist-tag

**Goal:** the publish puts 1.0.0-alpha.1 where an adopter expects it, and moves no other package by accident.

- **Lerna is in fixed mode**, at 0.26.0 in `lerna.json`, so moving Mesh to 1.0.0-alpha moves every public package with it.
- **`scripts/release.sh` runs `lerna publish from-package` with no dist-tag**, so 1.0.0-alpha.1 becomes `latest` unless this decides otherwise. The script's post-publish check reads `dist-tags.latest`, so an `alpha` tag would change it too.
- **The release notes present the model, not a diff from 0.26.0:** we learned a lot building Nebula and decided its model should be Mesh's core, and here it is (Larry, 2026-10-09). No package has an adopter we know of, so no break is listed (`workflow.md` § *Releases*).

## RM39: The app supplies its auth pages and its product content

**Goal:** an adopter's app shows its own pages and its own name, and Nebula's still show Nebula's (`mesh-is-built-on-the-scope-tree.md` D17 and D19).

- **Each page in `PLATFORM_PAGES` (`packages/mesh/src/auth/platform-pages.ts`) serves a step the app supplies,** the way the facade subclass supplies `scopeLifecycleHooks`, and Nebula's step serves Studio's auth app (`mesh-is-built-on-the-scope-tree.md` § *What stays Nebula's*). RM34's default sits behind the same seam.
- **Nebula's product content becomes configuration:** `POST /auth/coming-soon` and its tags, the agent's profile seed and `sub`, the email sender's app name and `from` address, and the galaxy cap, `MAX_GALAXIES_PER_OWNER` with `GALAXY_CAP_MESSAGE`. Nebula passes today's values, so nothing it shows changes.
- **Debug namespaces that name Nebula, `nebula-auth.*` and `nebula.scope.teardown` among them, take Mesh's `lmz.mesh.*` form,** and every test that asserts a zero count on one is mutation-checked again, since a renamed namespace turns that assertion vacuous.
- **Open: one configuration mechanism for all of them.**

## RM40: Mesh tears down a scope itself

**Goal:** deleting a scope wipes its nodes without the adopter writing the loop.

- **Today the facade subclass's `scopeLifecycleHooks` runs it,** in `apps/nebula/src/scope-lifecycle-hooks.ts`, with `rawRpcStub`, `isOrderedReset` and a tier-to-binding table of its own.
- **Mesh takes the generic half.** Ordering a certificate stays the app's hook (RM42).
- **The tier-to-binding table is the routes marked `hosts` in the app's `defineRoutes`** (built 2026-10-09 by `archive/mesh-gateway-routes-client-calls.md`): `hostedUpgrade` no longer takes a table, and `TierBindings` lives only in Mesh's test support. Teardown can read the same declaration, so no adopter passes the table twice.
- **Proof:** a scope deleted in a Worker built only from Mesh's exports leaves its nodes empty, and the test goes red when the loop skips a tier.

## RM41: Safe defaults for test mode and Turnstile

**Goal:** an adopter cannot ship test mode, or a login with no bot check, by accident.

- **Test mode is one binding.** The Registry's `#isTestMode` and the facade read only `NEBULA_AUTH_TEST_MODE` (renamed `AUTH_TEST_MODE`), and in test mode `#deliverMagicLink` returns the link in the response. Nebula's guard is `scripts/audit-test-mode.sh`, which no adopter's repo runs, and `@lumenize/auth`'s second factor leaves with RM36. One option: `/auth` refuses test mode on an `https:` origin.
- **Turnstile skips silently without its secret,** warning only under `DEBUG`, and its widget lives only in Studio's `LoginScreen.vue`. Either RM34's default page renders the widget, or the docs say the check is off until configured.
- **Decide both before the publish,** and update the backlog's test-mode second-factor row and its Turnstile rows to match.

## RM42: An adopter's hosts and certificates

**Goal:** an adopter knows how a Client reaches its scope's node without Nebula's certificate machine.

- **A Client reaches its host node through its page's own host.** It upgrades at `wss://tenant1.crm.acme.lumenize.dev/gateway/alice.9f2c41aa`, and `hostedUpgrade`, which the app's `fetch` handler calls, routes it to the node that host spells, by the route `defineRoutes` marks `hosts` for that tier. Under ADR-021 every Galaxy has hosts of its own, for which Nebula's `certificate.ts` orders a pack.
- **Open: a certificate hook, or a Mesh default.** Every scope's page needs a host that serves TLS, so an adopter running Mesh's tiers needs certificates for them. The path-routed upgrade that once avoided that was deleted with `hostFromHostname`.
- **Nebula's Galaxy keeps its own certificate machine and the state it stores,** whatever Mesh offers adopters, so nothing here migrates a Galaxy.

## RM43: Durable calls

**Goal:** a call that must happen survives what loses one today, a page's reload or a node's reset, so Mesh delivers the way an actor system with reliable delivery does (Larry, 2026-10-13). The design, and what the reload detour found in the code, are in [on-hold/mesh-call-durable.md](on-hold/mesh-call-durable.md), which comes off hold to land before the publish.

- **The reconnect half is decided already:** `roadmap-backlog.md` § *Lumenize Mesh*'s receipt for every call, which has a Client resend a call its socket lost.
- ⚠️ **The rule in § *Objective* binds it as it binds every item here:** it changes the wire, and the exports a generated app imports, only by addition.

## RM44: What a call between nodes returns, and what it throws

**Goal:** decide whether a `@mesh()` method is held to the rule [ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) sets for a Client's methods (Larry, 2026-12-01).

- **The rule, for a Client:** a write resolves only when it committed, a read resolves with what the caller may see, and everything else rejects with an Error.
- **A node's result handler already receives the same split,** the value or the Error. So the rule carried down would read: a `@mesh()` method returns a value only when it did what was asked, and throws otherwise.
- **Today some return a value that says no.** The plane's `transaction` returns `permission-denied` for an op, and the Client turns that into its own answer. The Client's half is `tasks/archive/nebula-client-resolves-its-outcome-or-rejects.md`, built on 2026-12-02, and this item waits until it has been used.
- **`raw-comm.md` § *Errors over raw Workers RPC* advises the opposite for raw RPC:** a typed result for an expected refusal. Its reason was that a throw lost detail on the way back, which is much less true since `enhanced_error_serialization`, so that advice is worth reading again with this item.
- **`callAsync` accepting `onErrorOnly` is not this item's.** `tasks/archive/nebula-client-resolves-its-outcome-or-rejects.md` took that option out of its type, since a `callAsync` sent with it can never resolve.

## Docs ideas

A running list of examples and explanations worth a place in the Mesh 1.0 docs, added as they come up. RM33 draws on it.

- **`defineRoutes`: a Client reaches only what its app declares** (`archive/mesh-gateway-routes-client-calls.md`). One declaration at module scope names every binding a Client may call, a scoped node by its tiers, an unscoped node, a Worker; the route marked `hosts` is where a page's socket opens. Show a Client naming the Registry, refused at its own host before anything wakes.
- **Create on first write, for a node a Client can name by id** (same task). A `DocumentDO` named by a UUID builds its tables at its first admitted write, as `Profile` does, so an id a Client invents leaves nothing; until then a read answers from a constant.

- **A Client that adds its own incoming calls, layer on layer** (from `mesh-is-built-on-the-scope-tree.md` D6 and D20). `MeshClient` carries the session; `NebulaClient` extends it, composes `ClientResources`, and declares the five push methods the server calls, each a top-level `@mesh()` method forwarding to it; `StudioClient` extends that with outgoing calls only, posting to the chat and uploading a picture; until 2026-10-15 it also took the Galaxy's build push, which a `ServedBuild` subscription replaced. It shows an adopter where a Client's incoming calls live: on the class a page builds, each a top-level `@mesh()` method.
- **Scoped and unscoped nodes, with `Profile` as the unscoped example** (D7, D14). A Star `acme.crm.tenant1` is guarded by passage; a `Profile`, named by its `profileId`, runs no passage check and lets each method decide, its public reads open and its writes checking owner-or-admin.
- **A document shared across organizations, as a Google Doc can be** (`mesh-is-built-on-the-scope-tree.md` § *Scoped and unscoped nodes*). One `DocumentDO` per document, named by an id, is an unscoped node. A guard on `subscribe` checks its own share list, and it checks the list again before each push, since the host receiving that push checks nothing for an unscoped sender. The page warns before a share leaves the owner's organization.
- **Two conventions for a composed capability.** On a server node, one `@mesh()` getter gates the composed `Resources` and callers chain through it, `ctn<Star>().resources.transaction(…)`; on a Client, the incoming calls are top-level `@mesh()` methods (D6).
- **Running a block as one of a node's principals: `lmz.asSystemPrincipal`, `lmz.asAgentPrincipal` and `lmz.actFor`** (`archive/nebula-app-creates-its-nodes.md`, Larry 2026-12-04). Each builds the claims a block runs under, and no other code writes `originAuth`. Show the Galaxy `acme.crm` reaching its Star `acme.crm.dev` by dominion as `system:acme.crm`. Say that a system-principal block runs only the node's own bookkeeping, never work a caller asked for. Agent chat as a capability any app includes (`roadmap-backlog.md` § *Other Nebula backlog*) lands first, and may move these calls out of the Galaxy.
