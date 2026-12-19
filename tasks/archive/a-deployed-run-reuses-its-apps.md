# A deployed run reuses its apps, so a sweep orders few certificates

**Status:** Built and archived 2026-12-10; § *Build notes* records each phase and the close-out. Pass 1 and Pass 2 were written the same day. Stage 1 reviewed the first design and found that a pool of apps saves little unless a Galaxy can be reset, which D4 decided. A Stage 2 review the same day found that every chat scenario invites and that the reset's certificate check refused the lane's own Galaxies, and D8 to D11 answer it. Larry left this file's decisions to Claude, review findings included. It is ready for `/build-task`, and nothing gates it.

## Conventions

Each list item that others cite carries a prefixed ID. The prefixes are `B` for a blocker in today's code, `G` for a goal, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each is numbered in the order it was raised and never reused, so C3 is the third claim written, wherever its row sits. A gap is an item that was removed or answered.

## Objective

**On the deployed test target, a scenario works in a kept app that already holds an active certificate. Only a scenario whose subject is a claim, a signup or a deletion claims an app of its own, with the few D5 and D10 name.**

A full deployed sweep orders about 60 certificate packs today. Once this lands it orders a pack only for those scenarios. Each run prints how many it ordered.

## Context

Every app's Galaxy orders a certificate pack when it is claimed, and deletes it when the app is deleted. A pack names the app's host and its wildcard, such as `app.test-1210-abc.lumenize-test.dev` and `*.app.test-1210-abc.lumenize-test.dev`, so a tenant Star beneath an app needs no pack of its own.

The deployed target orders far more packs than any user would, because most scenarios claim an app and delete it when they end. On 2026-12-10 Google Trust Services stopped validating the test zone's packs. Each new pack stalled for its whole six-minute wait, and 21 scenarios in a row failed before any of their own code ran. Let's Encrypt validated at once, and the test target now orders from it (`vars.CERTIFICATE_AUTHORITY`). Its published limit is 50 certificates per registered domain every 7 days, which one full sweep passes.

What stands in the way today:

- **B1. Most scenarios work in the Galaxy itself, which cannot be shared.** A turn reads the Galaxy's whole chat and answers every post still waiting there (C4). A build leaves its source and its `.dev` Star behind. So a scenario whose subject is a chat or a build claims a fresh app, and nothing a person can call puts a Galaxy back as it was.
- **B2. The shared app lives one run.** `sharedAppKey` keys it on the stack and the run, so each deployed run claims a new one, and the stale-pack sweep deletes its pack three days on.
- **B3. No count of orders reaches anyone.** A run prints the packs it added and the peak, which says nothing of how many it ordered and deleted on the way.

The sections that follow say what the target keeps, how a kept Galaxy is put back, and which scenarios still order.

## Goals

- **G1. A sweep's orders are few and counted.** A full sweep orders a pack only for the scenarios that claim their own app, and says how many (B3).
- **G2. A scenario's first minutes are its own.** A new app's host fails its TLS handshake for two and a half to four minutes until its pack is active. A kept app answers at once.
- **G3. The real path still runs every sweep.** Every claim, signup and deletion scenario still claims through the real path and orders what that path orders. A scenario that drives a claim through to its first build in a fresh Galaxy also stays (D5).

## Relationships

- **Gated by:** nothing.
- **Gates:** the deployed pass of every later build, and the sweep `apps/nebula/scripts/deployed-sweep.sh` runs.
- **Changes:** `.claude/rules/live-scenarios.md` § *A `/live` scenario MUST NOT compensate for its environment* gains an exception for the reset (D4). `.claude/rules/live.md` § *Two venues, one registry* says a deployed sweep prints its orders.
- **Backlog:** row RM270, a new host failing TLS in its first minutes, loses its harness half for every scenario in a kept app. Row RM177, a pack delete answered 400, is what the order count's failed deletes would surface.

## Current state

Built already:

