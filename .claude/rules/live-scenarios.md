---
paths:
  - "apps/nebula/harness/**"
---

# Writing a `/live` scenario

`live.md` says when to drive the running system and why `/live` is the default tier for behavioural
coverage. This file is what a scenario, and a helper under `apps/nebula/harness/`, must and must not
do. A scenario built from real logins has no fixture to build wrong, and every rule here protects
that property.

## A `/live` scenario MUST NOT compensate for its environment (2026-09-02)

**A helper under `apps/nebula/harness/` MUST perform only steps production performs, and MUST NOT
bridge a difference between the local stack and production.** The tier is worth its cost for one
reason, stated above: a scenario built from real logins has no fixture to build wrong. A
compensating helper puts the fixture back — it is a fixture that happens to be a function.
`provisionAndLogin` is the allowed kind: every step it takes, a browser takes. `pointLinkAt` was the
forbidden kind: it re-pointed an emailed link's host at the local stack before following it.

**The tell is in the JSDoc.** A helper whose comment explains why the harness environment differs
from production is compensating by definition. Such a helper MUST be treated as a defect in the
environment or the code, never as harness plumbing: fix what differs, delete the helper, re-run the
sweep. **The re-run is the point** — it surfaces whatever the helper was hiding before Larry meets
it by hand (Larry, 2026-09-02: *"the vast majority of all bugs we find after a task file is finished
are because of helpers we used to test during the task file build"*).

**Where it bit (2026-09-02):** local `wrangler dev` inferred its host from `wrangler.jsonc`'s
`routes`, so every login link a local stack emailed pointed at **production** — 22 green scenarios,
found by one hand-driven click. Both fixes were to the environment and the code, never a helper:
`apps/nebula/scripts/local-config.mjs` strips `routes`, and a Client's host node stamps the upgrade's origin
into `callContext.originRequest` so a mesh-borne facade mints from it rather than the issuer. ⇒
**Every emailed link is now followed AS SENT in every lane**, which is the property to defend: a new
host-rewriting helper is a regression of this rule, whatever its JSDoc says.

**An exception stands, which Larry approved on 2026-11-14: the local persona mail relay.**
`apps/nebula/scripts/persona-mail-relay.mjs` hands a persona's mail to `wrangler dev`'s `email`
handler as it arrived. Cloudflare delivers mail only to a deployed Worker, so nothing in the
environment or the code could be fixed instead. The stack starts it, in the harness and under
`npm run dev` alike, and no scenario calls it, so a scenario stays the same in both venues.

**A second exception, decided 2026-12-10: a leased app's reset, `Galaxy.resetToClaimed`.** It is the
one step a harness helper takes that production does not. On a deployed target a scenario that
declares `needsGalaxy` leases one of the target's kept apps instead of founding its own, and
`harness/lib/kept-apps.ts` resets that app's Galaxy to what a fresh founding leaves before the
scenario runs. Production never resets a Galaxy: its config sets `vars.GALAXY_RESET` to `off`, and
only the test deploy's config turns it on. What keeps the reset honest is
`apps/nebula/test/test-apps/baseline/galaxy-reset.test.ts`, which compares a reset Galaxy's
storage with a freshly founded one's, table by table. It leaves out the Clients connected at the time,
empty tables and the Workspace's clock columns. A change to what a founding writes MUST keep that
test passing, or the leased scenarios run on a Galaxy no founding leaves.

**A lease puts back the Galaxy's own storage, the `.dev` Star's resources, and the account's and
app's names. It leaves everything else as the last scenario left it.** So a scenario that reads or
changes anything else MUST keep founding its own app. Examples are a row in the Registry, such as a
persona's or the `.dev` Star's own; a Profile, the owner's or the app's agent's; and what the `.dev`
Star keeps outside its resources, such as its copy of the agent's files.

**A scenario MAY hold back a page's frames to choose which of two answers arrives first.** That is
not compensating: the network can deliver either order in either venue, every frame is the
server's own, and no state is built. `holdFrames` in `harness/lib/browser.ts` holds the frames
that match one test until a frame matching another has reached the page. A limb that holds frames
MUST assert that the hold held something and was released by the frame it waited for. A predicate
that matches nothing leaves the order to chance, and the limb then passes whatever the code does.
Decided 2026-12-06, when `pages-ask-for-names` had to deliver a page's tree after its `_About`.

**A scenario MAY fail or hold a page's requests to one host, to make the page wait as it does before
that host's certificate is served.** That is not compensating: a network can do either in either
venue, every answer that arrives is the server's own, and no state is built. The limb MUST assert how
many requests it failed or held, and that the page moved on only after it stopped. `steerHost` and
`movedOnceReady` in `harness/lib/browser.ts` do both, for `waiting-page`.

**A hold released by a timer MUST be asserted released by the timer, and for how long it held.**
A hold that ends early, on a frame nobody meant, would let the limb pass on timing it never built.
**A stall on a Client's socket MUST hold every frame in its direction and release them in the
order they came,** never some of them, since one host sends on one socket in order and production
never delivers a later frame first. `stallSocket` in `harness/lib/socket-stand-in.ts` does both,
and records `releasedBy` and `heldMs` for the limb to assert. A stall set while another holds
replaces it, and the replaced stall keeps its frames until its own release, so frames can arrive
ahead of those it holds; `catch-up-keeps-failing` relies on that. Larry approved both on
2026-12-08, for `stale-write-catches-up`.

## Reading the Worker's logs

**`DevStack.logs` holds the Worker's own lines in both venues: a local stack's stdio, or on a
deployed target a `wrangler tail` filled in by Workers Logs (`harness/lib/deployed-logs.ts`).**
Neither deployed channel delivers every line, and in `experiments/tail-abort/RESULTS.md` no line was
lost by both: the tail loses each line an abort ends on an object hosting live tabs, and Workers Logs
lags up to about ten minutes. So a limb reading the logs runs in both venues, and `DevStack.logs` is
required: a scenario MUST NOT branch on the capture being absent.

**A scenario MUST NOT attach a `wrangler tail` of its own.** Each attach or detach is a code update
for the Worker, which resets every object running on it about 5 minutes later, and a reconnect
wrangler makes for a dropped tail is another attach. A deployed sweep attaches one tail for all its
scenarios, and a scenario that needs an object's id reads it from Workers Logs, as
`deleted-on-cloudflare` does (`experiments/abort-neighbor/RESULTS.md`).

- **Lines MUST be compared by when they were logged, with `loggedAfter` (`harness/lib/stdio.ts`),
  never by position.** A deployed capture arrives one invocation at a time, when each ends, so a
  later request's lines can arrive ahead of an earlier one's.
- **A scenario MUST NOT time an action off a log line of a turn still running.** Deployed, that
  line arrives when the turn's invocation ends, so the action lands after the turn. Take the
  sign from what a client receives: `studio-takes-in-new-posts` posts on the turn's first stream chunk
  (`onStreamChunk`). Bit 2026-11-11, when it posted Austen's message after the turn it was
  meant to interrupt.
- **Lines MUST be counted by when they were logged, never by how many arrived.** A deployed
  capture can hold one line twice, from the tail and from Workers Logs, and the two copies can
  differ in a `null` field. `deploy-cuts-a-turn` counts distinct `at` values.
- **A wait for a line MUST use `LOG_WAIT_MS`**: 20 s locally, eleven minutes deployed, where a line
  only Workers Logs holds can take that long. A wait returns as soon as its line is in.
- **A check that a line is ABSENT MUST wait for a barrier and then call `settleForAbsence()`
  before it counts.** The barrier is a line logged after the one that must not appear; locally that
  is enough, but deployed a line from another invocation can arrive after its barrier, so the
  settle waits 30 s there. Where the barrier comes from the same invocation as the absent line, as
  the Gateway's per-frame `route` line does for what the frame woke, no settle is needed:
  `forged-continuation`'s `frameDone` is the example.
- **A check that a line is ABSENT MUST count only lines carrying an id its own run minted,**
  such as the `operationId` of the call it made. The deployed Worker is shared, so another run's
  line of the same kind can land in the window and fail a scenario whose own call was clean. Bit
  2026-11-30: `scope-teardown` counted every `teardown failed` line, and failed on one that
  another scenario's deletion wrote half an hour after the deploy.
- **A limb reading a WebSocket upgrade's own lines, the node's start and its accept, MUST read
  them after the socket closes.** Deployed, an upgrade's invocation ends only then, and so do its
  lines. `scope-hosts-its-clients` limbs 2 and 4 are the example.
- **A check that needs a fresh stack MUST be guarded on `HARNESS_TARGET_URL === undefined`.** The
  deployed Worker is long-lived and shared by every run, so "no Star of this name ever started" or
  "this file was never written" holds only on a stack the scenario booted.
- **The deployed `DEBUG` is production's plus `TEST_DEBUG_ADDED`**
  (`apps/nebula/scripts/test-deploy-config.mjs`). A namespace a scenario reads deployed MUST be in
  one of the two, as a local read needs it in `bootVars`.

The deployed capture carries lines of the harness's own too: an access line in `wrangler dev`'s
shape for each request event, `[wrangler:info] POST /auth/magic-link 200 OK`, path only, and a
`[harness tail]` or `[harness logs]` notice when an event was truncated or did not parse, when the
tail sampled, or when a Workers Logs poll failed.

**A limb that COUNTS log lines MUST first wait for a line its own request logs after the thing it
counts.** The stack's stdio reaches the harness late and in bursts, so a count read too soon passes on
a tree where the failure it looks for happened. Bit 2026-09-27: `display-names-reach-subscribers`
passed one run in two under the mutation it was written to catch, until it waited for a line the
accept request printed after the Worker's warnings. That line arriving also shows the capture works.

**That line MUST be a debug line the same invocation logs last, never the request's access line.**
`carryOutAcceptance` logs `accepted` after any failed display-name write, and `handlePendingMembership`
logs `card answered` after any failed read. Deployed, an access line comes only from the tail, which
drops events, and Workers Logs keeps no copy: on 2026-10-14 the tail lost all four of
`invite-consent`'s card reads, and the limb waited eleven minutes for a line that could not come. On
the shared target an access line can also be another run's. A facade call's markers carry an
`operationId` the call mints, and the limb waits for that call's completion line
(`waitForDebugLines`, `harness/lib/stdio.ts`).

**A wait for a line about one client MUST match that client's id, never count lines of the kind.**
Another client's line of the same kind can arrive in the window, deployed especially, and pass for
it. Bit 2026-10-15: `build-reaches-every-studio` limb 2 counted reap lines after pausing P's Studio,
took limb 3's closed tab's reap for P's, and passed under a mutation that stopped P re-subscribing;
it now matches P's tab id, which the page keeps under `lmz_tab`.

**A limb MUST pick its line by the line's namespace as well as the id it names, with the same test it
waited by.** Several parts of the Worker can log one id, and a deployed target logs more of them than a local
stack whose `bootVars` name only a few. Bit 2026-12-23: `app-chats-open` waited for the Star's line
about a chat's node, then took the first line naming that node. Deployed, that was a line of the
plane's.

**A debug entry MUST be read through `debugLines` (`harness/lib/stdio.ts`), never matched line by
line.** wrangler prints each entry as a multi-line JSON block, its `namespace` and its `data` on
different lines, so a test for both on one line is false on every tree. Bit 2026-10-06:
`scope-hosts-its-clients` asserted that a refused upgrade started no Star that way, and passed
whatever happened; only its positive control, which found no start where there plainly was one,
showed the match could not fire.

**A log added to diagnose a scenario's failure MUST have its namespace in that scenario's
`bootVars` `DEBUG`, when the scenario sets one.** That value replaces the Worker's `DEBUG` for the
boot, and `@lumenize/debug` prints only `error` outside it. So the new line prints nothing in
exactly the run it was written for, and nothing reports the drop. Check it by booting the scenario
with a fault that fires the log, then finding the line in the stack's stdio. Bit 2026-10-13: a warn
under `nebula.Galaxy.model` was added to capture a Workers AI 400 seen only in `first-app-built`,
whose `bootVars` named six other namespaces. With `nebula.Galaxy.model` added, a boot of
`studio-codegen-rest` with an invalid `WORKERS_AI_TOKEN` printed the line.

**A limb that picks its own Client's line out of the logs MUST match that Client's own id, and MUST NOT match any id the scenario did not open.** A deployed target is shared, so its logs carry other runs' Clients. A page keeps its tab id under `lmz_tab` in `sessionStorage`, and a line's `clientAddress` ends in that id. Bit 2026-12-18: `resubscribe-when-lost` limb 1b took another scenario's reap on the shared app for its paused Studio's, and counted that Client's batches.

## Timing a limb against the code it drives

**A limb's page MUST act only after its connection is up, as an app waits on the factory's `ready`.** A page that acts sooner has its first ops sent twice, once queued and once by the first connection's restore, and the second copy can answer what the code under test was holding. Bit 2026-10-11: a gate's resend survived its mutation for exactly that reason.

**A limb that needs a message to reach one Client before it acts on another MUST wait for that message itself, never for the answer to the write that sent it.** The writer's answer and the other socket's message leave the host together, and deployed either can arrive first. Bit 2026-12-17: `stale-write-catches-up` limb 7 subscribed a second list once B's oversized write was answered. Twice deployed, A's message came later, so the list joined before A's catch-up began, and the limb failed on a catch-up that rightly named it. It now waits for the `incoming_call` frame carrying the write's moment.

**A mark on a frame's window measures a navigation only once the frame holds the document the limb
means.** An iframe starts at `about:blank`, and its first real load clears whatever was set there.
Bit 2026-10-15: `build-reaches-every-studio` limb 5b marked a frame before its first load and read
the load as Studio's fallback, passing at 2.1 s under a mutation that made the fallback wait 10 s. A
limb MUST wait for the frame's own origin first, and SHOULD count loads per tab in `sessionStorage`
where a reload can come before the mark.

**A limb's wait MUST sit well inside any bound the code under test has.** A backstop that fires within the limb's wait rescues the mutation it exists to catch. Bit 2026-10-12: a version gate's 30 s bound reopened a stranded gate inside a 30 s wait, so a real wedge passed; the wait is now 15 s, and the correct path answers in about half a second.

**Every wait a scenario makes MUST be bounded, so a mutation that leaves it unsettled ends in the limb's `✗` line.** A subscribe, a `ready` or a read the code under test never settles otherwise holds the run until someone stops it, and the run reports nothing. `within` in `harness/lib` bounds a Promise. Bit 2026-12-17, twice in one phase: a mutated refusal path stopped the Client, and a mutated batch left a list unrejected, and both runs hung with no verdict. A Playwright wait inside `within` SHOULD pass `{ timeout: 0 }`, so `within` ends it and names the subject. Playwright's own timeout otherwise fires first, with a message that names nothing: bit 2026-12-21 in `file-image-shows`, where two caught mutations read as runs with no verdict.

## What the harness constructs, and what each limb proves

**A scenario MUST export, as `expectedPageErrors` and `expectedToasts`, each page error and platform toast its pages cause on purpose.** `drive.ts` fails a scenario at its end on a line no pattern declares, and on a pattern no line matched (`harness/lib/page-check.ts`). A page error is a throw no handler caught, or a `[lumenize] uncaught` line; a platform toast is a `[lumenize] toast` line. Every browser comes from `launchChromium`, which hears every page in every context. `toasts-in-an-app` is the example. Where the model writes the app, its code may throw until the model mends it. Such a scenario exports `modelWritesTheApp`, and an error from the app's own `.dev` page is then printed and fails nothing. One from Studio's page still fails the run.

**Check what the harness CONSTRUCTS, not only what a scenario asserts.** A helper that builds
the credential is a mock wearing a helper's name, and every scenario riding it asserts over a
shape production cannot mint — a `connectDriver` mint path that set the issuing instance from the
scope made narrowing the scope narrow the claim in lockstep, so no scenario on it could produce a
denial by narrowing, the exact denial the passage/dominion work existed to create. **`connectDriver`
now has exactly two ways in: a real login, or a `session` the server minted.** A scenario needing a
wrong-shaped token for a negative control uses `mintDegradedToken` (rung 4), which is not a login
and never reaches `connectDriver`.

**A limb about what the model did with a tool MUST check that the tool was called and answered, beside what the reply says.** A model kept from one tool finds another way, and its reply reads the same. Bit 2026-12-22: with every clone refused, the model built the repo from `remote add`, `fetch` and `cat-file`, and answered the question about it correctly. `turnCallsOf` (`harness/lib/turn-calls.ts`) lists a reply's calls with each one's result or error.

**A limb that checks something is absent from a page MUST first find it with the same selector, on that page or on one where it belongs.** A selector that matches nothing passes the check whatever the page shows, as it does once a `data-testid` is renamed. Bit 2026-12-26: `waiting-posts-answered` checked that Studio's `turn-line` had left Austen's page, and had never seen it there. It now fails unless the line showed first.

⚠️ **A multi-limb scenario reddens on its FIRST failing limb, which hides every later limb's
vacuity — so mutation-check PER LIMB, not per scenario.** Bit 2026-08-16: `passage-not-dominion`
went red under the mutation it was written against, which looked like proof the whole scenario was
capable of failing. It was not — its third limb called a Galaxy method on a Star, so it was refused
for "no such method" rather than for lack of passage, and would have stayed green if that limb's own
property broke. The scenario's redness came entirely from limb 1. ⇒ **Each limb needs a mutation
that isolates IT, and a positive control proving the thing it calls is reachable at all.** And where
a refusal is the assertion, **match the MESSAGE**: a boundary refusal and a dominion refusal are
indistinguishable as booleans, which is exactly the collapse such a scenario usually exists to catch.
