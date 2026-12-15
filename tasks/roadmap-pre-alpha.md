# Nebula — Pre-alpha (master plan)

**Status (2026-11-18):** production, `nebula.lumenize.com`, was last deployed on 2026-07-06. Everything built since waits for a wipe and redeploy (§ *RM50: The wipe*), so production is no evidence of current behaviour. The first invite waits on § *What remains*. The wipe need not.

**Goal:** ~4–5 pre-alpha users — Larry's friends, family and business partners ("users," not "partners") — building their own data-bound, multi-user apps on a deployed Nebula, exercised through personas, with enough instrumentation for near-daily conversations as they build.

**How to read this file.** § *What remains* is the plan, in order. Each section after it holds what one item needs and has no task file for yet. Once a task file exists it is the authority, and this file keeps one line. Built work is one line in § *Shipped*. Work deferred past pre-alpha is not tracked here: it lives in `tasks/on-hold/` and [roadmap-backlog.md](roadmap-backlog.md). Task files are written one at a time and archived when built.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number. RM45, RM46, RM48, RM49 and RM53 are in § *Shipped*.

## What remains

**The first invite is the line that matters, not the wipe.** Until someone is invited, production holds only Larry's test data, so wiping it again costs a redeploy and re-entering its secrets (§ *RM50: The wipe*). *Gate* says what a row needs:

- **`data`** changes a stored shape. It lands before the wipe, or production is wiped again after it.
- **`deploy`** only needs to reach production, by any deploy, before the first invite.

**Before the wipe, or wipe again after it:** the rows gated `data` below.

**Before the first invite, in this order:**

| # | Item | Specified in | Gate |
|---|---|---|---|
| RM51 | **Shared pages** — a new founder is asked for the account's name on the account's page and for the first app's in Studio, Galaxy create asks for each later app's name, Studio shows each account's and app's name and picture, and each page decides whether an app forwards to ours or runs its own | § *Shared pages*. The names are [nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md) | deploy |
| RM52 | **Denied access shows in the app** — a generated app shows what a subscriber cannot read and who can grant it | § *Denied access in generated apps* | deploy |
| RM54 | **Generated apps are pure Vapor** | [generated-apps-are-pure-vapor.md](generated-apps-are-pure-vapor.md) | deploy |
| RM334 | **A subscription made in code goes away with its component** — a raw `client.resources.subscribe` call made in a component's setup is released when the component goes away, as a store read is | § *RM334: A subscription made in code goes away with its component* | deploy |
| RM338 | **A deleted resource is found by a query** — a filter may name `'meta.deleted': true`, the host answers it on the query's path, and `subscribeSnapshots` and `querySnapshots` go | [a-deleted-resource-is-found-by-a-query.md](a-deleted-resource-is-found-by-a-query.md), Pass 1 drafted 2026-12-15. § *RM338: A deleted resource is found by a query* holds what was decided before it | deploy |
| RM47 | **Use the turn record** — Claude Code reads turns back from production, and the first invite waits on it reading one | § *RM47: Use the turn record* | deploy |

**Why this order.** The riskiest goes first, and risk here is unresolved design, not hard implementation (Larry, 2026-09-02). Our hosts' lifecycle hooks went first, so the Galaxy dropped its seed before the query change built on it (Larry, 2026-11-22). The query change followed, since its open questions were the most unresolved design left, and denied access renders what it decided a caller without `read` is answered. The org tree's history is next, placed there by Larry on 2026-11-24. An app's `onNewOntologyVersion` hook comes after it, so a generated app can name its own nodes in the queries the change introduced. Resource calls that name their mesh node come before Shared pages, whose app page reads its account's name from the Universe (Larry, 2026-12-03). The `computed()` fix comes before Vapor, so Vapor builds on a store whose every read subscribes. RM47 comes last because its check reads a turn back from the deploy itself.

**The first invite waits on both tables, and on RM47 reading a turn back from production.** Larry then sends ~4–5 users a link to Universe Signup. Each signs up for a Universe of their own, and he recommends their name or nickname as its address. Each has a first-app idea chosen for them (Sydney: secret santa with a wishlist).

**What needs users waits for them, in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md):** the superuser join scenario (RM18), the feedback loop (RM19), data-bound generation (RM20), the model's own findings (RM22) and the preview's error channel (RM23).

**Cheap before invites, and never a gate.** Each has a backlog row with its reasoning. They are listed here because the chance closes once someone other than Larry reads the output:

- Typed errors from the scope and admin gates, so "it's broken" can be told from "you were refused": [roadmap-backlog.md](roadmap-backlog.md) § *Nebula*, the bare-`Error` row.
- `@lumenize/structured-clone`'s error rehydration and its published doc caveat: [roadmap-backlog.md](roadmap-backlog.md) § *Lumenize Mesh*, the `globalThis` row.
- A runtime verify step for the codegen loop: [roadmap-backlog.md](roadmap-backlog.md) § *Nebula*, the runtime-verify row.

