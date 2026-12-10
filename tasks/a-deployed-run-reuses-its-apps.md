# A deployed run reuses its apps, so a sweep orders almost no certificates

**Status:** Pass 1, design intent, drafted 2026-12-10 and reopened the same day by its Stage 1 review, which found that a pool of apps removes few orders (C3, C4). D4 answers its Q4 with a reset of a Galaxy that only the test target offers, and Pass 1 is to be rewritten around it before phases. Nothing gates it from outside. It gates every deployed sweep that would otherwise order a pack per scenario, which on 2026-12-10 ran the test zone into a limit at Google Trust Services.

## Conventions

Each list item that others cite carries a prefixed ID. The prefixes are `B` for a blocker in today's code, `G` for a goal, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each is numbered in the order it was raised and never reused, so C3 is the third claim written, wherever its row sits.

## Objective

**A deployed run finds the apps it works in already claimed and already holding an active certificate, and orders a certificate pack only when a scenario's subject is the act that orders one.**

A full deployed sweep today orders on the order of one pack per scenario. The target is a handful of orders a week across every run, from about a hundred.

## Context

Every app orders a certificate pack when it is claimed, and deletes it when it is deleted. A pack names the app's host and its wildcard, such as `app.test-1210-abc.lumenize-test.dev` and `*.app.test-1210-abc.lumenize-test.dev`, so a tenant Star beneath an app needs no pack of its own.

The deployed target orders far more packs than any user would, because a scenario claims its accounts and deletes them when it ends. This morning's deployed pass touched 35 apps in 32 scenarios. Google Trust Services then stopped validating the test zone's packs. Each stalled for its whole six-minute wait, and 21 scenarios in a row failed before any of their own code ran. Cloudflare's troubleshooting page names a limit at the certificate authority as the usual cause of a pack stuck in `pending_validation`. Let's Encrypt validated at once, and the test target now orders from it (`vars.CERTIFICATE_AUTHORITY`). Let's Encrypt publishes its limit: 50 certificates per registered domain every 7 days, which one full sweep passes.

What stands in the way today:

- **B1.** Most scenarios claim an account of their own. `harness/lib/shared-app.ts` says which may share. A scenario whose subject the shared app would carry into the next scenario claims its own: a claim, a signup or a deletion. The harness deletes that account when the scenario ends.
- **B2.** The shared app lives one run. `sharedAppKey` keys it on the stack and the run, so each deployed run claims a new one and orders a pack for it, and the stale-pack sweep deletes it three days on.
- **B3.** No count of orders reaches anyone. A sweep prints the packs on the zone when it ends, which tells nothing of how many it ordered and deleted on the way.

The sections that follow say what a run should reuse, what it must still order, and what is open.

## Goals

- **G1. A sweep's certificate orders are few and counted.** Today a sweep orders about one per scenario and prints none of them (B1, B3).
- **G2. A scenario's first minutes are its own.** A new app's host fails its TLS handshake for two and a half to four minutes until its pack is active, so every scenario that claims an app spends that long waiting. A reused app answers at once.
- **G3. What a scenario proves does not change.** A scenario whose subject is a signup, a claim or a deletion still does it through the real path, and orders the pack that path orders.

## Relationships

- **Gated by:** nothing.
- **Gates:** the deployed pass of every later build, and `apps/nebula/scripts/deployed-sweep.sh`'s nightly run.
- **Touches:** `.claude/rules/live.md` § *Two venues, one registry*, which prices a deployed sweep in minutes and says nothing of orders.

## Current state

Built already:

- **The run's shared app** (`sharedApp` and `asSharedOwner` in `harness/lib/shared-app.ts`). A run claims one account and its first app through the real signup, and a scenario that only needs an app founds tenant Stars of its own beneath it. Adapted: its key moves from the run to the target, so later runs find it again (B2).
- **The cleanup** (`deleteClaimedUniverses`), which deletes every account a scenario claimed, pass or fail, and with it each app's pack. Carried over for the scenarios that still claim their own.
- **The pack listing at a run's end** in `drive.ts`, which reports a pack the run left behind. Carried over, and extended to count what the run ordered (B3).
- **The two sweeps at a deployed run's start** in `drive.ts`. `sweepStaleAccounts` deletes a Universe whose own name is a `test-` label minted more than two days ago, and the stale-pack sweep deletes a pack whose newest `test-` label is more than three days old (`isStaleTestAccount` and `isStaleTestPack` in `harness/lib/test-scopes.ts`). Both read the date in the label, never when the app was last used. Carried over: a kept app's names carry no `test-` label, so neither sweep ever takes it.

Missing:

1. Apps that outlive a run, found again by name.
2. A way for a scenario that needs an app of its own, but not a new one, to hold one alone while it runs.
3. A count of the packs each run ordered, beside the packs it left.

## Design intent