- **The run's shared app** (`sharedApp` and `asSharedOwner` in `harness/lib/shared-app.ts`). A run claims one account and its first app through the real signup, and a scenario that only founds tenant Stars works beneath it. Adapted: it becomes the target's kept shared app, found again by name (DI2).
- **The cleanup** (`deleteClaimedUniverses`), which deletes every account a scenario claimed, pass or fail, and with it each app's pack. Carried over for the scenarios that still claim their own.
- **The two sweeps at a deployed run's start** in `drive.ts`. `sweepStaleAccounts` deletes a Universe whose own name is a `test-` label minted more than two days ago. The stale-pack sweep deletes a pack whose newest `test-` label is more than three days old. Both read the date in the label (`isStaleTestAccount` and `isStaleTestPack` in `harness/lib/test-scopes.ts`). Carried over: a kept app's names carry no `test-` label, so neither sweep takes it.
- **The pack listing at a run's end** in `drive.ts`, which reports a pack the run left behind. Carried over, and extended to count orders (DI5).
- **`ScopedMeshDO.teardownScope()`**, which a deletion runs: the Galaxy's `beforeScopeTeardown` deletes its pack and destroys its container, then the base deletes all storage and aborts. Left as it is. The reset is a sibling that keeps the pack.

## Design intent

- **DI1. A kept app is claimed once, through the real signup, and found again by name on every later deployed run.** Its names derive from the pool's generation and the app's index. The Universe, the app's slug and the owner's address are, for example, `kept-v1-2`, `app` and `kept-v1-2@lumenize-test.dev`, so its host is `app.kept-v1-2.lumenize-test.dev`. None carries a `test-` label, so neither stale sweep takes the app or its pack. A run on any machine finds the same apps, and a run that finds a name unclaimed claims it.
- **DI2. The target keeps one shared app and a pool of apps to lease.** The shared app is today's: scenarios that only found tenant Stars work beneath it at once. A pool app is leased by one scenario at a time, and the run resets it before the lease begins (DI3).
- **DI3. A lease begins with a reset that puts the Galaxy back as a fresh claim leaves it.** The reset deletes the Galaxy's chat, turns, source, builds and grants. It keeps the certificate state, and the Galaxy's start builds its tree again. The harness then resets the app's `.dev` Star through `resetDevData` and writes the app's name as the claim's page does, each as the app's owner. The abort that ends the reset rejects the owner's call, which the harness reads as `isOrderedReset` in `scope-lifecycle-hooks.ts` reads a teardown's. It then confirms the reset with a fresh read: an empty thread and the scaffold's source.

  What a lease does not reset, since it lives outside the Galaxy:
  - **The Registry's memberships.** Each lease's invitee keeps one in the app (C7), and DI8 deletes them with the app.
  - **The owner's Profile**, with its display name and picture.
  - **The `.dev` Star's memberships**, which `resetDevData` leaves.
- **DI4. The reset exists only on the test target, and requires dominion over the Galaxy.** A var the test deploy's config swaps in enables it, as it swaps `CERTIFICATE_AUTHORITY`. Production's config carries it off, and its selftest checks that. No user-developer or agent doc names it.
- **DI5. Every deployed run prints how many packs it ordered and how many it left behind.** The orders are the Galaxy creates the harness made, since each orders one pack (C2). The packs left behind come from the zone's listing at the run's end, as today. Neither reads the Galaxies' logs, whose delivery loses lines.
- **DI6. A local stack keeps no apps and resets nothing.** Each local scenario names its apps with `test-` labels as today, so a local run never waits on a kept owner's mail while a deployed sweep does. The reset runs only deployed, and DI7 covers it in the vitest-plugin lane.
- **DI7. A test proves a reset Galaxy holds what a fresh claim holds.** It claims a Galaxy, works in it as a chat scenario and a build scenario do, resets it, and compares its storage with a second Galaxy just claimed. Before comparing, each Galaxy's own name is replaced by a placeholder and every timestamp-valued column is dropped, such as `validFrom` and an alarm's time. Every other table, key, row and column must match, and the certificate state must equal the reset Galaxy's own from before the reset.
- **DI8. A new generation retires the pool, and a kept app whose pack failed is retired alone.** The generation is one constant in the harness. A run that finds an earlier generation's apps deletes them through the real deletion, which deletes their packs. A wipe of the test target bumps it, and so does a stored shape the kept apps can no longer read. A kept app whose pack ended in a final status other than `active` is deleted the same way and claimed again, since a Galaxy never orders again after a final status (`onWake` in `certificate.ts`).
- **DI9. A run's start deletes the tenant Stars older than two days beneath every kept app**, through the real deletion, as `sweepStaleAccounts` deletes accounts. A tenant Star orders no pack, so this costs no order. Without it, kept apps gather Stars from every run.

Claims the design rests on:

- **C1.** A tenant Star beneath an app needs no pack of its own: `packHosts` names the zone's apex, the app's host and its wildcard, and `shared-app.ts` relies on it.
- **C2.** Every Galaxy create orders one pack, in a new Universe or a kept one: `createGalaxy` wakes the order (`wakeCertificates` in `auth-facade.ts`). A Universe's host is covered by the zone's own Universal pack.
- **C3.** Most scenarios claim an app of their own because their subject is that app's Galaxy. Counted on 2026-12-10 by the Stage 1 review, of 98 scenario files, 29 share the run's app and 69 do not. Of those 69:
  - **About 34 work in the Galaxy's own state.** 17 build in its container, such as `build-box` and `first-app-built`. 8 drive its chat through `chatCast`, such as `waiting-posts-answered`. Others write `Chat` resources at the Galaxy or drive Studio's chat.
  - **About 20 have a claim, a signup or a deletion as their subject**, such as `claim-lifecycle`, `signup-to-first-app` and `deleted-on-cloudflare`.
  - **About 6 only found tenant Stars**, such as `passage-not-dominion`, and could share today.
  - **D10 keeps a few of the 34 claiming**, the scenarios that write the owner's Profile or read the app's members from the Registry. Phase 3 lists them.
- **C4.** The agent reads a Galaxy's whole chat thread on every turn (`Galaxy.#thread`), and answers every post in it still waiting. A Galaxy has one chat (`DEFAULT_CHAT_ID`).
- **C5.** Cloudflare renews an advanced pack by itself from 30 days before it expires, so a kept app's pack outlives its 90 days (Cloudflare's *Validity periods and renewal*). Production's apps rely on the same renewal.
- **C6.** A Galaxy's start builds its tree as a claim leaves it. `Galaxy.onStart` composes the plane, installs the chat ontology and calls `#buildTree`, then wakes any turn it finds cut off.
- **C7.** The Registry keeps a membership until its scope is deleted: its two `DELETE FROM Memberships` statements both remove a whole scope's rows, and it has no call that removes one member. So a reset cannot take back an invite.

## Constraints

- `live.md` § *`/live` is the DEFAULT tier*: a kept app is still built from real logins, never a fixture a scenario could build wrong.
- [ADR-009](../docs/adr/009-real-auth-path.md): the kept apps are claimed and signed into by real email.
- `security.md`, its first bullet: a test-mode flag lives in vitest's `miniflare.bindings` and never in `wrangler.jsonc` vars. No var may make `requireDominionHere`, `requireChatFloor` or `requirePermission` pass for a caller the design refuses. `GALAXY_RESET` is a deployment's config, as `CERTIFICATE_AUTHORITY` is: it bypasses no check, since the reset requires dominion, and it enables an action an admin could already take by deleting the app. So it sits in `vars`, and D11 argues it.
- [ADR-016](../docs/adr/016-record-the-acting-principal.md): the reset destroys state, so it logs the full verified claims it ran under through `toRecordedClaims`, as the plane's `#wipe` does.
- `live-scenarios.md` § *A `/live` scenario MUST NOT compensate for its environment*: a harness helper performs only steps production performs. The reset is a step production does not perform, which D4 accepts, and DI7 is what keeps it from becoming a fixture built wrong.
- `testing.md` § *An email waiter MUST name whose mail it is waiting for*: a kept owner's address is fixed, so only one waiter at a time may wait on it. A lease holds its app's owner alone, and DI6 keeps local runs off kept addresses.
- `durable-objects.md` § *Persist before `ctx.abort()`*: the reset writes the certificate state back and yields a macrotask before it aborts.
- [ADR-021](../docs/adr/021-every-scope-has-its-own-host.md): the certificate set never grows with tenants, which is why a tenant Star rides its app's wildcard.

## Beyond this task

- ⚠️ Design consideration: the claim, signup and deletion scenarios are now most of a sweep's orders. Running them less often than the rest would cut orders again, and would need a tier the sweep does not have.
- ⚠️ Design consideration: production orders one pack per Galaxy and keeps it, so it does not meet this limit. Whether production should fall back to another authority when a pack stalls is its own question.

## Open questions

