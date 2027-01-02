# Drive the Running System (explore / verify / debug)

For anything a user actually perceives — a Studio flow, a rendered change, a reconnect/reload behavior,
a permission effect — **you MUST ground yourself in the RUNNING system, not just the code and green
suites.** Code and runtime diverge (the chat-history capability was fully present in code but never
wired into the UI); a green vitest run is necessary, not sufficient, for what a user sees.

- **Explore first.** Before acting on a UI/behavior request, you MUST pull up the running app to confirm
  you understand what the user means and what the current behavior actually IS — the runtime analogue of
  reading the file before editing it (and stronger for UI, since the code can look wired when it isn't).
- **Verify before done.** After a user-facing change, you MUST drive the affected flow and MUST attach
  the evidence (assert outcome or a capture) when you report it done.
- **Debug with it.** When something's off, drive + inspect to see what actually happens.

**How:** the `/live` skill, or `npx tsx apps/nebula/harness/drive.ts <scenario>` (`apps/nebula/harness/`).
It boots a fresh local `wrangler dev`, mints an identity, drives + inspects (API via `NebulaClient`; UX
via Playwright — screenshot / a11y / console / network), exits non-zero on failure. Needs `.dev.vars` +
a `wrangler login` session; **Docker only when the scenario declares `needsContainer`** — a
container-free boot skips the image build entirely.
A deployed wait for a log line can run eleven minutes, and says what it waits for after thirty
seconds. When you already see what you need, `pkill -INT -f 'drive.ts <scenario>'` stops the run,
keeps its whole capture and cleans up, as a failure does.

⚠️ **After changing anything a scenario you did NOT write depends on, you MUST sweep the whole
registry — `drive.ts all` (add `--fast` to skip the Docker ones). Within a `/build-task` build, the build's own full sweeps meet this, and a phase between them runs the scenarios its change touches (`/build-task` § *2d*).** The registry is a suite nothing
runs: `/live` is not in CI, so breaking someone else's scenario is silent until whoever owns it
happens to run it, which for an untouched one is never. Measured 2026-09-01: a build shipped its own
five scenarios green while breaking **nine of the seventeen** that came before it — a shared login
helper, an acceptance semantic, and a login form deleted from a screen three scenarios drove. No
vitest suite could see any of it, and the sweep that found it takes about four minutes.
⚠️ The sweep `pkill -9`s this checkout's workerd between scenarios (a stray one starves the next
boot), which takes down a co-running `npm run dev`'s workerd too, and `wrangler dev` does not
reliably respawn it (bit twice 2026-09-02). It matches by the path of the binary, so another
repo's test run on the same machine is left alone; until 2026-11-11 it killed every workerd on
the machine. It then stops every `workerd-nebula-…` container, a co-running stack's
included, since a `wrangler dev` killed that way leaves its containers up and they hang the next
`apps/nebula` vitest run. It also removes every one that has exited. If a hand-driven stack is
up, expect to reboot it after a sweep.
⚠️ **A source edit during a sweep invalidates every scenario after it** — each scenario boots its
own `wrangler dev`, which hot-reloads on a save under `apps/nebula/src/` and answers a mid-request
`503`. Wait for the run, or start a fresh one, as `testing.md` says for a running vitest suite.
Harness and scenario files are not watched, but every child re-imports them at spawn, so an edit
there MUST be a complete, type-checked write. Since 2026-09-06 the sweep DETECTS this rather than
trusting the rule: it fingerprints the watched tree and re-checks it around every scenario, so a
tainted sweep exits non-zero instead of reading as a real one.

**After a sweep fails or stops, the next run SHOULD be `drive.ts all --rerun`, never another full
sweep.** It runs only the scenarios with no pass on the tree in front of it, so it resumes a
stopped sweep and reruns everything after an edit to the code or the harness. A rerun therefore
counts at a closing gate exactly as a full sweep does. `harness/lib/sweep-record.ts` says what
the tree is, and `drive.ts` says what it is deployed. Naming two or more scenarios, `drive.ts a b c`, sweeps only those into the same record, so a deployed pass of a build's own scenarios resumes with `--rerun` too. That rerun MUST name them again, as `drive.ts a b c --rerun`. After a pass of a few named scenarios, `all --rerun` runs every other scenario in the registry, since none of them has a pass on that tree. Bit 2026-12-20: a deployed `all --rerun` meant for one flaky scenario started 97, and was stopped before it ordered a certificate.

