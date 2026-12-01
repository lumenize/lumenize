# Every Client method resolves only when it did what its name says, and rejects for anything else

**Status:** Pass 1, aligned with [ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) as Larry reviewed it. `/review-task` Stage 1 ran on 2026-12-01 and opened the questions in § *Open questions*. Phases are written once those are answered. It lands before `nebula-app-creates-its-nodes.md` and before the wipe, and nothing gates it.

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

A hand-off item of `tasks/nebula-org-tree-keeps-its-history.md` found that `client.resources.querySnapshots` throws at the call for a bad selector and returns a Promise for a good one. Reading the other methods showed each family of methods telling its caller that a call failed in its own way, and Larry asked for one rule and an ADR to hold it. [ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) § *Context* tells that history, and its § *The rule* is the rule.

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

- **`tasks/nebula-org-tree-keeps-its-history.md`** raised it, and its build note on `querySnapshots` is answered here.
- **`tasks/nebula-app-creates-its-nodes.md`** writes app code and platform guidance against `client.resources`. This lands first, so that file's work is written against these shapes once. That file specifies its install hook's `transaction` as resolving the kind `ontology-stale`, in its design intent and in a phase's test criterion. This task's phases change those lines to a rejection with `OntologyStaleError` (Q15). That file also calls `createNode` throughout, and its D34 keeps `'differs'` and lists the ids that answered it. This task's phases rename the call there and reword D34 to what DI15 gives: the hook's object compares what it asked for with the node it got back, and logs a mismatch.
- **`tasks/mesh-1-alpha.md` § *Item 12: What a call between nodes returns, and what it throws*** owns what a node returns, and waits on this. This task changes only what the Client makes of a node's answer.

## Current state

**Built already:**

- **`client.lmz.callAsync`** resolves with the node's value and rejects with its Error or a timeout. Adapted: its options lose `onErrorOnly` (B7), and it rejects where B12 says it throws or rejects untyped (D17).
- **`orgTree.*`, `resources.invite` and `resetDevData`** reject when the host refuses the call, and check nothing in the page. Carried over unchanged, but for B10's two values (Q13).
- **A subscription's handle carries a denial as live state:** `subscribeQuery`'s `ready` and `subscribe`'s `snapshot` resolve for a caller who cannot read the node, and `deniedNodes` names it. Carried over unchanged (D9).
- **`read` rejects for a caller who cannot read the resource,** and resolves `null` for an id nothing holds. Carried over unchanged (D9).
- **`createAndSubscribe`** returns a handle whose `snapshot` rejects with a plain `Error` when its create did not commit, which it learns by reading `outcome.kind`. Adapted: that check goes, and the transaction's own Error rejects `snapshot`.
- **The conflict-outcome engine** rolls a write back and reports per-op resolutions through `onTransactionResourceResolution`. Adapted: its roll-back and its handler calls stay, and what it reports at the top for anything but a commit becomes a rejection.
- **The typed Errors in `errors.ts`** and their `is…Error` guards, detected by name. Adapted: one a retry can help gains `retryable: true` (DI5).
- **A repeat of a write that landed is told it committed** (ADR-005), so its transaction resolves. Carried over unchanged: it is the rule's "a repeat never rejects for having been done before".

**Missing** is each `B` item of § *Context*.

## Design intent