None open.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | A target's kept apps are recorded nowhere. Their names derive from the target, the generation and the index (was Q1). | A file in `$TMPDIR` keyed on the target, as the shared app has today: it lives on one machine and dies with its temp directory, while a derived name is found from anywhere. |
| D2 | A leased app is reset at the start of each lease (DI3). A scenario that only founds tenant Stars works beneath the shared app with no lease (was Q2). | No reset, each scenario working only in what it founds beneath the app: the Galaxy-state scenarios, the ones that order most, cannot share that way (C4). |
| D3 | The pool holds one app per scenario that may run at once, plus one, read from the run's `--concurrency`: three at today's `--concurrency=2` (was Q3). | A fixed count: it would fall short the first time a sweep ran at a higher concurrency. |
| D4 | A Galaxy on the test target can be reset to what a fresh claim leaves (DI3, DI4). Larry's framing, 2026-12-10: a feature for testing, not for users, made deliberately because of the authorities' limits (was Q4). | A chat feature for users, several chats or a clear button: product work for a need only tests have. Sensing `lumenize-test.dev` in code: the same switch with a hostname in product code, and nothing checks it. No reset: about 34 scenarios keep ordering a pack each. |
| D5 | `first-app-built` and `signup-to-first-app` keep claiming a fresh app, so a sweep drives a claim through to its first build the real way. Larry asked for one path kept that way, 2026-12-10. | Every build scenario in a reset Galaxy: a reset that missed some state would then go unseen in every build scenario at once. |
| D6 | Every `drive.ts` run hands out leases itself, from index 0, whether it runs one scenario or the whole registry. A deployed `drive.ts` refuses to start while another holds a lock file for the same target URL in `$TMPDIR`, so a build's pass cannot reset a Galaxy under the nightly sweep. Runs on two machines against one target are not supported. | A lease recorded on the Galaxy or in the Registry: storage and a protocol for one person's sweeps, which never overlap across machines. |
| D7 | The var is `GALAXY_RESET`, `"off"` in `wrangler.jsonc` and `"on"` in the test deploy's config. | A var absent from production's config: the deploy config's swap throws on a missing key, so the swap could not be checked. |
| D8 | A scenario that invites into a leased app leases anyway, and its invitee's membership stays in the Registry (C7) until DI8 deletes the app. Each invitee has an address of its own, so a later lease's invite meets no earlier membership. | Keeping every inviting scenario on a fresh app: `chatCast` invites, so the chat scenarios would all keep ordering. A reset that removes memberships: the Registry has no call that removes one member, and adding one for tests puts a test-only door on the Registry. |
| D9 | The reset runs only when the Galaxy wants no pack or its pack is `active`. On a pack still pending the harness waits. On any other final status the harness retires the app (DI8). | Resetting mid-order: the certificate's poll is a Mesh job in `__lmz_alarms`, which `deleteAll` drops, so a pending pack would never be polled again. |
| D10 | A scenario that writes the owner's Profile, or reads the app's members from the Registry, keeps claiming its own app. | Leasing them: a lease does not reset either (DI3), so such a scenario would read what an earlier lease left. |
| D11 | `resetToClaimed` is `@mesh(requireDominionHere)`-decorated, and the var is what keeps it off production. | `@rawRpc()`, as `teardownScope` is: a Client cannot call that bridge, and the harness resets as the owner's Client. Teardown is `@rawRpc()` so that no admin can wipe a live app by a call; on the test target an admin may, and production's config refuses the call. |

## Phases

### Phase 1: a Galaxy on the test target can be reset to a fresh claim

**The Galaxy gains `resetToClaimed()`, `@mesh(requireDominionHere)`-decorated, which refuses unless `env.GALAXY_RESET` is `"on"` and the certificate state is `{ wanted: false }` or `active` (D9).** It destroys the container and reads the certificate state. It then deletes all storage and writes the certificate state back. Last it yields a macrotask and aborts, as `teardownScope` does after its own steps. Before the wipe it logs the claims it runs under through `toRecordedClaims`. `wrangler.jsonc` declares the var `"off"`, `scripts/test-deploy-config.mjs` swaps it to `"on"`, and the vitest-plugin lane's `miniflare.bindings` sets it for DI7's test. `dev-studio/galaxy-resource-surface.test.ts` freezes the Galaxy's `@mesh()` surface, and gains the new method.