**Close-out, after pre-alpha ships.**

- 👤 **Larry hand-reviews ADR-011 onward.** Its inputs are in § *ADR hand-review*.
- **Mesh 1.0.0-alpha.1 ships** before the npm publish. [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) holds what an adopter needs that Nebula does not.
- **npm publish** from merged `main`, with `/release-workflow`. No package has been published from this branch yet.
- **`pre-alpha` becomes `alpha`:** a PR from `pre-alpha` to `main`, a release, then a branch `alpha` off `main`. An open draft PR from `pre-alpha` to `main` gives continuous CI until then.

---

## RM47: Use the turn record

**Claude Code reads turns back from production, and the first invite waits on it reading one.** This section was titled *Capture live* until 2026-11-18. Every turn was stored by then, so what remained was reading the record.

**What is recorded.** Each agent `Message` carries a `codegen` value object: `sourceCommit`, captured before the loop writes, so a prompt can be replayed from the code it started on; `stop`, how the turn ended; and the paths it wrote. With [archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md), each round of a turn is a `Round` Resource holding its tool calls, and a turn cut off at its deadline ends in a `Message` whose `codegen.stop` is `deadline`. `codegen.stop` is the record of how a turn ended, so `Message.status` needs no terminal value of its own.

**Before the first invite: read a turn back from production.** After the deploy, one turn runs on production, and Claude Code reads back its `Message` and its `Round`s. `apps/nebula/harness/prod.ts` signs in to production and lists the Universes, then stops; the read extends it, and `apps/nebula/harness/lib/turn-calls.ts` already reads a turn's calls from its rounds on a local stack. It runs under Larry's superuser login, which holds dominion on every host (§ *Building blocks that exist*), so the same read reaches any tester's Galaxy with no impersonation. It writes a local JSON corpus that Claude reads to answer Larry's questions about how a user's builds went. It is local tooling inside the harness and never rides a deploy.

**A notice to Larry when a turn ends badly.** The Galaxy knows as the turn ends. A turn past its deadline and a turn that throws already log at error level, so each raises a Workers Issue. A turn that stops on `max-depth`, `loop-detected` or `build-unavailable`, or whose last build had findings, ends through the loop's own commit and logs nothing at error. One error-level line there, naming the Galaxy and the stop, covers those, so no sink of ours is built. Whether an Issue can then reach Larry as an email or a push is still to check. With four or five testers, hearing of a stuck turn within the hour is most of what stepping in live would buy.

**Later uses of the same record are in fast-follow:** the daily digest (RM19), the model's own findings (RM22), and the nightly replay loop, which runs testers' turns against the bench in [on-hold/offline-prompt-harness.md](on-hold/offline-prompt-harness.md).

⚠️ Design consideration: after a turn ends badly, the Galaxy could run the next one on a stronger model, through the AI Gateway. It is the same agent on another model, and no second participant. That is routing, not a use of the record, so it is not owed here; the notice above is what tells us how often it would have helped.

## Denied access in generated apps

**A page that cannot read a node is refused, and a page that loses `read` has its subscription end, so an app with no UI for the refusal shows nothing where the data would be.** The first design answered each resource on its own: Bob saw 20 of a project's 21 tasks, and nothing told him one was missing (Larry, 2026-09-28). For a query, Larry reversed that on 2026-11-20 ([archive/nebula-query-upgrade.md](archive/nebula-query-upgrade.md) § *Decisions*, D6): a query is checked only at the node it names, so a denial is all or nothing. On 2026-12-02 ADR-026 made every subscription reject as a one-time read does, since resolving gave no partial answer, only a page that looked like it worked ([nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md) § *Decisions*, D33 to D36).

This item settles:

- **What a generated app shows.** A subscription the person cannot read rejects its `ready` or its `snapshot` with `PermissionDeniedError`, whose `nodeId` names the node. One that loses `read` later ends, holding that Error as its handle's `readError`. A store entry holds it as `readError`, and so does the value `store.query` hands back for a query. The app shows the refusal where the data would be. It names what is missing, and who can grant it: the people holding `admin` at the nearest node at or above it. Nothing asks again by itself. Once an admin grants access, the page gets the data by subscribing again, as a reload does (`grant-needs-a-new-subscribe` drives this). Who to name when no admin is found, and how the request reaches them, are open in [on-hold/request-access.md](on-hold/request-access.md). This item needs only enough of that for the app to point somewhere.
- **What Studio's guidance says.** The model builds that UI by default, without being asked. Each piece lands where `studio-guidance.md` places it. The convention is in `apps/nebula/platform/AGENTS.md` § *Rules for the code you write*, and the reference with its example is in `api-reference.md` § *Show the refusal, and offer to ask*, both since 2026-12-02. A procedure in a skill is still open.

## Generated apps are pure Vapor