- **DI1: `transaction` resolves only when it committed, and rejects otherwise** (D7). A timeout, a failure to reach the host, a stale version and an op the host refused each reject, once the engine has done to the store and the handlers what it does today (C2).
- **DI2: the Error for a refused transaction is `TransactionRefusedError`, and it carries each op's fate** (D11). An op that was sound, in a batch another op sank, has the fate `sibling-refused` (D14), where the Client reports `permission-denied` today. The engine rolls its optimistic value back as it does now. It holds the `resources` map today's `rejected` outcome holds, and `retryable: true` for a conflict past its retries. For a permission, a validation or a write to a deleted resource it carries none. The per-type handler still hears each op first, as it does today.
- **DI11: a conflict settled for the server's value rejects** (D12). The Error is `TransactionRefusedError`, that op's fate is `use-server` with the server's snapshot, and it carries no `retryable`, since a blind resubmit would overwrite the value the page chose to keep. It covers the default too: an op whose conflict no handler answers. The engine still writes the server's value into the store and tells the per-type handler first. A write from `v-model` has no Promise a page holds, so the engine settles it without an unhandled rejection.
- **DI9: a conflict a person is merging rejects, like every other end but a commit** (D15). The Error is `TransactionRefusedError`, that op's fate is `human-in-the-loop` with the server's snapshot, and it carries no `retryable`. The verdict is unchanged: a handler still returns it, the person's value stays painted, and the baseline advances to the server's snapshot. So `transaction` has one outcome, `{ kind: 'committed', resources }`.
- **DI3: no method throws at the call.** No public method of `ClientResources`, and no method of a handle it returns, has a path that throws before it returns. `query`, `querySnapshots` and `transaction` reject for what the page catches. A subscribe method returns a handle whose `ready` or `snapshot` has already rejected. That handle holds no entry and no hold on a resource, sends nothing to the host, never fires `onChange`, and disposes as a no-op.
- **DI4: every rejection is a typed Error with a name, made where the failure is born, and says so when a retry can help** (DI5). An Error from the node keeps its name. Mesh's Client makes its own for a timeout, an abort, a call cut off when the Client stops, and a full send queue, so they come out of `client.resources.query` and `client.patchMyProfile` alike, and the Resources client wraps none of them. A refusal the page itself makes is typed too.
- **DI14: the Client's own rejections use the web's names where one exists** (D18). No answer within the timeout is `TimeoutError`, with `retryable: true`. A full send queue while the socket is down is `QuotaExceededError`, also `retryable: true`. The rest carry none: `AbortError`, for the caller's `AbortSignal` firing or the Client being stopped while a call waited; `QueryError`, the Error the host throws for the same check, for a query or selector the page refuses; and `InvalidArgumentError` for any other argument or call the page refuses, such as a write to a resource it never subscribed to.
- **DI5: an Error carries `retryable: true` when the same call may succeed later with nothing changed by the caller, and carries nothing otherwise** (D19). It is Cloudflare's own convention for an Error from a Durable Object, so a page writes `if (err.retryable)`, and a transient failure the runtime marks, such as a reset for a code update, arrives through the mesh meaning the same thing. A timeout is `retryable: true`, and safe to repeat even when the host did commit, since a repeat is told so (ADR-005). A bad argument, a missing permission, a stale version and an op with no local baseline carry none: nobody would retry them unchanged. The Client stamps nothing on an Error that arrives without it.
- **DI7: a one-time read rejects for a caller who cannot read the node, and a subscription resolves** (D9). `query` and `querySnapshots` reject with `PermissionDeniedError` carrying the node's id, as `read` does today, and `QueryReadResult` loses `deniedNodes`. `subscribeQuery`, `subscribeSnapshots` and `subscribe` are unchanged: the handle holds the denial, and fills when a grant arrives. The host's one-time query keeps answering the denial as a value, and `#queryOnce` turns it into the Error: Galaxy and the plane's own paged reads call `doQuery` in-process, and `mesh-1-alpha.md` Item 12 owns what a node returns.
- **DI8: the kind `rejected` is gone** (D7), from the type, the engine, the docs, the platform guidance and the tests. What it held splits between DI2's Error and DI9's kind. The per-op resolutions keep their names.
- **DI13: every Client method follows the rule, Mesh's own included** (D17). `callAsync` rejects for a continuation it cannot send, where it throws today. `MeshClient`'s and `NebulaClient`'s own awaitables, `patchMyProfile` among them, reject with typed Errors. `StudioClient.postUserMessage` rejects with the `TransactionRefusedError` its write earned, in place of a plain `Error` holding it.
- **DI10: `callAsync`'s type leaves `onErrorOnly` out,** so the call that could never resolve does not compile. It belongs here because it is the same promise: an awaited call resolves when it worked. A line with `@ts-expect-error` in Mesh's tests holds it.
- **DI12: a write keeps waiting while the Client is offline, and the code says so where someone would change it** (D16). Nothing in the queue changes. `transaction`'s JSDoc and the queue's connection gate in `frontend/debounce.ts` each say that a write made offline stays pending by design, with no timeout running, and point at ADR-026 § *A write waits while the Client is offline*. The API reference says it beside `transaction`.
- **DI15: `createNode` becomes `ensureNode`, and resolves with the node** (D21). `ensureNode(id, parent, slug, label, grants?)` makes sure a node exists under that id, using the slug, label, parent and grants only when it creates one, and resolves `{ created, node }`, where `node` is the entry `getState()` answers, value and meta. It rejects when no node can be there: `NodeNotFoundError` for an id a deleted node holds, as every other tree call answers, and `InvalidArgumentError` for an id another type's resource holds. `'existing'` and `'differs'` are gone, and so is `CreateNodeResult`. The host's method is renamed with the Client's, since our own code reaches the tree by the names an app uses (`mesh.md` § *Nebula reaches its resources the way an app does*). The Galaxy's start-up, which undeletes its own node on `'differs'` today, handles the rejection.
- **DI6: one section of the API reference says how a method fails**, and each method's own section lists only its outcomes and the Errors particular to it. The platform guidance the model reads gets the same section. The old shapes are taught in `api-reference.md`, `resources.md`, `coding-your-ui.md` and `access-control.md` under `website/docs/nebula/`, and in `apps/nebula/platform/skills/define-the-cast/SKILL.md`. `apps/nebula/src/platform-embed.ts` is generated from those by `scripts/gen-platform.mjs`, whose `--check` runs in `apps/nebula`'s `npm test`.