- **Success criteria (capable of failing):**
  - DI7's test, in `apps/nebula/test/test-apps/baseline/`: one Galaxy is claimed with an `active` pack driven through the lane's `certificateFakes` seam, and gets a post answered by a scripted model. It also gets a source write and a build report, and is then reset. A second Galaxy is claimed. The two Galaxies' storage, normalized as DI7 says, lists the same tables, keys and rows. The test says why it reads storage: no client can see a Galaxy's whole storage.
  - Within it, a post written before the reset is not in the thread after it, and the agent's grant is back on `chat`.
  - A reset with `GALAXY_RESET` `"off"` throws and leaves the Galaxy's storage unchanged. A reset with a pending pack throws the same way, and so does one with a `validation_timed_out` pack. A caller with passage and no dominion is refused.
  - The certificate state after a reset equals the `active` state before it.
  - The reset's log line carries the caller's recorded claims.
  - `node scripts/test-deploy-config.selftest.mjs` checks the test config's `"on"` and production's `"off"`.
- **Mutation note:** keeping the turns table → the storage comparison names it. Dropping the certificate write-back → the certificate assertion. Removing the var check → the `"off"` case. Removing the certificate check → the pending and timed-out cases. Dropping the log line → its assertion. Removing the swap → the selftest.

### Phase 2: the target keeps its apps, and a lease resets one

**The harness finds or claims the shared app and the pool by derived name, and a scenario that declares it needs a Galaxy leases one.** A scenario exports `needsGalaxy = true`, as it exports `needsContainer`. The parent process hands each such scenario a pool index through an env var the child reads. The child resets the leased Galaxy, resets its `.dev` Star and writes its name, each as the owner signed in by real email, before the scenario starts. A deployed run's start sweeps old tenant Stars beneath the kept apps (DI9) and retires an earlier generation (DI8). On a local stack every lookup finds nothing and claims, as today.

- **Success criteria (capable of failing):**
  - A deployed run of `build-box` and `waiting-posts-answered` at `--concurrency=2`, run twice, passes both times. The second run's leases meet Galaxies the first used, and the harness's read after each reset finds an empty thread and the scaffold's source.
  - Across the second run the zone's pack listing is unchanged.
  - A second deployed `drive.ts` started against the same URL while the first runs refuses to start.
  - The same two scenarios pass locally with no change to either scenario's body, under `test-` names.
  - `harness/lib/test-scopes.ts`'s sweeps leave a kept app alone: `isStaleTestAccount('kept-v1-0', …)` and `isStaleTestPack` on its pack's hosts are both false, asserted in its Node lane test.
  - The generation function and the tenant-Star sweep's predicate each have a Node lane test, and one deployed run after a generation bump deletes the earlier apps and their packs.
- **Mutation note:** skipping the reset → the read after it finds the first run's thread. Handing two children one index → both reset one Galaxy, and the read after the second reset fails while the first scenario runs. Naming a kept app with a `test-` label → the sweep test. Dropping the lock → the refusal criterion.

### Phase 3: a run counts its orders, and the Galaxy-state scenarios lease

**`drive.ts` counts the Galaxy creates it made, reads the zone's packs at the run's end, and prints both (DI5).** Every scenario C3 counts as working in the Galaxy's state declares `needsGalaxy`, except `first-app-built` and `signup-to-first-app` (D5) and those D10 names. The scenarios that only found tenant Stars move to the shared app.

- **Success criteria (capable of failing):**
  - A deployed sweep prints its orders. In a full one the orders equal the Galaxy creates of the claim, signup and deletion scenarios and of those D5 and D10 name, plus any kept app it had to claim.
  - Every scenario passes deployed and locally; a red is fixed or named a flake by `live.md`'s rule.
  - `grep -rln 'needsGalaxy = true' apps/nebula/harness/scenarios` lists every Galaxy-state scenario C3 names less D5's and D10's, checked against the review's list.
- **Mutation note:** counting only the harness's own `sharedApp` claims → the count falls short of the creates `claim-lifecycle` made.

### Phase 4: standing guidance says what changed

**`live-scenarios.md` gains the reset's exception, and `live.md` says a deployed sweep prints its orders and what a full one orders.** `security.md`'s sentence naming `resetDevData` as the one wipe behind dominion gains the Galaxy's reset, which only the test target enables. Last, since Phase 3 settles which scenarios lease.

- **Success criteria (capable of failing):**
  - `live-scenarios.md` names `resetToClaimed` as the one step a helper takes that production does not, and names DI7's test as what keeps it honest.
  - `node scripts/check-prose.mjs` passes the three rules.
  - The backlog rows in § *Relationships* are updated.
- **Mutation note:** prose; the instrument is the prose check, and a grep for `resetToClaimed` in `.claude/rules/` printing one hit.

## Non-goals