**[generated-apps-are-pure-vapor.md](generated-apps-are-pure-vapor.md) holds the design.** A generated app mounts with `createVaporApp`, the build compiles every component as Vapor with no word in the file, icons are compiled into Vapor components at build time, and the build refuses what the Vapor compiler lets through in silence. Its gate is `deploy`: no stored shape changes, and a Workspace seeded before it is nobody's but Larry's.

## Shared pages

**The pages several builds touch — Universe Signup, Galaxy create and login — are one item** (Larry, 2026-09-16). It does the following:

- **It names accounts and apps**, as § *Scope full names* describes.
- **It decides, page by page, how a user-developer's app reaches each one.** The default is that the app forwards to our page with `return_to`. The alternative is a page of the app's own, which posts what it collected to the platform host, gets a one-time token back, and navigates on with it to the platform host, which finishes the way login does. Which pages get the custom kind first is this item's call, and the custom kind may land after pre-alpha.

[nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) caps the slugs these pages collect at 30 characters, and names the one `POST` ADR-022 would need to admit for a custom page.

### Scope full names

**[nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md) holds the design, and is built and archived.** An account's or app's name, picture and description are one Resource, on a node slugged `about` by convention, which each host's `onStart` creates, which everyone with passage reads through a grant to `anyone` there. Its gate is `deploy`: a start creates the node in a tree that already exists, and a page that finds no name asks the next admin who opens it, so a scope created before it is named the same way as a new one.

## RM334: A subscription made in code goes away with its component

**A handle from `client.resources.subscribe`, `subscribeQuery` or `subscribeSnapshots` is tied to nothing today, so a component that takes one and never disposes it holds its subscription until the tab closes** (Larry, 2026-12-12). The host then sends that tab a message for every commit that touches it. A store read has no such gap: the store factory releases it when the component's effect scope ends, after `unsubscribeGraceMs`.

- **The fix.** A raw subscribe call made while a Vue effect scope is active releases its handle when that scope ends. The store factory in `packages/resources/src/frontend/create-nebula-client.ts` adds this, since the Client itself has no Vue dependency. A handle disposed by hand first is unaffected, since dispose is idempotent.
- **What stays manual.** A call made outside any scope, and a call made after an `await` in setup, where Vue has no active scope, as with its own `watch`. `website/docs/nebula/coding-your-ui.md` says so, and its listing example reads the store or drops its hand-written `onBeforeUnmount`.
- **Checked by** a component that takes a raw handle in setup and unmounts: the host holds no row for it afterwards.

## RM338: A deleted resource is found by a query

**A page finds a type's deleted resources through a call of its own today, `subscribeSnapshots({ typeName: 'Deal', nodeId: 'sales', deleted: true })`, and the host answers it on a path of its own** (Larry, 2026-12-15). A filter that names `meta.deleted` is refused. The path differs from a query's. Its whole read takes each resource's latest tombstone when a page is read, where a query's is as of one moment. A held one is read whole whenever any node was written, where a query works out what entered and left. It is in pre-alpha because an invited builder's app would start to call `subscribeSnapshots`, and removing a call is harder once an app depends on it.

- **The fix on the host.** The query path asks what a resource was at a moment by finding the version whose span covers it. A tombstone has zero length, so no span covers one. The path asks instead for the resource's latest version at or before the moment: a tombstone means deleted then, and anything else is current then. `deleted` becomes one more thing a filter matches, false unless the filter says true. `#catchUpListing`, `#readDeletedPage` and `#listingHolds` go.
- **The fix for a page.** `subscribeQuery({ typeName: 'Deal', nodeId: 'sales', filter: { 'meta.deleted': true } })` holds the deleted deals under `sales`. It can carry other conditions, such as deleted deals over an amount, which the old call could not. `subscribeSnapshots`, `querySnapshots`, `listingOf` and `refuseListing` go, and `query/fields.ts` stops refusing `meta.deleted`. `meta.validTo` stays refused.
- **Not yet checked.** What a first read of tombstones costs on `idx_Snapshots_deleted` once it is as of a moment. Whether a filter that names `'meta.deleted': false` is allowed or refused as noise.
- **What changes with it.** `website/docs/nebula/api-reference.md` and `coding-your-ui.md`, the scenarios `client-outcome`, `tree-change-moves-lists` and `catch-up-keeps-failing`, and `packages/resources/test/deleted-listing.test.ts`.
- **Comes before [a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md),** which then names only queries and resources by id in a batch. Its task file is [a-deleted-resource-is-found-by-a-query.md](a-deleted-resource-is-found-by-a-query.md).
- **Checked by** a `/live` scenario in which a deal is deleted and undeleted: it leaves the open-deals query and enters the deleted-deals query, then goes back, in the deleting tab and in a second person's.

## RM50: The wipe

