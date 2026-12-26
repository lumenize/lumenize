---
paths:
  - "packages/mesh/**/*.ts"
  - "packages/fetch/**/*.ts"
  - "apps/nebula/**/*.ts"
  - "packages/resources/**/*.ts"
---

# Mesh Patterns

Applies to **mesh-based code** — `ScopedMeshDO` and `UnscopedMeshDO` subclasses / `this.lmz` / `this.svc`: `packages/mesh`, `packages/fetch`, `packages/resources`, `apps/nebula`. Communication MUST go through the Mesh abstraction and MUST NOT use raw DO primitives — the most common mistake is dropping to raw Workers RPC where a mesh call belongs. (Raw-DO infrastructure like `auth`/`testing` is a different layer → [raw-comm.md](raw-comm.md); to tell which layer you're in → [workers-projects.md](workers-projects.md). Local DO correctness → [durable-objects.md](durable-objects.md).)

## Prefer `lmz.call()` / `ctn()` over raw RPC — always
- Cross-node communication MUST go through `this.lmz.call(...)`; **raw Workers RPC** (`stub.method()`, `env.X.get(id).method()`) MUST NOT be used in application code without explicit human approval. Raw RPC **bypasses the Mesh security model** (callContext-based auth/identity propagation and the declared `@mesh()` call surface) and also holds a stub open (wall-clock billing). Framework code like `ClientGateway` is the rare approved exception — see § *`ClientGateway` is the server-side half of a Client* below.
- Continuations (`this.ctn()`) propagate **`callContext`** across every hop automatically — identity (`originAuth`) and provenance (`callChain`) — which raw RPC drops entirely. Identity MUST NOT be threaded by hand; for what rides in `callContext` vs. travels as continuation parameters, see § *Passing data to the callee*.
- **You MUST flag any pseudo-code or implementation that uses `stub.method()` directly instead of `lmz.call(binding, instance, continuation)`.** The sanctioned exceptions are [ADR-023](../../docs/adr/023-the-mesh-boundary-is-crossed-at-a-bridge.md)'s two bridges, in § *Nebula platform code never drops to raw primitives*: a facade's one raw hop, and `rawRpcStub`.

## `call()` + a continuation is the ONLY cross-node call surface
There is **no awaited request/response form.** `callRaw` was removed (`mesh-continuation-only-calls`, 2026-07-03), and no stub of it remains. `this.lmz.call(binding, instance, remote, handler, options?)` never returns a value to the left of `=`; it delivers the outcome to a **result handler**, which every call MUST name. The single awaited hop survives ONLY as private framework transport (the early-acking `#dispatchEnvelope`), which ADR-003 blesses as "transport, not architecture." **App/platform/client code MUST NOT `await` `lmz.call` — grep-able bright line.** A Client waits for an answer through `callAsync`, and a Durable Object through its result handler (both below).
- **Every call names a handler.** No call omits it; the type refuses one. A call whose answer nobody needs passes `{ onErrorOnly: true }`, so its handler hears only a failure — a refusal at admission or a throw after it — and logs it, retries, or cleans up. That is also the form for genuine multi-hop: each hop fires an onward `call()` naming the next node, and hears only that hop's failure.
- **The handler** (`lmz.call(binding, instance, remote, this.ctn().handler(remote))`) — the callee **acks early** (before running the chain), does the work (may be long / hibernate freely), then **fires the outcome back** into your `handler`: the value on success, the Error on a chain throw. The caller holds **ZERO state** — a DO/Worker's handler *travels* with the call (runs on a cold, storage-restored instance if the caller was evicted); a client's handler travels too, and its host node hands the filled continuation down to **whatever socket the client is on now.**
- **The handler is RESILIENT by construction** — this inverts the old advice. It survives WS reconnect, tab sleep, and DO hibernation, so the old "thinking… forever" bug (an awaited result bound to a dead socket) is gone *by construction*. The old carve-out — "keep awaited `callRaw` for short reliable DO↔DO/Worker hops, fire-and-forget only for client-facing/long" — is **retired**: `call()`+continuation is the one path, and a handler is the *safe* choice for exactly the client-crossing/long calls it used to be a workaround for.
- **A target whose answer a handler waits for MUST be cross-node-self-contained:** it produces its result with local sync/async only (no *further* cross-node call). A result that depends on a downstream node MUST use an `onErrorOnly` multi-hop or a **subscription** (for live UI data, a subscription SHOULD be preferred outright — see the Nebula reactive-UI note).
- **`onErrorOnly` (5th arg)** skips the success fire-back callee-side, for a call whose answer nobody needs and for a fan-out, so a broadcast to N targets doesn't fire N discarded success handlers. Canonical: `lmz.broadcast`, whose `onResult` is required and which adds it to every call, for drop-a-dead-subscriber cleanup.
- **`lmz.closeClient(target, handler)` closes a Client's connection, and is a node's only call besides `lmz.call` and `lmz.broadcast`.** `target` names the Client by its host's binding and its address there, `{ bindingName: 'STAR', instanceName: 'acme.crm.tenant1/alice.9f2c41aa' }`. The Client reconnects and restores what it holds, whatever the reason for the close. Its handler hears only a failure. A Client's `lmz` has no such call.
- **`client.lmz.callAsync(binding, instance, remote, opts?)` — the ONE sanctioned awaitable, client-only** (`mesh-client-callasync`, 2026-07-03). `callAsync<T>(): Promise<Awaited<T>>` wraps the same one-way fire and re-resolvable fire-back as a *client* `call` with a handler.
  - **It survives what the removed `callRaw` did not.** The client keeps only its Promise, **keyed by `callId`**; its continuation travels like any client call's, and the client's host node re-resolves delivery to whatever socket the client is on now, so the Promise survives tab freeze and WS reconnect instead of stranding on a dead socket. It *realizes* ADR-003 rather than violating it.
  - **That survival lasts the Gateway's grace period, 5 s in production, and no longer.** An answer for a Client whose socket stayed down past it is dropped with `ClientDisconnectedError` at its host, and nothing tells the Client so: it restores what it holds on every new connection. A call whose repeat changes nothing, whenever it lands, SHOULD pass `idempotent: true`: each new socket then sends it again under the same `callId` while it waits, and the first answer settles it. `ClientResources` passes it for its one-time reads and `ensureNode`. A write whose late repeat could undo a change someone made meanwhile MUST NOT pass it, as a tree write's could. A transaction goes again on every new connection by another path, `ClientResources.onConnectionStateChange`, and the host recognizes its repeat (ADR-005).
  - **It is bounded.** A built-in default `timeoutMs` (30 s; `0`/`Infinity` disables) is composed with an optional caller `AbortSignal` via `AbortSignal.any`. ⚠️ Abort cancels the WAIT, not the server OP, so only idempotent ops MAY be retried (a client-supplied UUID, or a Resources write, whose repeat is recognized — ADR-005).
  - **The greppable rule: the only awaitable on `client.lmz` is `callAsync`; `lmz.call` stays `void`** — a `grep 'lmz\.call\b'` hit MUST NOT be `await`ed. **`callAsync` is the Client's alone.** A Durable Object that waits does so through its result handler (below).
  - **It is the escape hatch, not the default.** A `subscribe` SHOULD be preferred for live UI data, as SHOULD higher-level SDK methods (`client.resources.*`) when they exist; `callAsync` is for a one-shot read or mutation.
  - **Callee side:** a method reached by `callAsync` **returns its value** and the framework fires it back, the same as any call's target. It MUST NOT explicitly invoke a named handler by `requestId`; that pre-`callAsync` hand-roll is retired. Canonical consumers: `packages/resources/src/client-resources.ts` `orgTree.*` / `#readResource` / `#meshSubmit`.
- **A Durable Object MAY wait in memory for the answer to a mesh call it sends.** The call still goes out one way, and its answer still lands in a result handler. The handler settles a Promise the object keeps in memory, so nothing is held across the hop. `apps/nebula/src/first-calls.ts` is an example. Each of these MUST hold:
  - **The answer is expected in under 100 ms at the median**, as one from the callee's own storage is. An answer that waits on a model, a build or a person is not.
  - **The wait has a limit, of 30 s at most.** A node that restarts after it takes a call never answers it, so that wait runs to its limit. Where a person is waiting too, the limit SHOULD be a few seconds.
  - **A restart loses only the wait.** What the work needs to begin again is in storage, or whoever asked can ask again.
  - **What was read before the wait is checked again after it, in the synchronous step that writes.** Other events run meanwhile, so anything may have changed. `Snapshots.transaction` does this around its validator, which it also waits for: it reads each resource again inside `transactionSync`.
  - **Neither `onStart` nor `blockConcurrencyWhile` awaits it.** Both hold back every other event, the answer included, and Cloudflare resets the object after 30 s. `onStart` MAY start work that waits and return, as it does for a turn that a restart cut off.

  Any other work continues from the handler. `Galaxy.runInTab` sends a turn's call to a Studio tab and returns. The answer reaches `onTabAnswer`, which writes it on the turn's round and continues the turn from storage. A Worker always works this way, since its answer may land in another isolate.

## DO vs Worker routing rule
`lmz.call(bindingName, instanceName, remoteContinuation, ...)` decides DO vs Worker entirely by **whether `instanceName` is `undefined`**. From `packages/mesh/src/lmz-api.ts`: `calleeType = calleeInstanceName ? 'LumenizeDO' : 'LumenizeWorker'`.
- A **DO** binding MUST be given an instance name.
- A **Worker** (service) binding MUST be given `undefined`.
- **A message for the sending node itself never crosses Workers RPC.** A call to its own name or to a Client it hosts goes to its own request door, and an answer for it to its own fire-back door, each as a method call (`isForThisNode` in `packages/mesh/src/lmz-api.ts`). Framework code MUST NOT add a path that sends a node a message through its own stub: each such message is an invocation nested in the one that sent it, and Cloudflare refuses the sixteenth deep, deployed only. A turn streaming to a closed tab did exactly that on 2026-10-14, and its reaper was among the answers lost.
- **An instance name holding a `/` addresses a Client a node hosts.** `lmz.call('STAR', 'acme.crm.tenant1/alice.9f2c41aa', …)` reaches the Star `acme.crm.tenant1`, whose doors hand it to the `ClientGateway` it composes (`hostInstanceOf` in `packages/mesh/src/client-address.ts`). A node that composes none refuses it.

The call path validates the binding against its actual shape **synchronously, before dispatch** (`assertCallTarget` + `isDONamespace` from `@lumenize/routing`), so a mismatch **throws a clear error at the `lmz.call(...)` site**, before the handler could hear of it. Passing a label string for a Worker call (e.g. for tracing) throws *"binding '…' is a Worker/service binding but an instance name was supplied"*; a DO binding with no instance name throws *"requires an instance name"*. The instance-name slot is for DO routing only and MUST NOT be used as a data or label channel; to pass data to the callee, see § *Passing data to the callee* below.

## Node identity is stamped on every first-contact entry (not just mesh calls)
The framework populates a node's identity — `this.lmz.bindingName` / `this.lmz.instanceName`, the basis for return addresses, tracing, and anything derived server-side from *which instance this is* — from routing metadata on **every** entry that can be first-contact, not only the mesh receive path. If a node serves its **own** HTTP/WebSocket `fetch()` surface, identity is stamped from the `x-lumenize-do-*` headers the Worker's forward sets — for a page, `forwardPage` in `apps/nebula/src/page-forward.ts`, and for a Client's upgrade, `routeDORequest` behind `hostedUpgrade` (`packages/mesh/src/auth/hosted-upgrade.ts`, which a Worker's `fetch` calls), each of which drops any the client sent first — at `fetch()`/accept time — because hibernation `webSocketMessage`/`webSocketClose` handlers can't re-derive routing metadata. So `instanceName` is populated on the non-mesh path too; relying on the mesh path alone leaves it `undefined` on a cold non-mesh entry (e.g. a container node injecting its server-derived scope into the shell it serves — an empty value mis-routes silently). The third source is the `@rawRpc()` entry, `__rawRpc`, which stamps the binding and instance name `rawRpcStub` passes once it has checked they name this object — so `Profile.setDisplayNames`, the first touch of a new person's Profile, finds its name stamped. First-write-wins keeps the paths consistent. (Rationale: ADR-007.)