- **A chat or reset a user can reach.** D4 keeps the reset off production.
- **Running the claim, signup and deletion scenarios less often.** § *Beyond this task*.
- **Removing one member through the Registry** (D8).
- **Resetting the owner's Profile or the Registry's memberships** (D10).
- **Two sweeps against one target at once** (D6).

## Build notes

### Phase 1

- **For the human:** nothing needs a decision.
- **What the phase changed beyond the task file:**
  - Two more inventories freeze the Galaxy's `@mesh()` surface, and both gained `resetToClaimed`: the list in `resources-door.test.ts`, and the dominion list in `scope-isolation.test.ts`'s B5 test. The full suite found them, where the phase named only `galaxy-resource-surface.test.ts`.
  - DI7's comparison leaves out the `Subscriptions` table. It lists the Clients connected now, and the owner's Client, open across the reset, subscribes to the tree again when its socket comes back.
  - The comparison also drops empty tables and the epoch milliseconds in the Workspace's `mtime` and `last_seen`. Mesh leaves `__lmz_alarms` empty once a job has run, and the reset Galaxy runs no certificate job.
  - The reset call is bounded at 3 s, since the abort drops its answer. The harness confirms a reset with reads, as DI3 says.
- **Retro:** the narrow run of the new test passed on the first full write, and the full suite was what found the inventories. The thread limb and the agent-grant limb have no mutation of their own that leaves the earlier limbs green, except as recorded below: a reset deletes every table in one call, so no mutation keeps the posts alone.
- **Mutations, all caught, through `scripts/mutate.mjs` with an `expect` on the limb's own message:**
  - `deleteAll` removed → the source-write limb (`to be null`).
  - a key written after the wipe → the storage comparison names `kv:galaxy:leftover`.
  - the certificate write-back removed → the certificate limb.
  - the var check removed → the `"off"` case.
  - the `wanted` operand of the certificate check removed → the pending and timed-out cases.
  - the `status` operand replaced by `true` → the main test, whose reset is then refused.
  - the log line removed → its limb.
  - `requireDominionHere` replaced by a bare `@mesh()` → the passage-without-dominion case.
  - a key written before each refusal → both storage-unchanged limbs.
  - the start's write of the agent grant removed → the agent-grant limb. The grant written before a post still runs, so the setup's turn passes.
- **Suites:** the full `apps/nebula` `npm test` ran once: 1769 passed, and the inventories above failed. After their fix both files pass, and no source changed after the full run.
- **Sweep:** deferred to the end of Phase 2. Phase 1 adds one method that no scenario calls, and Phase 2 changes `harness/lib`, which owes a sweep of its own. One sweep then covers both phases.

### Phase 2

- **For the human:** nothing needs a decision.
- **What the phase built:**
  - `harness/lib/kept-app-names.ts` derives each kept app's names, and says which are retired, which packs are kept and which tenant Stars are stale. Every function in it is pure.
  - `harness/lib/kept-apps.ts` claims or finds a kept app, resets a leased one, and sweeps at a deployed run's start.
  - The shared app becomes `kept-v1-shared.app` on a deployed target. A local stack still claims a `test-` app.
  - `drive.ts` hands each `needsGalaxy` scenario the lowest free index and takes it back when the scenario ends. A run of one scenario leases index 0, unless `HARNESS_LEASE` names another. The lock is a file per target in `$TMPDIR/lumenize-sweep`, naming the holder's pid, so a dead holder leaves nothing in the way. A sweep's children run under the parent's hold.
  - The leak check counts a current kept app's pack as kept, not left behind.
  - `chatCast` takes the leased owner's address, so the owner Jennifer signs in to the reset app rather than founding it.
- **What the phase changed beyond the task file:**
  - The reset waits on a pack the Galaxy has not ordered yet, as it waits on a pending one. The Galaxy reports that pack as `not ordered yet`, and `isFinalStatus` alone reads it as final.
  - `isKeptPack` reads the label just above the zone, whatever stands below it. A mutation showed that a check of the depth decided nothing: no host on a pack lies deeper than the app's.
- **Deployed pass**, on a deploy matching `HEAD` (`3592d5c`):
  - Run 1: both scenarios passed at `--concurrency=2`. It claimed `kept-v1-0`, `kept-v1-1` and `kept-v1-shared`, so three packs were added.
  - Run 2: both passed again in 2.1 min, against 6.9 for run 1, and added no pack. The harness printed `leased kept-v1-0.app, reset to a fresh claim` and the same for `kept-v1-1`. The Worker's tail holds one `resetToClaimed` line for each.
  - A second `drive.ts` started against the same URL during run 1 exited 2, naming the first run's pid.
  - Locally, both scenarios passed under `test-` names with no change to either body beyond taking its app from `scenarioApp`.