**A worker-delete from the Cloudflare dashboard, then a redeploy.** Every database is created fresh. The runbook is [archive/do-exports-and-toolchain-upgrade.md](archive/do-exports-and-toolchain-upgrade.md) § *Phase 4*, not the surrogate-sub file's older narration, which is written for `migrations` and was superseded when the config moved to declarative `exports`.

**Production's next deploy has to be a wipe, never an upgrade in place.** Built work rewrote stored shapes on the understanding that nothing in production would carry the old ones: the identity model's collapsed `REGISTRY_MIGRATIONS` baseline, `Snapshots.recordedClaims`, and `subscriptions.ts`'s migration edited in place.

**Free schema surgery lasts until the first invite, not until the wipe.** Until then production holds only Larry's test data, and a dashboard worker-delete takes the Worker's secrets with it, so a second wipe costs a redeploy and re-entering secrets. After the first invite, it costs users their data.

**So the wipe can come as soon as the builds in flight land.** A `data` row that lands after it means wiping again. Going early lets Larry use production on its real hosts, and proves this runbook's outward-facing steps on `lumenize.dev` before anyone depends on them. The plan's old rule of one wipe dates from July, when the aim was to fold the auth foundation's wipe into everyone else's. It was never about users.

**At the wipe:**

- **Secrets.** `deploy.sh`'s preflight refuses to deploy without `AUTH_BOOTSTRAP_EMAIL`, the JWT key pair, `RESEND_API_KEY` and `CERTIFICATE_API_TOKEN`, and prints the command for each. `AUTH_BOOTSTRAP_EMAIL=larry@lumenize.com, claude@lumenize.io` seeds the superusers: Larry, and Claude acting as itself (Larry, 2026-10-03). Claude acting on Larry's behalf waits for the consent-gated support session in [roadmap-backlog.md](roadmap-backlog.md) § *Other Nebula backlog*.
- **Production's JWT pair and certificate token are its own, set only as its secrets and never copied from `.dev.vars`.** A shared key pair would let an admin token minted on the test target or a local stack verify in production, and `.dev.vars` holds the test zone's certificate token, which would order packs on the wrong zone ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) § *Decisions*). Every other value still comes from `.dev.vars`. What stays open on email is in [roadmap-backlog.md](roadmap-backlog.md) § *Nebula Auth*, the Resend rows.
- **DNS and certificates, after the worker-delete.** Production's `CERTIFICATE_ZONE_ID` var, and proxied `*.lumenize.dev` and apex records on `lumenize.dev`, whose Advanced Certificate Manager has been on since 2026-09-11. The same step gives `lumenize.dev` a null SPF record (`v=spf1 -all`) and a `p=reject` DMARC record, since the zone sends no mail and goes live here. Each of these is outward-facing ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) § *Constraints* has the test zone's matching list).
- **The Galaxy's container application is created here, under the `durable_object` scheduling policy.** Production has never had one: its last deploy predates the Galaxy.
- **`wrangler containers delete` the retired `nebula-devcontainer` application**, still listed on the account on 2026-10-08. A dashboard worker-delete removes Durable Object namespaces and leaves container applications.
- **Smoke test:** a login against real Workers KV, then a refresh from another colo. A KV miss falls back to the registry's `RefreshTokenIndex`, which is a live path on purpose.

## ADR hand-review

After pre-alpha ships (Larry, 2026-09-02). Reviewing is not ratifying, and no ADR is ratified until after launch. ADR-010 was the last one Larry reviewed closely by hand. His standing read narrows the pass: ADR-015 is solid and is kept current as we go, 012 and 013 have settled, and the rest are what the pass is for. Its inputs:

- **The coarse-grained access model has no ADR of its own.** Its best statement is frozen at [archive/nebula-identity-data-model.md](archive/nebula-identity-data-model.md) § *The invariant* and § *Settled*. Decide what lifts into an ADR or a rule, and whether ADR-012 shrinks back to visibility once an access ADR owns "a profile is never an input to authorization".
- **008, 012, 013 and 015 each cover one facet of one model.** Should they stay separate ADRs or become one?
- **008, 009 and 013 carry dated amendment notes**, against `docs/adr/README.md`'s forward-facing discipline. Decide per file, and write any carve-out into the README. ADR-009's note may earn its place, since it stops sessions citing a withdrawn latency figure.
- **ADRs written before November 2026 are wordier than they need to be**, and the pass is a good time to reword them (Larry, 2026-11-12).

---

## Where pre-alpha sits

- **Pre-alpha, this file:** user-developers build data-bound multi-user apps, which they and we evaluate through personas. There is no real third-party end-user signup and no migration testing, since users have the wipe.
- **Alpha:** the publish path for real use, plus data migration. Writing migration code is easy. Testing it is the hard part, and probably needs Star branching (`tasks/icebox/branches.md`).
- **Beta:** automated testing, to near production-ready. Then production.

