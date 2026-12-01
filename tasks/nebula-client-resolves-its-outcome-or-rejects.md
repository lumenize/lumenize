# Every Client method resolves only when it did what its name says, and rejects for anything else

**Status:** Pass 1, 2026-12-01, aligned with [ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) as Larry reviewed it over two pen rounds. Phases are not written, and `/review-task` Stage 1 is next. It lands before `nebula-app-creates-its-nodes.md` and before the wipe, and nothing gates it.

## Conventions

`B` is a blocker in today's code, `DI` an item of design intent, `C` a checkable claim, `Q` an open question and `D` a decision. Each is numbered in the order it was raised and never reused, so D3 is the third decision made, wherever its row sits.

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

A hand-off item of `tasks/nebula-org-tree-keeps-its-history.md` found that `client.resources.querySnapshots` throws at the call for a bad selector and returns a Promise for a good one. Reading the other methods showed each family of methods answering the same question its own way, and Larry asked for one rule and an ADR to hold it. [ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) § *Context* tells that history, and its § *The rule* is the rule.

These stand in the way, all in `packages/resources/src` but the last:

- **B1: `transaction` never rejects.** `TransactionOutcome` (`frontend/conflict-outcome.ts`) has the kinds `rejected`, `timeout`, `infrastructure-error` and `ontology-stale` beside `committed`, so the line after `await transaction(ops)` runs whether or not the write landed. The engine also resolves `infrastructure-error` for an op with no local baseline to name, which is a bad argument.
- **B2: `query` and `querySnapshots` throw at the call.** `refuseListing` and `listingOf` (`query-hash.ts`) throw before `#queryOnce` builds its Promise.
- **B3: the subscribe methods throw at the call.** `subscribeQuery` and `subscribeSnapshots` run the same two checks, and `#subscribeQuery` throws from `requireOntologyVersion` for a Client built with no ontology version.
- **B4: `query` and `querySnapshots` resolve for a caller who cannot read the node,** with no results and the node in `deniedNodes` (`QueryReadResult`), where `read` rejects for the same caller. A page that does not check `deniedNodes` renders an empty list.
- **B6: the kind `rejected` holds two different things.** Most of what it covers is a refusal: a permission the writer lacks, a failed validation, a conflict past its retries. It also covers `human-in-the-loop`, where nothing failed and a person is merging.
- **B5: an Error says nothing about trying again.** `OntologyStaleError`, `PermissionDeniedError`, `NodeNotFoundError` and `SlugTakenError` (`errors.ts`) carry a name, and `callAsync`'s timeout rejects with a `DOMException` named `TimeoutError`. None carries `retryable`, which a `TransactionOutcome` does.
- **B7: `callAsync` accepts `onErrorOnly`.** Its options are `call`'s (`ClientCallOptions`, `packages/mesh/src/mesh-client.ts`), so `callAsync(…, { onErrorOnly: true })` compiles and the send forwards the flag. The host then sends no answer on success, and the Promise settles only when its 30 s timeout rejects it: a call that worked, reported as a failure. Nothing in the repo calls it that way.

The sections below say what each method resolves with once the rule holds, what is already right, and what is still to decide.

## Goals

- **One failure path.** `await` in a `try`, or `.catch`, sees every failure of every Client method. Today B2 and B3 escape a `.catch`, and B1 never reaches one.
- **A forgotten check is loud.** A failure nobody handles is an unhandled rejection. Today a page that does not read `outcome.kind` treats a timeout, or a write the host refused, as a commit.
- **A page can decide to retry without a list of names.** Every rejection carries `retryable`. Today only a `TransactionOutcome` does.
- **The docs teach it once.** `website/docs/nebula/api-reference.md` says of the tree's methods that, unlike `transaction()`, they reject. That sentence goes, and one section says how every method fails.

## Relationships

- **`tasks/nebula-org-tree-keeps-its-history.md`** raised it, and its build note on `querySnapshots` is answered here.
- **`tasks/nebula-app-creates-its-nodes.md`** writes app code and platform guidance against `client.resources`. This lands first, so that file's work is written against these shapes once.

## Current state

**Built already:**