- **Sweep:** the full local registry, covering Phases 1 and 2, passed 96 of 96 in 56 min. It parked `redeploy-strands-no-client` and `deploy-cuts-a-turn`, which redeploy the target and run only by hand.
- **Deferred to the close-out:** the deployed run after a generation bump. It orders a pack for each app it claims again, so it runs once, after the close-out's deployed pass.
- **Retro:** both deployed criteria passed first time, and the two deployed mutations each cost a run of about five minutes. The one-index mutation showed what a shared lease looks like: build-box's Galaxy was reset under it mid-build, and its second build's container step failed.
- **Mutations, all caught:**
  - the reset call skipped, run against lease 1, whose thread run 2 had filled → `thread still holds posts after its reset`.
  - every child handed index 0 → build-box failed at `build 2 (sequential): the container step must be ok`.
  - a kept app named with a `test-` label → `neither stale sweep takes a kept app`.
  - the current generation counted as retired → `a run retires an earlier generation`.
  - any generation's pack counted as kept → `a current kept app's pack is kept, and no other`.
  - the tenant-Star sweep taking a Star beneath another app → `only stale test Stars directly beneath`.
  - a pool of `concurrency` apps → `one app per scenario at once`.

### Phase 3

- **For the human:** the scenarios that only found tenant Stars stay on apps of their own, so each still orders a pack on a deployed run. Moving one to the shared app needs its tenant Stars under dated slugs and its owner reworked, and `passage-not-dominion` founds its Galaxy through a Star admin's claim. That was more than this build's budget allowed, so `tasks/roadmap-backlog.md` row RM332 carries it with the list.
- **What the phase built:**
  - `harness/lib/pack-orders.ts` watches the zone for packs the run did not start with, in every status, after each scenario and once a minute. A pack ordered and deleted between two listings still counts, since a deleted pack stays listed `pending_deletion` for ten minutes and more. `drive.ts` prints the count beside the packs left behind, for a sweep and for a single deployed run.
  - `harness/lib/browser.ts`'s `openAppInBrowser` signs a leased app's owner in through the login form, the emailed link followed as sent, and Home moves them into their one app. A fresh app is signed up as before.
  - Leasing, `grep -rln 'needsGalaxy = true' apps/nebula/harness/scenarios` lists them:
    - every scenario that takes its app from `ownApp`, and every one that drives a chat through `chatCast`;
    - the scenarios holding their app in a `SCOPE`, among them `studio-codegen-rest` and `tab-at-one-moment`;
    - `star-serves-current-ontology`, `app-creates-its-nodes`, `dev-tab-frame` and `studio-chat-reload`;
    - the browser scenarios `toasts-in-an-app`, `dev-star-follows-the-build` and `build-reaches-every-studio`;
    - and the parked `deploy-cuts-a-turn`.
  - Kept claiming under D10, beyond D5's pair:
    - `store-answers-in-values` asserts the account's name.
    - `shared-lists-turn` asks the model about an app named `shopping-list`.
    - `persona-tabs` and `cast-from-a-tab` make personas, which are Registry members.
    - `studio-shows-names` and `pages-ask-for-names` read the names a sign-up writes.
    - `home-lists-every-profile`, `studio-overlays-by-url` and `escape-closes-dialogs` read or edit Profiles.
    - `logout-everywhere` ends the owner's sessions.
    - `studio-app-settings` lists the app's tenants, and `delete-from-its-own-page` deletes its app.
- **What the phase changed beyond the task file:**
  - DI5 counted the Galaxy creates the harness made. The count reads the zone instead. Galaxies are created on several paths, such as a claim, a sign-up in a browser and `createGalaxy`. A count kept per path is a table that goes stale the day a scenario adds another.
  - `star-serves-current-ontology` founds its tenant under a dated slug, so the run-start sweep deletes what it leaves beneath a kept app.
  - `app-creates-its-nodes` limb 5 counts only a wipe logged after its own landing, since a lease's reset wiped `.dev` before the scenario began.
- **Sweep:** the full local registry passed 96 of 96 in 64 min, parking the two scenarios that redeploy. A first attempt never started: a scenario declared `app` twice and three lacked an import, which the harness's own tsconfig catches and `apps/nebula`'s does not.
- **Mutations, all caught:** in `test/pack-orders.test.ts`, packs listed before the run counted → `the packs counted`; a `pending_deletion` pack skipped → `the packs counted`; a failed listing thrown → `503`; no listing at the stop → `the packs counted`.

### Phase 4

- **What the phase wrote:** `live-scenarios.md` names `Galaxy.resetToClaimed` as its second exception and `galaxy-reset.test.ts` as what keeps it honest. `live.md` says a deployed run prints its orders, and which scenarios still order. `security.md` names the reset beside `resetDevData`. Backlog rows RM270 and RM177 say what changed for each, and RM332 is new.
- **The grep in its mutation note prints two hits, not one:** `live-scenarios.md` and `security.md` each name `resetToClaimed`, as the phase asked.

### Close-out

- **For the human:** nothing needs a decision. Two scenarios flaked deployed, and the verifier panel found two leased scenarios that changed state no reset restores. Both are fixed or recorded below.
- **Deployed pass**, on a deploy matching `074ce2a`, of the 27 scenarios that leased then, at `--concurrency=2`:
  - 25 passed on the first run. `query-catches-up` and `toasts-in-an-app` failed, then passed on a rerun with nothing changed, so both are flakes. `tasks/roadmap-backlog.md` row RM333 records each one's likely cause, and neither comes from the lease.
  - The pass and its rerun ordered no certificate pack.
  - Workers Issues since the pass began held nothing new but `galaxy-reset`, the abort ending each reset. `scripts/issues.mjs` now lists it among the standing issues.
- **Generation bump:** `KEPT_GENERATION` is 2. A deployed run of two leasing scenarios deleted `kept-v1-0`, `kept-v1-1` and `kept-v1-shared`, then claimed the three `kept-v2` apps and ordered exactly their three packs. The bump stays, since a revert would claim generation 1 again.
- **Verifier panel**, one verifier for Phases 1 and 2 and one for Phases 3 and 4:
  - `dev-tab-frame` leased, and deletes its app's `.dev` Star, a Registry row no reset writes back. It claims its own app again.
  - `toasts-in-an-app` leased, and makes a persona, a Registry member. It claims its own app again.
  - `dev-star-follows-the-build` founded `tenant1` under a fixed name, which the next lease of that index would meet as taken. It uses a dated slug now, as `star-serves-current-ontology` does.
  - A lease trusted any rejection of its reset call, and its read after the reset could not tell a reset Galaxy from one that held no posts. A lease now writes `lease-marker.txt` before the reset and requires it gone afterwards.
  - A failed first listing of the zone made every pack on it count as ordered. Such a run now prints that the count is unknown.
  - `app-creates-its-nodes` limb 5 names a missing landing line instead of throwing a `TypeError`.
  - `live-scenarios.md` now says the reset test leaves out connected Clients, empty tables and clock columns, and that a scenario changing a Registry member or the `.dev` Star's row keeps claiming. `live.md` names the tenant-Star scenarios among the remaining orders.
- **After the fixes:**
  - The reset marker's mutation, the reset call skipped, was caught deployed with `still holds the file written before its reset`.
  - Deployed, `anyone-reads` and `dev-star-follows-the-build` passed on leases, and ordered no pack.
  - Locally, `dev-tab-frame`, `toasts-in-an-app`, `app-creates-its-nodes` and `dev-star-follows-the-build` passed.
- **Accepted, and not fixed:**
  - The retirement of an earlier generation and the tenant-Star sweep run only in a sweep of two or more scenarios, so a single deployed run after a bump leaves the old apps until the next sweep.
  - The lock file has a narrow race between two runs that each find a dead holder, and a stale file whose pid was reused refuses until deleted.
  - No test resets a Galaxy that wants no pack, and the path that deletes and claims again a kept app whose pack failed has never run.
  - A single deployed run that is stopped, or ends on an unhandled rejection, exits before it prints its orders.
- **Retro:**
  - Both blockers the panel found were scenarios that touched state outside the Galaxy, which no deployed run could show: the next lease of the same index would fail, and no run had leased it again yet. A scenario's lease belongs on a list checked against D10 line by line, which this build did by reading names and descriptions.
  - My type-checks during Phase 3 used `apps/nebula`'s tsconfig, which skips the harness, so the first sweep died on load. The harness's own tsconfig is the one to run.