- **A scenario that fails, then passes on a rerun with nothing changed, is a flake, and the rerun
  names it.** It MUST be reported as a flake where the sweep's result is reported, and MUST NOT be
  read as a pass that cancels the failure: retrying a red away is how a quiet failure survives.
- **A failure the host slept under is neither.** A run notices a gap of a minute or more in its own clock and prints `💤 the host slept` with the failure. The sweep records no verdict for it, so the rerun runs it again and a pass there is not a flake.

## `/live` is the DEFAULT tier for behavioural coverage (2026-07-30)

**The `/live` scenario MUST be written first. You MAY drop to the vitest-plugin lane when the behaviour is
genuinely pure — a predicate, a parser, a classification table — and the test MUST then say why it
needed no running system.**
**A behaviour that turns on a choice the real model cannot be made to make MAY gate in a lane that
scripts the model's output behind the real commit path, and its scene MUST still run in `/live`,**
gating there only on what holds whatever the model chooses; the lane test MUST say that is why it
is there. Decided 2026-11-11 on the agent loop: which waiting post a decision picks, which posts a
closing message answers and whether the model calls `invite` could not be asked of the real model,
so `/live` gates on them could not fail.

This inverts the older "calibrate, reach for it when runtime behaviour is uncertain" framing, on
evidence rather than taste:

- ⭐ **THE LEADING REASON: a scenario built from real logins has NO FIXTURE TO BUILD WRONG.** This is a
  different claim from fidelity, and a stronger one. Fidelity says the *result* is trustworthy because
  the runtime is real; this says the *test* is trustworthy because there is no hand-built state for it
  to be wrong about. Every in-lane assertion rests on a fixture somebody constructed, and a fixture
  built in the SAFE shape passes whether the code is right or not — which mutation testing cannot
  catch, because mutating the code reddens a safe fixture too. Measured 2026-08-04, one build:
  **four** defects cost real time and **all four were fixture defects** — including a "member-less
  scope" fixture that had a membership on it, and in-lane invite tests reading the test-mode `links`
  map, so the email path was never exercised at all. None is constructible in a scenario whose state
  is produced by the system under test.
- **The repo's own record.** `testing.md`: *"historically `for-docs/` tests have found more bugs than
  all other tests combined."* Nothing comparable has ever been recorded for the isolated tiers. Those
  mini-apps are gone now that we build an app rather than libraries, and `/live` is what replaces
  them — so the tier that found the bugs currently has no successor unless you write one.
- **Mutation cannot substitute.** "Must go red" proves an assertion CAN fail; it is structurally
  blind to whether the thing asserted against resembles production, because mutating the code makes
  an unfaithful fixture red too. Both are required. (Measured 2026-07-30: a mutation-validated
  vitest-plugin test "covered" `authedFetch`'s refresh-on-expiry using a token *born* already due —
  green, and it proved the re-mint path runs, not that a session survives a real lapse. Only the
  live run produced a real 401 from a real server.)
- **It PREVENTS rather than detects.** `/live` has no test subclass to reach through, no `as any`, no
  mocks — you can only assert on what the real system did. In the same build, seven vitest-plugin
  tests could not fail; the one `/live` scenario had zero on first write.

⚠️ **The wall-clock objection is retired by a NUMBER, so stop arguing with it.** A full real-email
round trip — boot a fresh `wrangler dev`, found a Universe, send a real invite, click real emails,
assert, exit — is **~13 s end to end, of which 3–7 s is the scenario** (measured 2026-08-04, three
container-free scenarios). Every objection ever raised against this tier has been worth about thirteen
seconds. The older framing — that the boot costs the AGENT's time, not the reviewer's — is still true
and still the right answer when a scenario IS slow, but it concedes the premise; the measurement does
not. ⚠️ If a run seems to take minutes, **suspect your own scenario before the tier**: a leaked
`waitForEmail` waiter keeps Node's event loop alive, so the process prints its verdict and then hangs,
which is indistinguishable from a slow boot. That exact bug is what made this tier *look* expensive.


⚠️ **The sibling failure blames the mail instead — a waiter that cannot tell whose email it got
reports as a slow or missing send, never as the filter bug it is.** `testing.md` § *An email waiter
MUST name whose mail it is waiting for* owns it, along with the two shapes it takes and the audit
that checks them, because it is a property of every email waiter, not only of `/live`.

⚠️ **DO NOT ASSERT THAT YOU LACK THE ACCESS — CHECK.** The most insidious skip is not "this is slow",
it is *"I can't run that here, it needs Docker / real email / a deployed Worker"* — because it reads as
a **fact** rather than a preference, so nobody challenges it, least of all you. It is a **trained
prior**: in most environments an agent genuinely has none of this. **In this repo that prior is false,
because it was deliberately made false.** What is actually present:

- **A real email round trip**, not a mock and not a test-mode shortcut — `provisionAndLogin` /
  `loginViaEmail` wait on the deployed email-test Worker via the `*@lumenize-test.dev` catch-all, extract the
  link from the message that genuinely arrived, and click it (ADR-009 rung 1).
- **Credentials on disk** — `.dev.vars` plus a `wrangler login` session. Verify with `ls`, do not assume.
- **Docker-free boots** — a scenario declaring `needsContainer = false` skips the image build entirely,
  so auth / impersonation / profile / resource work needs no Docker at all.
- **A scenario registry** in `apps/nebula/harness/drive.ts` — adding one is an import plus a line.
- **What failed deployed, readable afterward.** `node scripts/issues.mjs --worker <name> --since <time>`
  lists the Workers Issues a Worker raised, each with its latest Error and stack. The
  Worker's name decides which Cloudflare account it reads, and `scripts/cloudflare-account.mjs` hands over
  that account's id and the headers to send. The same headers query Workers Logs through
  `POST …/workers/observability/telemetry/query`. In a cloud session with no `.dev.vars` it reads
  production only, with a key the session never holds.

⇒ Before writing *"this can't be tested live"*, run the check that would falsify it. Bit 2026-08-04
three separate times in one session: the harness's default login path was already rung 1, `.dev.vars`
and the wrangler session were both present, and `needsContainer = false` already existed — none of it
discovered until someone asked why the tier had been skipped.

## Writing a scenario — `live-scenarios.md`

**What a scenario and a harness helper must and must not do lives in `live-scenarios.md`, which
loads when you touch `apps/nebula/harness/`:** no helper that makes up for a difference between the
local stack and production, comparing and timing a read of the Worker's logs, checking what the
harness constructs, and a mutation check for each limb of a multi-limb scenario.

## Two venues, one registry — local is the default; deployed is a deliberate pass (2026-08-29)

Every scenario in `apps/nebula/harness/drive.ts` runs unchanged in two venues: a fresh local
`wrangler dev` (the default), or a deployed worker via `HARNESS_TARGET_URL=<url>`. **Local MUST be
the default venue for writing and iterating on scenarios — container builds included.** Local
`wrangler dev` + Docker runs the FULL contract: no `/dev/fuse` exists there, but computerd
materializes the synced `/workspace` subtree onto the container's real disk, which is functionally
equivalent for a build (`containers.md` § *There is NO source-push step* carries the subtree
contract). Measured: a container-free scenario is ~13 s end to end; the full container `build-box`
is ~110 s including the boot; a deployed iteration costs those same seconds PLUS a 4–8 minute
deploy (docker build, push, rollout, propagation) on every code change. The belief that a real build needs
the deployed mount was the root-level VFS seeding bug observed locally, and it held for a day as a
"structural" fact (bisected 2026-08-29, `experiments/fuse-bisect/RESULTS.md`).

**A deployed pass MUST still run — at the wipe gate/milestones, and after changes to the container
image, `@cloudflare/computer`, or the toolchain triple** (`bash apps/nebula/scripts/deploy-test.sh`,
then the same drives with `HARNESS_TARGET_URL`). It is not the inner loop and MUST NOT be dropped
either, because it alone catches the deploy-only failure class: the Worker startup CPU limit (error
10021 — which shipped behind weeks of green local tiers, and is why the compilers task existed),
custom-domain claiming, image-rollout/propagation skew, real kernel FUSE, persist-before-`abort`,
and the stuck-flag race. It also catches what a page meets only deployed. Cloudflare's edge adds its Web Analytics
script to every page, and a local stack serves Studio's pages and the auth pages from vite, which sends
no strict policy. So a change to a page's Content-Security-Policy is checked in full only deployed. Bit
2026-12-20: the strict policy refused the edge's script on every deployed page, after a green local sweep. `test-nebula` is the standing deployed target, redeployed in place under
one stable name (deliberate — fresh names would strand a DO-namespace set per run; the script
header carries the reasoning). Do not delete it as clutter. A deployed sweep spends most of its time
waiting on Cloudflare, so `drive.ts all --concurrency=N` overlaps the waits: at 2 it took 79.5 min
against 142 one at a time (2026-10-04). A local sweep refuses it. At the wipe gate or a milestone,
`bash apps/nebula/scripts/deployed-sweep.sh` runs that sweep against a deploy of the committed
`pre-alpha` head, from a checkout of its own, and leaves `$TMPDIR/lumenize-deployed-sweep-latest.log`
for triage. A full deployed sweep orders about a week's certificate budget, so it SHOULD NOT be
started before reading the orders line of the last one (below).