**Where the stamp is kept differs by node kind.** A scoped node persists it at first contact, on every entry. An unscoped node holds the stamp a mesh call brings in memory, under the name the namespace addressed (`ctx.id.name`, which a call naming it otherwise is refused against), and persists it only where it may later act with no call to stamp from: the routed request, the `@rawRpc()` entry, and once it has an alarm row, whichever comes first (`createLmzApiForDO`; `Alarms.schedule` persists a stamp it finds held). So a Client's call to an id nobody created leaves no row behind, which `client-routes` checks on the running stack.

## A client's `instanceName` MUST start with its `sub` — its upgrade is refused otherwise
A client's `instanceName` is its id on the node that hosts it, the one path segment after
`/gateway/`. The Worker's `hostedUpgrade` (`packages/mesh/src/auth/hosted-upgrade.ts`) refuses the upgrade before
routing unless the id has a `.` and `id.substring(0, indexOf('.'))` equals the `sub` of the
**verified JWT** (403 *"identity mismatch"*). The node does not check again: it only decodes the
token, so it could not tell a forged `sub` from a real one.

⇒ **The subject's `sub` comes FIRST; everything after the first `.` is free.** Put a tab id, a scope,
or anything else in the leading segment and you get a 403 that reads as a *token* problem — the
message says "identity mismatch", so the natural next move is to go debug minting, which is the wrong
file. ⚠️ This works at all only because a surrogate `sub` is a **dotless** UUID; a `sub` containing a
dot would break the parse rather than the comparison. Canonical: `childInstanceName` in
`packages/mesh/src/impersonation.ts`, which appends `${tabId}.${scope}` after the subject's `sub`.