**Checkable claims:**

- **C1: every Promise a Client method returns or puts on a handle either settles from the host's answer or is made by the Client itself.** The host's answer arrives through `#hostCallAsync`, the engine, a subscription's first read, or the result handler of a plain `lmz.call`. The Client makes the empty transaction's `Promise.resolve`, `createAndSubscribe`'s `snapshot`, and the rejection of an `async` method whose own `requireOntologyVersion` throws. DI4 owes each of those an Error with a name.
- **C2: the engine finishes its store changes and its handler calls before it settles the top-level Promise**, so rejecting in place of resolving changes neither. What it does differs by kind. A refused validation, a refused permission and a conflict past its retries roll back and call the handler. A write to a deleted resource puts the tombstone in the store and calls the handler. A timeout and a failure to reach the host roll back and call no handler. A stale version rolls nothing back and calls no handler, since a reload follows.
- **C3: no hand-written code in `apps/nebula/src` or Studio's UI reads a transaction's `outcome.kind`.** A grep finds it in the engine, the Client, tests, docs, the generated `platform-embed.ts`, the harness scenarios that write a resource, and the apps the model wrote in `shared-lists-turn`'s kept artifacts, each of which checks it. `StudioClient.postUserMessage` reads the host's answer itself (B12).
- **C4: a rejected `ready` on a handle a page holds and nobody awaits surfaces as an unhandled rejection in a browser**, as a host refusal's does today. A handle the store holds does not (B11).

## Constraints

- **[ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)** is the rule this builds.
- **[ADR-003](../docs/adr/003-continuation-messaging.md)** keeps `callAsync` the Client's one awaitable. Nothing here adds another.
- **[ADR-008](../docs/adr/008-full-org-tree-visibility.md)** asks that a caller is always told which node they cannot read. The Error a one-time read rejects with names it, and a subscription's handle holds it.
- **[ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)** decides a stale answer in one place, `#handleStale`. A stale version rejects only after that has run.
- **`mesh.md` § *Errors across mesh calls*:** a typed Error is detected by `err.name`, never `instanceof`.
- **No break is recorded for release notes** (`workflow.md` § *Releases*), and tests are rewritten with the change.

## Beyond this task

- ⚠️ Design consideration: the revert flash is not built. The engine calls `flash(rt, rid, 'lumenize-conflict-revert')` and the Vue adapter's `flash()` is empty, so a `v-model` write that loses a conflict in an app with no handler is replaced with no sign at all. D12 makes an awaited transaction say so; nothing here helps a write nobody awaits. `backlog.md` holds it.