- **DI1. A run orders a pack only where the scenario's subject orders one.** A signup's first app, a new Galaxy, and a deletion are such subjects. Every other scenario works in an app that already holds an active pack.
- **DI2. The apps a target keeps are claimed through the real signup, once, and found again by name on every later run.** Their names derive from the target, so a run on another machine or another checkout, such as the nightly sweep's, finds the same apps. Their packs live the 90 days they were ordered for.
- **DI3. A scenario that needs an app to itself leases one, and holds it alone until it ends.** Two scenarios running at once never hold one app. A container scenario's build is the case this exists for: a Galaxy runs one build at a time.
- **DI4. A leased app hands the next lease nothing it reads.** Either the scenario works only in what it founds beneath the app, such as a tenant Star and people it invites, or the lease resets the app through operations a person can call. D2 decides which.
- **DI5. Every run prints how many packs it ordered.** A run that ordered more than its budget says so, as a run that leaves a pack behind does today.
- **DI7. A reset Galaxy holds what a Galaxy holds right after its claim, and a test proves it.** The test claims one Galaxy, works in it as a scenario does, resets it, and compares its storage with a second Galaxy just claimed. Only the certificate state and the names may differ.
- **DI6. A local stack runs the same code and orders nothing.** A local stack orders no pack, so its scenarios keep claiming fresh apps, and nothing in this task changes what a local run proves.

Claims the design rests on:

- **C1.** A tenant Star beneath an app needs no pack of its own: `packHosts` names the app's host and its wildcard, and `shared-app.ts` relies on it.
- **C2.** A Universe orders no pack. Only a Galaxy's claim orders one, and the Universe's host is covered by the zone's own `*.lumenize-test.dev` pack.
- **C3.** Most scenarios claim an app of their own because their subject is that app's Galaxy. Counted on 2026-12-10 by the Stage 1 review, of 98 scenario files, 29 share the run's app and 69 do not. Of those 69:
  - **About 34 work in the Galaxy's own state.** 17 build in its container, such as `build-box` and `first-app-built`. 8 drive its chat through `chatCast`, such as `waiting-posts-answered`. Others write `Chat` resources at the Galaxy or drive Studio's chat.
  - **About 20 have a claim, a signup or a deletion as their subject**, such as `claim-lifecycle`, `signup-to-first-app` and `deleted-on-cloudflare`.
  - **About 6 only found tenant Stars**, such as `host-rule` and `passage-not-dominion`, and could share today.
- **C4.** The agent reads a Galaxy's whole chat thread on every turn (`Galaxy.#thread`), and answers every post in it still waiting. So a turn in a reused Galaxy sees every message an earlier scenario posted there, and answers a post an earlier scenario left unanswered. A Galaxy has one chat (`DEFAULT_CHAT_ID`), and no operation a person can call clears it.

## Constraints

- `live.md` § *`/live` is the DEFAULT tier*: a reused app is still built from real logins, never a fixture a scenario could build wrong.
- [ADR-009](../docs/adr/009-real-auth-path.md): the apps a target keeps are claimed and signed into by real email.
- `security.md`, its first bullet: no binding, flag or env var may make `requireDominionHere`, `requireChatFloor` or `requirePermission` pass for a caller the design refuses. D4's reset bypasses none of them: it requires dominion over the Galaxy.
- `live-scenarios.md` § *A `/live` scenario MUST NOT compensate for its environment*: a harness helper performs only steps production performs. D4's reset is a step production does not perform, so this task adds an exception there, and DI7 is what keeps the reset from becoming a fixture built wrong.
- [ADR-021](../docs/adr/021-every-scope-has-its-own-host.md): the certificate set never grows with tenants, which is why a tenant Star rides its app's wildcard.

## Beyond this task

- ⚠️ Design consideration: a full-registry deployed sweep that orders a handful of packs can run nightly without approaching either authority's limit, and could then run at a higher `--concurrency`, since the certificate wait is most of what it overlaps today.
- ⚠️ Design consideration: production orders one pack per Galaxy and never deletes one early, so it does not meet this problem. Whether production should fall back to the other authority when a pack stalls is its own question, and this task must not settle it.

## Open questions

None open.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | A target's kept apps are recorded nowhere. Their names derive from the target and the pool's size, and a run that finds a name unclaimed claims it (was Q1). | A file in `$TMPDIR` keyed on the target, as the shared app has today: it lives on one machine, so the nightly sweep's separate checkout would claim a second pool. |
| D2 | A leased app is handed on with no reset. A scenario that leases one works only in what it founds beneath it, and reads nothing at the app's own level that an earlier lease wrote. A scenario whose subject is the app's own state resets it through operations a person can call. The plane's `resetDevData` resets a `.dev` Star's data; the Galaxy's chat and built version have no such operation today, so C4 bears on those scenarios (was Q2). | A reset entry only the harness can call: `security.md` rules out any entry that lets the harness do on the deployed target what a person cannot. |
| D3 | A target keeps one app per scenario that may run at once, plus one, read from the run's `--concurrency`: three at today's `--concurrency=2` (was Q3). | A fixed count: it would fall short the first time a sweep ran at a higher concurrency. |
| D4 | A Galaxy on the deployed test target can be reset to what it held right after its claim: its chat, turns, source, builds, `.dev` Star and grants go, and its names and certificate stay. The entry exists only where the deployment's config enables it, by a var `scripts/test-deploy-config.mjs` swaps in as it swaps `CERTIFICATE_AUTHORITY`, and its selftest checks production's config lacks it. It requires dominion over the Galaxy, and no user-developer or agent doc names it. Larry's framing, 2026-12-10: a feature for testing, not for users (was Q4). | A chat feature for users, several chats or a clear button: product work for a need only tests have. Sensing `lumenize-test.dev` in code: the same switch with a hostname in product code, and nothing checks it. No reset: about 34 scenarios keep ordering a certificate each. |
