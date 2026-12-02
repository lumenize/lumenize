# Every Client method resolves only when it did what its name says, and rejects for anything else

> **Archived 2026-12-02, built.** The local sweep and the deployed pass for each commit are recorded in § *Build notes*. Known since, and not corrected in the body:
> - D33 reversed D9 for a subscription after Phases 1 to 7 were built, and Phase 8 built it. So Phase 3's reader limb, in which a subscription's `ready` resolves holding `deniedNodes`, describes what Phase 8 replaced: a subscription the caller cannot read now rejects, and one that loses `read` ends.

**Status:** Pass 1, aligned with [ADR-026](../../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) as Larry reviewed it. `/review-task` Stage 1 ran on 2026-12-01, and Larry answered what it raised as D12 to D23. The phases are written, and writing them raised Q16 and Q17, which Larry answered as D24 and D25. `/review-task` Stage 2 ran on 2026-12-01, its findings are applied, and Larry answered what it left as D26 to D29. No question is open, and it is ready for `/build-task`. ADR-026 stays Proposed, since no ADR is ratified before pre-alpha launches. It lands before `nebula-app-creates-its-nodes.md` and before the wipe, and nothing gates it.

## Conventions

`B` is a blocker in today's code, `DI` an item of design intent, `C` a checkable claim, `Q` an open question and `D` a decision. Each is numbered in the order it was raised and never reused, so D4 is the fourth decision made, wherever its row sits. A gap in a series is an item removed or answered.

## Objective

**A page that calls its node has one place to look for a failure: the Promise rejects.**

```ts
try {
  await client.resources.transaction(ops);
  goToNextStep();              // the write has landed
} catch (err) {
  // an op was refused, a timeout, a dropped connection, a stale version, a bad argument
  if (err.retryable) retryLater();
  else show(err.resources);    // what became of each op, when the host refused one
}
```

## Context

A hand-off item of `tasks/archive/nebula-org-tree-keeps-its-history.md` found that `client.resources.querySnapshots` throws at the call for a bad selector and returns a Promise for a good one. Reading the other methods showed each family of methods telling its caller that a call failed in its own way, and Larry asked for one rule and an ADR to hold it. [ADR-026](../../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) § *Context* tells that history, and its § *The rule* is the rule.

These stand in the way, in `packages/resources/src` unless the item names another place:

- **B1: `transaction` never rejects.** `TransactionOutcome` (`frontend/conflict-outcome.ts`) has the kinds `rejected`, `timeout`, `infrastructure-error` and `ontology-stale` beside `committed`, so the line after `await transaction(ops)` runs whether or not the write landed.
- **B2: `query` and `querySnapshots` throw at the call.** `refuseListing` and `listingOf` (`query-hash.ts`) throw before `#queryOnce` builds its Promise.
- **B3: the subscribe methods throw at the call.** `subscribeQuery` and `subscribeSnapshots` run the same two checks, and `#subscribeQuery` throws from `requireOntologyVersion` for a Client built with no ontology version. `subscribe` and `subscribeQuerySubscribers` throw from it too, and `subscribe` has taken its hold on the resource by then, so the throw leaves a hold nobody releases.
- **B4: `query` and `querySnapshots` resolve for a caller who cannot read the node,** with no results and the node in `deniedNodes` (`QueryReadResult`), where `read` rejects for the same caller. A page that does not check `deniedNodes` renders an empty list.
- **B6: the kind `rejected` holds every way a transaction ends without committing,** and resolves with it: a permission the writer lacks, a failed validation, a conflict past its retries, a write to a deleted resource, and a conflict a person is merging (`human-in-the-loop`).
- **B5: an Error says nothing about trying again.** `OntologyStaleError`, `PermissionDeniedError`, `NodeNotFoundError`, `SlugTakenError` and `NoOntologyInstalledError` (`errors.ts`) carry a name, a check in `resources.ts` or `org-tree.ts` that throws a plain `Error` arrives named `Error`, and `callAsync`'s timeout rejects with a `DOMException` named `TimeoutError`. None carries `retryable`, which a `TransactionOutcome` does.
- **B7: `callAsync` accepts `onErrorOnly`.** Its options are `call`'s (`ClientCallOptions`, `packages/mesh/src/mesh-client.ts`), so `callAsync(…, { onErrorOnly: true })` compiles and the send forwards the flag. The host then sends no answer on success, and the Promise settles only when its 30 s timeout rejects it: a call that worked, reported as a failure. Nothing in the repo calls it that way.
- **B8: `transaction` throws at the call** for a put, a move or a delete that names no version and has no baseline in the local store. The engine has the same check and resolves `infrastructure-error` with `retryable: true`, which a caller of `transaction(ops)` never meets, since the Client throws first. `coding-your-ui.md` teaches the throw.
- **B9: `committed` covers a conflict settled for the server's value.** `computeTopLevel` (`frontend/conflict-outcome.ts`) resolves `committed` when an op ended `use-server`, which is also what an op gets when no handler answers its conflict. The caller's value was not written, and the line after the `await` runs.
- **B10: `orgTree.createNode` answers with a verdict that can say no.** It resolves `'differs'` when its id is held by a node unlike the one asked for, by a deleted node, or by another type's resource, and writes nothing. `resources.invite` resolves an ack whose `errors` lists each invitee a try failed for, which D20 keeps.
- **B11: the store catches a refused subscribe and logs it.** A page that reads `store.resources.Deal[id]` subscribes through `holdHandle` (`frontend/create-nebula-client.ts`), which catches the handle's `snapshot` and logs at `warn`. Once a subscribe refuses through its handle, a refusal the Client makes for a store read reaches only that log.
- **B12: Client methods outside `packages/resources` break the rule too.** In `packages/mesh/src/mesh-client.ts`, `callAsync` throws at the call for an invalid continuation, a disconnect rejects pending calls with a plain `Error`, a full send queue rejects with a `DOMException` named `QuotaExceededError`, and `patchMyProfile` rejects with a plain `Error`. `StudioClient.postUserMessage` (`apps/nebula/src/studio-client.ts`) calls the host's `transaction` itself and throws a plain `Error` holding the refusal.

The sections below say what each method resolves with once the rule holds, what is already right, and what is still to decide.

## Goals

- **One failure path.** `await` in a `try`, or `.catch`, sees every failure of every Client method. Today B2 and B3 escape a `.catch`, and B1 never reaches one.
- **A forgotten check is loud.** A failure nobody handles is an unhandled rejection. Today a page that does not read `outcome.kind` treats a timeout, or a write the host refused, as a commit.
- **A page can decide to retry without a list of names.** An Error a retry can help says `retryable: true`. Today only a `TransactionOutcome` says anything.
- **The docs teach it once.** `website/docs/nebula/api-reference.md` says of the tree's methods that, unlike `transaction()`, they reject. That sentence goes, and one section says how every method fails.

## Relationships

- **`tasks/archive/nebula-org-tree-keeps-its-history.md`** raised it, and its build note on `querySnapshots` is answered here.
- **`tasks/nebula-app-creates-its-nodes.md`** writes app code and platform guidance against `client.resources`. This lands first, so that file's work is written against these shapes once. That file specifies its install hook's `transaction` as resolving the kind `ontology-stale`, in its design intent and in a phase's test criterion. This task's phases change those lines to a rejection with `OntologyStaleError` (D23). That file also calls `createNode` throughout, and its D34 keeps `'differs'` and lists the ids that answered it. This task's phases rename the call there and reword D34 to what DI15 gives: the hook's object compares what it asked for with the node it got back, and logs a mismatch.
- **`tasks/mesh-1-alpha.md` § *Item 12: What a call between nodes returns, and what it throws*** owns whether a node returns or throws a refusal, and waits on this. This task changes what the Client makes of a node's answer, and on the host only `ensureNode`'s answer and the names of the host's refusals (D24).
- **`tasks/nebula-accounts-and-apps-have-names.md`** rests its C1 and C9 on `createNode` answering `'existing'`. Phase 6 brings them in step with `ensureNode`.
- **`tasks/nebula-pre-alpha.md`** lists this ahead of the app's nodes. Its row is edited when this archives.
- **The `/live` registry.** The scenarios that write a resource read `outcome.kind`, and the ones that build a tree call `createNode`. Phases 2 and 4 edit them, so Phase 7 sweeps the whole registry.
- **`tasks/backlog.md`.** Nothing there is completed by this. § *Lumenize Mesh*'s row on `.retryable` and § *Other Nebula backlog*'s row on a throw in a commit's fan-out stay open, each named in § *Beyond this task*.

## Current state

**Built already:**

- **`client.lmz.callAsync`** resolves with the node's value and rejects with its Error or a timeout. Adapted: its options lose `onErrorOnly` (B7), and it rejects where B12 says it throws or rejects untyped (D17).
- **`orgTree.*`, `resources.invite` and `resetDevData`** reject when the host refuses the call, and check nothing in the page. Carried over unchanged, but for `createNode` (DI15).
- **A subscription's handle carries a denial as live state:** `subscribeQuery`'s `ready` and `subscribe`'s `snapshot` resolve for a caller who cannot read the node, and `deniedNodes` names it. Carried over unchanged (D9), until D33 reversed it and Phase 8 built the rejection.
- **`read` rejects for a caller who cannot read the resource,** and resolves `null` for an id nothing holds. Carried over unchanged (D9).
- **`createAndSubscribe`** returns a handle whose `snapshot` rejects with a plain `Error` when its create did not commit, which it learns by reading `outcome.kind`. Adapted: that check goes, and the transaction's own Error rejects `snapshot`.
- **The conflict-outcome engine** rolls a write back and reports per-op resolutions through `onTransactionResourceResolution`. Adapted: its roll-back and its handler calls stay, and what it reports at the top for anything but a commit becomes a rejection.
- **The typed Errors in `errors.ts`** and their `is…Error` guards, detected by name. Adapted: one a retry can help gains `retryable: true` (DI5).
- **A repeat of a write that landed is told it committed** (ADR-005), so its transaction resolves. Carried over unchanged: it is the rule's "a repeat never rejects for having been done before".

**Missing** is each `B` item of § *Context*.

## Design intent

- **DI1: `transaction` resolves only when it committed, and rejects otherwise** (D7). A timeout, a failure to reach the host, a stale version and an op the host refused each reject, once the engine has done to the store and the handlers what it does today (C2).
- **DI2: the Error for a refused transaction is `TransactionRefusedError`, and it carries each op's fate** (D11). An op that was sound, in a batch another op sank, has the fate `sibling-refused` (D14), where the Client reports `permission-denied` today. The engine rolls its optimistic value back as it does now. It holds the `resources` map today's `rejected` outcome holds, and `retryable: true` when every op that did not commit is a conflict past its retries or `sibling-refused`, since a repeat of the whole batch may then commit. For a permission, a validation or a write to a deleted resource it carries none. A `permission-denied` fate carries the `nodeId` and `tier` the host names, the fields `PermissionDeniedError` carries, so a page can say whom to ask (ADR-008). The per-type handler still hears each op first, as it does today.
- **DI11: a conflict settled for the server's value rejects** (D12). The Error is `TransactionRefusedError`, that op's fate is `use-server` with the server's snapshot, and it carries no `retryable`, since a blind resubmit would overwrite the value the page chose to keep. It covers the default too: an op whose conflict no handler answers. The engine still writes the server's value into the store and tells the per-type handler first. A write from `v-model` has no Promise a page holds, so the engine settles it without an unhandled rejection.
- **DI9: a conflict a person is merging rejects, like every other end but a commit** (D15). The Error is `TransactionRefusedError`, that op's fate is `human-in-the-loop` with the server's snapshot, and it carries no `retryable`. The verdict is unchanged: a handler still returns it, the person's value stays painted, and the baseline advances to the server's snapshot. So `transaction` has one outcome, `{ kind: 'committed', resources }`.
- **DI3: no method throws at the call.** No public method of `ClientResources`, and no method of a handle it returns, has a path that throws before it returns. `query`, `querySnapshots` and `transaction` reject for what the page catches. A subscribe method returns a handle whose `ready` or `snapshot` has already rejected. That handle holds no entry and no hold on a resource, sends nothing to the host, never fires `onChange`, and disposes as a no-op.
- **DI4: every rejection is a typed Error with a name, made where the failure is born, and says so when a retry can help** (DI5). An Error from the node keeps its name, and the node names its own refusals (DI18). Mesh's Client makes its own for a timeout, an abort, a call cut off when the Client stops, and a full send queue, so they come out of `client.resources.query` and `client.patchMyProfile` alike, and the Resources client wraps none of them. A refusal the page itself makes is typed too.
- **DI14: the Client's own rejections use the web's names where one exists** (D18). No answer within the timeout is `TimeoutError`, with `retryable: true`. A full send queue while the socket is down is `QuotaExceededError`, also `retryable: true`. The rest carry none: `AbortError`, for the caller's `AbortSignal` firing or the Client being stopped while a call waited; `QueryError`, the Error the query engine throws, for a query or selector refused on either side, since `query-hash.ts`'s checks run on the Client and the host alike; and `InvalidArgumentError` for any other argument or call the page refuses, such as a write to a resource it never subscribed to.
- **DI5: an Error carries `retryable: true` when the same call may succeed later with nothing changed by the caller, and carries nothing otherwise** (D19). It is Cloudflare's own convention for an Error from a Durable Object, so a page writes `if (err.retryable)`, and a transient failure the runtime marks, such as a reset for a code update, arrives through the mesh meaning the same thing. A timeout is `retryable: true`. It means the call may or may not have run, so a repeat is harmless only where the call is idempotent: `transaction`, whose repeat is told it committed (ADR-005), and `ensureNode`. An app's own `@mesh()` method must be idempotent before a page repeats it, and `resources.invite` is not, since a repeat sends its email again. A bad argument, a missing permission, a stale version and an op with no local baseline carry none: nobody would retry them unchanged. The Client stamps nothing on an Error that arrives without it.
- **DI7: a one-time read rejects for a caller who cannot read the node, and a subscription resolves** (D9). `query` and `querySnapshots` reject with `PermissionDeniedError` carrying the node's id, as `read` does today, and `QueryReadResult` loses `deniedNodes`. `subscribeQuery`, `subscribeSnapshots` and `subscribe` are unchanged: the handle holds the denial, and fills when a grant arrives. ⚠️ D33 reverses this half: a subscription rejects too, and one that loses `read` ends, which Phase 8 builds. The host's one-time query keeps answering the denial as a value, and `#queryOnce` turns it into the Error: Galaxy and the plane's own paged reads call `doQuery` in-process, and `mesh-1-alpha.md` Item 12 owns what a node returns.
- **DI8: the kind `rejected` is gone** (D7), from the type, the engine, the docs, the platform guidance and the tests. Everything it held rejects with DI2's Error. The per-op resolutions keep their names.
- **DI13: every Client method follows the rule, Mesh's own included** (D17). `callAsync` rejects for a continuation it cannot send, where it throws today. `MeshClient`'s and `NebulaClient`'s own awaitables, `patchMyProfile` among them, reject with typed Errors. `StudioClient.postUserMessage` rejects with the `TransactionRefusedError` its write earned, in place of a plain `Error` holding it, and sends through the Client's versioned path, so a stale answer reaches `#handleStale` as every other write's does (ADR-024). `impersonate` rejects where `parentTabIdFrom` throws today.
- **DI10: `callAsync`'s type leaves `onErrorOnly` out,** so the call that could never resolve does not compile. It belongs here because it is the same promise: an awaited call resolves when it worked. A line with `@ts-expect-error` in Mesh's tests holds it.
- **DI12: a write keeps waiting while the Client is offline, and the code says so where someone would change it** (D16). Nothing in the queue changes. `transaction`'s JSDoc and the queue's connection gate in `frontend/debounce.ts` each say that a write made offline stays pending by design, with no timeout running, and point at ADR-026 § *A write waits while the Client is offline*. The API reference says it beside `transaction`.
- **DI15: `createNode` becomes `ensureNode`, and resolves with the node** (D21). `ensureNode(id, parent, slug, label, grants?)` makes sure a node exists under that id, using the slug, label, parent and grants only when it creates one, and resolves `{ created, node }`, where `node` is the entry `getState()` answers, value and meta. It rejects when no node can be there: `NodeNotFoundError` for an id a deleted node holds, as every other tree call answers, and `InvalidArgumentError` for an id another type's resource holds. `'existing'` and `'differs'` are gone, and so is `CreateNodeResult`. The host's method is renamed with the Client's, since our own code reaches the tree by the names an app uses (`mesh.md` § *Nebula reaches its resources the way an app does*). The Galaxy's start-up, which undeletes its own node on `'differs'` today, handles the rejection.
- **DI16: a page's first read that is refused is logged at `error`, and the store's own expected refusal at `debug`** (D22, D28). When a template's read of an entry subscribes and the subscribe is refused, `holdHandle` logs it at `error` in the browser's console, so a refusal that throws in the render today, such as a Client built with no ontology version, stays loud. When a list lets go of a row a component still reads, the store subscribes to it alone and lets a refusal drop the entry: that refusal is the expected way a deleted row leaves, and is logged at `debug`. The store's shape gains nothing.
- **DI17: the object an app's install hook receives follows the rule** (D23). It is typed from `client.resources` and `client.orgTree`, so its `transaction` rejects where a page's does, its tree call is `ensureNode`, and its Errors are a page's. This task's phases change the lines of `nebula-app-creates-its-nodes.md` that specify otherwise (§ *Relationships*).
- **DI18: the host names its own refusals** (D24). Each check in `packages/resources/src` that refuses what a caller sent or asked for throws `InvalidArgumentError`, or an existing typed Error where one fits, with its message unchanged: `NodeNotFoundError` for a node the call names that is not in the tree, `QueryError` for a query the host cannot run, `NoOntologyInstalledError` for a host with no ontology. A missing edge is `InvalidArgumentError`, since `NodeNotFoundError` names one node. A throw that signals a bug, or a state no caller can reach through the Gateway, stays a plain `Error`.
- **DI19: a refused picture upload rejects by what the server said** (D25). `StudioClient.uploadProfilePicture` is an HTTP `PUT`. A 400, 403, 413 or 415 rejects with `InvalidArgumentError`, the server's `error_description` as its message and its `error` as `code`, such as `too_large`. A 401, which arrives only after `authedFetch` minted a fresh token and retried, rejects with Mesh's `LoginRequiredError`. A 429 or a 5xx rejects with an `Error` carrying `status` and `retryable: true`, and any other status with an `Error` carrying `status` alone (D29).
- **DI20: a merge retry resends the whole batch** (D26). When a handler answers `use-this`, the engine resends every op of the batch: each merged op with its merged value at the server's version, and each sound op with its own value at its own version. A sound op stays painted while a handler decides, since nothing has committed, and is rolled back as `sibling-refused` only if the batch ends without committing. Each op's `committed` resolution carries `value`, the value that landed, so code after the `await` sees a merge.
- **DI21: a node the app's code names is never offered for deletion, and its deletion is loud** (D27). The hook's object logs `ensureNode`'s `NodeNotFoundError` at `error` under `refused`, as any refusal. The platform guidance tells the model a page offers no delete for a node its code names.
- **DI22: a Client's authed HTTP call that gets no response rejects with `NetworkError`** (D29). `MeshClient.authedFetch`, the one path a Client takes for an authed HTTP call, rejects with an Error named `NetworkError` carrying `retryable: true` when `fetch` fails, or when the session's refresh fails with any status but 401 or 403. A 401 or 403 there stays `LoginRequiredError`. More of the Client moves to HTTP with MCP support, so every such call inherits it.
- **DI6: one section of the API reference says how a method fails**, and each method's own section lists only its outcomes and the Errors particular to it. The platform guidance the model reads gets the same section. The old shapes are taught in `api-reference.md`, `resources.md`, `coding-your-ui.md` and `access-control.md` under `website/docs/nebula/`, and in `apps/nebula/platform/skills/define-the-cast/SKILL.md`. `apps/nebula/src/platform-embed.ts` is generated from those by `scripts/gen-platform.mjs`, whose `--check` runs in `apps/nebula`'s `npm test`.

