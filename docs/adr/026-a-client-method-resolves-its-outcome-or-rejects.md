# ADR-026: A Client's Method Resolves with Its Outcome and Rejects for Anything Else

**Date**: 2026-11-30
**Status**: Proposed
**Deciders**: Larry
**Evidence**: `client.lmz.callAsync` (`packages/mesh/src/mesh-client.ts`), the one awaitable a Client has; the methods built on it in `packages/resources/src/client-resources.ts`, each of which reported a failure its own way; `TransactionOutcome` (`packages/resources/src/frontend/conflict-outcome.ts`), whose kinds held a timeout beside a commit. Decided 2026-11-30 from a hand-off item of `tasks/archive/nebula-org-tree-keeps-its-history.md`: `querySnapshots` threw at the call for a bad selector and returned a Promise for a good one.

## Context

**A page reaches its node through the methods of its Client, a `NebulaClient`, and each returns a Promise, or a handle that carries a Promise.** `client.resources.read('Deal', id)` returns a Promise. `client.resources.subscribeQuery(query)` returns a handle whose `ready` is also a Promise.

**This ADR is about what a page's code sees: that Promise, and nothing beneath it.** How a Client's call travels and how its answer comes back is [ADR-003](003-continuation-messaging.md)'s, and the rule here holds whichever way a method is built. It also holds for the object an app's install hook is handed, which is typed from the Client.

**A method that sometimes throws and sometimes returns a rejected Promise has two error channels.** A caller needs both a `try` around the call and a `.catch()` on what it returns, and most write only one. A method that can also resolve with a value meaning "this failed" has a third, which nothing makes a caller read. The Client's methods had all of these, a different mix in each:

- **`transaction` never rejected.** A timeout, a dropped connection and a stale ontology version each came back as a kind of `TransactionOutcome`, beside `committed`.
- **`orgTree.*` rejected for everything**, a write the caller may not make included.
- **`query` depended on who refused.** It resolved with `deniedNodes` for a caller who cannot read the node, rejected for a filter the host refuses, and threw at the call for an argument the page itself caught.
- **`read` rejected for a caller who cannot read the resource**, where `query` resolved for the same caller, with an empty list.

Which channel a failure took depended on where its check happened to run, which a caller cannot know. Code written `client.resources.query(q).catch(show)` never reached `show` for a refusal the page caught. Code that forgot to read `outcome.kind` carried on as though its write had landed.

The rest of this ADR says what a method's outcome is, commits every Client method to resolving with it and rejecting for anything else, and lists what follows.

## Decision

### Terminology

- **Outcome** — what the method resolves with, which is what it was asked for. `query` asked for the Deals under a node: the list is an outcome, and so is an empty list when there are none. A timeout is not an outcome: nothing came back, so the Promise rejects, with an Error that says it timed out. For example, `TransactionOutcome` is the type for a transaction's outcome.

### The rule

**A Client's method resolves only when it did what its name says, and rejects with an Error for anything else.** A write resolves when it committed. A one-time read resolves with what it was asked for. It never throws at the call, and it never resolves with a value that means "this failed".

**The test is whether the caller's next line can assume it.** After `await client.resources.transaction(ops)`, the write has landed. After `await client.orgTree.setPermission(…)`, the grant is set. After `await client.resources.query(…)`, the caller holds the list. Whether a "no" has detail to carry does not decide it: an Error keeps its own fields across the mesh, so a refused transaction's Error says what became of each op.

```
client.resources.transaction(ops)
  resolves  { kind: 'committed', resources }   every op landed
  rejects   Error  an op was refused: a permission the writer lacks, a failed validation,
                   a conflict past its retries. The Error carries each op's fate.
  rejects   Error  a timeout, a dropped connection, a stale ontology version
```

### The boundary: one question, asked once and asked to be kept current

**A caller who cannot read a node is the case that shows where the line falls.** The same query, by the same person without `read` on the node, rejects when read once and resolves when subscribed to:

```
client.resources.query({ typeName: 'Deal', nodeId, filter: {} })          asked once
  resolves  { snapshots: [...] }      the Deals there, or none
  rejects   PermissionDeniedError     naming the node the caller would need `read` on

client.resources.subscribeQuery({ typeName: 'Deal', nodeId, filter: {} })  kept current
  handle.ready resolves               the handle now holds the current state
  handle.deniedNodes is [nodeId]      and that state is "you cannot read this yet"
  handle.onChange fires               when a grant arrives and the Deals with it
```

- **`query` asked for the list, and there is no list to give.** An empty list would say "no Deals" to a person who simply has no access, so it rejects. The Error names the node, which keeps what [ADR-008](008-full-org-tree-visibility.md) asks: a caller is always told which node they cannot read, so a page can offer to request access.
- **`subscribeQuery` asked to be kept informed, and it is.** The subscription is alive, the Client subscribes again when the tree says the person now reads the node, and the handle carries the denial as its state. Its Promise resolves because the call did what its name says.
- **`read` and `subscribe` split the same way** for one resource: `read` rejects, and a subscription's handle holds the denial.

**These are outcomes:**

- **A write that committed.** For a transaction, every op, since the server commits all or none.
- **What a one-time read was asked for,** which can be nothing: an empty list from `query`, `null` from `read` for an id nothing holds.
- **A subscription that is alive,** whatever its current state.
- **A repeat of a call that already did its work.** It resolves as its first attempt did, and never rejects for having been done before: a write that landed is told it committed ([ADR-005](005-optimistic-concurrency.md)), and `orgTree.ensureNode` with an id a node holds resolves with that node. A repeat can still reject for what rejects any call, such as nothing answering in time.