**The turn record is where involvement and feedback meet.** Every turn is stored from the first one. Involvement runs through the wipe (RM50) to the first invite, which waits on RM47 reading a turn back from production. Feedback reads the same record, in RM47 and in fast-follow RM19.

**Pre-alpha users are Universe admins.** Each signs up for a Universe of their own through a link Larry sends, and so is its admin. Each picks the address, for which Larry recommends their name or nickname, and is asked for the account's and the app's name on its own page ([nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md)). This shrinks the security story, because acting as anyone beneath you is not an escalation. The cleanup it leaves, dropping `AuthorizedActors` for admins-only, is [on-hold/delegation-hardening.md](on-hold/delegation-hardening.md). Signing up creates the first app, at an address the user picks, so no starter Galaxy is provisioned for them (Larry, 2026-12-06).

**What that leaves unproven:**

- **Tenant isolation.** With every user a Universe admin, "pre-alpha worked" says codegen and in-app multi-user work. It says nothing about the boundary between Galaxies.
- **Cost.** A ceiling is set and Larry watches the Cloudflare dashboard. A spend line in the digest would be nice to have.

**A Durable Object class added, renamed or deleted is a migration forever.** That has been true since the first production deploy on 2026-06-26, and the wipe resets it only once.

## Building blocks that exist

The code is the authority for each of these, so do not re-derive them.

- **A superuser** holds an ordinary membership at the reserved platform scope, `PLATFORM_SCOPE`, which is the root of the scope tree. Dominion everywhere is then the downward rule applied from the top: one branch inside `isAtOrAbove`, and no special case at any call site. `superuser-front-door.ts` and `superuser-end-to-end.ts` drive it.
- **Impersonation** is one mint endpoint, reached from the client as `NebulaClient.impersonate`. It writes an RFC 8693 `act.sub` chain and is audited. Fine-grained checks key on the minted token's `sub` and never on `act`, so an impersonator gets what the person they impersonate has.
- **A galaxy-tier invite mints a membership at the galaxy and a second at its `.dev` workspace.** The invitee signs in at the galaxy, and one acceptance takes up both. The workspace membership's admin bit is the inviter's dominion verdict, so a peer's invite enrolls the invitee without it. See `issueInvites` in `packages/mesh/src/auth/auth-registry.ts`; `four-party-chat.ts` drives it.
- **Listing every user** is the Registry's job (`AuthRegistry`), the singleton that holds the global index from email to scope.
- **The passage step** is `requirePassage(name, claims)` in `packages/mesh/src/scoped-mesh-do.ts`, which `ScopedMeshDO` runs on every call. It is the one audit point on every scoped node, and what lets turn-log inspection and a support engineer read, write and administer anywhere with one identity.

## Open decisions

1. **A second wipe between pre-alpha and alpha.** An option kept open, not a plan (Larry, 2026-08-24). Before it, stash each user's Workspace repo, which holds the code and the ontology's git history, and the codegen corpus: the Galaxy's `Message`s with their `codegen` value objects and their `Round`s, the record RM47 reads. Then wipe and restore. Their `.dev` data is lost, and we say so up front. Identities are minted again on re-invite, and stamped attribution degrades to display-only. It eases the squeeze on structural work without licensing deferral, because every wipe spends user goodwill.

## Links

- **Engine design**, reference only: `tasks/reference/agentic-engine-design.md`. Dev and publish flows: `tasks/reference/dev-flows.md`.
- **Fast-follow**, picked up on demand after the core: [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), where each item carries its own trigger. Two files follow it, each with a branch of its own (Larry, 2026-12-05): [roadmap-agent-generalization.md](roadmap-agent-generalization.md), then [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md). Outside-world connectivity has its own design file, [outside-world.md](outside-world.md).
- **Deferred out of pre-alpha:** `tasks/on-hold/`. Each file's status line says why it waits and what would bring it back.
- **The live harness.** Local runs use `apps/nebula/harness/`, through the `/live` skill and the `live.md` rule. Production is driven and read through `apps/nebula/harness/prod.ts`, with standing authorization when Larry asks; writes and deploys stay deliberate. Findings are in `apps/nebula/harness/FINDINGS.md`.
- **Turnstile is off in production** (`TURNSTILE_SECRET_KEY` is unset). The `AUTH_TURNSTILE_BYPASS_TOKEN` header exists for when it is turned on.

## Shipped

One line each. The archived file is the record, and the code is the authority.

Newest first. Where a build's own date was not recorded, the date is the day its task file was archived.