**Checkable claims:**

- **C1: every Promise a Client method returns or puts on a handle either settles from the host's answer or is made by the Client itself.** The host's answer arrives through `#hostCallAsync`, the engine, a subscription's first read, or the result handler of a plain `lmz.call`. The Client makes the empty transaction's `Promise.resolve`, `createAndSubscribe`'s `snapshot`, and the rejection of an `async` method whose own `requireOntologyVersion` throws. DI4 owes each of those an Error with a name.
- **C2: the engine finishes its store changes and its handler calls before it settles the top-level Promise**, so rejecting in place of resolving changes neither. What it does differs by kind. A refused validation, a refused permission and a conflict past its retries roll back and call the handler. A write to a deleted resource puts the tombstone in the store and calls the handler. A timeout and a failure to reach the host roll back and call no handler. A stale version rolls nothing back and calls no handler, since a reload follows.
- **C3: no hand-written code in `apps/nebula/src` or Studio's UI reads a transaction's `outcome.kind`.** A grep finds it in the engine, the Client, tests, docs, the generated `platform-embed.ts`, the harness scenarios that write a resource, and the apps the model wrote in `shared-lists-turn`'s kept artifacts, each of which checks it. `StudioClient.postUserMessage` reads the host's answer itself (B12).
- **C4: a rejected `ready` on a handle a page holds and nobody awaits surfaces as an unhandled rejection in a browser**, as a host refusal's does today. A handle the store holds does not (B11).

## Constraints

- **[ADR-026](../../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)** is the rule this builds.
- **[ADR-003](../../docs/adr/003-continuation-messaging.md)** keeps `callAsync` the Client's one awaitable. Nothing here adds another.
- **[ADR-008](../../docs/adr/008-full-org-tree-visibility.md)** asks that a caller is always told which node they cannot read. The Error a one-time read rejects with names it, and a subscription's handle holds it.
- **[ADR-024](../../docs/adr/024-two-versions-keep-an-app-in-step.md)** decides a stale answer in one place, `#handleStale`. A stale version rejects only after that has run.
- **`mesh.md` § *Errors across mesh calls*:** a typed Error is detected by `err.name`, never `instanceof`.
- **No break is recorded for release notes** (`workflow.md` § *Releases*), and tests are rewritten with the change.

## Beyond this task

- ⚠️ Design consideration: the revert flash is not built. The engine calls `flash(rt, rid, 'lumenize-conflict-revert')` and the Vue adapter's `flash()` is empty, so a `v-model` write that loses a conflict in an app with no handler is replaced with no sign at all. D12 makes an awaited transaction say so; nothing here helps a write nobody awaits. `backlog.md` holds it.

- ⚠️ Design consideration: `tasks/backlog.md` § *Lumenize Mesh* has a row on `.retryable` for an `lmz.call()` Error on a node. D17 gives a Client's rejections `retryable`; a node's result handler is `mesh-1-alpha.md` Item 12's.
- ⚠️ Design consideration: `doRead` logs a permission refusal at `error`, so each one becomes a Workers Issue. D9 keeps that throw, and makes a denied query throw or answer the same way, so the line wants `warn`: a refusal is expected (`coding-style.md` § *Logging*).
- ⚠️ Design consideration: a throw in a commit's fan-out fails the writer's call although the write is stored (`tasks/backlog.md` § *Other Nebula backlog*). After DI1 that call rejects and the engine rolls the paint back. The Client stamps nothing (D19), so the rejection carries no `retryable` until that row's fix lands, and a repeat is told it committed either way.

## Open questions

Stage 1's questions are D12 to D23, the two that writing the phases raised are D24 and D25, and Stage 2's are D26 to D29. D30 to D32 came from the verifier panel. D33 came from Larry's read of ADR-026, and D34 to D36 answer the questions building it raised. None are open.

## Decisions