- **`client.lmz.callAsync`** resolves with the node's value and rejects with its Error or a timeout. Adapted: it is the rule already, and its options lose `onErrorOnly` (B7).
- **`orgTree.*`, `resources.invite` and `resetDevData`** reject for every refusal and check nothing in the page. Carried over unchanged.
- **A subscription's handle carries a denial as live state:** `subscribeQuery`'s `ready` and `subscribe`'s `snapshot` resolve for a caller who cannot read the node, and `deniedNodes` names it. Carried over unchanged (D9).
- **`read` rejects for a caller who cannot read the resource,** and resolves `null` for an id nothing holds. Carried over unchanged (D9).
- **The conflict-outcome engine** rolls a write back and reports per-op resolutions through `onTransactionResourceResolution`. Adapted: its roll-back and its handler calls stay, and what it reports at the top for anything but a commit becomes a rejection.
- **The typed Errors in `errors.ts`** and their `is…Error` guards, detected by name. Adapted: each gains `retryable`.
- **A repeat of a write that landed is told it committed** (ADR-005), so its transaction resolves. Carried over unchanged: it is the rule's "a repeat never rejects for having been done before".

**Missing** is each `B` item of § *Context*.

## Design intent

- **DI1: `transaction` resolves only when it committed, and rejects otherwise** (D7). A timeout, a failure to reach the host, a stale version and an op the host refused each reject, after the engine has rolled the optimistic write back as it does today.
- **DI2: the Error for a refused transaction carries each op's fate.** It holds the `resources` map today's `rejected` outcome holds, and `retryable`: true for a conflict past its retries, false for a permission or a validation. The per-type handler still hears each op first, as it does today.
- **DI9: a conflict a person is merging resolves, under a kind of its own.** Nothing failed and nothing committed, and the optimistic value stays painted. It is the one outcome of a transaction that is no commit.
- **DI3: no method throws at the call.** `query` and `querySnapshots` reject for what the page catches. A subscribe method returns a handle whose `ready` or `snapshot` has already rejected. That handle holds no entry, sends nothing to the host, never fires `onChange`, and disposes as a no-op.
- **DI4: every rejection is a typed Error with a name and `retryable`.** An Error from the node keeps its name. The Client wraps what has none of ours: `callAsync`'s timeout and abort, and a refusal the page itself makes.
- **DI5: `retryable` means the same call may succeed later with nothing changed by the caller.** A timeout is `true`. A bad argument, a missing permission and a stale version are `false`. An op with no local baseline to name is a bad argument, so `false`, where the engine reports it `retryable: true` today.
- **DI7: a one-time read rejects for a caller who cannot read the node, and a subscription resolves** (D9). `query` and `querySnapshots` reject with `PermissionDeniedError` carrying the node's id, as `read` does today, and `QueryReadResult` loses `deniedNodes`. `subscribeQuery`, `subscribeSnapshots` and `subscribe` are unchanged: the handle holds the denial, and fills when a grant arrives. The host's one-time query answers the denial as a value today, and whether it throws instead or the Client turns it into the Error is a phase's choice, since `mesh-1-alpha.md` Item 12 owns what a node returns.
- **DI8: the kind `rejected` is gone** (D7), from the type, the engine, the docs, the platform guidance and the tests. What it held splits between DI2's Error and DI9's kind. The per-op resolutions keep their names.
- **DI10: `callAsync`'s type leaves `onErrorOnly` out,** so the call that could never resolve does not compile. It is the one change here outside `packages/resources`, and it belongs here because it is the same promise: an awaited call resolves when it worked. A line with `@ts-expect-error` in Mesh's tests holds it.
- **DI6: one section of the API reference says how a method fails**, and each method's own section lists only its outcomes and the Errors particular to it. The platform guidance the model reads gets the same section.

**Checkable claims:**

- **C1: every Promise a Client method returns or puts on a handle is settled from `#hostCallAsync`, the engine's `submitBatch`, a subscription's first read, or the result handler of a plain `lmz.call`,** as the subscription to a query's subscribers is. If a fifth source exists, DI4 misses it.
- **C2: the engine rolls a write back, and calls each op's handler, before it reports anything but a commit at the top**, so rejecting in place of resolving changes no store state and no handler call.
- **C3: no code in `apps/nebula/src` or Studio's UI reads a transaction's `outcome.kind`.** A grep found it read only in the engine, the Client, tests, docs, a few harness scenarios, and the apps the model wrote in `shared-lists-turn`'s kept artifacts, each of which checks it. If Studio reads one, it moves to a `catch`.
- **C4: a rejected `ready` on a handle nobody awaits surfaces as an unhandled rejection in a browser**, as a host refusal's does today.

## Constraints

- **[ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)** is the rule this builds.
- **[ADR-003](../docs/adr/003-continuation-messaging.md)** keeps `callAsync` the Client's one awaitable. Nothing here adds another.
- **[ADR-008](../docs/adr/008-full-org-tree-visibility.md)** asks that a caller is always told which node they cannot read. The Error a one-time read rejects with names it, and a subscription's handle holds it.
- **[ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)** decides a stale answer in one place, `#handleStale`. A stale version rejects only after that has run.
- **`mesh.md` § *Errors across mesh calls*:** a typed Error is detected by `err.name`, never `instanceof`.
- **No break is recorded for release notes** (`workflow.md` § *Releases*), and tests are rewritten with the change.