## Passing data to the callee
**Default: whatever the callee needs SHOULD be passed as arguments to the continuation method.** The callee declares them as ordinary parameters and they cross the wire — explicit, typed, and visible at the call site:
```typescript
this.lmz.call('DOCUMENT_DO', documentId,
  this.ctn<DocumentDO>().update(content, extraContext1, extraContext2),
  this.ctn().handleCallFailed('update'), { onErrorOnly: true });
// callee: update(content, extraContext1, extraContext2) { ... }   — params come across as-is
```
**The call context has no field for your own data.** Each need that might reach for one has a home of its own:
- **Raw identity/claims** → `callContext.originAuth`, filled automatically: verified from the origin's JWT on a Client's call, or built by Mesh where a block runs under claims no token carries, by one of the builders `security.md` lists, with the rule that no other code writes `originAuth`.
- **An authorization decision** MUST be computed in the node it is about — its `onBeforeCall`, a guard, or a gate — from `originAuth` and that node's own storage, and MUST NOT be cached in or carried by the context. Only the guard on a chain's first operation runs, so a cached decision saves nothing, and one carried to another node was computed for a different node. Canonical: `editAsEditor`'s guard in `packages/mesh/test/for-docs/security/team-doc-do.ts`.
- **Tracing/provenance** → `callContext.callChain`, the immutable `[origin, …, caller]` path, extended every hop. Reset with `CallOptions.newChain: true` when a node should become a fresh origin; a client's calls take no `newChain`, since each starts at the client.

## Object-capability access: gate once, then chain
The `@mesh()` member-level check runs **only on a chain's entry op** (`operations[0]` — the first member NAMED, which for `ctn<T>().admin.addUser(u)` is `admin`, not `addUser`); later calls in the same chain run on whatever that returned, un-re-checked. Beyond per-method `@mesh(guard)`, this enables an **object-capability** model: a gate method returns a **class instance whose methods *are* the capability** — they need no `@mesh` of their own and are reachable **only by first passing the gate**, in one round trip, so holding the returned instance *is* the authorization.

```typescript
// Callee — onlyAdmins() is the ONLY @mesh door; it returns a capability instance
@mesh(requireDominionHere)
onlyAdmins(): AdminOps {
  return new AdminOps(this);                 // you only get an AdminOps by passing requireDominionHere
}
// The capability surface — a plain class; NO @mesh on its methods
class AdminOps {
  #node: MyDO;
  constructor(node: MyDO) { this.#node = node; }
  resetTenant(id: string): void { /* privileged work via this.#node */ }
}

// Caller — one hop: the gate runs (requireDominionHere), then resetTenant on what it returned
this.lmz.call('MY_DO', instanceName, this.ctn<MyDO>().onlyAdmins().resetTenant(tenantId),
  this.ctn().handleCallFailed('reset'), { onErrorOnly: true });
```