Each row is Larry's, settled between 2026-11-30 and 2026-12-02.

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A Client method resolves with its outcome and rejects with an Error for anything else. D7 and D9 say what counts as an outcome. | Never reject, and resolve with a value that says what failed, as `transaction` does: the larger change, and a page that forgets `outcome.kind` fails silently. |
| D2 | A subscribe method refuses a bad argument through its handle's `ready` or `snapshot`. | Keep throwing at the call: the rule then needs an exception, and a caller cannot know which checks run in the page. |
| D4 | A single write the caller may not make on the tree rejects, with `PermissionDeniedError` (was Q2). A transaction does the same (D7). | Resolve with a value that says it was refused: that is D1's rejected alternative for one family. |
| D5 | The word is "outcome": what a method resolves with (was Q3). ADR-026 defines it, and `TransactionOutcome` keeps its name. | "Answer" in the ADR with the type unchanged: two words for one thing. "Answer" throughout with the type renamed: reads oddly for a write, and `outcome.kind` is already what the docs teach. |
| D7 | Resolving means it committed (Larry, 2026-12-01; was Q4): a write resolves only when it committed, and everything else rejects. For a read, D9 draws the line. A transaction the host refused rejects, with an Error carrying each op's fate. | A transaction resolves `committed` or `refused` with each op's fate: `await transaction(ops)` then runs its next line after a refused write, and the line between resolve and reject was drawn by whether a return type had room to say no. |
| D8 | A Client's methods may be built on `callAsync` or on a plain `lmz.call` with a result handler, and no rule picks one (Larry, 2026-12-01; was Q7). ADR-026 is about what a page's code sees. | Only `callAsync` on a Client: a clean rule, but a send whose answer nobody awaits, such as an unsubscribe, would hold a Promise and a timer for nothing, and `onErrorOnly` is the form made for it. |
| D9 | ⚠️ Reversed by D33 for a subscription. A one-time read rejects for a caller who cannot read the node, and a subscription resolves with the denial as its handle's state (Larry, 2026-12-01; was Q1). `query` asked for a list and has none to give; `subscribeQuery` asked to be kept informed and is. | Every read resolves with `deniedNodes`, "told, not refused", as `nebula-query-upgrade`'s design had it: a page that does not check renders "no Deals" for someone with no access, and ADR-008 asks only that the node be disclosed, which the Error does. Reject on a subscription's Promise too: one rule, but a rejected Promise on a handle that is still working. `read` resolves `null` for a caller who cannot read: "not there" and "not yours" then read the same. |
| D11 | The Error for a transaction the host refused is `TransactionRefusedError` (Larry, 2026-12-01; was Q6). | `TransactionNotCommittedError`: a timeout is also not committed, and is a different Error. |
| D12 | A transaction rejects when a conflict was settled for the server's value (Larry, 2026-12-01; was Q8), by a handler or by default. He first had the Vue store traced: the engine overwrites the store's entry with the server's snapshot and tells the per-type handler before the Promise settles, so the page shows the right value whatever the Promise does, and the Promise is for the code after the `await`. | Stay `committed`, as the docs had it ("the data is consistent and the op committed"): the next step then runs after a lost write, in any app with no conflict handler. A resolved kind of its own: a value the caller must check. |
| D14 | A sound op whose sibling op was refused has the fate `sibling-refused` (Larry, 2026-12-01; was part of Q9). | `permission-denied`, today's placeholder: false, and the docs tell a page to answer it by asking an admin for access. `not-committed` and `rolled-back`: each is true of other fates too. |
| D15 | A transaction never resolves `human-in-the-loop`: it resolves only `committed` and rejects for every other end, a single op included (Larry, 2026-12-01; was Q9). `human-in-the-loop` stays a verdict a handler returns and an op's fate on the Error. It withdraws D10, which named a top-level kind, and D13, which ranked a refusal over it. | Resolve it when no op was refused, D13's form: the one resolved value a caller had to check, and the next line ran with nothing written. Reject only in a batch: the caller's code would have to know how many ops it sent. |
| D16 | A write's Promise keeps waiting while the Client is offline, as it does today, and a one-time read rejects when its timeout runs out (Larry, 2026-12-01; was Q12). ADR-026 records it, with the alternative, and JSDoc at each site points there. | Reject a write after some time offline, so every method settles in bounded time: it rolls back a person's edit for a dropped connection and makes the "your changes are queued" notice false. |
| D17 | This task brings every Client method under the rule, Mesh's own included (Larry, 2026-12-01; was Q10): typed Errors are made in Mesh's Client where a disconnect, a full queue or a timeout is born, and `patchMyProfile`, `callAsync`'s own throw and `StudioClient.postUserMessage` follow. | Resources only, wrapping what Mesh rejects with and leaving Mesh's methods to `mesh-1-alpha.md`: two regimes documented side by side, and a wrapping layer written to be deleted. |
| D18 | The Client's own Errors are `TimeoutError`, `AbortError`, `QuotaExceededError`, `QueryError` and one new name, `InvalidArgumentError` (Larry, 2026-12-01; was Q11). | Names of our own for all of them, such as `CallTimeoutError` and `ClientStoppedError`: more to learn, and a page author who knows `fetch` already knows the web's. |
| D19 | `retryable` is present and `true` when a retry can help, and absent otherwise (Larry, 2026-12-01, softening ADR-026's "each carries `retryable`"). It matches Cloudflare, whose runtime sets `.retryable: true` on a transient failure and nothing on an Error thrown by a Durable Object's own code. | Every Error carries `retryable`, true or false, with the Client stamping `false` on one that arrives without it: a field to maintain on Errors where nobody would ask, such as a bad argument, and a second meaning beside Cloudflare's for the same name. |
| D20 | `resources.invite` keeps resolving with its ack, `{ accepted, errors }` (Larry, 2026-12-01; was part of Q13). An invite is a try: it resolves once it has tried each invitee, and says how each try began. It rejects only when it could not get as far as trying, as for a caller with no `admin` at a node. Nothing knows whether an email arrived, so the ack was never a promise that anyone was invited. | Reject when any invitee failed, with the ack on the Error: it treats a receipt for a try as a claim of success. Rename it `tryToInvite`: Larry leaned against. |
| D21 | `createNode` is renamed `ensureNode` and resolves with the node as it stands, `{ created, node }`; it rejects when no node can be there (Larry, 2026-12-01; was part of Q13). He asked for a way to drop `'differs'` in place of a rule for it. | A blanket rule that `'differs'` always resolves and only means "there, but changed": a verdict word another method could one day use differently. `'differs'` always rejects: an admin's rename becomes an Error in every app's start-up. Keep the name `createNode`: it has needed explaining as "creates only where the id is unused" each time it came up. |
| D22 | A refused subscribe that a store read made is logged at `error`, and nothing is added to the store (Larry, 2026-12-01; was Q14). D34 adds one thing: an entry its person cannot read holds the `PermissionDeniedError` as `error`. | Leave it at `warn`: a failure that throws in the render today would go quiet. Put it on the store entry beside `deniedNodes`: a new piece of the store's shape, to design when a page needs to render it. |
| D23 | The object an app's install hook receives follows ADR-026, since it is typed from the Client (Larry, 2026-12-01; was Q15). | Leave it as `nebula-app-creates-its-nodes.md` specifies: it would need a type of its own, and the docs would teach two behaviours for one set of method names. |
| D24 | The host names its own refusals in this task (Larry, 2026-12-01; was Q16): a check that refuses what a caller sent throws `InvalidArgumentError` or an existing typed Error, and only a throw that signals a bug stays plain. | Leave them plain until `mesh-1-alpha.md` Item 12: a documented exception to ADR-026's rule, and a page branching on message text meanwhile. Item 12 is about whether a node returns or throws a "no", not what a throw is called. |
| D25 | A refused picture upload rejects by what the server said (Larry, 2026-12-01; was Q17): `InvalidArgumentError` with the server's code for a refusal of what was sent, `LoginRequiredError` for a 401 after the retry, and `retryable: true` for a 5xx or a network failure. | A name of its own, such as `UploadRefusedError`: one more public name, for a method only Studio calls. |
| D26 | A `use-this` retry resends the whole batch, and each op's `committed` resolution carries the value that landed (Larry, 2026-12-01; was Q18). It restores the archived engine design, from which the code had drifted to retrying one op. Larry's own proposal, that a mergeable conflict commit on the first try, needs the host to merge, and so a merge declared on the type: it is in `backlog.md`. | Keep retrying the one op and document it: the merged op commits alone while the transaction rejects, so "a transaction is all or nothing" stops being true once a handler merges. |
| D27 | A node the app's code names is never offered for deletion in its UI, and if an admin deletes one through the Client anyway, the next install logs it at `error` under `refused` (Larry, 2026-12-01; was Q19). No design both pre-sets a node's id and lets an admin delete it, and an app missing such a node is likely broken, so it fails loudly. | Treat it as the old D34 treated `'differs'`, at `warn` and listed apart: quiet about an app that is probably unusable. |
| D28 | D22's `error` covers a page's first read only; the store's own re-subscribe after a list lets go logs its refusal at `debug` (Larry, 2026-12-01; was Q20). That refusal is how a deleted row leaves the store, for a pane open on a deleted Deal or every row a `.dev` wipe drops. | `error` for every refusal: expected deletions print console errors, and a wipe prints one per row on screen, which teaches everyone to ignore them. |
| D29 | An authed HTTP call that gets no response rejects with `NetworkError`, `retryable: true`, made in `MeshClient.authedFetch` so every such call gets it; a response the method does not map rejects with an `Error` carrying `status`, and `retryable: true` for a 429 or a 5xx (Larry, 2026-12-01; was Q21). Larry noted more of the Client moves to HTTP with MCP support. | A name of our own, such as `HttpError`: one more public name, where `status` and `retryable` say what a page branches on. |
| D30 | A transaction already sent when the connection drops waits, as one made offline does, and is sent again when the reconnect reports that answers may be lost (Larry, 2026-12-02; was the first *For Larry* item of § *The verifier panel*). The Gateway keeps a Client's answers only through its grace period, 5 s in production, and the host answers a repeat of a write that committed with the moment it committed at (ADR-005). | Keep `callAsync`'s 30 s bound: a drop longer than that rolls back a person's edit, which D16 refused for a write made offline. Send with no time limit and only wait: past the grace period the answer never arrives, so the write still rolls back, at the queue's 10 s once the Client is back. |
| D31 | A conflict whose handler was merging, in a batch another op ends, has the fate `sibling-refused`, and its store takes the server's value (Larry, 2026-12-02; was the second *For Larry* item of § *The verifier panel*). A page reacts to it as to a sound op rolled back: nothing of its landed, because of another op. The handler that merged already saw the server's value. | An optional `snapshot` on `sibling-refused` for the merge case: a field present only sometimes, for a value the store and the handler already hold. A kind of its own: a new name, another row in the fate table and another `retryable` ruling, for a distinction no page acts on. |
| D32 | A Client whose session has ended stops, as one whose host was deleted does: each call waiting on it rejects with `LoginRequiredError`, a write it holds included, and so does each call made before `connect()` (Larry, 2026-12-02; was the third *For Larry* item of § *The verifier panel*). The session has ended at a 4400 or 4403 close, and when a refresh is refused with a 401 or 403, whether a first connect, a reconnect or a 4401 close asked for it. A refresh that fails any other way is transient, and the Client reconnects. | Fold it into `nebula-pre-alpha.md`'s `computed()` item, where another session had put it: the queue's half rests on the D30 work this build had just done. Let the Client reconnect and its calls wait: nothing reconnects it until the person signs in again, so each read waits out its 30 s and rejects `retryable`, which a page retrying on `retryable` loops on, and a write never settles. |
| D33 | A subscription the caller cannot read rejects, as a one-time read does, and one that loses `read` after it was made ends, with the Error on its handle (Larry, 2026-12-02; reverses D9, from his read of ADR-026). Since the query upgrade's D6 a query is checked only at the node it names, so a denial is all or nothing, and resolving it gave no partial answer. | Keep D9: a grant fills the handle with no app code, but every generated app has to render `deniedNodes`, or it shows an empty list and looks like it works. Build it with the backlog's *A page declares its data per route* row: the next task file and every generated app would build on D9 until then. |
| D34 | A store entry for a resource its person cannot read, and a handle whose subscription loses `read`, hold the Error itself as `error`: the same `PermissionDeniedError` a call rejects with, naming the node. `deniedNodes` goes, so a page meets one shape for every refusal (Larry, 2026-12-02; was Q22). | Keep `deniedNodes` as the state: the smallest change, but one refusal then has two shapes, an Error from a call and a list on the state after it. Hold nothing and log the refusal, as D22 does for other refused subscribes: a denied entry then looks like one still loading. |
| D35 | Nothing asks again by itself: a page gets its data once its person can read the node by subscribing again, when it is opened again or reloaded. The Client's `#askAgain` keeps only the branch that ends a query the tree says its person no longer reads (Larry, 2026-12-02; was Q23). A page will subscribe its whole set at once, so a denial breaks the page clearly rather than in part, and a person told they now have access reloads a page that is clearly broken. | The store keeps asking again for an entry holding `error`: entries refill in place, but a `subscribeQuery` list lives on a handle and does not, so the page recovers in part, and the backlog's per-route row would later replace it. Build the per-route route guard now, which asks again for the whole page: that row's whole design, in this build. |
| D36 | The platform's `AGENTS.md` gains a rule: a page shows a refusal it catches, naming the node, and never only logs it. It also gives the person a way to ask for access on the spot: the page finds who can grant it by climbing the tree from that node to the nearest node with an `admin` grant, and the agent builds the ask from what the app has. The reference docs' examples render the refusal too (Larry, 2026-12-02; was Q24). | The reference docs only: the model copies examples but follows no rule, and a catch that only logs leaves the empty list D33 removes. Leave the ask to `on-hold/nebula-request-access.md`: a person refused on a page then has no way to ask from it. |

## Phases

The phases build in this order, and each leaves `npm run type-check` and the suites of the packages it touched green. Tests that assert an old shape are rewritten in the phase that changes it (§ *Constraints*). Source cites ADR-026 and never a handle of this file (`workflow.md` § *Referring to things across files*). One `/live` scenario, `client-outcome`, is written in Phase 2 and gains limbs in Phases 3, 4 and 5. It declares `needsContainer = false` and builds its state from real logins: an owner, and a member the owner invites. A criterion that sits in a vitest lane says there why it needed no running system (`live.md`).

### Phase 1: Mesh's Client rejects with a named Error, and never throws from `callAsync`

**Goal:** what DI4, DI5, DI10, DI13, DI14 and DI22 say of `packages/mesh` holds, so every method built on `callAsync` or `authedFetch` inherits it.

- **`callAsync` returns a rejected Promise for a continuation it cannot send.** `extractRemoteChain` and `assertCrossable` throw before the Promise is made today. Each refusal rejects with `InvalidArgumentError`. The test in `client-continuation.test.ts` that pins `assertCrossable`'s throw is rewritten to the rejection.
- **`InvalidArgumentError` is Mesh's class,** exported from the entry a browser imports, because `@lumenize/resources` depends on Mesh and never the reverse (`mesh.md` § *Package dependency direction*). Its `name` is `'InvalidArgumentError'`, and it is detected by name.
- **A timeout rejects with an Error named `TimeoutError` carrying `retryable: true`.** `@lumenize/mesh/client` exports the one way to make it, which Phase 2's queue timeout uses too. A full send queue rejects with one named `QuotaExceededError`, also `retryable: true`.
- **A Client stopped while a call waited rejects that call with an Error named `AbortError`,** where `#stop` is handed a plain `Error` today. `HostDeletedError` keeps its name. A caller's own `AbortSignal` rejects with the signal's reason, as `fetch` does, which is an `AbortError` unless the caller gave another.
- **Whether these stay `DOMException`s is the implementer's.** A page reads `err.name` and `err.retryable`, and each is an `Error` by `instanceof`.
- **`patchMyProfile` with no `profileId` rejects with `InvalidArgumentError`,** and so does `impersonate` where `parentTabIdFrom` throws. `NebulaClient.personaAddress` in `packages/resources/src/nebula-client.ts` does for a page that has no personas and for a slug that is no persona.
- **`callAsync`'s options type leaves `onErrorOnly` out.** `call` keeps it.
- **`authedFetch` rejects with `NetworkError`, `retryable: true`,** when `fetch` fails or the refresh fails with a status other than 401 or 403 (DI22).

**Success criteria (capable of failing),** in `packages/mesh/test/mesh-client.test.ts` beside the tests of the same paths. They sit in the lane because a host that never answers, a socket held down and a queue of a thousand calls cannot be asked of the real stack on demand:

- `callAsync` handed a value that is no continuation returns a Promise without throwing, and that Promise rejects with `name === 'InvalidArgumentError'` and no `retryable` property.
- `callAsync` handed a continuation whose argument cannot cross the mesh does the same.
- A `callAsync` with a short `timeoutMs`, on a call the mock socket never answers, rejects with `name === 'TimeoutError'` and `retryable === true`. The time passes for real.
- A call pending when `disconnect()` runs rejects with `name === 'AbortError'` and no `retryable` property.
- With the socket down, the call past the queue's limit rejects with `name === 'QuotaExceededError'` and `retryable === true`.
- `patchMyProfile` on a session with no `profileId` rejects with `name === 'InvalidArgumentError'`.
- In `packages/resources/test/persona-address.test.ts`, which asserts both refusals by message today: each also has `name === 'InvalidArgumentError'`.
- A line `// @ts-expect-error` above `callAsync(…, { onErrorOnly: true })` passes `npm run type-check`.
- `authedFetch` with a `fetch` that rejects, and with a refresh that answers 503, rejects each time with `name === 'NetworkError'` and `retryable === true`; a refresh that answers 401 rejects with `name === 'LoginRequiredError'`.

**Mutation notes:** restoring the throw at `extractRemoteChain` reds the first, and at `assertCrossable` the second. Dropping `retryable` from the timeout's Error reds the third, and from the refusal in `#refuseCall` the fifth. Handing `#stop` its plain `Error` again reds the fourth. A plain `Error` in `personaAddress` reds the persona test. Restoring `ClientCallOptions` as `callAsync`'s options type makes the `@ts-expect-error` line an unused directive, which fails the type check.

### Phase 2: a transaction resolves only `committed`, and its rejection says what became of each op

**Goal:** DI1, DI2, DI8, DI9, DI11, DI12 and DI20 hold, with C2 as the claim the change rests on.

- **`TransactionOutcome` is `{ kind: 'committed'; resources }` and nothing else.** `TransactionResourceResolution` gains `{ kind: 'sibling-refused' }`.
- **`TransactionRefusedError` joins `errors.ts`, with a guard `isTransactionRefusedError`.** It carries `resources`, and `retryable: true` only when every op that did not commit is `retries-exhausted` or `sibling-refused`. `computeTopLevel` counts `sibling-refused` as no refusal of its own, where today's `permission-denied` placeholder counts as one.
- **A `permission-denied` fate carries `nodeId` and `tier`,** which `#mapTransactionResult` drops today from the host's `{ type: 'permission', requiredTier, nodeId }`.
- **A `use-this` retry resends the whole batch** (DI20), where `resubmit` in `frontend/debounce.ts` builds a batch of the one op today. The archived engine design, `tasks/archive/factory-conflict-outcome.md`, specified the whole batch, and the code drifted from it.
- **Each op's `committed` resolution carries `value`,** the value written, which the engine already holds.
- **The engine rejects where it resolved anything but `committed`.** An op refused, a conflict settled `use-server` by a handler or by default, and one a person is merging each reject with `TransactionRefusedError`. A timeout in the queue, which `frontend/debounce.ts` arms itself, rejects with a `TimeoutError` made the way Phase 1 exports, `retryable: true`. A send that failed rejects with the Error it failed with. A stale version rejects with `OntologyStaleError`, after `#handleStale` has run.
- **What the engine does to the store and the handlers before it settles is unchanged,** kind by kind as C2 lists it. A conflict settled for the server's value still writes that value into the store.
- **`#mapTransactionResult` reports an op the host named no error for as `sibling-refused`.** The engine keeps it painted while any conflict in the batch is with a handler, and rolls it back and tells its handler once the batch ends without committing.
- **`transaction` rejects with `InvalidArgumentError` for an op that names no version and has no baseline,** in place of its throw. The engine's own check for the same thing rejects the same way or goes.
- **A write the store makes holds no Promise, and leaves no unhandled rejection** when it ends in anything but a commit.
- **A create on an id that exists, or a put on one that does not, rejects the whole transaction with `InvalidArgumentError`** (Phase 5), with no `resources`, since `Snapshots` throws before it decides each op's fate.
- **`createAndSubscribe` drops its check of `outcome.kind`,** and its `snapshot` rejects with the transaction's Error.
- **`StudioClient.postUserMessage` sends through the Client's versioned path** (`#versioned`), so `#handleStale` decides a stale answer, and rejects with `TransactionRefusedError` built from the host's answer by the mapping `transaction` uses.
- **JSDoc at `transaction` and at the queue's connection gate in `frontend/debounce.ts`** says a write made offline stays pending by design, and points at ADR-026 § *A write waits while the Client is offline*.
- **The harness scenarios that read `outcome.kind` await the transaction** and let a rejection fail the limb. Those that expect no commit assert the Error instead:
  - `star-serves-current-ontology.ts` and `dev-star-follows-the-build.ts` expect `'ontology-stale'`, and catch `name === 'OntologyStaleError'`. Their retry loops branch on `err.name` and `err.retryable`.
  - `each-transaction-gets-one-moment.ts`, `downward-dominion.ts` and `node-invite-roundtrip.ts` expect `'rejected'`, and catch `TransactionRefusedError` with the op's fate. `node-invite-roundtrip.ts`'s polling loop branches on the Error.
  - `each-transaction-gets-one-moment.ts`'s limbs that read a `use-server` fate under `committed` catch `TransactionRefusedError` with that fate (D12).

**Success criteria (capable of failing).** In the `/live` scenario `client-outcome`:

- **A refused batch.** The owner gives the member `write` at one node and `read` at another. The member's transaction creates a resource at each. It rejects with `name === 'TransactionRefusedError'`, the fate at the second node is `permission-denied`, the fate at the first is `sibling-refused`, and there is no `retryable` property. The owner's `query` at each node then finds neither resource.
- **A lost conflict with no handler.** Two Clients hold the same resource. The first writes. The second writes naming the version it read. It rejects with `TransactionRefusedError`, its fate is `use-server` carrying the first write's value, and a `read` returns the first write's value.
- **A commit.** A sound transaction resolves `{ kind: 'committed' }`, and a `read` returns what it wrote.
- **A merge in a batch.** Two Clients hold resource A. The first writes A. The second sends a batch writing A, naming the version it read, and creating B, with a handler for A that answers `use-this` with a merged value. The transaction resolves `committed`, `resources[A].value` is the merged value, and a `read` returns the merged A and the created B.
- **A write made offline waits.** A Client paused with `disconnect()` issues a transaction. Longer than `callAsync`'s default timeout later it has not settled. `connect()` brings it back, it resolves `committed`, and a `read` returns the value.
- **A post refused.** A member's `postUserMessage`, refused by the host, rejects with `name === 'TransactionRefusedError'`.

In `apps/nebula/test/frontend/conflict-outcome.test.ts`, in the lane because each is one row of the engine's table for a given answer from the server:

- While a handler for one op's conflict has not answered, a sound op of the same batch is still the store's value, and the resend that follows `use-this` carries both ops.
- A handler that returns `human-in-the-loop` makes the transaction reject with that fate and no `retryable`, and the person's value is still the store's.
- A conflict past its retries rejects with `retryable === true`, and with a refused sibling op in the batch it has none.
- A queue timeout rejects with `name === 'TimeoutError'`, and a stale version with `name === 'OntologyStaleError'`.
- For each kind C2 lists, the store holds what C2 says and the handler was or was not called, both observed before the rejection is.
- A types file in `packages/resources/test`, beside `filter-keys.types.ts`, asserts that `TransactionOutcome['kind']` is exactly `'committed'`.

- The queue's timeout carries `retryable === true`, and a refused batch's `permission-denied` fate carries `nodeId` and `tier`.

In `apps/nebula/test/test-apps/baseline/child3-post.test.ts`, in the lane because a host that answers stale with `checking` and then current cannot be asked of the real stack on demand: `postUserMessage` against such a host resolves after one retry.

In the `chromium` project, run with `npx vitest --run --project chromium` in `apps/nebula`, because only a browser raises `unhandledrejection` and the `frontend` project's jsdom never does: a store write that ends in each kind C2 lists fires none.

`grep -rnE "kind: '(rejected|infrastructure-error|timeout|ontology-stale)'|kind === '(rejected|infrastructure-error|timeout|ontology-stale)'" packages/resources/src apps/nebula/src --include='*.ts' | grep -v platform-embed.ts` prints nothing. It prints the engine's lines today. The queue's own `queueSignal: 'infrastructure-error'` does not match, and stays (DI12). `grep -rnE "outcome\.kind|'ontology-stale'|'rejected'" apps/nebula/harness/scenarios` prints only lines read by eye as checking `committed`. The container-free scenarios this phase edited pass locally in this phase, by name: `drive.ts <name> …`.

**Mutation notes:** resolving in place of rejecting in the engine's refused branch reds the first two `/live` limbs. Resending only the merged op reds the merge limb, which finds no B, and the lane case on the resend. Rolling a sound op back when its sibling conflicts reds the lane case on painting. Leaving `use-server` out of what `computeTopLevel` counts as a refusal reds the second. Mapping the innocent op to `permission-denied` again reds the first limb's `sibling-refused`. Arming the queue's timeout while disconnected reds the offline limb. Returning `retryable: true` for every `TransactionRefusedError` reds the sibling case in the lane. Rejecting before `deliverTerminal` reds the C2 test. Rejecting a store write's own Promise with nothing attached reds the browser test. Counting `sibling-refused` as a refusal reds the sibling case. Dropping the fate's `nodeId` reds its criterion. Sending `postUserMessage` past `#versioned` reds the `child3-post` case. Adding a second kind to `TransactionOutcome` reds the types file.

### Phase 3: a read and a subscribe refuse through their Promise

**Goal:** DI3, DI7 and DI16 hold, and with them C1 and C4.

- **No public method of `ClientResources`, `client.orgTree` or a handle throws before it returns.** `refuseListing` and `listingOf` in `query-hash.ts` throw `QueryError`, on the Client and on the host, which call the same functions. `query` and `querySnapshots` reject with it for a query or selector either refuses, and with `NoOntologyInstalledError` for a Client with no version.
- **Each subscribe method returns a handle for a refusal,** with `ready` or `snapshot` already rejected: `subscribe`, `subscribeQuery`, `subscribeSnapshots`, `subscribeQuerySubscribers` and `createAndSubscribe`. That handle holds no entry and no hold on a resource, sends nothing, never fires `onChange`, and disposes as a no-op. `subscribe` decides before `#holdResource` runs.
- **`#queryOnce` turns a denied page into `PermissionDeniedError`** with the tier `read` and the query's node, and `QueryReadResult` is `{ snapshots }`. The host's answer is unchanged.
- **`holdHandle` logs a rejected `snapshot` at `error` for a page's first read, and the re-subscribe in `onQueryHoldChange` logs its refusal at `debug`** (D28).
- **`isPermissionDeniedError`'s JSDoc** names `query` as a caller.

**Success criteria (capable of failing).** In `client-outcome`:

- **A reader with no access.** The member has no grant at a node. Their `query` there rejects with `name === 'PermissionDeniedError'` and `nodeId` equal to that node. Their `subscribeQuery` there has `ready` resolve and `deniedNodes` equal to `[nodeId]`. The owner grants `read`, and the handle's `onChange` fires with `deniedNodes` empty and the node's resources present. Phase 8 rewrites this half of the limb to D33.
- **A selector the page refuses.** `querySnapshots` with a selector `listingOf` refuses returns a Promise that rejects with `name === 'QueryError'`. `subscribeSnapshots` with the same returns a handle whose `ready` rejects the same way, and disposing it throws nothing.

In `packages/resources/test/client-resources.test.ts`, in the lane because a Client with no ontology version and a count of messages sent are states of the Client alone:

- A test lists the own keys of `client.resources` and `client.orgTree`, asserts they equal a set pinned in the test, and calls each with arguments it refuses, on a Client with no version. None throws: each returns a Promise or a handle. A method added later fails the pinned set until the test names its refusal.
- A refused `subscribe` leaves the Client holding nothing for that resource, a later sound `subscribe` and one dispose release it fully, and no message was sent for the refused one.
- A types file asserts `QueryReadResult` has no `deniedNodes`.

In `packages/resources/test/query-once.test.ts`: the selector the Client refuses, sent to the host past the Client's check, rejects with `name === 'QueryError'` too.

In `apps/nebula/test/frontend/factory-v3-additions.test.ts`, the client-side sink test `testing.md` names: a store read on a Client with no version writes one entry at `error`, and a row deleted while a component reads it, after its list lets go, writes none at `error` or `warn`, both read through the debug sink. The test there that asserts `warn` today changes with it.

In the `chromium` project (`npx vitest --run --project chromium` in `apps/nebula`), because only a browser raises it: a handle from `subscribeSnapshots` with a refused selector, its `ready` never awaited, fires the page's `unhandledrejection` once.

**Mutation notes:** returning `{ snapshots: [], deniedNodes }` from `#queryOnce` again reds the reader limb. Rejecting a subscription's `ready` for a denial reds the same limb's second half. Restoring the throw in any one method reds the every-method test. Calling `#holdResource` before the check reds the hold test. Logging at the other level reds the sink test. A plain `Error` in `listingOf` reds the host-side `QueryError` case. A method added to `client.orgTree` reds the pinned set. Attaching a `.catch` to the handle's `ready` inside the Client reds the browser test.

### Phase 4: `ensureNode` makes sure a node is there, and resolves with it

**Goal:** DI15 holds on the host and the Client, and no source, test, doc, rule or live task file says `createNode`.

- **`OrgTree.ensureNode(id, parent, slug, label, grants?)` resolves `{ created, node }`.** Every check `createNode` runs today, `write` at the parent and the right to grant when grants are passed, runs before the id is read, so a caller who may not create learns nothing about the id. It writes only when no node holds the id. `node` has the shape `getState()` answers for that id and, as `getState` does, is read from storage and parsed for this call, never taken from `#view`: the tree is reachable from the wire, and a chain could otherwise change what every permission check reads. It rejects with `NodeNotFoundError` for an id a deleted node holds and with Phase 1's `InvalidArgumentError` for an id another type's resource holds, and writes nothing for either.
- **`CreateNodeResult`, `'existing'` and `'differs'` are gone,** from `org-ops.ts`, the exports and the Client.
- **The Galaxy's `#buildTree` calls `ensureNode`,** and undeletes its own node when the call fails with `NodeNotFoundError` whose `nodeId` is that node's, never its parent's.
- **The rename is checked by the bare identifier** (`workflow.md` § *Symbol renames*), and each comment it changed is read. It covers source, tests, harness scenarios, the docs, the platform guidance, `.claude/rules/mesh.md`, and the live task files and backlog rows that name it (`tasks/backlog.md`, `tasks/nightly/backlog.md`, `nebula-pre-alpha.md`, `nebula-pre-alpha-fast-follow.md`). A dated log or bug entry keeps the old name as history. `nebula-app-creates-its-nodes.md` and `nebula-accounts-and-apps-have-names.md` are Phase 6's. Docs and guidance get only the new name here, and `node scripts/gen-platform.mjs` is run in `apps/nebula` so its `--check` stays green. Phase 6 rewrites their prose.

**Success criteria (capable of failing).** In `packages/resources/test/org-tree.test.ts`, in the lane because a deleted node and an id held by another type's resource are states of one tree:

- `ensureNode` at a fresh id resolves `created: true`, and `node.value` holds the slug, the label and the parent asked for.
- A second call at that id with another slug and label resolves `created: false`, `node.value` holds the first call's slug and label, and `getState()` shows one version of the node.
- At an id whose node was deleted it rejects with `name === 'NodeNotFoundError'`, and the node is still deleted.
- At the id of a resource of another type it rejects with `name === 'InvalidArgumentError'`, and that resource is unchanged.
- Mutating every array and object reachable from a returned `node` leaves `checkPermission` and `getState()` unchanged.
- `apps/nebula/test/test-apps/baseline/galaxy-builds-its-tree.test.ts`: a Galaxy whose own `messages` node was deleted has it back after it starts again, and one whose `chat` and `messages` were both deleted has both back, `messages` under `chat`.

In `client-outcome`: the owner's page calls `ensureNode` twice at one id and the second resolves `created: false`. The owner renames the node, and a third call with the first label resolves `created: false` with `node.value.label` equal to the rename. The member, with no `write` at the parent, calls `ensureNode` at that existing id and rejects with `name === 'PermissionDeniedError'`. With `write` and no `admin`, passing grants, the member rejects the same way.

And `grep -rnw createNode apps packages website/docs .claude/rules --include='*.ts' --include='*.vue' --include='*.md' --include='*.mjs' | grep -v node_modules | grep -v '\.artifacts/'` prints nothing. It prints matches today. `docs/adr` is left out: its one match is ADR-026's note "Today's code differs", which Phase 6 removes.

**Mutation notes:** writing the asked slug over an existing node reds the second lane test and the `/live` limb. Returning `{ created: false, node }` above the permission check reds both member limbs. Returning the view's own entry reds the mutation test. Undeleting on the parent's `NodeNotFoundError` reds the two-node Galaxy case. Resolving `created: false` for a deleted node reds the third, and dropping the undelete from `#buildTree` reds the Galaxy test. Leaving one call site unrenamed fails the type check, and one doc mention reds the grep.

### Phase 5: the host names its refusals

**Goal:** DI18 and DI19 hold.

- **Each plain Error in `packages/resources/src` that refuses what a caller sent or asked for becomes a typed Error, with its message unchanged.** `InvalidArgumentError` is Phase 1's, imported from Mesh. By file, as `grep -rn "new Error(" packages/resources/src` prints them today:
  - `org-tree.ts`: the grant checks, an empty id or label, a label over 500 characters, a missing edge, and the root's delete, undelete and rename become `InvalidArgumentError`.
  - `org-ops.ts`: an id that is no UUID, an empty or invalid slug, and a cycle become `InvalidArgumentError`; a parent not in the tree becomes `NodeNotFoundError`.
  - `snapshots.ts`: a missing or unknown op field, an empty id, a null value, a create on an id that exists and a put on one that does not become `InvalidArgumentError`. Each escapes the transaction whole (Phase 2).
  - `resources.ts`: the invite's checks, `#refusePlatformTypes`, a wipe off `.dev`, and a subscribe refused for a missing row or a wrong type become `InvalidArgumentError`. "No ontology installed on this host" becomes `NoOntologyInstalledError`. The query's shape checks, the catch-up's, the cursor's refusal and "built before queries could filter" become `QueryError`, and a query under a node not in the tree `NodeNotFoundError`. `#pastCap`, which returns its refusal rather than throwing it, makes a `QuotaExceededError` with no `retryable`, since only the page closing another query helps.
  - `query-hash.ts` is Phase 3's, `client-resources.ts`'s two throws Phase 2's, and `nebula-client.ts`'s Phase 1's.
  - `frontend/create-nebula-client.ts`: a write to the read-only `store.resources._OrgNode` and a factory config missing its origin throw `InvalidArgumentError` at once, since an assignment and a constructor have no Promise to reject.
- **These stay a plain `Error`, each with a one-line comment saying why:** "Authentication required" in `org-tree.ts`, `resources.ts` and `subscriptions.ts`, since the Gateway lets no unauthenticated call in; a request with no client origin; an ontology row missing for its version and a pending invite state that could not be written, both bugs; `ensureResource`'s refusal and `ontology-version.ts`'s file-name check, which only the Galaxy and a script call; and the `new Error(String(err))` wrappers that turn a thrown non-Error into one.
- **The guards in `errors.ts` stay by name,** so a caller checks `err.name === 'InvalidArgumentError'`.
- **`StudioClient.uploadProfilePicture` maps the server's refusal** as DI19 says, in place of its plain `Error`.

**Success criteria (capable of failing).** In `client-outcome`: the owner's `ensureNode` with an empty label rejects with `name === 'InvalidArgumentError'`, an invite naming one node twice for one invitee rejects the same way, and a transaction that creates an `_OrgNode` does too. In `hosts-and-frames`, which already uploads a picture: an upload of an empty `Blob` rejects with `name === 'InvalidArgumentError'` and `code === 'empty'`.

In a lane test of `StudioClient` with the `fetch` its config takes, because the real server answers a 5xx, or a 401 after a fresh mint, only when something is broken: a 500 and a 429 reject with `status` and `retryable === true`, a 404 rejects with `status === 404` and no `retryable`, and a 401 on both tries rejects with `name === 'LoginRequiredError'`.

In `apps/nebula/test/test-apps/baseline/org-tree.test.ts` and `node-invite.test.ts`, which already assert these refusals by message: each also asserts its name.

And `grep -rn "new Error(" packages/resources/src` prints only the sites the second bullet lists. It prints every refusal today.

**Mutation notes:** restoring a plain `Error` at the empty-label check reds the first `/live` limb, and at the invite's duplicate-node check the second. Restoring `uploadProfilePicture`'s plain `Error` reds the `hosts-and-frames` limb and both lane cases. Adding a plain `new Error(` anywhere in `packages/resources/src` makes the grep print a line the list does not hold. A plain Error at `#refusePlatformTypes` reds the `_OrgNode` limb.

### Phase 6: the docs and the guidance teach one failure path, and the next task file is brought in step

**Goal:** DI6, DI17, DI21 and the doc half of DI12 hold, and standing guidance says what was built. It is the last phase that changes what any of these describe.

- **`api-reference.md` gains one section on how a method fails.** It says a method rejects and never throws at the call, that no resolved value means a failure, and that a write made offline waits. A table is its spine: each Error name, what raises it, and whether it carries `retryable: true`. The `TimeoutError` row says the call may or may not have run, that repeating `transaction` or `ensureNode` is harmless, and that an app's own `@mesh()` method must be idempotent before a page repeats it (DI5). This phase writes the table after Phases 1 to 5 have added every name, and the platform guidance carries the same row.
- **Each method's section lists its outcome and the Errors particular to it.** The sentence saying the tree's methods reject "unlike" the write path goes. `TransactionOutcome`'s section shrinks to `committed`, `TransactionResourceResolution` gains `sibling-refused`, and `client.orgTree` documents `ensureNode`.
- **`resources.md`, `coding-your-ui.md` and `access-control.md`** lose `outcome.kind` switches, the synchronous throw, and `deniedNodes` on a one-time read, each replaced by a `try` and `catch` as § *Objective* shows.
- **Mesh's own docs for `callAsync`** name the Errors it rejects with and stop offering `onErrorOnly` on it.
- **The platform guidance says a page never offers to delete a node its code names** (D27), in the `apps/nebula/platform/` file that teaches the tree. An admin can still delete one through the Client, and the next install says so at `error`.
- **`apps/nebula/platform/skills/define-the-cast/SKILL.md`** and any other guidance file that teaches an old shape are rewritten the same way, and `gen-platform.mjs` regenerates the embed.
- **`.claude/rules/mesh.md` § *Errors across mesh calls*** says a Client method rejects with a named Error and what `retryable` means, with the same bound on a timeout, pointing at ADR-026.
- **`apps/nebula/test/test-apps/baseline/for-docs.test.ts`** holds the code each rewritten example mirrors. It is `// @ts-nocheck`, so Phases 2 to 5 leave its doc-mirroring blocks alone, and this phase rewrites each with its doc.
- **ADR-026's note "Today's code differs" is removed,** and listed for Larry's hand review at hand-off. It is the one place in `docs/adr` that names `createNode`.
- **`tasks/nebula-app-creates-its-nodes.md` is edited** as § *Relationships* says, and its Status line says this task edited it:
  - Its hook's `transaction` rejects with `OntologyStaleError` at a version not installed, in its design intent and in its fourth phase's criterion.
  - Every `createNode` becomes `ensureNode`, and every answer `'existing'` or `'differs'`, with "three answers", becomes `{ created, node }`, in its design intent and in its fourth and fifth phases' criteria.
  - Its D34 says the hook's object compares what it asked for with the node `ensureNode` resolved, logs a mismatch at `warn`, and lists the id in the install's answer under `differs` as before. When `ensureNode` rejects because an admin deleted the node, the object logs it at `error` under `refused`, as any refusal (D27).
  - Its revoked object's calls reject with `AbortError`, D18's name for a call cut off when its Client stops, where it says they throw.
  - D40's Alternatives column, which cites another file's history, keeps its words.
- **`tasks/nebula-accounts-and-apps-have-names.md`'s C1 and C9** and its other mentions of `createNode` say `ensureNode` and `created: false`.

**Success criteria (capable of failing):**

- `grep -rnE "case '(rejected|timeout|infrastructure-error|ontology-stale)'|kind === '(rejected|timeout|infrastructure-error|ontology-stale)'|kind: '(rejected|timeout|infrastructure-error|ontology-stale)'|always resolves|never rejects|THROWS synchronously" website/docs apps/nebula/platform` prints nothing. It prints matches today. Each `outcome.kind` left, from `grep -rn 'outcome\.kind' website/docs apps/nebula/platform`, is read by eye as checking `committed`.
- Every `deniedNodes` left in `website/docs/nebula` and `apps/nebula/platform` sits in a section on a subscription, read by eye from `grep -rn deniedNodes`. After Phase 8 none is left.
- The `TimeoutError` row in `api-reference.md` and in the platform guidance each says a timed-out call may have run, read by eye.
- `grep -rnw createNode docs/adr` prints nothing.
- `node scripts/gen-platform.mjs --check` exits 0 in `apps/nebula`, and `npm run test:doc`'s example checker passes.
- `grep -nE "createNode|'ontology-stale'|'existing'|three answers|throws the ended-run" tasks/nebula-app-creates-its-nodes.md` prints nothing, and each `'differs'` left there is D40's history or the install answer's `differs` list. `grep -nw createNode tasks/nebula-accounts-and-apps-have-names.md` prints nothing. Both print matches today.
- `node scripts/check-prose.mjs` passes on each rule, ADR and task file this phase touched, and the byte check finds no NUL or NBSP in them.
- The grep of `workflow.md` § *Referring to things across files* for task-file handles finds none in the source files this task changed.

**Mutation notes:** restoring one `outcome.kind === 'rejected'` example reds the first grep. Editing a doc without regenerating reds the `--check`. Leaving the sibling file's fourth-phase criterion as it is reds the fourth.

### Phase 7: the sweep, and the deployed pass

**Goal:** nothing a scenario or a suite depended on broke, and what only shows deployed was seen deployed. This task changes what a Client hears back, so its close-out ends deployed (`live.md`).

**Success criteria (capable of failing):**

- `npm run type-check` passes, and `npm test` passes in `packages/mesh`, `packages/resources` and `apps/nebula`, each with no fewer test files than before the task. `npx vitest --run --project chromium` passes in `apps/nebula`, since its `npm test` does not run that project.
- `npx tsx apps/nebula/harness/drive.ts all` passes locally. After a failure the next run is `all --rerun`, and a scenario that fails and then passes unchanged is reported as a flake.
- **Before the deploy,** every path a local sweep never runs is read against the new shapes (`live.md`): each `HARNESS_TARGET_URL` branch (`grep -rln HARNESS_TARGET_URL apps/nebula/harness`), `drive.ts`'s account sweep, `shared-app.ts`'s cleanup, and the `name !== 'HostDeletedError'` catches of `client.scopes.delete` in those and in `deleted-on-cloudflare.ts`.
- `bash apps/nebula/scripts/deploy-test.sh` ends `Test worker live and matches HEAD`, and a chain that runs the drives after it stops on its exit code. `client-outcome` and each scenario this task edited then pass with `HARNESS_TARGET_URL` set, and `deploy-cuts-a-turn` and `redeploy-strands-no-client` pass with `HARNESS_REDEPLOY=1` too, since they call `postUserMessage`, `query`, `patchMyProfile` and `subscribeProfile` and run only there.
- `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no issue that is not standing.

**Mutation note:** each check here is a scenario's or a suite's own, mutation-checked where it was written.

### Phase 8: a subscription the caller cannot read rejects, and one that loses `read` ends

**Goal:** D33 to D36 hold. Built after the close-out, from Larry's read of ADR-026.

- **The host writes no row for a resource subscribe it denies.** `Subscriptions.subscribeResource` answers `{ deniedNodes: [nodeId] }` and inserts nothing. `#fanOut` removes the row of each resource subscriber it tells it no longer reads. A query already works this way: a denied subscribe writes no row, and `#whoReads` drops a shut-out one. The host's answer keeps its `{ deniedNodes }` shape, and the Client turns it into the Error, as `#queryOnce` does.
- **A denied first answer rejects.** `subscribe` and `createAndSubscribe` reject `snapshot`, and `subscribeQuery` and `subscribeSnapshots` reject `ready`, with `PermissionDeniedError` of tier `read` naming the node. The Client then holds nothing for it, so a reconnect sends nothing for it.
- **A later denial ends the subscription.** It can come from a resource push, a query push, a catch-up answer, or the tree's own check that the person no longer reads the node. The handle's `error` holds the Error and its `onChange` fires once. Its listeners go, and a query's result empties. A later grant brings nothing back.
- **Disposing a handle of an ended subscription does nothing,** even after a new subscribe for the same resource or query.
- **`deniedNodes` goes from the page's surface** (D34). `ResourceSubscription`, `QuerySubscription` and `ResourceStoreEntry` hold `error?: Error` instead. The adapter's `applyDenied` becomes `applyError`: an Error drops the entry's `value` and `meta`, and a snapshot clears it. The synced-state write guard names `error`, and `applyOptimistic` writes nothing for it.
- **Nothing asks again** (D35). `#askAgain` keeps only the branch that ends a live query the tree says its person no longer reads. That branch sends `unsubscribeQuery`, since the host may still hold the row, and the method is renamed for what it now does. `#deny` goes, and with it the `#openTree()` it called.
- **The store keeps an entry it cannot read.** After a list lets go of a row a pane still reads, the store subscribes to that row alone. A `PermissionDeniedError` there leaves the entry holding `error`, so the pane can show it. Any other refusal drops the entry, as now.
- **The guidance and the docs render the refusal** (D36). `apps/nebula/platform/AGENTS.md` § *Rules for the code you write* gains the rule, regenerated with `node scripts/gen-platform.mjs`. `api-reference.md`, `resources.md`, `coding-your-ui.md` and `access-control.md` describe `error`. Their examples catch `ready`, name the node, and offer to ask the nearest node above it with an `admin` grant.
- **Text this makes false.** ADR-026's ⚠️ *Today's Client still resolves* paragraph goes. DI7, the host's JSDoc on a denied subscriber's row, and `nebula-pre-alpha.md` § *Denied access in generated apps* are brought in step.

**Success criteria (capable of failing).** In `client-outcome`, the reader limb:

- The member's `subscribeQuery` at a node they cannot read rejects `ready` with `name === 'PermissionDeniedError'` and that node's id. Their `subscribe` of a resource there rejects `snapshot` the same way.
- The owner grants `read`, and a new `subscribeQuery` there resolves holding the node's resources.
- The owner revokes `read`. The live handle's `onChange` fires, its `error` names the node, and its `resourceIds` is empty.
- The owner grants `read` again, and the ended handle stays ended: no `onChange`, the same `error`, and no ids.

In `grant-reveals-denied`, renamed for what it now shows: the member's store entry for an Item they cannot read holds `error` naming the node and no `value`. After the grant, the entry is unchanged until the page subscribes again, and then holds the Item.

In `packages/resources/test`, in the lane because a host's rows and a Client's counts are states no page can see:

- A denied resource subscribe writes no `Subscriptions` row, and a push that denies a resource subscriber removes its row.
- Disposing the handle of an ended resource subscription, after a new subscribe of the same resource, leaves the new one held. The same holds for a query.

In `apps/nebula/test/frontend`: a store read of a resource the person cannot read leaves an entry holding `error` and no `value` or `meta`, logged at `error`. The store's re-subscribe of a row a list let go keeps the entry for a `PermissionDeniedError` and drops it for a missing row.

Every scenario and test that asserted `deniedNodes` on a handle or an entry is rewritten to the new outcome, since each encoded D9.

**Mutation notes:** resolving a denied first answer again reds the reader limb's first bullet. Leaving the subscription alive on a revoke reds its third. Re-subscribing on a grant reds its fourth. Inserting the row on a denial, or skipping the removal in `#fanOut`, reds the row test. Dropping the identity guard on dispose reds the dispose test. Dropping the entry for every refusal reds the store test.

## Phase Retro

1. **What did we learn?**
   - **workerd's `AbortSignal.timeout()` reason already carries `retryable: true`.** A mutation rejecting with the platform's reason survived the first test of `callAsync`'s timeout, so the test now tells the two apart by message.
   - **ADR-003's promise that an answer finds the Client's new socket holds only through the Gateway's grace period**, 5 s in production. My first recommendation for D30 assumed it held past that, and the write would have rolled back after the Client came back.
   - **Chromium's `QuotaExceededError` has a getter for `name`,** so `@lumenize/structured-clone`'s decoder threw while building one. Only a test in Chromium could see it.
   - **A denied subscribe has to remove the row its Client already held.** Phase 8 found a demoted admin's tab still receiving pushes on its admin-era row.
   - **A rollout answers `/_version` with a match and a miss in turn,** so a single self-check missed twice in this build. A Galaxy also deletes its certificate pack seconds after the harness's own deletion returns, so a single listing cannot tell a leak from a pack on its way out.
2. **What did we struggle with?** Tests that held the old outcomes: a batch half-committing, a denied read resolving, a refusal matched by `String(err)`, and a plain Error ending a session. Each encoded the old policy and was rewritten with the change (`calibration.md` §3(b)). The rename to `ensureNode` missed a regex literal, `\bcreateNode`, which `grep -w` cannot see, and the panel found it. A deployed `--rerun` kept no verdict because files the bundle never carries made the tree dirty, so one run took 106 min where one scenario was owed. In Phase 8, three tests still held D9's denied row, and one of them read the row as a number, so only the full suite found it.
3. **Did any tests fail unexpectedly?**
   - **T-local-skip**, in full runs and in 2 of 9 runs of its file: it cleared its window after the alarm could already have fired. Fixed at the close-out.
   - **`nebula-orgtree.test.ts`** still asserted Phase 1's old timeout. Phase 1 ran only Mesh's and Resources' suites, and Phase 2's run of `apps/nebula` caught it.
   - **The security mini-app's 4401 test**, in the full Mesh suite: the test login helper threw a plain Error, which D32 made a transient failure.
   - **Doc blocks** had failed the example checker since Phases 2 and 3 changed the types they mirror. CI does not run the checker.
   - **A batch parked behind a quiet-0 write, or made offline, went out split.** The stop's queue tests found it, and it predates the task.
4. **Impact on follow-on work?** `nebula-app-creates-its-nodes.md` is next, and builds on `ensureNode` and on a Client that rejects; Larry is bringing it in step in another session. `onStopped` is new public surface on Mesh's Client. ADR-026 stays Proposed. What a node's result handler hears is still `tasks/mesh-1-alpha.md`'s Item 12. § *Close-out* names the rows the backlog gained.
5. **Process changes?**
   - **Made:** the deploy self-check waits for ten matches in a row, in both deploy scripts and in `live.md`.
   - **Made:** an edit to a `@skip-check-approved` block makes it `@skip-check`, in `documentation.md`.
   - **Proposed:** `apps/nebula/scripts/git-stamp.sh` stamps `dirty` only for paths a bundle can carry, by adding `-- ':(top)' ':(top,exclude)tasks' ':(top,exclude)docs' ':(top,exclude)experiments' ':(top,exclude).claude'` to its `git status --porcelain`, anchored at the top since it runs in `apps/nebula`. An edit to a task file, an ADR or an experiment would then no longer void every verdict a deployed `--rerun` keeps. This pass reran 19 scenarios in 106 min where one was owed.
   - **Not proposed:** a check on a test that clears its own capture window, and running `apps/nebula`'s suite after a phase that touches only Mesh. Both failures were red where someone was looking, and the next run caught them (`calibration.md` §9).

## Non-goals

- **What a node returns to a node.** `mesh-1-alpha.md` Item 12 owns whether a node returns or throws a refusal. The host's answers are unchanged here but for `ensureNode` and the names of its refusals (D24).
- **`lmz.call`.** It returns nothing, so it has no Promise to reject, and it keeps throwing for a continuation it cannot send. ADR-026 speaks of methods that return a Promise or a handle.
- **A limit on how long a write waits offline** (D16).
- **A place in the store for a refused subscribe** (D22), but the `error` D34 gives an entry its person cannot read, and the revert flash. `tasks/backlog.md` holds the flash.
- **`resources.invite`'s ack** (D20).
- **A new name for `TransactionOutcome`** (D5).
- **What the install hook does.** `nebula-app-creates-its-nodes.md` builds it. This task changes only the lines there that D21 and D23 falsify.

## Build notes

Written as each phase lands; the panel reads the mutations recorded here and runs none.

### Phase 1: Mesh's Client rejects with a named Error

**For Larry:**

- **The Client's own Errors are plain `Error`s carrying a `name`, not `DOMException`s** (the phase left it to the implementer). They live in `packages/mesh/src/client-errors.ts`. `createTimeoutError` is exported from `@lumenize/mesh/client` for Phase 2's queue. An abort by the caller's own `AbortSignal` still rejects with that signal's reason, as `fetch` does.
- **A profile subscribe that hears no first push now rejects its `snapshot` with a `TimeoutError` carrying `retryable: true`**, where `awaitFirstPush` made a plain `Error`. Phase 1 did not list it; DI14 covers it.
- **`assertCrossable` throws `InvalidArgumentError`, so `lmz.call` throws that name too.** It still throws at the call, as the Non-goals keep it.
- **A refresh answering 200 with no token, or a malformed one, still throws a plain `Error`**: a refresh endpoint that does that is broken. A configured `refresh` function's own Errors pass through `authedFetch` unchanged. A failed refresh `fetch` and a status other than 401 or 403 become `NetworkError`, the latter carrying `status`.

**Retro notes:**

- **workerd's `AbortSignal.timeout()` reason already carries `retryable: true`** (an own property of the `DOMException`, measured 2026-12-01). The first mutation of `callAsync`'s timeout, rejecting with `signal.reason`, survived for that reason. The lane test now tells the Client's Error from the platform's by its message, and a second mutation covers the `retryable` stamp.

**Close-out notes:** none.

**Mutations run** (each reds only the named test):

- `extractRemoteChain` outside the `try` → *rejects, never throws, for a value that is no continuation*.
- `assertCrossable` outside the `try` → *… whose argument cannot cross the mesh*.
- Reject with the timeout signal's own reason → *rejects with a TimeoutError …* (on its message).
- `createTimeoutError` without `retryable` → the same test.
- `#stop` handed a plain `Error` → *rejects in-flight callAsync Promises on explicit disconnect*.
- `createQuotaExceededError` without `retryable` → both queue-overflow tests.
- `patchMyProfile`'s refusal a plain `Error` → its test.
- `authedFetch` rethrowing the fetch's own error → *an authed fetch that gets no response …*.
- A refresh's 5xx a plain `Error` → the 503 row; the 401-or-403 check narrowed to 401 → the 403 row and *first-connect refresh 403 surfaces as terminal*.
- `parentTabIdFrom` a plain `Error` → *impersonate from a Client named with no tab id …*.
- `awaitFirstPush`'s timer a plain `Error` → *a profile subscribe with no first push …*.
- Each `personaAddress` refusal a plain `Error` → its rows of `persona-address.test.ts`.
- `ClientCallAsyncOptions` as `ClientCallOptions` again → `TS2578: Unused '@ts-expect-error'` in `mesh-client.test.ts`.

**Suites:** `packages/mesh` 85 files, 1133 passed, 4 skipped; `packages/resources` 17 files, 367 passed; `impersonate-lifetime.test.ts` 15 passed. `npm run type-check` for both packages clean.

**Sweep:** none for this phase. A grep of `apps/nebula/harness` for the shapes it changed (`disconnected before`, `DOMException`, `QuotaExceededError`, `TimeoutError`) finds nothing, and Phase 2, which edits the scenarios, runs `drive.ts all --fast` over both.

### Phase 2: a transaction resolves only `committed`

**For Larry:**

- **A write already sent when the socket drops is still bounded by `callAsync`'s own 30 s timer, which runs while the Client is offline.** A drop longer than that rejects the write with a `TimeoutError` and rolls its paint back, although ADR-026 § *A write waits while the Client is offline* and the queue's invariant ("NOTHING rolls back from a disconnect") say a disconnect never does. A write made while offline is parked and waits as designed, which the `client-outcome` limb shows. Pre-existing: before this task it resolved `infrastructure-error`. The narrow fix is `timeoutMs: 0` on the engine's send, leaving the queue's own timeout, suspended while offline, as the bound; it costs a `callAsync` entry kept until disconnect when a result is lost while connected. Not changed here.
- **A batch decides as one.** The queue now hands the engine every non-commit of a settled batch together (`onNonCommitBatch`), and can send a batch again whole (`resubmitTogether`). A merge resends only when every conflict's verdict is `use-this`, no op was refused, and the retry budget allows. When another op's verdict sinks a merge, the merged op takes the server's value and its fate is `sibling-refused`: nothing of it was written. DI20 does not say what a merge sunk this way shows; this is my call.
- **The retry budget is the batch's**: the call's `maxRetries`, else the smallest per-type value among its conflicts, else 5, as `tasks/archive/factory-conflict-outcome.md` specified. It was per op before.
- **`ClientResources.transactionAt`, reached as `NebulaClient`'s protected `transactionAt`, is new**: one versioned send to another host's plane, which `postUserMessage` now uses. A conflict there ends `use-server`, since no handler runs.
- **The engine's two checks for an op naming no version became one**, in `transactionOps`, which now finds every op's version before any op paints. The old order painted earlier ops of the batch and left them painted when a later op had none.

**Retro notes:**

- The `handler fall-through (M9)` lane test and two real-Star tests (`shadow-impossibility`, the mixed-type batch) asserted a batch half-committing: one op merged and landed while its sibling ended `use-server`. That is the drift D26 names, and those tests now assert the whole batch failing together.
- A two-round merge in the lane needs more microtask turns than one `flushMicrotasks()`, since a round now gathers every verdict before it resends.
- The C2 lane test first survived the mutation that settles the transaction before its handler hears the fate: the test's handler recorded synchronously, which always runs before a rejection's microtask. It now records after an `await`, as a handler that shows something does.
- `nebula-orgtree.test.ts` still asserted Phase 1's timeout was a `DOMException`; Phase 1 had run only Mesh's and Resources' suites, so `apps/nebula`'s caught it here.

**Close-out notes:** none.

**Mutations run** (lane tests in `test/frontend/conflict-outcome.test.ts` unless named):

- A sound op rolled back as its sibling's conflict arrives → *a sound op of the batch stays painted*.
- The resend carrying only the merged op → that test and *a conflict past its retries rejects retryable*.
- `use-server` counted as committed → the four `use-server` cases.
- `retryable: true` on every refusal → every case that asserts none, the sunk merge among them.
- `sibling-refused` counted as a refusal of its own → *a conflict past its retries rejects retryable*.
- Settling before the handler hears its fate → the C2 table's validation and permission rows.
- The `permission-denied` fate without `nodeId` → the cases that assert it.
- The queue timeout's Error without `retryable` → *a timeout while connected*.
- A stale version as a plain `Error` → both stale cases.
- Painting an op before every op's version is known → *put with no local baseline*.
- A store write rejecting a Promise nobody holds → every row of `chromium/store-write-rejects-nothing-browser.test.ts`.
- A second kind on `TransactionOutcome` → `transaction-outcome.types.ts` fails to compile, twice.
- `transactionAt` sending past `#versioned` → `child3-post.test.ts`'s `checking` case.
- An op the host named no error for mapped to `permission-denied` → `nebula-client-conflicts.test.ts`'s atomic-batch case.

**`/live`:** `client-outcome` passed, and each of its limbs reddened under its own mutation run live: resolving in place of rejecting (refused batch, lost conflict), the sibling mapped to `permission-denied` (refused batch, merge), `use-server` counted committed (lost conflict), the per-op resend (merge), a queue timeout armed offline (offline write), a plain `Error` from `postUserMessage` (post). The offline limb first crashed the run under its mutation with an unhandled rejection; it now holds the rejection and fails by its assertion, and always reconnects. `each-transaction-gets-one-moment` and `downward-dominion` passed.

**Sweep:** `drive.ts all --fast`, 67 of 67 passed in 26.1 min, one parked; then by name the Docker scenarios this phase edited, `star-serves-current-ontology`, `dev-star-follows-the-build` and `node-invite-roundtrip`, 3 of 3 in 6.7 min. The full sweep, Docker included, waits for Phase 7.

**Suites:** `packages/resources` 17 files, 367 passed. `apps/nebula` `npm test` 142 files passed and one failed, the stale Phase 1 assertion, fixed and its file rerun (3 passed); one `EnvironmentTeardownError` from `create-nebula-client-ready.test.ts`, the teardown kind `testing.md` calls (C). `chromium` project 8 files, 22 passed, 1 skipped.

### Phase 3: a read and a subscribe refuse through their Promise

**For Larry:**

- **A subscribe the page refuses now includes an empty type or id, and `createAndSubscribe` an empty node**, each with `InvalidArgumentError`. The hold test needed a refusal on a Client that has a version, for the same resource a sound subscribe then takes; a missing version is the only other refusal, and a Client never gains one. DI14 covers it.
- **`transaction` given something other than an object rejects with `InvalidArgumentError`**, where `Object.keys` threw before: the every-method test calls each method with what it refuses.
- **`QueryError` from `refuseListing` carries `path: 'deleted'`**, and the host's cursor refusal `path: 'cursor'`.

**Retro notes:**

- Five resources tests asserted a denied one-time read resolving with `deniedNodes`, or `querySnapshots` throwing at the call; each now asserts the rejection.

**Close-out notes:** none.

**Mutations run:**

- A denied page answered as an empty list again → both denial cases of `query-once.test.ts`.
- `query` no longer `async`, so `refuseListing` throws at the call → the every-method test.
- An `orgTree` member added → the every-method test's pinned set.
- The hold taken before `createAndSubscribe`'s check → the hold test.
- `listingOf` throwing a plain `Error` → the host-side `QueryError` case.
- A page's first refused read at `warn`, and the store's re-subscribe at `error` → each sink test.
- A `.catch` attached to a refused handle's `ready` inside the Client → the chromium refused-handle test.
- `deniedNodes` back on `QueryReadResult` → `query-read-result.types.ts` fails to compile.
- Live, on `client-outcome`: a denied page answered as an empty list → the reader limb; a denied subscription's `ready` rejected → the reader limb; `listingOf` throwing a plain `Error` → the selector limb.

**Suites:** `packages/resources` 17 files, 370 tests, all passing once five tests moved to the rejections. `apps/nebula` `npm test`: `no-ontology-still-boots.test.ts` still caught a throw at the call, rewritten to read the handle and rerun (5 passed), and every other file passed. `frontend` project 28 files, 301 passed; the chromium refused-handle case passed.

**Sweep:** by name, the container-free scenarios that subscribe and read: `subscribe-refusal-arrives`, `resubscribe-when-lost`, `query-holds-its-result` and `query-catches-up`, 4 of 4 in 2.4 min, and `client-outcome` with its new limbs.

### Phase 4: `ensureNode` makes sure a node is there, and resolves with it

**For Larry:**

- **`ensureNode`'s `node` is read through a new one-row read, `Snapshots.currentNodeSnapshot`**, reached by the tree as `NodeStore.snapshotOf`, beside `currentSnapshots`, which `getState()` uses.
- **The baseline harness's `lastCreateOutcome` became `lastEnsured`**, holding what the call resolved with. Its helper names, `callStarCreateNode` and `callStarCreateNodeWithId`, kept theirs until the close-out renamed them.
- **Kept as history, as the phase allows:** `tasks/nebula-pre-alpha.md`'s 2026-11-23 log line, `tasks/backlog.md`'s 2026-11-23 `resubscribe-when-lost` entry, and the 2026-11-16 trace in `tasks/nebula-pre-alpha-fast-follow.md`. The backlog's repeat-safety row now says `ensureNode` and what a repeat resolves with, and the nightly backlog's row 20 says `ensureNode (was createNode)`.
- Docs and platform guidance carry the new name only; their prose still describes `'existing'` and `'differs'` until Phase 6.

**Retro notes:**

- The Galaxy writes a node back as soon as someone deletes it, so a test of its start-up has to leave a tombstone in storage, as the existing never-restored case does. The case where the parent cannot come back needed its squatter written into storage too: the Galaxy's view still held `chat` until the restart, so the page's own create of the slug was refused.

**Close-out notes:** none.

**Mutations run:**

- Writing the asked slug and label over a node that exists → *a second call with another slug and label finds the first*.
- Answering an existing id above the permission checks → two baseline `org-tree.test.ts` cases (the B1 replay and the starting-grants case); this lane has no member.
- Answering the view's own entry → *a node it answers can be changed by a chain*.
- Resolving for a deleted node → *rejects at an id a deleted node holds*, and the delete-exceptions case.
- Another type's id answered as a deleted node → the three cases that name `InvalidArgumentError`.
- The Galaxy undeleting on any `NodeNotFoundError` → *a chat that cannot come back … leaves messages deleted*.
- The Galaxy's undelete dropped → *the messages node alone*, *chat and messages both*, and the never-restored case.
- Live, on `client-outcome`'s `ensureNode` limb: the asked label written over a node that exists → its rename check; an existing id answered above every check → its first member call; an existing id answered after the `write` check and before the grants check → its second member call.

**Suites:** `packages/resources` 17 files, 374 tests: `host-builds-its-tree.test.ts` still expected the old verdicts, its test host now keeps `created` and the node's parents. `apps/nebula` `npm test`: the dev-studio surface freeze pins the tree's members sorted, so `ensureNode` moved after `deleteNode`; every other file passed. `node scripts/gen-platform.mjs --check` in sync. The criterion's grep prints nothing; it printed 195 lines at the commit before this task.

**Sweep:** by name, `client-outcome` and the container-free scenarios that call `ensureNode`: `galaxy-builds-its-tree`, `scope-teardown`, `scope-hosts-its-clients`, `resubscribe-when-lost`, `passage-not-dominion` and `invite-roundtrip`, all passing. The Docker scenarios renamed (`tree-change-moves-lists`, `shared-lists-turn`, `query-by-filter`, `persona-tabs`, `grant-reveals-denied`, `dev-tab-frame`) wait for Phase 7's full sweep.

### Phase 5: the host names its refusals

**For Larry:**

- **A few plain Errors in `packages/resources/src` stay plain beyond the phase's list, each a bug in our own code with a one-line comment:** `OrgTree`'s entry for a node the view holds with no current row, `createDebounceQueue` built with neither handler, and the engine's answer to a server result it does not recognize.
- **`createQuotaExceededError` takes a second argument, `retryable`, defaulting to `true`,** so the host's cap on live queries makes one with none. Mesh exports it beside `InvalidArgumentError`.
- **`NodeNotFoundError` and `NoOntologyInstalledError` take an optional message,** so a refusal that moved to them keeps the words it had.
- **The upload lane's refresh hands back an unsigned token whose claims the Client can read** (ADR-009 rung 3, justified in its header): the Client parses the claims before it retries, and refused the first fake as malformed, so the 401 case never reached its second try.

**Retro notes:**

- Two `packages/resources` tests matched a refusal by `String(err)`, `Error: …`, and went red on the name. Every `/live` scenario matches on `err.message`, so none needed a change.
- `scope-isolation.test.ts`'s T-local-skip failed in the full `apps/nebula` run, and in 2 of 9 runs of its file alone, never when run by itself. The Star at each miss held no job and no alarm, so the alarm had run. The test schedules the self-ping for one second ahead and clears its captured lines after the scheduling call completes; under load the ping lands before the clear and is wiped, and the wait then runs out on a line that came and went. A flake in the test, outside this task: § *Close-out notes* names the fix.

**Close-out notes:**

- **T-local-skip's window opens after the alarm can already have fired.** Counting passage markers after the scheduling call's own, without clearing, would make it independent of timing. Done at the close-out.

**Mutations run:**

- Live, on `client-outcome`: a plain `Error` at `ensureNode`'s empty-label check → the empty-label limb alone; at the invite's node-named-twice check → the invite limb alone; at `#refusePlatformTypes` → the `_OrgNode` limb alone.
- Live, on `hosts-and-frames`: `uploadProfilePicture`'s old plain `Error` → limb 8's empty-picture check.
- In the upload lane: the old plain `Error` → every case; 429 out of the retryable condition → the 429 row; 5xx out → the 500 and 503 rows; `status` left off a retryable answer → those rows; every unmapped status retryable → the 404 case; 401 mapped as unmapped → the 401 case; 413 out of the named statuses → the 413 case; the server's `code` dropped → the 413 case.
- In baseline `org-tree.test.ts` and `node-invite.test.ts`: `org-tree.ts`'s `InvalidArgumentError` replaced by a plain `Error` → 11 cases; `org-ops.ts`'s → 4; `NodeNotFoundError`'s name dropped → 3; `resources.ts`'s `InvalidArgumentError` replaced → 9; the empty-label check plain → 1; the invite's node-named-twice check plain → 1.
- The host's live-query cap made retryable → the cap case in `query-subscriptions.test.ts`.
- A plain `new Error(` added in `org-tree.ts` → the criterion's grep count changes.

**Suites:** `packages/mesh` 85 files, 1133 passed. `packages/resources` 17 files, 374 tests: the two `String(err)` matches above, updated, then `org-tree.test.ts` 21 of 21. `apps/nebula` `npm test`: 145 files, 1459 passed, and T-local-skip failed once (the flake above); its file passed alone on rerun. The criterion's grep prints the phase's listed sites and the ones above, 20 lines.

**Sweep:** by name, `client-outcome` and `hosts-and-frames` with their new limbs, then the container-free scenarios that drive the host's refusals: `passage-not-dominion`, `galaxy-cap`, `upward-invite-refused`, `claim-lifecycle`, `scope-teardown`, `subscribe-refusal-arrives`, `invite-roundtrip`, `galaxy-builds-its-tree`, `query-holds-its-result`, `client-sender-passage` and `mesh-entry-reach`, 11 of 11 in 2.5 min. Each matches a refusal by its message, which the phase kept.

### Phase 6: the docs and the guidance teach one failure path, and the next task file is brought in step

**For Larry:**

- **ADR-026's note "Today's code differs" is removed,** for your hand review. It was the ADR's only mention of `createNode`.
- **The phase's bullets conflict on one line of `tasks/nebula-app-creates-its-nodes.md`.** D40's Alternatives column keeps its words, as the phase says, and those words name `createNode`, so the criterion's grep prints D40's row. The Alternatives columns of that file's D27 and D39 named `createNode` as the call they weighed; I renamed them to `ensureNode`, since the phase protects only D40's.
- **That file's D34 is reworded to the comparison the phase names,** with its date kept and "reworded 2026-12-01" beside it, and its Alternatives column now weighs dropping the comparison rather than dropping `'differs'`. Its revoked object's calls reject with `AbortError`, citing this file's D18 by file name.
- **The API reference's failure section names a transaction's timeout as 10 s while connected,** `DEFAULT_TIMEOUT_MS` in `debounce.ts`, and 30 s for any other call. The page said 5–10 s before; the one other line saying so, in § *ConflictResolverVerdict*, now says 10 s.
- **The platform `AGENTS.md` gains a bullet for each:** the failure rule with its `TimeoutError` line, and D27's no-delete line for a node the app's code names. Neither claims the install hook's `error` line, which `nebula-app-creates-its-nodes.md` builds.

**Retro notes:**

- Some doc blocks had failed the example checker since Phases 2 and 3 changed the types they mirror: `query`'s signature, `QueryReadResult`, and `TransactionResourceResolution`. The checker is not in CI, so nothing reported them until this phase ran it.
- Comments `conflict-outcome.ts` carried from an older task file, `B4`, sat on lines Phase 2 rewrote; they are prose now. The file's other `B4` lines are untouched.

**Close-out notes:** none.

**Mutations run:**

- `outcome.kind === 'rejected'` put back in `resources.md` → the criterion's first grep prints it.
- A doc edited without regenerating → `gen-platform.mjs --check` exits 1.
- The sibling file's fourth-phase criterion left resolving `'ontology-stale'` → its grep prints the line.
- `createNode` put back in the names file and in ADR-026 → each file's grep prints it.
- `#refusePlatformTypes` throwing a plain `Error` → the new § *How a call fails* block in `for-docs.test.ts`.

**Suites:** `for-docs.test.ts` 4 of 4; `platform-embed-drift.test.ts` 4 of 4; `gen-platform.mjs --check` in sync; the example checker 193 of 193; `npm run test:doc` passing. The criterion greps print nothing, but for D40's row as above. On the tree Phase 6 and Phase 7 share: `npm run type-check` passes; `packages/resources` 17 files, 374 passed; `apps/nebula` `npm test` 144 files passed and 1 skipped, 1460 tests passed; chromium 9 files, 23 passed. `packages/mesh` is unchanged since Phase 5's run of it.

### The verifier panel

One verifier read each of Phases 1 to 6 against the tree at `b4e3eef`. Phases 1 and 2 conformed; Phases 3 to 6 each had a major finding. Every major is fixed, with the minors that cost a line or two; the rest are listed under *For Larry* or *Close-out notes*.

**Fixed:**

- **A query no host could run threw at the call on a Client that has a version** (Phase 3). The every-method test runs on a Client with none, where the version refusal answers first. `subscribeQuery(null)` and a `Symbol` in a filter threw from `canonicalQueryHash`, and `subscribeQuerySubscribers` with a function in its filter threw from `lmz.call` after storing an entry no later subscribe could leave. `ClientResources.#hashOf` now refuses the first two with `QueryError` and `InvalidArgumentError`, and `#hostCall` takes an `onUnsendable` that drops the roster's entry and rejects its `ready`. A new test in `client-resources.test.ts` runs on a versioned Client. The Client's refusal of a non-object reuses the host's words, so `query-once.test.ts`'s case for it still matches, though that case no longer reaches the host's own check.
- **`shared-lists-turn` still looked for `createNode`** in a generated app's source (Phase 4), which the phase's `grep -w` could not see inside the regex literal `\bcreateNode`. It looks for `ensureNode`.
- **A `QuotaExceededError` from the host never decoded in Chromium** (Phase 5). The browser defines a `QuotaExceededError` class, a `DOMException` subclass whose `name` is a getter, so `@lumenize/structured-clone`'s decoder built it and then threw assigning `name` in a strict-mode module; the page's query would have timed out instead. `postprocess.ts` now writes `name` and `stack` as own properties where assignment does not take. A test with a getter-only class runs in all three of its projects, and one with the real class runs where the runtime defines it, Chromium.
- **The docs said a disconnect never rejects a transaction** (Phase 6). A write *made* offline waits, as ADR-026 says; one already sent is still bounded by `callAsync`'s 30 s, which runs offline. `api-reference.md`, `resources.md` and the engine's and queue's comments now say both.
- **`resources.md`'s review example ended with a comment naming the retired kinds** and no `catch`, though a re-conflict now rejects (Phase 6). It catches, and lets a `TransactionRefusedError` stand.
- **Smaller:** `HostDeletedError` joins both failure tables; the `sibling-refused` row covers a merge another op sank; `callAsync` never sends `onErrorOnly`, which options typed for `call` carried past the type, and an argument no message can carry rejects as `InvalidArgumentError` with its entry gone, a test each; the upload lane covers 400, 403, 413 and 415; `hosts-and-frames` asserts the empty picture after limb 8's other checks; stale JSDoc on `QueryReadResult`, `QueryError`, `PermissionDeniedError`, `NodeNotFoundError`, `NoOntologyInstalledError`, `onShouldRefreshUI`, `StaleAction` and `#orgTreeMutate`; the Galaxy's catch uses `isNodeNotFoundError`; `passage-not-dominion` types `ensureNode` with `EnsureNodeResult`.

**Mutations run on the fixes:** `#hashOf` dropped from `subscribeQuery`, and from `query` → the new versioned-Client test, each; the roster's `onUnsendable` dropped → the same test; `name` assigned plainly again in `newError` → the getter test in all three projects and the `QuotaExceededError` test in Chromium, with the production `TypeError`; 400, 403 and 415 each taken out of the named statuses → its own row; `callAsync` passing its options through as given → the `onErrorOnly` test; the try around `#sendCall` dropped → the `Symbol` test.

**For Larry:**

- **A write already sent when the socket drops rolls back after 30 s.** The docs now say so; whether it should is yours. The narrow fix is the engine sending with `timeoutMs: 0`, leaving the queue's own connection-gated 10 s as the bound. Decided as D30, which also sends the write again, since the narrow fix alone loses the answer past the grace period.
- **A merge another op's verdict sinks is `sibling-refused`, and its store takes the server's value** (`endMergeSunk`). The panel asked you to confirm the label; the docs now describe it as built. Kept as D31; the union member's JSDoc, which still said a `sibling-refused` op was sound and rolled back, now names the merge case.
- **A Client that needs a fresh login never stops,** so its waiting calls reject after 30 s with a `TimeoutError` marked `retryable`, which a page retrying on `retryable` would loop on. This predates the task; a 4400 or 4403 close and a failed refresh could stop the Client with `LoginRequiredError` instead. Decided as D32, and built.

**Close-out notes:** found by the panel and left as they were. § *Close-out* says what became of each.

- `impersonate` can still reject with a plain `Error` while the tab id is being read, in the first 50 ms of a connection.
- `patchMyProfile`'s refusal before the first token carries no `retryable`, though the same call succeeds moments later.
- A `use-this` resend made while offline arms no queue timeout on reconnect, as the old one-op resend did not.
- Older task-file handles, `B4` in `conflict-outcome.ts` and `debounce.ts` among them, sit on lines this task did not write; the criterion's grep finds none on a line it did. The criterion's own words claim more than that.
- `grep -rn "new Error(" packages/resources/src` prints the bug-class sites Phase 5's notes list beside the phase's own, as those notes say.
- A chain can only get and call, so of a node `ensureNode` returns only its arrays can be changed through one; `org-tree.test.ts`'s chain case covers those.
- The baseline harness keeps `callStarCreateNode` and `handleCreateNode` as names, and `tasks/nightly/backlog.md` row 20 points at a `dag-tree.ts` that does not exist.

**Suites after the fixes:** `packages/mesh` 85 files, 1135 passed; `packages/structured-clone` 61 files, 1459 passed; `packages/resources` 17 files, 375 tests, all passing once the non-object refusal reused the host's message; `apps/nebula` 144 files passed and 1 skipped, 1463 passed; chromium 9 files, 23 passed; the example checker 193 of 193.

### Phase 7: the sweep, and the deployed pass

**Suites:** on the tree at `b1fc658`, as § *The verifier panel* records. No package has fewer test files than before the task: `packages/mesh` 83, `packages/resources` 17, `apps/nebula` 151 then 154.

**Pre-deploy read:** the paths a local sweep never runs were read against the new shapes. The deployed-only transactions in `claim-lifecycle` and `scope-teardown` read `kind === 'committed'` on a resolve, which holds. `deploy-cuts-a-turn` reads `{ snapshots }` from a query and `postUserMessage`'s id, and `redeploy-strands-no-client` calls `patchMyProfile` and `subscribeProfile`, none of whose resolves changed. A deleted host still rejects pending calls with `HostDeletedError`, so the catches of `client.scopes.delete` in `drive.ts`'s account sweep, `shared-app.ts`, `superuser-accounts.ts` and `deleted-on-cloudflare.ts` hold.

**Local sweep:** `drive.ts all` at `b1fc658`, 83 of 83 in 58.3 min, with no flake. `deploy-cuts-a-turn` and `redeploy-strands-no-client` are parked locally, since each redeploys the test Worker.

**Deploy:** `deploy-test.sh` at `b1fc658` deployed `test-nebula` and then exited 1: its one self-check, sent the moment the deploy finished, read `{"match":false,"dirty":true}`. Asked again, the endpoint alternated between a match and a miss while the new version rolled out, then answered 25 checks in a row with a match, two seconds apart, before any scenario ran. `dirty` is the working tree's other files, `docs/vision/deck-workplan.md` and two untracked experiment `.d.ts` files, none of which the bundle carries.

**Deployed pass:** it began at 2026-12-02T01:43:31Z, against `test-nebula` at `b1fc658`, and the 19 scenarios this task wrote or edited ran until each had passed.

- **First run, two at a time: 18 of 19.** `resubscribe-when-lost` failed limbs 2 and 7. Limb 2 found none of the two re-subscribes it was owed among the host's markers in Workers Logs, and failed the same way deployed on 2026-11-30, before this task. Limb 7's tab kept its first name after a broader membership was accepted in another tab.
- **Second run, all 19 again, one at a time: 16 of 19.** `--rerun` kept no verdict, since `deploy-test.sh` records a dirty tree, so it ran every scenario it was named. `resubscribe-when-lost` passed. `scope-teardown`'s Workers Logs held the Star's deletion marker but not the Galaxy's. `passage-not-dominion`'s tenant host never answered while its certificate pack sat in `pending_validation`. `dev-star-follows-the-build` failed limb 7's second wipe and then timed out, across a 72 s sleep of the host.
- **Third run, those three: 3 of 3.**

**Flakes:** `resubscribe-when-lost` (limbs 2 and 7), `scope-teardown` and `passage-not-dominion` each failed and then passed with nothing changed. `resubscribe-when-lost`'s limb 2 and `scope-teardown` each missed a line in Workers Logs that was there the next time, limb 7's tab, once its token came due, did not move to its new `sub` within the limb's 20 s wait, which I did not trace further, and `passage-not-dominion` waited on Cloudflare issuing a certificate. `dev-star-follows-the-build`'s failure ran across the host's sleep, so it is neither a flake nor a pass.

**The redeploy pair:** `deploy-cuts-a-turn` passed in 220 s and `redeploy-strands-no-client` in 237 s, each with `HARNESS_REDEPLOY=1`, one after the other. The deploy each makes ended `Test worker live and matches HEAD` for `b1fc658` on its first self-check.

**Workers Issues since the pass began:** one is new, `Error executing alarm` at `#certificateState`, at 03:27:56. Its error is `Durable Object reset because its code was updated.`, marked `retryable` and `durableObjectReset`, though nothing of ours deployed between 01:44 and 04:52 (`wrangler deployments list`). It caught a Galaxy's certificate alarm reading its state. The Galaxy ordering then, `passage-not-dominion`'s, polled every 10 s before it and after it, with one 12 s gap at that moment, so the reset cost a poll two seconds. The same reset ended a teardown at 04:23:55, under the recurring `teardown failed`. The rest are standing:

- `scope-deleted`.
- `tree setup failed`, `the root could not be written` and both `no such column: typeName` issues, each naming an October host (`www.test-1009-…`, `a.app.test-1008-…`).
- `certificate pack delete failed`, recurring since 2026-10-13 from teardown, which this task did not touch.

**Retro and close-out notes:**

- `deploy-test.sh` checks the deploy once, the moment it finishes, and a rollout still under way answers a miss. A few retries two seconds apart would have saved checking by hand.
- `--rerun` keeps no verdict from a deploy whose tree is dirty, and a file the bundle never carries counts. `docs/vision/deck-workplan.md`, another session's edit, sent the second run through all 19 scenarios in 106 min, where only `resubscribe-when-lost` was owed one.

### After the hand-off: a write whose answer was lost is sent again (D30)

**Built:**

- **The queue sends again what a dropped connection may have lost.** A batch still waiting when the connection drops is marked `droppedBeforeAnswer`. `resendInFlight` sends each marked batch again as a new attempt with the same submissions and aborts the first send's wait, so an answer to the first that arrives anyway is stale. A send made offline waits in the Client and leaves on the next connection, so only a later drop marks it.
- **`ClientResources.onSubscriptionRequired` calls it.** The host reports `subscriptionRequired: true` on a reconnect when a delivery to the Client failed, which is when an answer was dropped with `ClientDisconnectedError` past the grace period.
- **`#meshSubmit` sends with `callAsync`'s timeout off and the queue's `AbortSignal`**, which aborts once the batch settles or is sent again. The queue's 10 s, which runs only while connected, is the bound, and now covers a send `dispose` makes too, which nothing else would.
- **`client-outcome` gains a limb.** A member's Client on a socket stand-in drops the socket in a microtask after the transaction frame leaves, and holds the reconnect 35 s. The stand-in moved from `resubscribe-when-lost` to `harness/lib/socket-stand-in.ts`, with a hook that hears each frame sent.
- **Docs:** ADR-026 § *A write waits while the Client is offline*, four places in `api-reference.md`, and `resources.md`. `mesh.md` and `lumenize-client.mdx` now say a `callAsync` survives a reconnect only through the grace period.

**Mutations run:** in `debounce.test.ts`, each reds only its own test or tests:

- the resend's `attempt++` dropped → the three resend tests that read the attempt or its answer;
- the abort in `resendInFlight` dropped → the resend test that reads the first signal;
- the abort at the settle dropped → the settle test and the timeout test, which now reads the signal;
- the old timer left armed at the resend → the resend-timeout test;
- the drop's mark dropped → the three resend tests;
- the mark's reset at the send dropped → the only-once test;
- the `droppedBeforeAnswer` operand dropped → the test that a reconnect's own flush is not sent again, and the only-once test;
- the `settled` operand dropped → the deciding-resolver test;
- a send `dispose` makes left unbounded, as before → the dispose test.

In `client-outcome`, each reds only the new limb: `resendInFlight` dropped from `onSubscriptionRequired` → a `TimeoutError` 10 s after the Client is back; the transaction sent with `callAsync`'s default timeout → its 30 s runs out while the Client is away. The limb passed on first write, 13 of 13 in 72 s.

**Suites:** `npm run type-check` clean; `packages/resources` 17 files, 375 passed; `apps/nebula` 144 files passed and 1 skipped, 1471 passed, which is eight more, the queue's new tests; chromium 9 files, 23 passed. No sweep yet: the closing local sweep and the deployed pass wait until the hand-off's decisions are in, and they cover `resubscribe-when-lost`, whose stand-in moved.

**For Larry:**

- **ADR-003 § *Decision* says delivery re-resolves to the socket the Client is on now, so the awaited Promise is not bound to the socket.** That holds only through the Gateway's grace period, 5 s in production; past it the answer is dropped. I left the accepted ADR as it is, and `mesh.md` and the client doc now say so.

**Retro notes:**

- **My first recommendation, to send with no time limit and wait, rested on a premise I had not checked:** that the answer to a send made before a drop arrives after the reconnect. `ClientGateway.#socketToSendOn` throws `ClientDisconnectedError` past the grace period, so the write would have rolled back 10 s after the Client came back. The queue tests that pin "nothing is sent again on a reconnect" stay, since that holds inside the grace period, and their comments no longer credit `callAsync`.
- **The `settled` check in `resendInFlight` was untested by the first draft of its test,** since a batch that commits leaves the open set at once. The case that reaches it is an answer inside the grace period whose resolver is still deciding when a second drop outlasts it.

### After the hand-off: a Client whose session has ended stops (D32)

**Built:**

- **Mesh's Client stops with the Error that ended it.** `#stopWith` keeps the Error, rejects every waiting `callAsync` and hands each queued call's handler the Error, then calls `onStopped(error)` and the config callback. It runs at a 4400 or 4403 close, at a 4410 close, and when a refresh is refused, whether a first connect, a reconnect or a 4401 close asked for it. `#sendOrQueue` refuses each later call with the same Error, on a later task, until `connect()` clears it.
- **`onStopped(error)` is a new overridable method on `MeshClient`**, with no config callback, and `disconnect()` does not call it. `NebulaClient` overrides it to tell `ClientResources`, which tells the engine. The engine's queue then sends each write it holds or has parked, the Client refuses them, and each transaction rejects with `LoginRequiredError` and rolls back. The queue's connection gate is now `connected || clientHasStopped`, and a reconnect clears the stop.
- **A refresh that fails with anything but `LoginRequiredError` after a 4401 close now reconnects**, where it used to fire `onLoginRequired`. The first connect's catch already treated such a failure as transient. A custom `refresh` has to throw `LoginRequiredError` to end the session, and `testing.mdx`'s example now does. So does Mesh's test login helper, `test/support/login.ts`: the security mini-app's 4401 test went red in the full suite while the helper threw a plain `Error` on the 401 after logout.
- **A batch parked behind a quiet-0 write, or made offline, now leaves as one.** This predates the task, and the stop's queue tests found it. `releaseKey` and the reconnect sent each dirty key on its own before waking the parked batch, so a batch's own op, a delete say, left alone, and the batch went out a third time without it. Waking the parked batches first fixes both, and the stop wakes them in the same order.
- **`client-outcome` gains a limb.** A member's Client on the socket stand-in drops its socket with `refuseNext` set, so its first reconnect fails and the next one refreshes. The harness's `session` driver holds no refresh cookie, so the platform host answers 401, as it does a page whose session ended. A read and a transaction waiting on the Client both reject with `LoginRequiredError`, carrying no `retryable`, about 2.1 s after the drop. A later read rejects within 1 s, and the transaction's resource is not in the list.
- **Docs:** ADR-026 § *A write waits while the Client is offline* gains a paragraph; `api-reference.md`'s failure bullet, its `LoginRequiredError` and `HostDeletedError` rows and its two paragraphs on a held write; `resources.md`; `lumenize-client.mdx`'s callbacks table, which gains an `onStopped` row, its `callAsync` error table, which gains a `LoginRequiredError` row, and *Handling Relogin*; `testing.mdx`'s *Testing `onLoginRequired`*; the harness's `session` JSDoc.

**Mutations run:**

In `mesh-client.test.ts`, each reds only the stop's tests named:

- the 4400/4403 branch only marks the Client disconnected → the 4403 test and the later-call test;
- the refusal at the top of `#sendOrQueue` dropped → the later-call test, both refresh-after-4401 tests and the 4410 test;
- `connect()` keeps the stop → the `connect()` test;
- the 4401 catch only marks the Client disconnected → both refresh-after-4401 tests;
- the 4401 catch treats every failure as the end of the session → the plain-Error reconnect test;
- the first connect's catch only marks the Client disconnected → the queued-before-first-connect test;
- the 4410 branch calls `#stop` as it did → the 4410 test;
- `onStopped` called before the waiting calls are rejected → the 4403 test;
- `onStopped` never called → the 4403, both refresh, the first-connect and the 4410 tests;
- `disconnect()` calls `#stopWith` → the `disconnect()` test;
- the queued calls handed nothing at the stop → the queued plain-call test.

In `debounce.test.ts`, each reds only its own test or tests:

- `clientStopped` returns after setting the flag → the held-write and parked-batch stop tests;
- `clientStopped` does not wake parked batches → the parked-batch stop test;
- the write gate reads `connected` alone → the later-writes stop test;
- a reconnect keeps the stop → the later-writes stop test;
- the batch gate reads `connected` alone → the batch-after-the-stop test;
- the reconnect wakes parked batches after the dirty keys → the offline-batch test;
- `releaseKey` wakes parked batches after sending the key → the quiet-0 parked-batch test.

In `client-outcome`, each reds only the new limb: the first connect's catch only marks the Client disconnected → the read still waiting; `NebulaClient.onStopped` does not tell `ClientResources` → the write still waiting. The limb passed on first write, 14 of 14 in 74 s.

**Suites:** `npm run type-check` clean; `packages/mesh` 85 files, 1144 passed and 4 skipped, once the login helper threw `LoginRequiredError`; `packages/resources` 17 files, 375 passed; `apps/nebula` 144 files passed and 1 skipped, 1477 passed and 2 skipped, six more than after D30, the queue's new tests; chromium 9 files passed and 1 skipped, 23 passed; the example checker 193 of 193; `/live` `client-outcome` 14 of 14 locally.

**Local sweep:** `drive.ts all` at `9970c8f`, 83 of 83 in 47.2 min, with no flake. `deploy-cuts-a-turn` and `redeploy-strands-no-client` are parked locally, since each redeploys the test Worker.

**Pre-deploy read:** a Client whose host was deleted now refuses each later call at once. Each deployed-only deletion catches `HostDeletedError` and disposes its driver, making no later call on it. They are `drive.ts`'s account sweep through `superuser-accounts.ts`, `shared-app.ts`'s cleanup, `deleted-on-cloudflare.ts` and `scope-teardown.ts`. A harness `session` driver ends where it did, once a reconnect forces a refresh its missing cookie fails; it now stops, where it sat `'disconnected'`.

**Deploy:** `deploy-test.sh` at `9970c8f` deployed `test-nebula` and then exited 1, as at Phase 7. Its one self-check read `{"match":false,"dirty":true}` while the new version rolled out, so the chain stopped before any scenario ran. Polled by hand, `/_version` then matched 15 times in a row. `dirty` is the same untracked and other-session files, with these notes; the bundle carries none of them.

**Deployed pass:** it began at 2026-12-02T16:02:28Z, against `test-nebula` at `9970c8f`, and the 19 scenarios this task wrote or edited ran until each had passed.

- **First run, two at a time: 17 of 19.** `node-invite-roundtrip`'s Client never connected. The app's certificate sat in `pending_validation` until 16:52:26, and the socket failed twice. The reconnect that forced a refresh got a 401, since a harness `session` driver holds no refresh cookie, and the Client stopped. Before D32 it sat `'disconnected'` and failed the same wait. `resubscribe-when-lost` failed limbs 2 and 4. Limb 2 is the miss in Workers Logs that Phase 7's pass recorded. Limb 4's row was never reaped, most likely because the gap's push landed after the 8 s hold.
- **Second run, those two, one at a time: 2 of 2 in 22.5 min.**

**Flakes:** `node-invite-roundtrip` and `resubscribe-when-lost` (limbs 2 and 4) each failed and then passed with nothing changed.

**A pack the second run called left behind was not leaked.** That run exited 1 on `app.test-1202-resubtjznpe.lumenize-test.dev`. In Workers Logs the Galaxy's teardown logged `pack deleted` for it at 17:18:16, and the zone no longer lists it under any status. The harness's last listing read the pack before Cloudflare marked it `pending_deletion`, or before the teardown reached it.

**The redeploy pair:** `deploy-cuts-a-turn` passed in 229 s and `redeploy-strands-no-client` in 242 s, each with `HARNESS_REDEPLOY=1`, one after the other. Each redeployed at `22fbb15`, the `HEAD` when it started. That is `9970c8f` with Larry's prose commit and another session's backlog commit on it, and neither changes anything the bundle carries. The deploy each makes ended `Test worker live and matches HEAD` on its first self-check.

**Workers Issues from the pass's start to the redeploy pair's end:** nothing new.

- `scope-deleted` is standing.
- `tree setup failed`, `the root could not be written` and both `no such column: typeName` issues are standing too. The latest of each came from a scanner probing an October or November host (`www.first.test-1004-…`, `a.app.test-1120-…`).
- `teardown failed`, with *Durable Object reset because its code was updated*, recurred at 16:42:05 on `star-serves-current-ontology`'s Galaxy. That was 41 minutes after the deploy, with no deploy between. It recurred again at 17:25:46 on `deploy-cuts-a-turn`'s Galaxy, deleted while `redeploy-strands-no-client` redeployed the Worker. `tasks/backlog.md` has held it since 2026-10-15.

**For Larry:**

- **`onStopped(error)` is a new name on `MeshClient`, a published MIT surface.** It is an overridable method with no config callback, since only a subclass holds what a later connection would need. The name says when it runs; `onLoginRequired` and `onHostDeleted` still say why.
- **A custom `refresh` that throws a plain Error after a 4401 close now reconnects instead of ending the session.** Only `LoginRequiredError` ends it, which the built-in refresh throws on a 401 or 403. Per `workflow.md` § *Releases*, no break is recorded for release notes.
- **`testing.mdx`'s example is a `@skip-check-approved('conceptual')` block, and I edited it**, so its approval covers text you have not read. Its refresh used to fail with `createTestRefreshFunction({ expired: true })`, which threw a plain Error, now a transient failure.

**Retro notes:**

- **The batch-splitting bug was found by the stop's queue tests, not by reading.** The first probe of a stop with a parked batch sent `[["t1"],["t2"],["t1","t2"]]`; the same order already ran on every reconnect and every quiet-0 release.
- **The old test `calls onLoginRequired when refresh fails` encoded a plain Error as the end of a session** (`calibration.md` §3(b)). It now asserts the reconnect.
- **A plain `lmz.call` queued before the stop was dropped by `#stop` without its handler hearing**, while one made after the stop heard the refusal. Reading `#stop` for these notes found it; `disconnect()` still drops them, since there the page chose to stop.
- **The first connect's catch called itself "the first-connect failure", but it runs at every socket open**, a reconnect that refreshed included, which is the path the `/live` limb takes. The comment now says so.
- **`deploy-test.sh`'s one self-check missed a rollout still under way a second time.** Phase 7's note asks for a few retries two seconds apart; this pass paid the same check by hand. Larry made it the norm: both deploy scripts now call `apps/nebula/scripts/await-version.mjs`, which waits for ten matches in a row.
- **`drive.ts`'s leak check can fire on a pack a teardown deleted seconds before.** It lists the zone's packs once, at the end of the run, and keeps any not marked `pending_deletion`. A second listing a few seconds later, before calling a pack left behind, would have told this one apart from a leak. Older than this task.

**Close-out notes:**

- The other session's backlog row for this item and its paragraph in `nebula-pre-alpha.md` § *A `computed()` misses its subscription*, both uncommitted, are removed, so both files are as they were at `HEAD`.
- `testing.mdx` teaches `createTestRefreshFunction` and `LumenizeClientGateway` throughout, and neither is in Mesh's source any more; only a stale `dist/` keeps the first. Older than this task.

### Close-out

**Larry's answers (2026-12-02):**

- **`onStopped` is approved as the name.** Larry then read ADR-026, and his notes on a subscription the caller cannot read became D33. The ADR stays Proposed.
- **The edited `testing.mdx` block is `@skip-check` again.** `documentation.md` § *Skip-Check Annotations* now says an edit to a `@skip-check-approved` block makes it `@skip-check` in the same edit, since the approval covers the text a human read.
- **The deploy self-check waits for ten matches in a row**, two seconds apart, for up to five minutes (`9be5eb8`). `apps/nebula/scripts/await-version.mjs` does it for both deploy scripts, a selftest in the package's `test` script holds it, and `live.md` requires it. Its mutations: a single match settling the wait, a 503 counting as a match, and no bound, each caught by the selftest. The redeploy pair ran again through it at `9be5eb8`. Each deploy settled on its first ten answers, and `deploy-cuts-a-turn` passed in 252.4 s and `redeploy-strands-no-client` in 264.7 s.

**Fixed here:**

- **`drive.ts`'s leak check lists the zone's packs again** every 10 s for up to a minute while a pack the run added, other than its shared app's, is still listed. Only a pack still listed after that is left behind.
- **The baseline harness's helpers are named for `ensureNode`:** `callStarEnsureNode`, `callStarEnsureNodeWithId` and `handleEnsureNode`, across 13 files of `apps/nebula/test/test-apps/baseline`.
- **No `B4` handle is left in `packages/resources/src`.** Each line that carried one now says what it meant: the merge base, taken at first divergence. They sit in `conflict-outcome.ts`, `debounce.ts`, `client-resources.ts`, `text-merge.ts` and `create-nebula-client.ts`.
- **T-local-skip no longer clears its window.** It counts the Star's passage markers from the scheduling call up to `selfPing` and expects one, the scheduling call's own. Its file passed 3 of 3 alone. The local executor emitting the passage marker → a count of 2, at that assertion.

**Suites:** `packages/resources` 17 files, 375 passed. `apps/nebula` `npm test`: 143 files passed, 1 failed and 1 skipped, and 1476 tests passed and 2 skipped. The failure was the browser smoke test's round trip, whose ontology install outran its wait under the full run's load. It passed 2 of 2 alone with nothing changed, so it is a flake.

**Deployed:** `client-outcome` and `scope-teardown` ran against `test-nebula` at `9be5eb8`. `client-outcome` passed. `scope-teardown` failed on a deletion marker missing from Workers Logs, as in Phase 7's pass, and passed alone on a rerun with nothing changed, in 330.8 s. It is a flake. The run added only its shared app's pack, so the leak check's re-list had nothing to wait on. It now logs each re-list, so the next deployed sweep shows whether it waited.

**To the backlog:** a call made before the Client's first token, which `patchMyProfile` and `impersonate` both refuse with nothing to say it will succeed moments later, is a new row. So is `testing.mdx`'s rewrite against today's Client, which teaches `createTestRefreshFunction` and `LumenizeClientGateway`. The `.retryable` row now says ADR-026 settled it for a Client, and the row on a Client whose session ended says the Client now stops.

**Left as they were:**

- A `use-this` resend made while offline arms no queue timeout on reconnect, and neither did the one-op resend before this task.
- `tasks/nightly/backlog.md` is retired since 2026-07-15, so its row 20 stays as it is.
- The `new Error(` sites and the chain that can change only a node's arrays are as the panel's notes describe them.

### Phase 8: a subscription the caller cannot read rejects, and one that loses `read` ends

**For Larry:**

- **One criterion moved lanes.** The frontend lane's mock Client writes no Error, so it cannot show a store entry holding `error`. `grant-needs-a-new-subscribe` asserts that entry on the running stack, naming the node with no `value`. The frontend lane keeps the rest: a refused first read logs at `error`, and the store's re-subscribe keeps an entry for a `PermissionDeniedError` and drops it for any other refusal.
- **The fast-follow item on opening the tree query at its first read lost its blocker.** It waited on a denied subscription learning of a grant from the tree, which D35 removed. The Client's one remaining reader of the tree ends a query the tree shuts out, which the host also tells it, and it does nothing while no tree is held. The item is reworded to say so. Whether to build it stays yours.
- **D36's ask stops at the app's edge.** The example climbs to the nearest node holding an `admin` grant and hands those people to an `askForAccess` the app writes. The platform has no request-access call, and `on-hold/nebula-request-access.md` still holds one. A skill procedure for the refusal, which `nebula-pre-alpha.md` § *Denied access in generated apps* names, is still open.

**Retro notes:**

- **A demotion kept pushing to a row the new verdict denied.** A demoted admin's re-subscribe was refused, but the row from its admin subscribe stayed, with its stored dominion, so writes still reached the tab. A denied subscribe now removes any row the Client already held, for a resource in `subscribeResource` and for a query in `doSubscribeQuery`.
- **A catch-up hid the query half of that fix.** The Client's own query is answered by its catch-up, which also removes a denied row, so `query-deny-keeps-old-row` survived the demotion test. A query sent by hand, which only the subscribe answers, now covers it.
- **Two subscribes in flight at once share one ending.** The first answer ends the subscription and rejects the second's pending attempt, and the first's own attempt rejects from its answer.
- **`resubscribe-when-lost`'s sixth limb needed a new shape.** A refused subscription is no longer held, so a promotion has nothing to reveal. The limb now checks that a changed `scopeAdmin` re-subscribes a live subscription, which updates its row's dominion, so a later revoke does not end the promoted admin's subscription.
- **A grep for the old behaviour's words found what the narrow runs had not.** `star-subscribe` and `child2-recheck` still asserted a denied subscriber's row, and would have failed only in the full suite. `REMAINS` and `registers` found them.
- **The full suite found a third test still asserting D9's row, one no word grep could find.** `resubscribe-on-signal`'s demotion limb expected the re-subscribe to leave a row with `dominion` 0. It read the row as a number and used none of the old behaviour's words. It now expects no row, and the handle ended with `PermissionDeniedError` naming the root node.
- **The `coding-your-ui` example only logged its refusal**, the shape D36 forbids. It now shows the Error in the list's place.
- **The harness's type check caught a leftover `applyDenied`** in `impersonation-lifecycle`, which no vitest project compiles.
- **`grant-reveals-denied` is now `grant-needs-a-new-subscribe`**, renamed with `git mv`. Archived files keep the old name.

**Close-out notes:** ADR-026's ⚠️ *Today's Client still resolves* paragraph is gone, left uncommitted with the ADR's pen round. DI7, D22, § *Current state* and § *Non-goals* point at D33 and D34. `nebula-pre-alpha.md` § *Denied access in generated apps* describes the refusal, the fast-follow item above is reworded, and `nebula-time-series-cube.md` D26 no longer cites `deniedNodes` as a subscription's state. `org-tree.ts`'s JSDoc says the caller removes a lost-read subscriber's row.

**Mutations:**

- `resource-deny-inserts`: caught by the demotion test, the new describe's first test and `star-subscribe`.
- `resource-deny-keeps-old-row`: caught by the demotion test.
- `query-deny-keeps-old-row`: survived, then caught by the demotion test's query sent by hand.
- `fanout-keeps-row`: caught by the new describe's first test and `child2-recheck`.
- `sendSubscribe-resolves-denied` and `endResource-resolves-pending`: caught by the two subscribes' rejection.
- `endResource-keeps-alive`: caught by three tests.
- `resource-dispose-no-identity` and `query-dispose-no-identity`: caught by the dispose test.
- `endQuery-resolves-first`: caught by the tree-change, deleted-listing and query-subscriptions tests.
- `applyStep-denial-keeps-alive`: caught by many.
- `store-drops-denied`, dropping the entry for every refusal: caught by `query-hold-reads`.
- In `resubscribe-on-signal`'s demotion limb, `scopeadmin-no-compare`, `resource-deny-keeps-old-row` and `endResource-keeps-alive`: each caught, with only that limb red.
- In `for-docs`, the example's `ready.catch`, its `onChange` and its climb: each caught. Dropping `isPersonSub` from the climb survives, since no agent principal holds a grant in that fixture. The filter follows `access-control.md`'s rule that a climb to ask for access skips a key `isPersonSub` rejects.

**Closing runs:**

- `packages/resources`: 17 files, 377 tests, all green.
- `apps/nebula` `npm test`: 143 files green and 1 skipped. `resubscribe-on-signal` was red, as the retro note above says. After its fix the file passes alone.
- `chromium`: 9 files green and 1 skipped.
- `npm run type-check`: clean, the harness included.
- The local sweep `drive.ts all` ran on the tree with that fix. It passed 83 of 83 with no flake, in 63.2 minutes. Two scenarios are parked, since each redeploys the test Worker.
- The deployed pass ran on `test-nebula` at 323ff53, after the deploy's self-check matched `HEAD`. Every scenario this phase touched passed, in 47.5 minutes:
  - `client-outcome` and `grant-needs-a-new-subscribe`
  - `tree-change-moves-lists` and `resubscribe-when-lost`
  - `cast-from-a-tab` and `impersonation-lifecycle`
  - `query-by-filter` and `query-holds-its-result`
- Workers Issues since the pass began hold no new issue. `scope-deleted`, `tree setup failed` and `the root could not be written` are standing, as the header of `scripts/issues.mjs` says. `teardown failed`, a reset because the code was updated, recurred once in a scope deletion. It is the row already in `tasks/backlog.md`.