## Beyond this task

- ⚠️ Design consideration: `@lumenize/mesh`'s own docs teach `callAsync` to people building without Nebula. Whether its timeout should reject with a typed Error of Mesh's own, carrying `retryable`, is theirs to gain later, and DI4's wrapper must not make that harder.
- ⚠️ Design consideration: `doRead` logs a permission refusal at `error`, so each one becomes a Workers Issue. D9 keeps that throw, and makes a denied query throw or answer the same way, so the line wants `warn`: a refusal is expected (`coding-style.md` § *Logging*).

## Open questions

- **Q5: what is the kind for a conflict a person is merging?** Today it is the per-op resolution `human-in-the-loop` inside a `rejected` outcome. The transaction's own kind needs a name, and a new name is Larry's to choose. Candidates: `held`, or `human-in-the-loop` again at the top. **Recommendation:** `human-in-the-loop`, the name the docs and the handler already use, so nothing new is coined.
- **Q6: what is the Error for a transaction the host refused called?** It carries `resources` and `retryable`. Candidates: `TransactionRefusedError`, `TransactionNotCommittedError`. **Recommendation:** `TransactionRefusedError`: "refused" is the repo's word for a host saying no, and a timeout is also "not committed" but is a different Error.

## Decisions

Started during the Pass 1 gate, with only what Larry has settled: D1 to D6 on 2026-11-30, and the rest the next day.

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A Client method resolves with its outcome and rejects with an Error for anything else. D7 and D9 then said what counts as an outcome. | Never reject, and resolve with a value that says what failed, as `transaction` does: the larger change, and a page that forgets `outcome.kind` fails silently. |
| D2 | A subscribe method refuses a bad argument through its handle's `ready` or `snapshot`. | Keep throwing at the call: the rule then needs an exception, and a caller cannot know which checks run in the page. |
| D3 | Superseded by D9 the next day, which leaves `read` as it is. It read: `read` resolves `{ snapshot, deniedNodes }` (was Q1). | Resolve `null` for a caller who cannot read: no type changes, but "not there" and "not yours" read the same, which ADR-008 says a caller may tell apart. |
| D4 | A single write the caller may not make on the tree rejects, with `PermissionDeniedError` (was Q2). Since D7 a transaction does the same, so this is no longer a special case. | Resolve with a value that says it was refused: that is D1's rejected alternative for one family. |
| D5 | The word is "outcome": what a method resolves with (was Q3). ADR-026 defines it, and `TransactionOutcome` keeps its name. | "Answer" in the ADR with the type unchanged: two words for one thing. "Answer" throughout with the type renamed: reads oddly for a write, and `outcome.kind` is already what the docs teach. |
| D6 | Superseded by D7 the next day, which removes the kind. It read: the kind `rejected` becomes `refused` (was Q4). | Keep `rejected`: the docs would need the sentence "a `rejected` transaction does not reject", and explaining a name once is the signal to change it (`calibration.md` §5). |
| D7 | Resolving means it committed (Larry, 2026-12-01): a write resolves only when it committed, and everything else rejects. For a read, D9 draws the line. A transaction the host refused rejects, with an Error carrying each op's fate. | A transaction resolves `committed` or `refused` with each op's fate, this file's first DI1: `await transaction(ops)` then runs its next line after a refused write, and the line between resolve and reject was drawn by whether a return type had room to say no. Larry's pen round asked which it was. |
| D8 | A Client's methods may be built on `callAsync` or on a plain `lmz.call` with a result handler, and no rule picks one (Larry, 2026-12-01; was Q7). ADR-026 is about what a page's code sees. | Only `callAsync` on a Client: a clean rule, but a send whose answer nobody awaits, such as an unsubscribe, would hold a Promise and a timer for nothing, and `onErrorOnly` is the form made for it. |
| D9 | A one-time read rejects for a caller who cannot read the node, and a subscription resolves with the denial as its handle's state (Larry, 2026-12-01). `query` asked for a list and has none to give; `subscribeQuery` asked to be kept informed and is. | Every read resolves with `deniedNodes`, "told, not refused", as `nebula-query-upgrade`'s design had it: a page that does not check renders "no Deals" for someone with no access, and ADR-008 asks only that the node be disclosed, which the Error does. Reject on a subscription's Promise too: one rule, but a rejected Promise on a handle that is still working. |