A caller can't shortcut the gate: `ctn<MyDO>().resetTenant(...)` fails the member-level `@mesh` check (`resetTenant` isn't `@mesh` — it isn't even on `MyDO`). Reach for this when a **cluster** of privileged ops sits behind one check (gate once instead of `@mesh(requireDominionHere)` on each), or when the capability should carry scoped state (the returned instance can close over *what* the caller may touch). It's powerful but **underused** — the per-method `@mesh(guard)` shape is the default reflex (and what LLM training knows); use whichever is clearer, but know this exists. Rationale: ADR-007; entry-only mechanism lives in `packages/mesh/src/ocan/execute.ts`. ⚠️ **`svc.*` is NOT a built-in version of this** — it used to be exempt from the member-level check and is not any more, so a chain arriving off the wire that opens on `svc` is refused at its first op. A chain the NODE authored may still open there.

**A gate is a GETTER when it takes no arguments, a method when it does.** `@mesh(requireAdmin) get admin()` reads at the call site as the thing it hands back — `ctn<Galaxy>().admin.addUser(u)` — which is how the caller thinks of it, and it matches the SDK spelling a generated app already uses. The method form is not deprecated and nothing refuses it; what changed is which one an example should show. ⚠️ Scope this to GATES, not to arity: the plane's `resetDevData()`, behind the `resources` gate, takes no arguments and **destroys and rebuilds data**, so a getter there would turn an action into a mutation on property read.

**What a gate hands back is the whole of what the caller may then read and call, and the framework does not police it.** Past the entry op nothing is checked except the walk rules, so:

- **Hand back only methods** (including getters). A returned object is a surface, and every member on it is reachable.
- **Take care not to hand back `this`, `this.ctx`, `this.env` or `this.svc` by accident** — `@mesh() get self() { return this }` is a foot-gun, visible in your own source, and deliberately not refused: the carve-out that lets a node's own continuation root at `ctx` is the same mechanism.
- **A GETTER entry owes four things**: side-effect-free, synchronous, cheap, idempotent. Nothing at the call site says code runs, which is the whole reason the discipline is worth stating — a gate returns a surface and does nothing else.

**A gate the RESPONSE leg reaches MUST carry no `@mesh()` at all.** Its members are what the node's own continuations name as result handlers — reapers, a fire-back's answer — and both paths that reach them run with the member-level check off: the fire-back door, and the local dispatch when a target refuses at admission. Nothing is passed there, so the "holding it is the authorization" property above does not hold; what leaving off `@mesh()` buys is that a REQUEST naming the gate is refused as not mesh-callable. Canonical: each Nebula host's `get resourcesResults()`, returning the Resources plane's `results` surface (`packages/resources/src/resources.ts`) — the reapers, the node invite's answer, and a Star's ontology pull. It sits beside the `@mesh()`-decorated `get resources()` and looks like an oversight; decorating it for symmetry would let any caller with passage call `onOntologyPulled`, which checks no permission and installs whatever ontology row it is handed. A caller with passage into a tenant Star could then load a validator of their own there, and run an `onNewOntologyVersion` hook of their own as that Star's system principal. (`onInviteResult` is the usual example and not the reason: a forged call runs under the forger's own claims, and `setPermission` re-checks `admin`.)

## Multi-hop / direct delivery
A continuation names its *final* destination, so a call can hop client → Star → Worker → **directly back to the client** without unwinding through the intermediate hops — each hop fires a one-way call to the next node instead of awaiting and backtracking. This is architecturally motivated (skip the backtrack), independent of any cost argument, and is the pattern to reach for. Canonical: a spell-check kicked off by a doc edit reports straight to the client, not back through the document DO. See [calls.mdx](../../website/docs/mesh/calls.mdx) § Direct Delivery.

## Two one-way calls for external I/O (cost angle — not a default)
The bare pattern is sound and alarm-free: a DO fires a one-way call to a Worker, the Worker does the external `fetch()`, then fires the result back (analytics example in calls.mdx). It keeps the DO out of wall-clock billing while the CPU-billed Worker waits. But it is **no longer a slam dunk for external I/O** — the extra hop, added latency, and per-call storage writes erode the savings, so the old "worth it above ~5 s" breakeven is soft and unverified. Reach for it only for genuinely long calls where you've confirmed the win; otherwise a result handler that waits for the answer is simpler (and, now that it's early-ack + resilient, fine even for long work). `@lumenize/fetch` adds a *delivery guarantee* on top via an alarm backstop, and **that add-on is experimental with a known flaw** (one alarm timer double-duties as both the fetch timeout and the executor-liveness backstop, so long fetches, past-budget deliveries, and concurrent in-flight requests are unproven). `@lumenize/fetch` MUST NOT be used in product/Nebula code without human sign-off.