**Everything else rejects:**

- **An argument the method refuses**, whether the page caught it or the host did.
- **A one-time read the caller may not make.**
- **A write the caller may not make**, in a transaction or on the tree.
- **A write the host refuses**: a value that fails validation, a slug already taken, or a conflict whose retries ran out. A conflict is first offered to the page's handlers ([ADR-005](005-optimistic-concurrency.md)), and it rejects unless they end it with the caller's value written: a merge that lands resolves, and a conflict settled for the server's value rejects, as does one nobody answers and one left for a person to merge.
- **A node that is not there**, where the method needs one.
- **Nothing answering in time**: a timeout or an abort. A one-time read's timeout runs whether or not the Client is connected.
- **A stale ontology version**, once the Client's own retries are spent ([ADR-024](024-two-versions-keep-an-app-in-step.md)).
- **An error in the node.**

### A write waits while the Client is offline

**A write made offline stays pending, and settles after the connection returns.** Its queue holds it, no timeout runs, and nothing is rolled back, so `await client.resources.transaction(ops)` on a train in a tunnel resolves when the write commits on the other side. A pending Promise claims nothing, so the rule holds. A one-time read has nothing to keep, and rejects when its timeout runs out.

**A write sent just before the connection dropped waits the same way.** The host keeps a Client's answers only for a few seconds after its socket goes, so a reconnect later than that may have lost one, and the host says so when the Client comes back. The Client then sends each write still waiting again, and the host answers a repeat of a write that committed with the moment it committed at ([ADR-005](005-optimistic-concurrency.md)), so the Promise resolves as the first send would have.

**A Client whose session has ended stops instead of waiting.** Nothing reconnects it until the person signs in again, so each call waiting on it rejects with `LoginRequiredError`, a write it holds included, and so does each call made before it connects again. A Client whose host was deleted stops the same way, with `HostDeletedError`.

### A method that returns a handle refuses through the handle

**`subscribe`, `subscribeQuery` and `subscribeSnapshots` always return a handle, and a subscription that could not be made rejects the Promise on it.** A bad selector gives a handle whose `ready` has already rejected. That handle holds nothing, its `onChange` never fires, and disposing it does nothing.

### An Error says what it is by name, and when a retry can help

**A rejection is a typed Error, told apart by `err.name` and never by `instanceof`**, as every Error that crosses the mesh is. `OntologyStaleError`, `PermissionDeniedError` and `NodeNotFoundError` are the pattern. One that a retry can help carries `retryable: true`, so a page decides whether to try again without knowing every name: a timeout carries it, and a bad argument carries nothing. It is the meaning Cloudflare's runtime gives the same field on an Error from a Durable Object, so a transient failure it marks arrives meaning the same thing.

### These things follow

- **A caller has one place to look for a failure.** `await` in a `try`, or `.catch`, sees every one, whichever side caught it.
- **A failure nobody handles is loud.** It is an unhandled rejection in the console, where a forgotten `outcome.kind` was silent.
- **A value never has to be checked for failure.** A transaction that resolved `committed` committed.
- **A node is unaffected.** A node has no awaitable ([ADR-003](003-continuation-messaging.md)): its result handler receives the value or the Error, which is the same split.

## Alternatives considered

- **Never reject: every method resolves, and a failure is one of the kinds of value it resolves with.** `transaction` was the model. It is the larger change, and its failure is the quiet one: generated code that does not read `outcome.kind` treats a timeout as a commit. Rejected 2026-11-30.
- **Throw at the call for what the page catches.** A typo then fails on the line that made it. Rejected because a caller cannot know which checks run in the page, and a check that moves to the host would change how its refusal arrives.
- **A transaction that did not commit resolves, with each op's fate.** It was this ADR's first draft, on the argument that a batch has detail to report. Rejected 2026-12-01: `await transaction(ops)` followed by the next step then runs that step after a refused write, and a single tree write refused for the same reason rejected, so the line was drawn by the shape of a return type.
- **A one-time read resolves with `deniedNodes` for a caller who cannot read the node.** It was how `query` stood, described as "told, not refused". Rejected 2026-12-01: the next line renders an empty list, and a page that does not check `deniedNodes` shows "no Deals" to someone with no access. ADR-008 asks that the node be disclosed, which the Error does.
- **Reject a write after some time offline,** so that every method settles in bounded time. Rejected 2026-12-01: it rolls back a person's edit because their connection dropped, and makes the "your changes are queued" notice false.
- **A convention for each family of methods**, as it stood. Each was defensible alone. Together they were a convention to learn for each family, and the docs had to say of one family that it was unlike another.

## Consequences

- **`transaction`'s outcome narrows to `committed`.** Code that switched on `rejected`, `timeout` or `infrastructure-error` moves those branches to a `catch`, and reads `retryable` and each op's fate from the Error.
- **The per-type handler is unchanged.** It still hears what became of each op, and stays the place a page reacts to one resource.
- **The docs and the platform guidance teach one failure path**, which is most of what a model writing a generated app needs to get right.
- **A new Client method has nothing to decide.** It says what its outcome is, and everything else is an Error with a name.
- **A typed Error is public surface.** Its name and `retryable` are what a page branches on, so renaming one is a breaking change.