**A deployed pass counts only once the deploy's self-check has matched `HEAD`.** `deploy-test.sh` ends by printing `Test worker live and matches HEAD`, and exits non-zero when the deploy fails. A self-check on `/_version` MUST wait for a run of matches through `apps/nebula/scripts/await-version.mjs`, as both deploy scripts do: a rollout answers a match and a miss in turn, so one answer proves nothing (2026-12-02). A scenario run after a failed deploy passes against the previous one, and nothing in its output says so. A script that chains the deploy and the drives MUST stop on the deploy's exit code. Bit 2026-11-12: a registry push failed, the chain went on, and four scenarios passed against a deploy two commits old.

**A build whose change can only show deployed MUST end its close-out with a deployed pass of its own scenarios** (Larry, 2026-10-07). That covers a change to what a Client hears back, to teardown or `ctx.abort()`, to Workers KV or auth, to certificates or placement, or to a container. It also covers a change to the headers a page is served with. Deploy with `deploy-test.sh` and run the scenarios the build wrote or touched; each captures the Worker's logs as it runs (`live-scenarios.md` § *Reading the Worker's logs*). The full sweep stays at the wipe gate and milestones. No local tier can stand in, because no local Galaxy orders a certificate, a local abort delivers every frame, and local KV reads back its own writes. `tasks/archive/nebula-clients-connect-to-their-scope.md` § *Build notes* has what that build's deployed pass found.

**A deployed run whose scenarios fail one after another at a new app's certificate wait has met the certificate authority's limit, and a rerun SHOULD NOT be started into it.** Each new app's Galaxy orders a pack on `lumenize-test.dev`, so a full sweep orders dozens. A pack that waits in `pending_validation` for the whole wait is the sign, which Cloudflare's troubleshooting names as a limit at the authority. A rerun orders more, and the fix is to wait or to order from another authority. The test target orders from Let's Encrypt, which allows 50 certificates per registered domain every 7 days. `scripts/test-deploy-config.mjs` swaps `vars.CERTIFICATE_AUTHORITY` to it. Bit 2026-12-10: Google Trust Services stopped validating the test zone's packs, and 21 scenarios in a row failed before their own code ran.

**A deployed run prints the certificate packs it ordered, read from the zone's listing.** A scenario that declares `needsGalaxy` leases one of the target's kept apps, whose pack stays, so it orders none. The orders that remain come from the scenarios whose subject is a claim, a sign-up or a deletion. They also come from those that keep their own app because a lease cannot reset what they read or write. The scenarios that found only tenant Stars order one each (`tasks/roadmap-backlog.md`, row RM332), and so does any kept app a run had to found. Read the line against the authority's weekly limit above before starting another run.

**A red in a build's own deployed pass SHOULD be run on the commit before the build before it is reported as the build's.** A rerun on the shared target repeats a red that predates the build. Deploy the base commit with `deploy-test.sh`, run the red scenario there, then deploy `HEAD` again; the pass counts only once the self-check matches `HEAD`. A build that adds or removes a Durable Object class cannot deploy its base this way, since the base's config lacks a class the target holds (2026-12-08: `build-box` and `deleted-on-cloudflare` failed on the commit before the Vapor build too).

**A local sweep never runs the deployed-only paths, so a change to what a Client hears back MUST
be checked against them before the deploy.** They are `drive.ts`'s account sweep and the shared
app's cleanup, and every branch on `HARNESS_TARGET_URL`
(`grep -rln 'HARNESS_TARGET_URL' apps/nebula/harness`).

**A deployed pass SHOULD end by reading its target's Workers Issues since the pass began, and a new
issue is a finding even when every scenario passed.** Every deploy of either target has Issues on.
Read them with `node scripts/issues.mjs --worker <worker> --since <the pass's start>`, whose header
lists the standing issues that are not findings on their own. This adds nothing to when a pass
runs, which stays the call above.

⚠️ **Exploration, distinct from automated testing.** `.claude/rules/testing.md` owns the vitest suites
(the capable-of-failing, committed regression net); this is the *running-system* check. Both MUST be
used, cross-linked, and MUST NOT be merged — a finding here worth locking in becomes a vitest test there.