## Alarms
Mesh code MUST schedule with `this.svc.alarms.schedule(delaySeconds, this.ctn().handler(...))` — the alarm carries an OCAN continuation, so the scheduled work is a continuation like any other. It runs with **no call context**, though: the alarm keeps none from the call that scheduled it, `this.lmz.callContext` throws inside the handler, and a call the handler makes starts a fresh chain with no `originAuth`. Anything the work needs to know about who asked travels as a continuation argument. `ctx.storage.setAlarm` MUST NOT be hand-rolled in mesh code (that's the raw-DO path — see [raw-comm.md](raw-comm.md)).

## `lmz.call` — the result-handler mechanics
(The handler and `onErrorOnly` basics are in the surface section above; this is *how* the outcome reaches your handler.)
- **The outcome rides a fire-back, not an awaited return.** The callee acks early, runs the chain, then fires the filled handler back one-way. Your handler receives the success value OR the Error in its `$result` slot — a remote `@mesh` throw arrives as that Error (structured errors like `ClientDisconnectedError` keep `name` + custom props). On a node it runs at the caller's `__handleResponse` sink under the naturally-propagated response-leg `callContext`, re-gated by `onBeforeCall`/`requirePassage` (member-level-check-off, **scope-check-ON**) — except on a chain the caller itself started, where the hook does not run. There is **no `callRaw` rethrow** — the Error is delivered *to* the handler.
- **The handler is NOT necessarily local.** DO/Worker: it *travels* in the envelope and runs on the callee's fire-back (on a cold, storage-restored caller if the caller was evicted). Client: it travels too, and the client's host node delivers the filled continuation to the client's current socket, where it runs with the `@mesh()` check off and no `onBeforeCall`, because passage is the host node's job and the answer inside the Client's own continuation is data; a client drops an answer carrying another load's `loadId`. Either way you never `await` it.
- **A call to a client is answered as a node answers it.** The client's host node acks early, keeps your continuation, and fires it back filled: with `ClientDisconnectedError` when the client has no socket, misses its reconnect or does not answer within 30 s; with the host node's own refusal; or with the client's answer, thrown or returned. A client's own Error named `ClientDisconnectedError` arrives renamed, so only a client's host node can say a client is gone, and a reaper matching that name never reaps on a client's word.

Use the handler for reactive cleanup, retry, and observability — anything that reacts to "did it land?" without `await`ing. A result handler needs **no** `@mesh()`. It runs either at the caller's fire-back door, for any target that acked and then answered, a client's host node included, or locally on the caller's own dispatch, for a target that refused at admission — and neither checks for `@mesh()`. The handler MUST carry `@mesh()` **only** if it must ALSO be dispatched as an ordinary request — and ⚠️ weigh what that costs, because `@mesh()` makes it callable by any caller who can reach the node, with arguments of their choosing. The "not remotely callable" boundary is the **absence of `@mesh`**, never visibility. A `this.ctn()` handler MUST be **`public`** (TS only surfaces `public` members on `Continuation<this>`; the modifier is erased at runtime, so non-public buys nothing while forcing an untyped `(this.ctn() as any)` cast). Canonical local-only handlers: the members of a Resources plane's `results` surface, reached through each Nebula host's `resourcesResults` getter, which has no `@mesh()` (`packages/resources/src/resources.ts`). (User docs: [continuations.mdx](../../website/docs/mesh/continuations.mdx).)

**A node's `onBeforeCall` does not run at its fire-back door on a chain the node started**, so a class-wide guard that requires claims needs no exception for the answers to its own broadcasts and alarms, whose chains carry no `originAuth`. `executeEnvelope` compares `callChain[0]` with the receiving node. That costs nothing: the envelope's `callChain` is the sender's to write at either door, and only code holding the node's binding can send a fire-back. Before 2026-10-06 every such guard had to admit the node's own chain itself, and one that forgot refused every reaper's answer with only the answerer's error log saying so.

```typescript
// lmz.broadcast (broadcast.ts) — fire each push, react only to failures
lmz.call(t.bindingName, t.instanceName, remote, onResult, { onErrorOnly: true });

// The Resources plane's one reaper, on its `results` surface, for every send to a tab: on the
// Gateway's `ClientDisconnectedError`, remove every row of the address the send went to, of every
// kind, and have the tab's connection closed, so its next connection restores what it holds. The
// victim is the address, never a field of the reply. It is reached through the host's
// `resourcesResults` getter, which has no `@mesh()`: the client's host node fires the failed send
// back to the plane's fire-back door, where the decorator is not checked.
onPushResult: (result?: unknown): void => {
  if (result instanceof Error && result.name === 'ClientDisconnectedError') {
    const callee = this.#lmz().callContext.callee;
    if (callee?.instanceName) this.removeAddress(addressOf(callee));
  }
},
```
Application code rarely writes this per-target call by hand — it gets the same drop-on-failed-broadcast cleanup for free via `lmz.broadcast(targets, remote, { onResult })`. Canonical: `lmz.broadcast` in `packages/mesh/src/broadcast.ts` + the plane's `results.onPushResult` in `packages/resources/src/resources.ts`.

## "`@mesh()`-decorated", never "marked" (naming)
`@mesh()` decorates a method or a getter; a field or an `accessor` fails to compile under it. Prose and comments MUST call such a member "`@mesh()`-decorated", or say it has no `@mesh()`, and MUST NOT call it "marked" or "unmarked" or refer to "the mark": other decorators exist, and the TC39 proposal says "decorated". `npm run audit:mesh-vocab` checks the tree, and `scripts/mesh-vocab-hook.sh` reports any line an edit adds.

## "broadcast" vs "fanout" (naming — don't flip-flop)
`broadcast` is the Lumenize primitive (`this.lmz.broadcast`), its API symbols (`BroadcastTarget`), the handlers named for it (`onProfileBroadcastResult`), and the user-facing concept — it MUST be used everywhere those apply. `fanout` MAY be used **only** for the generic technique, in the two names that carry it: the *drop-on-failed-fanout* cleanup pattern, and the Profile's private `#fanout()`, which calls `lmz.broadcast`. The recursive tier whose tree dispatch the word once named is gone. You MUST NOT "correct" either name to `broadcast`, and MUST NOT reintroduce `fanout` for the primitive. (The `fanout-scaling-benchmark` files + `bench:fanout` scripts predate this split and are a known straggler — not a counter-example.)

## A broadcast target's `bindingName` comes from a source the client cannot write
**For a client subscriber, the stored address MUST come from the host-stamped chain, and MUST NOT
come from a parameter or anything else the client sends.** A client's host node builds its call's
`callChain` from the socket's verified identity alone, so `addressOf(callChain[0])` is the client's own
address, binding included; the Profile's `subscribe` and the Resources plane both build it there.

⚠️ **The reason is that one unroutable row stops a broadcast at that row.** `lmz.broadcast`
checks each target synchronously and has no per-target catch, so the first row naming a binding the
Worker does not declare throws out of the loop, and every target after the row is skipped. In the
Profile's write, that throw fails the writer's call for a write that has landed. The Resources plane
catches it after a commit and logs it at `error`, so the write succeeds and the commit's observer
runs. No send happened, so no reaper removes the row, and it throws again at every commit it covers.
Each tab after it learns of a commit only at its next batch, which its next subscribe or connection
sends. Measured 2026-09-05, before the plane caught it: a throw in its fan-out brought the commit back
`infrastructure-error`. The `/live` scenario
`gateway-stamps-the-chain` drives the forged-row case, and `broadcast-120-subscribers` is the one
test anywhere that puts more than a hundred targets on one fan-out.

## Explicit-callback error delivery
When a handler delivers results via an explicit callback (e.g. `lmz.call('GATEWAY', clientId, ctn().handleResult(result), ctn().logFailure(), { onErrorOnly: true })`), the **entire handler body** MUST be wrapped in try/catch. Uncaught exceptions are silently lost — the client never gets a response and `callCompleted` never becomes true.

## Errors across mesh calls
Errors thrown across a mesh call (DO ↔ Client, DO ↔ DO) are pre/post-processed by `@lumenize/structured-clone`, which preserves `name`, `message`, `stack`, `cause`, and all custom own properties. Built-in `Error` subclasses round-trip with `instanceof` intact; **custom Error classes do NOT keep `instanceof` by default** — postprocess reconstructs with the `globalThis` global the error's `name` names, only when that global is an Error class, and a non-built-in subclass isn't on `globalThis` unless you register it there.

- **Structured signals MUST be detected by `err.name === 'MyTypedError'` + a property-presence check**, never `err instanceof MyTypedError`. Canonical: `packages/resources/src/errors.ts` (`OntologyStaleError` + `isOntologyStaleError`).
- To restore `instanceof`, the class MAY be registered on `globalThis`. Full mechanics in [website/docs/structured-clone/index.mdx](../../website/docs/structured-clone/index.mdx) § "Error Subclass Preservation" / "Custom Error Classes".
- **Designing typed errors**: when consolidating a throw-based path into typed errors, you MUST enumerate *every* case the inner code can throw, not just the one you're typing — a too-broad catch silently swallows unrelated failures (e.g. a permission refactor that swallowed a `"Node X not found"` malformed-request error as a permission failure). One typed Error per case, or string-match the message and mark the site with a TODO.
- **A Client method MUST resolve only when it did what its name says, and MUST reject with a named Error otherwise, never throwing at the call** ([ADR-026](../../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)). `client.resources.transaction(ops)` resolves once every op committed and rejects with `TransactionRefusedError` when the host refused one; a bad argument rejects with `InvalidArgumentError`, never a `throw` before the Promise exists. The Client's own rejections use the web's names where one exists, made in `packages/mesh/src/client-errors.ts`: `TimeoutError`, `QuotaExceededError`, `AbortError`, `NetworkError`.
- **An Error SHOULD carry `retryable: true` when the same call may succeed later with nothing changed, and MUST carry no `retryable` key otherwise** — Cloudflare's own convention, so a transient failure the runtime flags means the same. A `TimeoutError` is `retryable` and means the call may or may not have run, so a repeat is safe only for an idempotent call: `transaction` (ADR-005) and `ensureNode` are, an app's `@mesh()` method must be made so, and `invite` is not.
- **A node SHOULD throw a typed Error for a refusal of what its caller sent or asked for**, `InvalidArgumentError` where no narrower name fits, with its message unchanged, so a page tells refusals apart by `err.name`. A throw that signals a bug in our own code, or a state the Gateway lets no caller reach, stays a plain `Error` with a one-line comment saying why.

## `ClientGateway` is the server-side half of a Client
A client and its server-side half together are the equivalent of a mesh node. The half is `ClientGateway`, composed into the node that hosts the client, which is a node in its own right: in Nebula every scope's node composes it through `ScopedMeshDO`, so the Star `acme.crm.tenant1` holds a tab's socket as `acme.crm.tenant1/alice.9f2c41aa`. The half carries two requirements on the client's behalf:

1. **It MUST honor every transport rule a node's framework honors.** It acks a node's call early, keeps that call's continuation, fills it with the client's answer using `fireResponse`'s code, and fires it back. It hands the client's own filled continuation down to whatever socket the client is on now.
2. **It MUST NOT act as a node of its own.** It never appears in a `callChain`, holds no `@mesh()` members, and decides nothing that belongs to the client. What it checks is what must not depend on the browser's honesty: who connects and whether the token is live, every check a Client's frame meets before it leaves its host (below), and whether the tab has passage into what is sent down to it.

**A node closes a Client's connection through an entry of its own, `__closeClient`, beside the request door and the fire-back door.** `lmz.closeClient` sends it the envelope `lmz.call` would build, with the sending node's stamped chain. The Gateway refuses an envelope whose caller is a Client, runs `onBeforeCallToClient` against the tab's socket, and closes that socket with 4408 when one is open.

**No code on a host MAY act on what a Client's chain names except through the request door's checks, and a framework action MUST take an entry of its own.** The Gateway passes a Client's chain through unchanged, and the passage step returns at once for a Client sender. So a close recognized by what an envelope says at the request door would let any tab close every other tab on a host it has passage into. `#routeClientCall` dispatches a Client's frame only to the request door, where an undecorated entry such as `__closeClient` is refused.

`ClientGateway` (`packages/mesh/src/client-gateway.ts`) keeps no storage and is handed only its host's `ctx`, `env` and the hooks of `ClientGatewayHost`, and reads the routes its app declared, so **`this.lmz.call(...)` is unavailable** to it. It builds each client call's mesh envelope itself. A frame whose `binding` is not a non-empty string, or whose `instance` is present and not one, is refused; then `#handleClientCall` routes it in three steps:

1. **A call to the host, or to another Client on it, runs in place** through the host's own request door.
2. **A call to a binding the app declared is sent on**, by `resolveStub(...).__executeOperation(envelope)`, once that route's check passes. A scoped node: passage into the instance's host part, through a hook keyed by a Mesh-private symbol so no host override drops it, then the tier. An unscoped node: an instance that is neither a Client's address nor a scope's name. A Worker: no instance.
3. **Anything else is refused at the Gateway**, before any other object is touched: the Registry, an email sender, a binding added later.

The app declares its routes once, with `defineRoutes` (`packages/mesh/src/routes.ts`), at module scope in its entry module or a module it imports. The `fetch` handler and every Durable Object load the entry module, so each reads the table from its own memory, and the Gateway's check is a lookup with no hop. Nebula's, in `apps/nebula/src/entrypoint.ts`:

```ts
defineRoutes({
  UNIVERSE: { tier: 'universe', hosts: true },  // a scoped node; a page's socket opens on it
  GALAXY:   { tier: 'galaxy',   hosts: true },
  STAR:     { tier: 'star',     hosts: true },
  PROFILE:     'unscoped',                     // named by a profileId
  AUTH_FACADE: 'worker',                       // a Worker, which takes no instance
});
```

`hostedUpgrade` opens a page's socket on the route marked `hosts` for its scope's tier. A binding a Client calls MUST be declared; a raw Durable Object, the Registry among them, MUST NOT be, since a Client reaches neither of ADR-023's bridges. One Gateway line per frame, `lmz.mesh.ClientGateway.route`, records the frame's `callId` and what became of it, after any dispatch's ack.

For cleanup after a client leaves, **reactive** patterns (e.g. drop-on-failed-broadcast via the result handler above, run on the *broadcaster's* side) SHOULD be preferred over **proactive** ones (alarm-driven calls into the mesh). Much simpler given the constraint. Canonical example: the Resources plane's sends, each one `lmz.broadcast`, and its `results.onPushResult` — cleanup runs where the push started, though "user closed the tab" is something only the client's host node observes.

## Nebula platform code never drops to raw primitives
`apps/nebula` business logic (Galaxy, Star, Universe, Resources) MUST stay on the Mesh surface, and MUST NOT use raw Workers RPC, raw `acceptWebSocket`, or `extends DurableObject`. When a raw-level capability is genuinely needed, it MUST be solved **architecturally, not inline** — and code crosses the mesh boundary only at one of [ADR-023](../../docs/adr/023-the-mesh-boundary-is-crossed-at-a-bridge.md)'s two bridges, a facade or `@rawRpc()`:
- **A hook MAY be added at the mesh layer**, with the Nebula class then using only that hook. Canonical: Nebula's `Universe`, `Galaxy` and `Star` host their pages' Clients with no raw DO code of their own — `ScopedMeshDO` composes `ClientGateway` and implements its hooks, `onBeforeCallToClient` refusing a sender its holder has no passage into.
  - **Before a hook is added, its task file MUST show that no lifecycle method a node already has does the job**: `onStart`, an alarm, a continuation. A hook with one consumer is code, tests and an entry point every node carries. Bit 2026-11-18: `ScopedMeshDO.onFirstClient()` was added to wake a cut-off turn only when a Client arrived, and deleted the next day, because `onStart` wakes it whenever the constructor runs.
- **The raw-DO part MAY be factored into an infrastructure package.** Canonical: Mesh's auth layer keeps the Registry a raw Durable Object (see [raw-comm.md](raw-comm.md)) rather than embedding raw auth DOs in the platform. **The same shape runs in the consuming direction:** when platform code needs to *call into* raw-DO infrastructure, the infrastructure package SHOULD expose a mesh-speaking facade — a `MeshWorker` entrypoint it owns, wired as a service binding — so the platform side never leaves `lmz.call` and the one raw hop lives inside the facade, next to the invariants the facade enforces (`callContext.originAuth` arrives verified there; identity is never hand-threaded). Canonical instance: `AuthFacade` (`@lumenize/mesh/auth/facade`, bound as the self-referencing `AUTH_FACADE` service binding) — the entry for what a session does with the Registry, whose claims-only verdicts and ADR-016 projection live beside its one raw Registry hop. ⚠️ **Mesh's auth layer shares no code with `@lumenize/auth`**: its predecessor, `nebula-auth`, dropped that dependency on 2026-07-31, and the two are free to diverge. What they share is *extracted* (`@lumenize/crypto`), never a dependency on the auth product — any future sharing MUST follow that shape.

- **Our own code MAY reach a mesh node through `@rawRpc()` for an operation no client may call.** This is ADR-023's second bridge, running the other way from a facade: raw-DO infrastructure, or a hook it hands the platform, reaches a mesh node.
  - The node decorates the method `@rawRpc()`, never `@mesh()`. The caller uses `rawRpcStub(binding, instanceName)` from `@lumenize/mesh/raw-rpc`, which only code holding the binding can call. The node's one `__rawRpc` entry verifies the pair, refuses any undecorated name, and stamps identity.
  - The shape that rides it is a **hook seam**: the infrastructure package declares what it needs done to objects it cannot name, as a required property (`ScopeLifecycleHooks` on `AuthFacade`), and the platform supplies it from one module, `apps/nebula/src/scope-lifecycle-hooks.ts`, which holds every `rawRpcStub` call the platform makes.
  - Canonical: `ScopedMeshDO.teardownScope()`, which a deletion's hook calls and which `@mesh()` would open to any admin wanting to wipe a live app; and `Profile.readDisplayNames`/`setDisplayNames`, which the consent route calls.

If neither fits, that's a signal to extend Mesh itself — you MUST ask before dropping down. **Ergonomic friction counts too**: Nebula is Mesh's first (and only) consumer, so "this API is awkward to use from Nebula" is Mesh product feedback — you MUST flag it (backlog item or proposal), and MUST NOT silently absorb it with app-side contortions.

## Nebula reaches its resources the way an app does

**For anything an app could want too, Nebula's own code MUST use what a user-developer's app has: the operations a Client calls, and what an app declares in its `src/ontology/` folder** (Larry, 2026-11-21). Those operations are these:

- `transaction` and `read`
- each query call in `website/docs/nebula/api-reference.md` § *Queries*, such as `queryCurrent`
- `sync`, the one call that carries every subscribe call in that section, such as `subscribeDeleted`
- `invite`
- the tree's methods

An app cannot add a method to its Star, so when the Galaxy needs a capability an app would want and does not have, that is a gap in the plane, to be built for both or flagged as the paragraph above says.

- **Our own Galaxy, Universe and Star code MAY call those operations in-process.** The agent loop runs in the Galaxy, so it calls the plane's `doRead` or `doQueryCurrent` directly instead of through a `NebulaClient`: the call a page makes, under the same checks, without the socket.
- **Our own code MAY keep orgTree nodes and resources of its own**, as a Galaxy keeps `chat`, a Star keeps `chats`, and every tree has the empty `_About`. The plane creates the one node a host names, `chat` or `chats`, wherever it builds a tree. A Galaxy creates the nodes beneath `chat` in `onStart` through `ensureNode`, at every start and before any call. An app's `onNewOntologyVersion` creates the app's when a Star installs a version, since a Star receives a version while it runs.
- **Where a wipe can rebuild the tree, those nodes and resources MUST come from the plane, which writes them wherever it builds a tree, and MUST NOT come from a host's `onStart`.** A wipe rebuilds the tree with no start, so a node written only at a start would be missing until the next one, and an app's hook could take its slug meanwhile.
- **The plane MAY have methods that only our own code calls, for our own bookkeeping.** `ensureResources`, which creates resources only where they are absent, is one. A method that does what an app would want too is the gap above.
- **`installOntologyVersion` is such a method, called over the mesh.** At a landing the Galaxy hands its `.dev` Star the new ontology row through it, as its own system principal. The Star installs the row, runs the app's hook, and answers by the call's continuation, so the turn that built reads what the hook did. It adds nothing an app's code could use: a page's call pinned to the new version makes the Star pull the same row from the same Galaxy, only later. The Star refuses every `sub` but the installer its source names, so no page can make it.

## Package dependency direction
`@lumenize/mesh` is the MIT foundation, and `@lumenize/resources`, `@lumenize/ui` and `apps/nebula` build on it — **never the reverse**: mesh MUST NOT import `@lumenize/resources`, `@lumenize/ui` or `apps/`, `@lumenize/resources` MUST NOT import `@lumenize/ui` or `apps/`, and `@lumenize/ui` MUST NOT import `apps/`. `npm run audit:dep-direction` is the proof, and it reads the script blocks of a `.vue` file too. When deciding where code belongs: generic mesh plumbing, the scope tree and its auth → `mesh`; the Resources plane, its ontology and its Client half → `resources`; a component our pages and a generated app both use → `ui`; the product → `apps/nebula`. You MUST flag any import that points "up" the graph.

- A Client's code MUST import from **`@lumenize/mesh/client`, not the root barrel**, which re-exports
  `ScopedMeshDO` and so drags `cloudflare:workers` through it (`packaging.md`'s bare-`SyntaxError`).
- ⚠️ **`packages/auth/src/hooks.ts` keeps a second copy of the `lmz.access-token.` prefix** until
  [roadmap-mesh-1-alpha.md](../../tasks/roadmap-mesh-1-alpha.md) deletes the package: `auth` does not depend on
  `mesh`, and Mesh's own `src/gateway-messages.ts` holds the copy its Client produces and its
  `hostedUpgrade` reads. The prefix is also a **published wire convention**
  (`website/docs/mesh/security.mdx` teaches third parties to hand-write it), so its value is pinned
  as a literal in `mesh/test/ws-token-subprotocol.test.ts` — changing it is a breaking protocol
  change, not a rename.