- 2026-12-10 — A deployed run reuses its apps: the test target keeps a small pool of apps, and a scenario that needs a Galaxy leases one, reset to a fresh claim by `Galaxy.resetToClaimed`, which only the test deploy turns on. A deployed run prints the certificate packs it ordered, and its pass of the 27 leasing scenarios ordered none. [Archived file](archive/a-deployed-run-reuses-its-apps.md).
- 2026-12-10 — RM317, the store answers in values: a page reads a value and needs only `v-if`. A loading value shows a skeleton, and a failure nothing shows adds a toast. A refused read is `readError`, and a query's result is `store.query`. Its deployed pass moved the test target's certificates to Let's Encrypt → [archive/the-store-answers-in-values.md](archive/the-store-answers-in-values.md)
- 2026-12-09 — RM320, a tab is caught up to one moment. A write names the moment it worked from, and a stale write's refusal carries the host's `latestMoment`. A catch-up brings every query and every resource by id the tab holds from a host to one moment. A refused write is decided from the copy that catch-up brought. A Client whose catch-ups keep failing stops with `OutOfSyncError` → [archive/a-tab-is-caught-up-to-one-moment.md](archive/a-tab-is-caught-up-to-one-moment.md)
- 2026-12-08 — RM53, our own pages are a pure Vapor app: Studio and the auth screens compile every component as Vapor and mount with `createVaporApp`, each icon is compiled into a Vapor component at build time, `npm run audit:vapor` refuses what the Vapor compiler accepts and Vapor does not run, and each deploy refuses a bundle that ships the virtual-DOM renderer → [our-own-pages-are-pure-vapor.md](archive/our-own-pages-are-pure-vapor.md)
- 2026-12-05 — A Client's resource calls name the mesh node they are sent to: `client.at('galaxy')` returns `resources` and `orgTree` for any mesh node the caller has passage into, `store.at` holds that mesh node's entries, and a platform type is read there with no ontology version → [archive/nebula-resource-calls-name-their-mesh-node.md](archive/nebula-resource-calls-name-their-mesh-node.md)
- 2026-12-04 — An app's code creates its nodes: its ontology is the folder `src/ontology/`, and the `onNewOntologyVersion` hook it exports runs in a facet when a Star moves onto a new ontology version, so its pages can name their nodes in every Star → [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)
- 2026-12-04 — A `computed()` or `watch` getter that switches to another resource id subscribes it, whether the store holds the id or not; found 2026-10-03, when a getter that Vue re-ran outside its component subscribed nothing. No task file: commit `adb66fd`, at the close-out of [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)
- 2026-12-02 — A Client's method resolves only when it did what its name says: a transaction resolves only `committed`, and a refusal rejects with a typed Error naming what each op became; a read or a subscription the caller cannot read rejects with `PermissionDeniedError`, and a subscription that loses `read` ends with `error` on its handle and store entry; nothing throws at the call; an Error says by `retryable` whether to try again; a write whose answer was lost is sent again; a Client whose session ended stops; and the tree's create is `ensureNode` → [archive/nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md)
- 2026-12-01 — The org tree keeps its history: each node is a resource in `Snapshots` holding its parents and grants, and a tab holds the tree as a live query; a delete writes a tombstone covering no time; every app's ontology version covers the platform's types, a snapshot's meta among them; a query can name a snapshot's `meta`; and a snapshots read lists what is deleted → [archive/nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md)
- 2026-11-25 — Queries upgraded: a query names the node it reads under and is checked once there; a read once arrives in pages of about 2 MB with no ceiling; a subscriber holds the whole result, kept current by merge patches; a tab that missed writes catches up from the moment it holds; and a roster is read from its handle → [archive/nebula-query-upgrade.md](archive/nebula-query-upgrade.md)
- 2026-11-23 — The Galaxy builds its own tree: its `onStart` creates `chat`, `messages` and `rounds` and writes the agent's grant back, as its system principal; the tree seed and the protected grant are gone; `createNode` is idempotent; and an invite carries every grant it gives → [archive/nebula-galaxy-builds-its-tree.md](archive/nebula-galaxy-builds-its-tree.md)
- 2026-11-19 — A turn is stored round by round: a turn is a row and a `Round` per model round, at a `turns` node under `chat`; the Galaxy's `onStart` continues a turn an eviction cut off; and a tab call leaves by its result handler → [archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md)
- 2026-11-17 — From driving Studio by hand: the preview is drawn as a browser window, with tabs, Reload and an address bar, and locks while a turn runs; a running turn shows a clock and its steps; Home links to create an account and to log out; an app's page says nothing is built yet before its first build; the step limit is 64; and the platform guidance says what lives outside Resources and that an app imports no other package. No task file: commits `f203698`, `5641938`, `dfbcfeb`, `4ab5493`, `3c17dbb` and `a9be297`
- 2026-11-16 — From hand-driven runs of a shared-lists request: the store is typed from the app's ontology, with a reference read as its id; an op missing a field its kind requires is refused by name; a created resource's meta names its node; and the guidance says a thing shared on its own gets its own node. No task file: commits `b5e7468`, `8352c22`, `05356f9`, `54c33dc` and `189cba9`; [fast-follow](roadmap-pre-alpha-fast-follow.md) § *A hand-driven turn, traced from its record* has the runs
- 2026-11-14 — RM46, personas: a test user the model defines is a real member of the dev Star, in a preview tab of its own, and the agent works through a person's tab with `run_in_tab`. It replaced a first build reverted on 2026-11-13 → [archive/nebula-personas-are-real-members.md](archive/nebula-personas-are-real-members.md)
- 2026-11-14 — Query subscriptions take a filter, so a persona can find what a teammate made → [archive/nebula-query-subscriptions-take-a-filter.md](archive/nebula-query-subscriptions-take-a-filter.md)
- 2026-11-11 — The agent posts as itself and acts for several people in one chat. A turn its Galaxy's reset cuts off is answered at the next post, and the agent asks whether to proceed; answering on wake is fast-follow RM15 → [archive/nebula-agent-posts-as-itself.md](archive/nebula-agent-posts-as-itself.md)
- 2026-11-08 — `validFrom` is a resource's only version → [archive/resources-validfrom-is-the-only-version.md](archive/resources-validfrom-is-the-only-version.md)
- 2026-10-15 — A build reaches every Studio, which tells each one which build landed → [archive/nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md)
- 2026-10-14 — Every stored value is in a form a merge patch can address. Sending patches is fast-follow RM14 → [archive/structured-clone-patches-small-and-exact.md](archive/structured-clone-patches-small-and-exact.md)
- 2026-10-12 — The `.dev` Star runs the last build's ontology, and its compiled row lives in the Galaxy's own storage. Where a published version's validator lives is fast-follow RM4 → [archive/nebula-star-ontology.md](archive/nebula-star-ontology.md)
- 2026-10-11 — RM49, the ontology history file, was iceboxed. During development the ontology's history is the file's git history → [icebox/ontology-history-file.md](icebox/ontology-history-file.md)
- 2026-10-09 — The Gateway routes a Client's call, and a call it refuses wakes nothing → [archive/mesh-gateway-routes-client-calls.md](archive/mesh-gateway-routes-client-calls.md)
- 2026-10-08 — Mesh is built on the scope tree: `@lumenize/mesh` took in what Nebula layered on it, and Resources ships beside it as `@lumenize/resources` → [archive/mesh-is-built-on-the-scope-tree.md](archive/mesh-is-built-on-the-scope-tree.md)
- 2026-10-08 — The build box runs `@cloudflare/computer` 0.4 under the `durable_object` scheduling policy, with its deps still baked into the image. No task file: commit `4c6e1d4`, measurements in [experiments/container-snapshot-deps/RESULTS.md](../experiments/container-snapshot-deps/RESULTS.md). Snapshots replacing the baked deps is fast-follow RM11
- 2026-10-07 — A Client connects to its scope's node, so no Client needs a Gateway of its own → [archive/nebula-clients-connect-to-their-scope.md](archive/nebula-clients-connect-to-their-scope.md)
- 2026-10-06 — Calls to and from a Client behave like calls between nodes → [archive/mesh-calls-to-and-from-clients.md](archive/mesh-calls-to-and-from-clients.md)
- 2026-10-04 — The scope moved from a URL segment to a subdomain (ADR-021, ADR-022), with the certificate wait shown on Galaxy create. It also deleted `/create-star` and `createDevWorkspace`, so nothing creates a tenant Star with no members, and whether a stranger could claim one is no longer a question → [archive/nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md)
- 2026-10-04 — The test toolchain moved to `@cloudflare/vitest-plugin`, then every Worker to compatibility date 2026-10-01, which keeps a Galaxy turn in memory after its request has answered. No task file: commits `c2b04d2` and `53f2e94`; `packaging.md` § *Toolchain bumps* holds what outlives it
- 2026-09-28 — RM48 Every Resources guard lives in the Resources plane. A subscriber sees what it can read and is told which nodes it cannot, on every kind of subscription → [archive/nebula-data-plane-owns-its-guards.md](archive/nebula-data-plane-owns-its-guards.md)
- 2026-09-27 — Broadcast is core to every mesh node and delivers directly → [archive/mesh-broadcast-is-core-and-direct.md](archive/mesh-broadcast-is-core-and-direct.md)
- 2026-09-25 — A remote caller reaches only `@mesh()`-decorated members → [archive/mesh-entry-and-walk-gaps.md](archive/mesh-entry-and-walk-gaps.md)
- 2026-09-18 — Decided: a persona has no address, membership or cookie. Its tab gets a plain token with no `act`. Reversed on 2026-11-13: a persona is a real member, invited at an address its host spells, and its tab holds an impersonation token → [ADR-022](../docs/adr/022-every-session-lives-on-the-platform-host.md) § *A persona's host*
- 2026-09-08 — Profile access control: acceptance is enforced at the mint, and the owner branch has no `act` clause → [archive/nebula-profile-access-control.md](archive/nebula-profile-access-control.md); [ADR-012](../docs/adr/012-global-profile-visibility.md) and `security.md` outlive it
- 2026-09-06 — RM45 The guidance file tree: a platform layer in code and a Galaxy layer in the Workspace, both read every turn → [archive/nebula-guidance-file-tree.md](archive/nebula-guidance-file-tree.md); `studio-guidance.md` is the convention that outlives it
- 2026-09-03 — The turn-liveness heartbeat beats through the whole turn, and model output streams as it is written. No task file: `apps/nebula/src/turn-heartbeat.ts` and `model-stream.ts`; `calibration.md` §13 keeps what the build taught
- 2026-09-02 — Login prove-then-choose and the data-use notice, with `discover(email)` deleted → [archive/nebula-login-prove-then-choose.md](archive/nebula-login-prove-then-choose.md)
- 2026-08-30 — The Galaxy collapse and chat history UI. Generation capture became the `codegen` value object on each agent `Message`, the preview survives redeploys, and the ontology installs only by lazy pull → [archive/nebula-galaxy-collapse-and-chat.md](archive/nebula-galaxy-collapse-and-chat.md)
- 2026-08-30 — Container vite on rolldown, with `unplugin-swc` for decorators; `vite.config.ts` says why the plugin is required
- 2026-08-30 — Compilers moved out of the Worker, with no bundle split → [archive/nebula-move-compilers-out-of-the-worker.md](archive/nebula-move-compilers-out-of-the-worker.md); `check-worker-graph.mjs` is the standing tripwire
- 2026-08-20 — The auth foundation, archived from 2026-07-13 to 2026-08-20: surrogate `sub` → [archive/nebula-auth-surrogate-sub.md](archive/nebula-auth-surrogate-sub.md) · identity data model → [archive/nebula-identity-data-model.md](archive/nebula-identity-data-model.md) · dominion vocabulary → [archive/nebula-dominion-vocabulary-rename.md](archive/nebula-dominion-vocabulary-rename.md) · passage and dominion from scope → [archive/nebula-passage-dominion-from-scope.md](archive/nebula-passage-dominion-from-scope.md) · registry route guards → [archive/nebula-registry-route-guards.md](archive/nebula-registry-route-guards.md) · invite → [archive/nebula-invite.md](archive/nebula-invite.md)
- 2026-08-20 — `Snapshots.recordedClaims`, the ADR-016 record; `identityKey`'s JSDoc in `snapshots.ts` carries the argument
- 2026-08 — `createGalaxy` bundles `{galaxy}.dev`; its JSDoc carries the rationale
- 2026-07-07 — The `/mint-narrower-token` escalation fix → [archive/rfc-act-chains.md](archive/rfc-act-chains.md); `security.md` pins the delegation invariants
- 2026-07-06 — Mesh continuation-only calls and `callAsync` → [archive/mesh-continuation-only-calls.md](archive/mesh-continuation-only-calls.md) · [archive/mesh-client-callasync.md](archive/mesh-client-callasync.md)
- 2026-07-04 — The DevContainer wakeup fix → [archive/nebula-container-wakeup-fix.md](archive/nebula-container-wakeup-fix.md)
- 2026-07-01 — Reactive AI chat → [archive/nebula-reactive-ai-chat.md](archive/nebula-reactive-ai-chat.md); its one deferral, the viewport window driver, is a [roadmap-backlog.md](roadmap-backlog.md) § *Nebula Studio UI* row
- 2026-06-30 — Parent-child query subscriptions → [archive/nebula-query-subscriptions.md](archive/nebula-query-subscriptions.md)
- 2026-06-30 — The data-use consent flag was removed, and no consent column exists anywhere → [archive/nebula-consent-flag.md](archive/nebula-consent-flag.md); `@lumenize/sql-migrations` → [archive/sql-migrations.md](archive/sql-migrations.md)
- 2026-06-29 — DevStudio data-plane extraction → [archive/nebula-devstudio-data-plane.md](archive/nebula-devstudio-data-plane.md)
- 2026-06-26 — The first production deploy → [archive/nebula-release-process.md](archive/nebula-release-process.md)
- 2026-06-24 — Studio UI served from a single origin → [archive/nebula-studio-vite-proxy.md](archive/nebula-studio-vite-proxy.md)
- 2026-06-24 — Local UI smoke, the `ui-smoke` Playwright lane → [archive/nebula-local-smoke.md](archive/nebula-local-smoke.md); [roadmap-backlog.md](roadmap-backlog.md) § *Testing & Quality* owns its `it.skip`s. `ui-smoke/smoke.test.ts` also drives the create-app flow
- 2026-06-23 — `onBeforeCall` downward dominion → [archive/nebula-onbeforecall-higher-admin-reach.md](archive/nebula-onbeforecall-higher-admin-reach.md)
- 2026-06-22 — The self-correcting codegen loop → [archive/nebula-codegen-loop.md](archive/nebula-codegen-loop.md)