- ⚠️ Design consideration: `tasks/backlog.md` § *Lumenize Mesh* has a row on `.retryable` for an `lmz.call()` Error on a node. D17 gives a Client's rejections `retryable`; a node's result handler is `mesh-1-alpha.md` Item 12's.
- ⚠️ Design consideration: `doRead` logs a permission refusal at `error`, so each one becomes a Workers Issue. D9 keeps that throw, and makes a denied query throw or answer the same way, so the line wants `warn`: a refusal is expected (`coding-style.md` § *Logging*).
- ⚠️ Design consideration: a throw in a commit's fan-out fails the writer's call although the write is stored (`tasks/backlog.md` § *Other Nebula backlog*). After DI1 that call rejects and the engine rolls the paint back. The rejection must be `retryable: true`, so the repeat is told it committed.

## Open questions

`/review-task` Stage 1 raised these on 2026-12-01, and each is Larry's to answer. They are listed in the order they depend on each other.

- **Q14: where does a refusal of a store read's subscribe show?** (B11)
- **Q15: does the install hook's object in `nebula-app-creates-its-nodes.md` follow ADR-026?** It is typed from `client.resources` and runs in a facet, so it is neither a Client nor a `@mesh()`-decorated method.

## Decisions

Each row is Larry's, settled on 2026-11-30 or 2026-12-01.

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A Client method resolves with its outcome and rejects with an Error for anything else. D7 and D9 say what counts as an outcome. | Never reject, and resolve with a value that says what failed, as `transaction` does: the larger change, and a page that forgets `outcome.kind` fails silently. |
| D2 | A subscribe method refuses a bad argument through its handle's `ready` or `snapshot`. | Keep throwing at the call: the rule then needs an exception, and a caller cannot know which checks run in the page. |
| D4 | A single write the caller may not make on the tree rejects, with `PermissionDeniedError` (was Q2). A transaction does the same (D7). | Resolve with a value that says it was refused: that is D1's rejected alternative for one family. |
| D5 | The word is "outcome": what a method resolves with (was Q3). ADR-026 defines it, and `TransactionOutcome` keeps its name. | "Answer" in the ADR with the type unchanged: two words for one thing. "Answer" throughout with the type renamed: reads oddly for a write, and `outcome.kind` is already what the docs teach. |
| D7 | Resolving means it committed (Larry, 2026-12-01; was Q4): a write resolves only when it committed, and everything else rejects. For a read, D9 draws the line. A transaction the host refused rejects, with an Error carrying each op's fate. | A transaction resolves `committed` or `refused` with each op's fate: `await transaction(ops)` then runs its next line after a refused write, and the line between resolve and reject was drawn by whether a return type had room to say no. |
| D8 | A Client's methods may be built on `callAsync` or on a plain `lmz.call` with a result handler, and no rule picks one (Larry, 2026-12-01; was Q7). ADR-026 is about what a page's code sees. | Only `callAsync` on a Client: a clean rule, but a send whose answer nobody awaits, such as an unsubscribe, would hold a Promise and a timer for nothing, and `onErrorOnly` is the form made for it. |
| D9 | A one-time read rejects for a caller who cannot read the node, and a subscription resolves with the denial as its handle's state (Larry, 2026-12-01; was Q1). `query` asked for a list and has none to give; `subscribeQuery` asked to be kept informed and is. | Every read resolves with `deniedNodes`, "told, not refused", as `nebula-query-upgrade`'s design had it: a page that does not check renders "no Deals" for someone with no access, and ADR-008 asks only that the node be disclosed, which the Error does. Reject on a subscription's Promise too: one rule, but a rejected Promise on a handle that is still working. `read` resolves `null` for a caller who cannot read: "not there" and "not yours" then read the same. |
| D11 | The Error for a transaction the host refused is `TransactionRefusedError` (Larry, 2026-12-01; was Q6). | `TransactionNotCommittedError`: a timeout is also not committed, and is a different Error. |
| D12 | A transaction rejects when a conflict was settled for the server's value (Larry, 2026-12-01; was Q8), by a handler or by default. He first had the Vue store traced: the engine overwrites the store's entry with the server's snapshot and tells the per-type handler before the Promise settles, so the page shows the right value whatever the Promise does, and the Promise is for the code after the `await`. | Stay `committed`, as the docs had it ("the data is consistent and the op committed"): the next step then runs after a lost write, in any app with no conflict handler. A resolved kind of its own: a value the caller must check. |
| D14 | A sound op whose sibling op was refused has the fate `sibling-refused` (Larry, 2026-12-01; was part of Q9). | `permission-denied`, today's placeholder: false, and the docs tell a page to answer it by asking an admin for access. `not-committed` and `rolled-back`: each is true of other fates too. |
| D15 | A transaction never resolves `human-in-the-loop`: it resolves only `committed` and rejects for every other end, a single op included (Larry, 2026-12-01; was Q9). `human-in-the-loop` stays a verdict a handler returns and an op's fate on the Error. It withdraws D10, which named a top-level kind, and D13, which ranked a refusal over it. | Resolve it when no op was refused, D13's form: the one resolved value a caller had to check, and the next line ran with nothing written. Reject only in a batch: the caller's code would have to know how many ops it sent. |
| D16 | A write's Promise keeps waiting while the Client is offline, as it does today, and a one-time read rejects when its timeout runs out (Larry, 2026-12-01; was Q12). ADR-026 records it, with the alternative, and JSDoc at the two sites points there. | Reject a write after some time offline, so every method settles in bounded time: it rolls back a person's edit for a dropped connection and makes the "your changes are queued" notice false. |
| D17 | This task brings every Client method under the rule, Mesh's own included (Larry, 2026-12-01; was Q10): typed Errors are made in Mesh's Client where a disconnect, a full queue or a timeout is born, and `patchMyProfile`, `callAsync`'s own throw and `StudioClient.postUserMessage` follow. | Resources only, wrapping what Mesh rejects with and leaving Mesh's methods to `mesh-1-alpha.md`: two regimes documented side by side, and a wrapping layer written to be deleted. |
| D18 | The Client's own Errors are `TimeoutError`, `AbortError`, `QuotaExceededError`, `QueryError` and one new name, `InvalidArgumentError` (Larry, 2026-12-01; was Q11). | Names of our own for all of them, such as `CallTimeoutError` and `ClientStoppedError`: more to learn, and a page author who knows `fetch` already knows the web's. |
| D19 | `retryable` is present and `true` when a retry can help, and absent otherwise (Larry, 2026-12-01, softening ADR-026's "each carries `retryable`"). It matches Cloudflare, whose runtime sets `.retryable: true` on a transient failure and nothing on an Error thrown by a Durable Object's own code. | Every Error carries `retryable`, true or false, with the Client stamping `false` on one that arrives without it: a field to maintain on Errors where nobody would ask, such as a bad argument, and a second meaning beside Cloudflare's for the same name. |
| D20 | `resources.invite` keeps resolving with its ack, `{ accepted, errors }` (Larry, 2026-12-01; was part of Q13). An invite is a try: it resolves once it has tried each invitee, and says how each try began. It rejects only when it could not get as far as trying, as for a caller with no `admin` at a node. Nothing knows whether an email arrived, so the ack was never a promise that anyone was invited. | Reject when any invitee failed, with the ack on the Error: it treats a receipt for a try as a claim of success. Rename it `tryToInvite`: Larry leaned against. |
| D21 | `createNode` is renamed `ensureNode` and resolves with the node as it stands, `{ created, node }`; it rejects when no node can be there (Larry, 2026-12-01; was part of Q13). He asked for a way to drop `'differs'` in place of a rule for it. | A blanket rule that `'differs'` always resolves and only means "there, but changed": a verdict word another method could one day use differently. `'differs'` always rejects: an admin's rename becomes an Error in every app's start-up. Keep the name `createNode`: it has needed explaining as "creates only where the id is unused" each time it came up. |
