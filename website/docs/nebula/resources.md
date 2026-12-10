---
title: Resources
description: The core data model in Nebula — JavaScript objects addressed by (type, id), with real-time sync, optimistic concurrency, and pluggable conflict resolution.
---

# Resources

Resources are the heart of this system. They are both simple and powerful. You use them when developing your app in Nebula Studio. Your users use them when they interact with your app because they are the only place for them to store anything.

From your UI's perspective, each resource is a JavaScript object — fully supporting everything the structured-clone algorithm supports: `Map`, `Date`, cycles, etc. The framework handles the conversion to/from a storable representation transparently. You write to the resource the same way you'd write any in-memory JavaScript object, and the rich types round-trip correctly. (This richness — including cycles and shared/aliased sub-objects — lives *within* a single resource's value. A field that points at *another* resource is a reference held by id, not an embedded object; see [Ontology § References between types](./ontology.md#references-between-types).)

Each resource also carries a version, the `validFrom` the server stamps on every write: the moment that write committed. It proves a writer based its edit on the current snapshot, and it lets the server recognize a retried write. The shape of each resource type is defined by your ontology — a TypeScript `.d.ts`-style file that Nebula compiles into a runtime parser-validator. See [TS Runtime Parser-Validator](../ts-runtime-parser-validator/index.md) for how the ontology becomes the validator.

Think of Nebula's resource layer as a document database with inter-resource relationships, real-time sync, and structural access control:

- **Document database** — each resource is a JavaScript object addressed by `(type, id)`.
- **With references** — a field typed as another resource is a relationship held **by id** (a foreign key), never an embedded object. Create related resources as separate ops in one atomic `transaction(...)`, each with a client-supplied id, wiring the references explicitly. See [Ontology § References between types](./ontology.md#references-between-types).
- **Real-time sync** — clients subscribe to resources they care about; mutations fan out to all subscribers automatically.
- **Structural access control** — every resource is attached at create time to a node in your app's **org/permission tree**. Each node has a per-user permissions table; permissions cascade additively from ancestors. A query names the node it reads under, and answers what sits there and beneath. See [Access control](./access-control.md).

## Addressing resources

Two encodings, isomorphic — same segments, different syntax per context.

**1. In Vue templates (JavaScript expressions):**

```html @skip-check
<span>{{ store.resources.todo['task-42'].value.title }}</span>
<span>{{ store.resources.todo[id].value.title }}</span>
```

Bracket notation handles any `resourceId` shape (hyphens, ULIDs, UUIDs). Dot notation works for identifier-safe IDs.

**2. In code (tuple at the top level):**

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
client.resources.subscribe('todo', 'task-42');   // returns a Disposable handle (not a Promise) — see api-reference
await client.resources.transaction({
  'task-42': { op: 'put', typeName: 'todo', value: { title: 'New title', /* ... */ } },
});
const snap = await client.resources.read('todo', 'task-42');
```

**3. REST (slash-delimited, coming soon):**

```
GET  /resources/todo/task-42
POST /resources/todo/task-42
```

`resourceType` and `resourceId` are restricted to `[A-Za-z0-9_-]` — no periods (would break path parsing), no slashes (would break URL parsing). ULIDs, UUIDs, and conventional slugs all fit.

### Reserved state-path prefixes

All paths below live on the Vue-reactive `store` (the alternate access point, `client`, is for method calls and non-reactive identity — see [Coding your UI § `store` vs `client`](./coding-your-ui.md#store-vs-client--what-goes-where)). The store's own top-level names are `resources`, `at`, `query` and `lmz`, and every other top-level name is the app's:

- **`store.resources.*`** — synced resource snapshots, written by the framework on every server push. `store.resources.{type}.{id}.value` holds the resource value; `store.resources.{type}.{id}.meta` holds the version (`validFrom`), change metadata, etc.
- **`store.at(target)`** and **`store.query(descriptor)`** — the store's own functions: another mesh node's entries, and a live query's result as a value ([API reference § store.query](./api-reference.md#storequery)). Assigning either throws.
- **`store.lmz.*`** — everything else framework-owned. Today: connection state (`store.lmz.connection.state`, `store.lmz.connection.connected`, `store.lmz.connection.lastConnectedAt`), public profiles (`store.lmz.profiles`), and the toasts the page shows (`store.lmz.toasts`), which an app adds to with a `push`. Future framework-meta paths land here too. The org/permission tree is not here: its nodes are resources at `store.resources._OrgNode`, read-only, changed via `client.orgTree.*`.

Every other top-level segment is yours. Common conventions:

- `store.ui.*` — transient UI state (modal open/closed, form drafts, conflict tracking, anything reactive but not synced)
- `store.app.*` — application-wide local state (active view, current user prefs, etc.)
- Anything else — completely free

The factory pre-seeds `store.ui` and `store.app` as empty objects (conveniences, not reserved — the framework never writes to them after seeding). Beyond that, the framework only touches `store.resources.*` and `store.lmz.*`. User-developers write to the rest however they want.

## Subscribe, or read once

**Subscribe to what stays on screen and can change. Read once what will not change, or will not stay.**

- **A list the page keeps showing** — the open deals, a chat's messages — is a [`subscribeQuery`](./api-reference.md#resourcessubscribequery). Every change reaches it until the page lets it go.
- **A list the page reads for a moment** — the rows of a report it prints, the history behind a finished order — is a [`query`](./api-reference.md#resourcesquery). It answers the snapshots this person may read, once, and subscribes to nothing.

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const { snapshots } = await client.resources.query({
  typeName: 'todo', nodeId: ROOT_NODE_ID, filter: { 'value.status': 'done' }, allowScan: true,
});
const titles = snapshots.map(({ value }) => value.title);   // by latest write, oldest first
```

A query read once takes the same descriptor as a subscription, and is refused for the same reasons, all but one: the cap on how many live queries a type may hold, since a read holds none. A person who cannot read the node is refused by both, with `PermissionDeniedError` naming the node. Its snapshots do not enter `store.resources`, so nothing in the page updates when one of them changes later.

## Optimistic concurrency

### What's a resource's version?

Every resource snapshot carries `meta.validFrom`: the moment, an ISO timestamp such as `2026-11-06T15:09:41.007Z`, at which the server committed the write that produced it. Every resource one transaction writes gets that transaction's moment, and no two transactions share one. The version travels with the data into your local state at `store.resources.{type}.{id}.meta.validFrom`. When your front end submits a transaction, each put, move or delete names a moment as `ifUnchangedSince`, by default the version its edit was based on.

The server uses it twice:

- **Concurrency check** — if the resource is unchanged since the moment you named, so its current `validFrom` is that moment or earlier, your write commits at a new moment. If it changed after it, another client wrote first — your transaction conflicts and the resolver fires. A moment later than the host's latest is refused with `InvalidArgumentError`.
- **Recognizing a retry** — if your prior transaction landed but you didn't get the response (network drop mid-flight, etc.) and the same write is sent again, the server recognizes it from the snapshots it wrote and answers `committed` at the moment it landed, rather than a conflict with your own write. Nothing commits twice either way.

A delete is a write like any other. It leaves a tombstone, a snapshot with `meta.deleted: true` whose `meta.validFrom` is the moment of the delete, and that is what a read of the id answers afterward. A put, move or delete that names a deleted resource is refused with the `deleted` resolution, which carries the tombstone, and is never treated as a conflict: no resolver fires, since no retry could land.

You never construct or compare versions yourself. The framework reads the cached `validFrom` from state when emitting a transaction, and adopts the moment the server answers with.

### Per-resource behavior — the `onTransactionResourceResolution` handler

Per-resource behavior is configured by registering a handler per resource type. The framework calls this handler once per resource per transaction with that resource's current `TransactionResourceResolution`. The handler does two jobs in one place — decide conflict resolutions, and react to terminal outcomes:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
client.resources.onTransactionResourceResolution('todo', (rid, resolution) => {
  switch (resolution.kind) {
    // Non-terminal: handler returns a ConflictResolverVerdict.
    case 'conflict-pending':
      return { kind: 'use-server' };                  // example: server-wins (= framework default)

    // Terminal: handler return is ignored. React however you like.
    case 'committed':         /* navigate, clear draft */ break;
    case 'use-server':        /* server's value painted; default red flash fired */ break;
    case 'human-in-the-loop': /* stash for review-later UI */ break;
    case 'validation-failed': /* surface resolution.errors */ break;
    case 'permission-denied': /* show "not authorized" */ break;
    case 'retries-exhausted': /* show error */ break;
  }
});
```

**You don't need to register a handler.** The framework has sensible defaults:

- Committed writes get a `lumenize-commit-success` class (green outline animation) on bound elements for ~1 second.
- Reverted writes (`'use-server'`, `'validation-failed'`, `'permission-denied'`, `'retries-exhausted'`) get `lumenize-conflict-revert` (red outline animation).
- `'conflict-pending'` defaults to the server-wins verdict (`{ kind: 'use-server' }`) when no handler is registered.

```css @skip-check
.lumenize-commit-success {
  animation: flash-green 1s ease-out;
}
.lumenize-conflict-revert {
  animation: flash-red 1s ease-out;
}
@keyframes flash-green {
  0%   { outline: 2px solid var(--color-success); }
  100% { outline: 2px solid transparent; }
}
@keyframes flash-red {
  0%   { outline: 2px solid var(--color-error); }
  100% { outline: 2px solid transparent; }
}
```

Register a handler when you want to override or extend the defaults — typically to merge text fields differently than server-wins, to navigate on commit, to surface validation errors next to fields, or to stash conflicts for a review-later UI.

Three conflict verdicts cover the `'conflict-pending'` branch. Each example below shows the minimum handler body needed; only the `case 'conflict-pending':` arm differs.

#### `'use-server'` verdict (the framework default — server wins)

No code needed. Without a handler (or with one that returns nothing from `'conflict-pending'`), the framework applies `'use-server'`: the user's local edit gets replaced with the server's authoritative value, and the `lumenize-conflict-revert` flash fires on bound elements.

The flash signals "your input was reverted" without any modal or prompt. Use the default for fields where the data race is rare and the cost of the user re-typing is low (enums, booleans, IDs, short labels).

#### `'use-this'` verdict — automatic merge

Return `{ kind: 'use-this', value: merged }` and the framework submits a new transaction at the server's current version with your merged value. Use for fields where the right merge can be computed without asking the user.

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
client.resources.onTransactionResourceResolution('todo', (rid, resolution) => {
  if (resolution.kind === 'conflict-pending') {
    const { local, server, base } = resolution;
    return {
      kind: 'use-this',
      value: {
        title:       local.value.title,                                                      // mine wins (short string)
        status:      server.value.status,                                                    // theirs wins (enum)
        description: textMerge(server.value.description, local.value.description, base.value.description),  // base = common ancestor (NOT server)
        assignees:   [...new Set([...local.value.assignees, ...server.value.assignees])],    // set-union by hand
      },
    };
  }
});
```

If the re-submit *also* conflicts (another client wrote again in the meantime), the handler fires again with `'conflict-pending'` and a fresh server snapshot. The chain is bounded by `maxRetries` (default 5); on cap, the resource lands at `'retries-exhausted'`.

Per-type or per-call override:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
client.resources.onTransactionResourceResolution('todo', handler, { maxRetries: 10 });
// or per-call — a map keyed by resourceId:
await client.resources.transaction(ops, { onTransactionResourceResolution: { 'task-42': handler }, maxRetries: 3 });
```

The per-call override is a **map keyed by `resourceId`**: each entry **layers in front of** its own resource's per-type handler (it does not replace it), and any resource not in the map falls through to its per-type handler automatically — so a per-call handler can't shadow a sibling it didn't name. See [API reference § Precedence](./api-reference.md#resourcesontransactionresourceresolution).

#### `'use-this'` verdict — async modal

Same verdict, async handler. Show a `<dialog>`, wait for the user's choice, return the verdict. The transaction queue parks while the handler awaits; when it resolves, the framework submits the new transaction.

Register the handler once in `nebula.ts` (after the factory call); it stashes both versions on the reactive store so the modal template can read them declaratively.

```typescript @check-example('apps/nebula/test/chromium/conflict-modal-browser.test.ts')
// nebula.ts (continuing from the bootstrap example — `client`, `store` already created)
client.resources.onTransactionResourceResolution('todo', async (rid, resolution) => {
  if (resolution.kind === 'conflict-pending') {
    const { local, server } = resolution;
    store.ui.conflict = { local, server };

    const modal = document.getElementById('conflict-modal') as HTMLDialogElement;
    const choice = await new Promise<string>((resolve) => {
      modal.addEventListener('close', () => resolve(modal.returnValue), { once: true });
      modal.showModal();
    });
    store.ui.conflict = undefined;

    return choice === 'mine'
      ? { kind: 'use-this', value: local.value }
      : { kind: 'use-server' };
  }
});
```

Put the `<dialog>` once in your root component's template (typically `App.vue`):

```vue @skip-check
<!-- App.vue — shown only the modal fragment; the rest of App.vue is your UI. -->
<template>
  <!-- ...your other markup... -->
  <dialog id="conflict-modal" class="modal">
    <form method="dialog" class="modal-box">
      <h3 class="font-bold text-lg">Someone else edited this</h3>
      <div class="mt-4 space-y-2">
        <p><strong>Your version:</strong> {{ store.ui.conflict?.local?.value?.title }}</p>
        <p><strong>Server's version:</strong> {{ store.ui.conflict?.server?.value?.title }}</p>
      </div>
      <div class="modal-action">
        <button value="mine" class="btn btn-primary">Keep mine</button>
        <button value="theirs" class="btn">Use server's</button>
      </div>
    </form>
  </dialog>
</template>
```

Stashing the conflict on the reactive `store` lets the modal template read it declaratively — closure variables would force imperative DOM updates. The `store.ui.*` prefix isn't synced; it's local-only transient state, separate from `store.resources.*`.

This resource's transaction queue parks while the modal is open. There's no artificial timeout on how long the modal can stay open — if the user takes five minutes to decide, that's fine. While the modal is open, the user can keep editing — writes to *other* resources flow through their own per-resource queues unaffected; only further writes to *this same* resource buffer behind the parked transaction (and re-submit on its resulting version).

If the new transaction *also* conflicts (someone else wrote again between the user picking and the submission landing), the handler fires again with `'conflict-pending'` and the latest server snapshot. The transaction's outcome chain stays pending across all retries.

#### `'human-in-the-loop'` verdict (non-blocking — defer to the app)

When you don't want the transaction queue parked while a conflict is pending — the user is mid-edit elsewhere, the conflict isn't urgent — return `{ kind: 'human-in-the-loop' }` and the framework hands off entirely:

- That resource's `TransactionResourceResolution` becomes `{ kind: 'human-in-the-loop', snapshot }` (handler fires again with the terminal outcome).
- Optimistic local state stays painted (the user keeps seeing what they typed).
- No new transaction submitted by the framework.
- Transaction queue unblocks immediately; subsequent writes flow without waiting.

Your app stashes the conflict somewhere and surfaces it on its own schedule. Typical pattern: a banner that shows pending conflicts, the user clicks "Review" when they're ready, your code walks the stash and submits resolution transactions.

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// nebula.ts (handler runs once at module load; alongside the factory call)
client.resources.onTransactionResourceResolution('document', (rid, resolution) => {
  switch (resolution.kind) {
    case 'conflict-pending':
      // Stash the conflict for later review. `server` is the host's copy, which the
      // tab caught up to before the handler ran.
      if (!store.app.conflicts) store.app.conflicts = {};
      store.app.conflicts[rid] = {
        resourceType: 'document',
        resourceId: rid,
        local: resolution.local,
        server: resolution.server,
      };
      return { kind: 'human-in-the-loop' };
    case 'committed':
      // The review-later submission committed: clear this conflict.
      delete store.app.conflicts?.[rid];
      break;
  }
});
```

The person reviews each stash against the moment the refusal names. `transaction` rejects with `TransactionRefusedError`, and its `latestMoment` is that moment. Save through a helper that keeps it beside each stash:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
async function save(ops) {
  try {
    await client.resources.transaction(ops);
  } catch (err) {
    if (err.name !== 'TransactionRefusedError') throw err;
    // Each op the handler stashed starts its review from this moment.
    for (const [rid, fate] of Object.entries(err.resources)) {
      if (fate.kind === 'human-in-the-loop') store.app.conflicts[rid].latestMoment = err.latestMoment;
    }
  }
}
```

A write through the store returns no Promise, so nothing hands it the refusal's `latestMoment`. Save through `save` for a type whose handler defers to a review.

The banner's Review button walks the stash and saves the person's choice for each conflict:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
async function reviewConflicts() {
  // Each op names the refusal's latestMoment, since the person reviewed the host's
  // copy as of then. The put commits unless the resource changed after it.
  const ops = {};
  for (const conflict of Object.values(store.app.conflicts ?? {})) {
    ops[conflict.resourceId] = {
      op: 'put',
      typeName: conflict.resourceType,
      ifUnchangedSince: conflict.latestMoment,
      value: await showYourReviewUI(conflict),  // app-defined
    };
  }
  // One atomic transaction. The handler clears each stash on 'committed'. On a new
  // conflict it stashes again, and `save` keeps the new moment, so the banner stays.
  try {
    await save(ops);
  } catch {
    showToast('Could not save your review. Try again?');
  }
}
```

```vue @skip-check
<!-- ConflictBanner.vue (or just folded into App.vue) -->
<script setup lang="ts">
import { store } from './nebula';
import { reviewConflicts } from './review-conflicts';  // the function above
</script>

<template>
  <div
    v-if="Object.keys(store.app.conflicts ?? {}).length > 0"
    class="alert alert-warning"
  >
    {{ Object.keys(store.app.conflicts).length }} pending conflicts.
    <button @click="reviewConflicts" class="btn btn-sm">Review</button>
  </div>
</template>
```

The handler is the single point of truth for per-resource state — conflicts stashed on entry, cleared on commit. The await-site code doesn't need to inspect per-resource outcomes; the handler already did.

#### When to use which verdict

- **`'use-server'`** — most fields most of the time. Safe default.
- **`'use-this'` (sync)** — automatic merge per field (text-merge, set-union, last-write-wins per field, etc.).
- **`'use-this'` (async)** — user must pick *right now*, framework handles submission. Modal-style UX. The most common choice for "give the user agency on a conflict."
- **`'human-in-the-loop'`** — conflicts can be deferred. Banner + review-later UX. The user keeps working uninterrupted.

#### Text fields specifically — don't leave the default

For any field a user is actively typing into (long-form text, descriptions, comments, document bodies), the framework-default `'use-server'` is the wrong choice. Here's why:

1. The user is typing into `<input v-model="store.resources.doc[id].value.body">`. Each keystroke fires an optimistic local update; the synced-state middleware debounces transaction submission.
2. While the user is mid-sentence, **another client commits a write to the same resource.** The server broadcasts the new snapshot — but the synced-state middleware **holds** the incoming snapshot while this resource has pending optimistic writes, so the input doesn't snap mid-keystroke.
3. The debounced transaction then arrives at the server with the now-stale version → conflict → the resolver sees the local state, the buffered server snapshot, and `base`.
4. Under the default `'use-server'`, the user's typing is rolled back to the other client's value **at resolution time** — held off mid-keystroke, but still lost.

This is the data race; debouncing and fanout-holding narrow it but don't resolve it. The reliable fix is text-merge. Annotate the field [`@longform`](./ontology.md#annotations), and register a handler like the one below for its type: the annotation does not register one yet. Merge every long-form field the type has in the one handler:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// textMerge is a 3-way (LCS-based) merge helper
import { textMerge } from '@lumenize/resources/frontend';

client.resources.onTransactionResourceResolution('doc', (rid, resolution) => {
  if (resolution.kind === 'conflict-pending') {
    return {
      kind: 'use-this',
      value: {
        ...resolution.server.value,                                          // start from server snapshot (keeps its other-field changes)
        body: textMerge(resolution.server.value.body, resolution.local.value.body, resolution.base.value.body),  // base = common ancestor
      },
    };
  }
});
```

For typing-into-text-fields, **custom merge is almost always the right answer**, not `'use-server'`. The framework default exists because it's safe for non-text fields (enums, booleans, IDs) and because every resource type needs *some* default. Register an explicit handler for text-bearing types.

What "right merge" looks like depends on the data:
- **Short single-line text** (titles, labels): typical pattern is `local wins` — short strings rarely have meaningful concurrent edits worth merging. `value: { ...server.value, title: local.value.title }`.
- **Long-form text** (descriptions, comments, document bodies): three-way merge — the shipped `textMerge` helper (LCS-based). It preserves non-overlapping edits but can garble overlapping ones — true conflict-free collaborative editing needs a CRDT (out of scope for now).
- **Structured content** (markdown, code): three-way merge at the line level, OR fall back to async `'use-this'` with a modal showing both versions.

Set fields (assignees, tags) typically want set-union; enums want last-write-wins (server is fine); IDs want last-write-wins (server is fine).

### Awaiting `transaction()` at the call-site

**Three nouns, one `.kind` discriminant — anchor them once:** `TransactionOutcome` = what `await transaction()` resolves with, once every op has committed; `TransactionResourceResolution` = one resource's fate within it (what the per-type handler receives, and what a refusal carries for each op); `ConflictResolverVerdict` = what you *return* from a `'conflict-pending'` resolution to steer it. Outcome and Resolution are reported *to* you; Verdict is your reply.

Two patterns, depending on whether you call `transaction()` yourself.

**Fire-and-forget** — when `v-model` triggers a transaction via the synced-state middleware, your code never calls `transaction()` directly. The framework owns the round-trip: per-type handler reacts to each resource, `onShouldRefreshUI` handles ontology-staleness, optimistic state paints regardless. No `await` to write, no `catch` to add.

**Explicit transactions** — when you call `client.resources.transaction(ops)` yourself (programmatic save, batch resolution, action handlers), `await` it in a `try`. It resolves only once every op has committed, so the line after it can assume the write landed, and it rejects for anything else ([API reference § How a call fails](./api-reference.md#how-a-call-fails)). The per-type [`onTransactionResourceResolution`](./api-reference.md#resourcesontransactionresourceresolution) handler has already reacted to each resource by the time the Promise settles:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
try {
  await client.resources.transaction(ops);
  // Every op landed (after any below-the-bucket conflict resolution). The per-type
  // handler has already fired for each resource (navigation, draft-clearing, etc.).
} catch (err) {
  // Nothing committed. err.retryable says whether a resubmit can help: a timeout or an
  // exhausted conflict → true; a permission or validation failure → absent. A refusal by
  // the host is a TransactionRefusedError, whose err.resources holds each op's fate
  // ('permission-denied' → request access via the orgTree, 'validation-failed' → fix
  // input, 'human-in-the-loop' → optimistic paint stays; the app owns the follow-up).
  if (err.retryable) showToast('Save problem — retry?');
  else if (err.name === 'TransactionRefusedError') showFates(err.resources);
  else console.error(err);
}
```

A write made offline lands in the `catch` only when the Client stops meanwhile, with the Error it stopped with, such as `LoginRequiredError` when the session ends. Otherwise it waits with no timeout running, and is sent once the Client is back. A write already sent when the connection drops waits too: it is answered on the new socket, or sent again when the host could not keep its answer, and a repeat of a write that landed is told it committed.

For most form-save flows where the per-type handler does the work, the `catch` can collapse to:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
try {
  await client.resources.transaction(ops);
} catch {
  showToast('Save problem — retry?');
}
```

The per-type handler has already done navigation / draft-clearing on `'committed'` and surfaced validation errors / not-authorized messages on `'validation-failed'` / `'permission-denied'`. The await-site is only on the hook for what the whole transaction needs.

What a transaction resolves with holds each op's `'committed'` resolution, whose `value` is what landed: a handler's merge, when one answered `'use-this'`. Most callers never read it.

Why reject, rather than resolve a kind to switch on? Studio-generated UIs are LLM-authored, and a page that forgets a check should be loud. A forgotten `catch` is an unhandled rejection in the console, where a forgotten `switch` case was a line after the `await` that ran as though the write had landed. The per-resource ends that are *normal* — `'use-server'`, `'human-in-the-loop'` — still reach the per-type handler first, which is where a page reacts to them; at the await-site they mean the value stored is not the page's, which is what the rejection says.

### Custom flash visuals

:::note[Deferred to v4]

DOM flash ships in v4 — 5.3.7 has no element-flash mechanism (it needs a binding-discovery step Vue doesn't provide for free; a compiler-injected directive is the leading v4 candidate). The `flashClass` / `flashDuration` options below are reserved so the API stays stable; they have no effect yet.

:::

Both default classes — `lumenize-commit-success` (green) on commit and `lumenize-conflict-revert` (red) on rollback — are configurable per type (once flash lands):

```js @skip-check
client.resources.onTransactionResourceResolution('todo', handler, {
  flashClass: {
    committed: 'my-success-flash',     // or null to disable framework flash on commit
    rolledBack: 'my-warn-flash',       // or null to disable framework flash on rollback
  },
  flashDuration: 1500,                 // ms
});
```

For richer UX (apply CSS to a parent, fire a JS animation, combine flash with an alert), the handler's `'conflict-pending'` branch receives a `context.bindings` map of DOM elements bound to each path under the resource:

```js @skip-check
client.resources.onTransactionResourceResolution('todo', (rid, resolution) => {
  if (resolution.kind === 'conflict-pending') {
    // resolution.context.bindings is Map<path, HTMLElement[]>
    // (deferred-post-5.3.7 — empty Map in 5.3.7; see api-reference.md § Handler bindings)
    resolution.context.bindings.forEach((els, path) => {
      els.forEach(el => el.closest('.card')?.classList.add('alert-conflict'));
    });
    return { kind: 'use-server' };
  }
});
```

The default flash still fires unless `flashClass: null` was set at registration.
