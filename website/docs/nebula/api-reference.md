---
title: API reference
description: API surface for @lumenize/resources/frontend and the NebulaClient resources namespace.
---

# API reference

This page is the contract for the `@lumenize/resources/frontend` factory + NebulaClient `resources` namespace. Every signature mentioned in [Coding your UI](./coding-your-ui.md) resolves to a section here. Conceptual explanations live there; this page is the lookup.

## Status legend

Each surface below carries one tag describing its provenance. The tags captured the **as-of-5.3.7-v1** state and the contract for what 5.3.7-v3 would implement; v3 has since shipped them — the surfaces below now live in `packages/resources/src/frontend/` + NebulaClient (`packages/resources/src/nebula-client.ts`).

- **`implemented-in-spike`** — validated in the Vue-in-DOM spike, then ported to `packages/resources/src/frontend/` in v3. (The spike — `apps/nebula/spike/vue-factory/` — was removed after the port, in 5.3.7/P11.)
- **`new-in-v3`** — the spike didn't cover this; v3 designed and implemented it.
- **`deferred-post-5.3.7`** — referenced for completeness but explicitly NOT shipping in 5.3.7 (v4/post-demo). These do not exist yet.

## Summary

| Surface | Tag | Section |
| --- | --- | --- |
| How a call fails: what a method rejects with, and when a retry helps | new-in-v3 | [How a call fails](#how-a-call-fails) |
| `createNebulaClient(config)` | new-in-v3 | [createNebulaClient](#createnebulaclient) |
| `client.resources.subscribe(rt, rid)` | implemented-in-spike | [resources.subscribe](#resourcessubscribe) |
| `client.resources.createAndSubscribe(rt, rid, nodeId, value)` | new-in-v3 | [resources.createAndSubscribe](#resourcescreateandsubscribe) |
| `client.resources.unsubscribe(rt, rid)` | implemented-in-spike | [resources.unsubscribe](#resourcesunsubscribe) |
| Queries: which call answers the current, the deleted, the latest or every snapshot, and what each reads | new-in-v3 | [Queries](#queries) |
| `client.resources.subscribeCurrent(query)`, `subscribeLatest`, `subscribeDeleted` (a live list) | new-in-v3 | [resources.subscribeCurrent](#resourcessubscribecurrent) |
| `client.resources.read(rt, rid, options?)` | implemented-in-spike | [resources.read](#resourcesread) |
| `client.resources.queryCurrent(query)`, `queryLatest`, `queryDeleted` (a list, read once) | new-in-v3 | [resources.queryCurrent](#resourcesquerycurrent) |
| `client.resources.querySnapshots(query)` (every snapshot, a type's history, read once) | new-in-v3 | [resources.querySnapshots](#resourcesquerysnapshots) |
| `client.resources.transaction(ops, options?)` | implemented-in-spike (single-resource happy path); new-in-v3 (per-resource outcomes, the refusal, multi-resource) | [resources.transaction](#resourcestransaction) |
| `client.resources.onTransactionResourceResolution(rt, handler, options?)` | new-in-v3 (replaces shipped `onETagConflict`) | [resources.onTransactionResourceResolution](#resourcesontransactionresourceresolution) |
| `client.resources.transactionDebounce(rt, opts)` (runtime override) | new-in-v3 | [resources.transactionDebounce](#resourcestransactiondebounce) |
| `client.dispose()` | new-in-v3 | [client.dispose](#clientdispose) |
| `client.logout()` | new-in-v3 | [client.logout](#clientlogout) |
| `client.orgTree.*` (org/permission tree changes, and two reads) | new-in-v3 | [client.orgTree](#clientorgtree) |
| org/permission tree at `store.resources._OrgNode` (read-only resources) | new-in-v3 | [The tree's nodes](#orgnode) |
| `client.resources.permissionAt(nodeId)` (the permission a person holds at a node) | new-in-v3 | [resources.permissionAt](#resourcespermissionat) |
| `client.at(target)` (another mesh node's resources and tree, by tier or address) | new-in-v3 | [client.at](#clientat) |
| `store.queryCurrent(descriptor)`, `queryLatest`, `queryDeleted` (a live list as a value) | new-in-v3 | [store.queryCurrent](#storequerycurrent) |
| `store.at(target)` (another mesh node's entries, live) | new-in-v3 | [store.at](#storeat) |
| `ROOT_NODE_ID` (sentinel UUID) constant | new-in-v3 | [The tree's nodes](#orgnode) |
| The store's own top-level names (`resources`, `at`, `queryCurrent`, `queryLatest`, `queryDeleted`, `lmz`) | implemented-in-spike | [Reserved state paths](#reserved-state-paths) |
| `store.lmz.connection.{state, connected, lastConnectedAt, batchesCutOff}` | implemented-in-spike | [lmz.connection](#lmzconnection) |
| `client.resources.invite(invitees)` (a person onto one node or several, at a permission each) | new-in-v3 | [resources.invite](#resourcesinvite) |
| `client.invite(scope, invitees)` (a person into a scope) | inherited from `MeshClient` | [client.invite](#clientinvite) |
| `client.subscribeProfile(id)` (+ auto-subscribe on read) | new-in-v3 | [subscribeProfile](#subscribeprofile) |
| `client.patchMyProfile(patch)` (a merge patch: `null` removes a field) | inherited from `MeshClient` | [patchMyProfile](#patchmyprofile) |
| `client.chats.open(others)` (the chat of this person, the people named and the app's agent) | new-in-v3 | [client.chats](#clientchats) |
| `client.personaAddress(slug)` (a dev workspace's page only) | new-in-v3 | [personaAddress](#clientpersonaaddress) |
| `client.resources.resetDevData()` (a dev workspace only) | new-in-v3 | [resources.resetDevData](#resourcesresetdevdata) |
| `client.resources.files.upload(file, { nodeId })` and `files.url({ id, validFrom }, file, options?)` (a file a version of a resource holds) | new-in-v3 | [resources.files](#resourcesfiles) |
| `store.lmz.profiles[profileId].value.{name, nickname, picture}` | new-in-v3 | [store.lmz.profiles](#lmzprofiles) |
| `displayNameOf(store, profileId)` (the name to show for a person or an agent) | new-in-v3 | [store.lmz.profiles](#lmzprofiles) |
| `store.lmz.toasts`, the toasts a page shows | new-in-v3 | [Coding your UI § Toasts](./coding-your-ui.md#toasts) |
| `client.subscribeCurrentSubscribers(query)` (a current list's roster, on its handle) | new-in-v3 | [subscribeCurrentSubscribers](#subscribecurrentsubscribers) |
| `textMerge(server, local, base)` helper | new-in-v3 | [textMerge](#textmerge) |
| Handler `context.bindings` arg | deferred-post-5.3.7 | [Handler bindings](#handler-bindings) |
| `TransactionOutcome` (what `transaction()` resolves with) and `TransactionRefusedError` (what it rejects with when the host refused) | implemented-in-spike (`'committed'` shape); new-in-v3 (the refusal and its per-op fates) | [TransactionOutcome](#transactionoutcome) |
| `TransactionResourceResolution` discriminated union (per-resource, what the handler receives) | new-in-v3 | [TransactionResourceResolution](#transactionresourceresolution) |
| `ConflictResolverVerdict` (what the handler returns for `'conflict-pending'`) | implemented-in-spike (under old `ConflictResolution` name) | [ConflictResolverVerdict](#conflictresolververdict) |
| `Snapshot` / `SnapshotMeta` (what reads, subscribes, and store entries hold) | implemented-in-spike (`meta.mimeType` new-in-v3) | [Snapshot](#snapshot) |
| `client.claims` (inherited JWT payload) | inherited from `MeshClient` | [client.claims](#clientclaims) |

## How a call fails {#how-a-call-fails}

**A method that returns a Promise resolves only when it did what its name says, and rejects with an `Error` for anything else.** `transaction` resolves once every op has committed, `ensureNode` once the node is there, and `read` with the snapshot, or with `null` for an id nothing holds. So the line after the `await` can assume the work was done, and one `try` sees every failure:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
try {
  await client.resources.transaction(ops);
  goToNextStep();             // every op has landed
} catch (err) {
  if (err.retryable) showToast('Could not save. Try again?');
  else showRefusal(err);      // err.name says which kind, as the table below lists
}
```

- **No method throws at the call.** An argument the Client refuses, a query it cannot run, a Client built with no ontology version: each rejects the Promise the call returned, or a handle's `ready` or `snapshot`. Such a handle holds nothing and sends nothing.
- **A subscription is refused as a one-time read is.** For someone who cannot read the node, `subscribe` rejects its `snapshot`, and `subscribeCurrent`, `subscribeLatest` and `subscribeDeleted` reject `ready`, each with `PermissionDeniedError` naming the node. A subscription that loses `read` after it was made ends: its handle's `readError` holds the same Error, and `onChange` fires once. A later grant does not bring it back, so the page subscribes again, as a reload does.
- **A write made offline waits.** A transaction made while `store.lmz.connection.connected` is `false` stays pending with no timeout running, and is sent once the Client is back. Show the connection state from [`store.lmz.connection`](#lmzconnection). One already sent when the connection drops waits too: it is answered on the new socket, or sent again when the host could not keep its answer, and a repeat of a write that landed is told it committed. Only a stop of the Client ends the wait, and the write then rejects with the Error the Client stopped with, such as `LoginRequiredError` when the session ends.
- **A read or an `ensureNode` sent before the connection drops is sent again.** The host keeps a Client's answers for a few seconds after its socket goes. So `read`, each `query…` call and `ensureNode` go again on the new socket, and each resolves with the first answer to arrive. After a lost answer that is the repeat's, so an `ensureNode` whose node the first send made resolves with `created: false`. Each still rejects with `TimeoutError` when 30 s pass from its first send with no answer.
- **Tell one Error from another by `err.name`, never by `instanceof`.** An Error from the host crosses the wire with its name and its fields, but not its class.
- **Read an Error's own fields through its guard.** A `readError` or a caught `err` is typed `Error`, so the type check refuses `err.nodeId` after a check of `err.name`. `isPermissionDeniedError(err)`, `isNodeNotFoundError(err)` and `isTransactionRefusedError(err)`, from `@lumenize/resources/frontend`, check the name and the fields, and let the code read them.
- **`err.retryable` is `true` when the same call may succeed later with nothing changed,** and absent otherwise. A refusal for a permission, a value or a version carries none, since a repeat would be refused again.

| `err.name` | When | `retryable` |
| --- | --- | --- |
| `TransactionRefusedError` | A transaction ended without committing. `err.resources` holds each op's [fate](#transactionresourceresolution) by resource id, such as `{ kind: 'permission-denied', nodeId, permission }`, and `{ kind: 'sibling-refused' }` for a sound op that another op of the batch sank. | `true` only when every op that did not commit is `retries-exhausted` or `sibling-refused` |
| `PermissionDeniedError` | The call needs a permission you do not hold: a `read` or a one-time query of a node you cannot read, a tree change without `write` or `admin`. `err.nodeId` and `err.tier` say which node and permission to ask for. | — |
| `NodeNotFoundError` | The call names a node the tree does not hold, a deleted node included. `err.nodeId` names it. | — |
| `SlugTakenError` | `ensureNode`, `renameNode` or a move asks for a slug a sibling already has. | — |
| `InvalidArgumentError` | The Client or the host refuses an argument: an empty label, an id that is no UUID, an op a [platform type](#platform-types) does not allow in a transaction, such as any op on `_OrgNode`, a type name starting with `_` that names no platform type, a type of the app's named by a Client built with no ontology version, an `update` on a resource the page never subscribed to with no `ifUnchangedSince`, an `undelete` of a resource that is not deleted, or an `ifUnchangedSince` later than the host's latest moment. `err.code` names the refusal where it has a code, as a picture upload's `too_large` does. | — |
| `QueryError` | A query that cannot run, such as a filter no index can look up. Its message says what to change. | — |
| `OntologyStaleError` | The page was built against an ontology version the host is not running. When the host named another version, `onShouldRefreshUI` has already run, and by default it reloads the page. | — |
| `NoOntologyInstalledError` | The workspace has no ontology yet, so there is no type of the app's to read or write. | — |
| `TimeoutError` | No answer came in time: 10 s for a transaction while connected, and 30 s for any other call once sent, connected or not. **The call may or may not have run.** Repeating a `transaction` or an `ensureNode` is harmless: a repeat of a write that landed is told it committed, and `ensureNode` finds the node it made. Repeat an app's own `@mesh()` method only once it is idempotent, and never repeat `invite`, which sends its email again. | `true` |
| `NetworkError` | An HTTP call, such as a picture upload, got no response, or the session could not be refreshed. | `true` |
| `QuotaExceededError` | A limit was reached: 1000 calls waiting to leave while the socket is down, or the host's 200 live queries for a type at one node. | `true` for the waiting calls, which leave once the socket is back; absent for the live queries |
| `AbortError` | The Client was stopped while the call waited, or the call's `AbortSignal` fired. | — |
| `LoginRequiredError` | The session has ended, and the person has to sign in again. The Client has stopped: each call waiting on it rejects with this, a write held offline included, and so does each call made before it connects again. | — |
| `HostDeletedError` | The scope the page belongs to was deleted. The Client does not reconnect, so each call waiting on it rejects with this, and so does each later one. | — |
| `OutOfSyncError` | The page could not catch up with the host: three batches in a row failed, each timed out or refused while connected. The Client has stopped as it does for `LoginRequiredError`, and `store.lmz.connection.stoppedWith` holds this Error. The platform adds a toast with a reload button, so a page need not show one; loading the page again starts a fresh Client. | — |

A rejection no code catches is an unhandled rejection, which the browser's console shows, so a forgotten `catch` is loud rather than silent.

## `createNebulaClient` {#createnebulaclient}

**Tag**: `new-in-v3`

```typescript @skip-check
function createNebulaClient(config: NebulaClientConfig): {
  client: NebulaClient;
  store: Record<string, any>;
  ready: Promise<void>;
  use: (middleware: Middleware) => () => void;
  dispose: () => void;
};
```

Wraps a `NebulaClient` with a Vue-reactive store and a middleware chain. The factory **captures the client's current connection state at creation** (replay) and then tracks transitions via its observer — so registration order doesn't matter and `store.lmz.connection.*` is correct even if the client already advanced past its initial `connecting` transition. (`store.lmz.connection.*` is cosmetic UI status only — not an authorization boundary; authorization is enforced server-side on every operation. `ready` and `client.claims` only control what UI renders.)

### Config

`NebulaClientConfig` extends [`MeshClientConfig`](/docs/mesh/lumenize-client) (minus `refresh`, with `platformOrigin` required) with these additional fields. **No field names a scope**: the client takes its scope from its first token's `aud`, which the platform host's refresh mints for the page's host, and a call made before that token arrives waits for it. In a browser **every field auto-detects** from the page; they stay configurable as escape hatches for admin/scripting callers (headless tests, server-side tooling) where there's no page.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `ontologyVersion` | `string` | injected | The ontology version this page was built against. Auto-attached to every `resources.*` call, and the host runs an op only at the version it has installed. It arrives in the server-injected `<meta name="nebula-scope">`, which the scaffold reads — there is no build-time substitution. **Absent until a build lands an ontology**, and that is fine: the client still connects, authenticates and renders, and holds its tree. Only a `resources.*` call naming one of the app's types rejects, with `InvalidArgumentError`. An app that uses no resources never needs one. |
| `baseUrl` | `string` | `window.location.origin` | The page whose host is the client's scope, e.g. `https://tenant-a.app.acme.lumenize.dev`; its socket connects at `/gateway/` there. Specify only for admin/scripting use. |
| `platformOrigin` | `string` | from the page | The platform host, where the client refreshes: `POST {platformOrigin}/auth/refresh-token` with `credentials: 'include'` and no body. Defaults to the platform host of the deployment the page's `<meta name="lumenize-origin">` names, at the page's own port. |
| `parentOrigin` | `string` | from the page, in a frame | The origin of the Studio that frames this page. A framed page posts `lumenize:login-required` there instead of navigating when it needs a login; it posts `lumenize:loaded` there, once as it loads and again in answer to each reload request; it obeys a reload request only from its parent at this origin; and on a `dev` workspace's page it runs code its parent posts from this origin (`lumenize:run`), which is how Studio's agent works in a tab. Defaults, in a frame only, to the `parentOrigin` the serving layer put in `nebula-scope`; with neither, a framed page posts nothing and answers nothing. |
| `onShouldRefreshUI?` | `(info: OntologyStaleInfo \| BuildStaleInfo) => void` | `() => window.location.reload()` | Invoked when the page is on an old build. The host naming an ontology version other than this page's hands it an **`OntologyStaleInfo`**; in a page Studio frames, Studio asking the frame to reload for a build other than the one it runs hands it a **`BuildStaleInfo`** (`{ clientVersion: string; currentVersion: string; reason: 'build-stale' }`, the build version in the page's `nebula-scope` meta and the one `.dev` serves; exported beside `OntologyStaleInfo`). Studio's Reload button skips the hook, since the person asked. The arg type **`OntologyStaleInfo`** (`{ clientVersion: string; currentVersion: string; reason: 'ontology-stale' }`) is exported from `@lumenize/resources/frontend`. The awaited call rejects as well, with an `OntologyStaleError` carrying the same two versions, once the hook has run. Default reload fetches the new bundle. Pass a custom function for "new version available" UX (banner, save-first prompt, etc.). **To opt out, pass an explicit no-op `() => {}`; omitting it keeps the default reload** (a stray `null` is coerced to the default too — there is no "disable" sentinel, by design). The client calls it at most once from one version to another in a tab, whichever function you pass: it records in `sessionStorage` the version it reloaded for and the version the page ran, so a reload that lands on the same old version does not loop, while the next version reloads again, and so does a return to an earlier version from a page that has since moved. A stale answer naming this page's own version, or none, never calls it: the client restores its subscriptions after an install or a wipe, and otherwise rejects the op with `OntologyStaleError`. |
| `personaMailDomain` | `string` | from the page | Where this deployment's personas receive mail, which [`client.personaAddress`](#clientpersonaaddress) spells an address at. Read from `nebula-scope` on a `dev` workspace's page, the only page that has one. |
| `unsubscribeGraceMs` | `number` | `2000` | Grace period (ms) between binding-refcount reaching zero and `client.resources.unsubscribe` firing. New bindings inside the window cancel the pending unsubscribe. |

### Return shape

| Field | Type | Description |
| --- | --- | --- |
| `client` | `NebulaClient` | Lower-level API. Use for explicit subscriptions, reads, transactions, resolver registration. |
| `store` | `Record<string, any>` | Vue-reactive Proxy. Reads inside a component's `setup()` auto-subscribe to the resources they touch (refcounted, grace-period-aware). Writes under `store.resources.<rt>.<rid>.value.*` flow through the synced-state middleware → optimistic apply + debounced transaction submission. Seeded with `resources`, `lmz` (`connection`, `profiles`, `toasts`), and empty `ui` / `app` objects. |
| `ready` | `Promise<void>` | **Resolves** after the first successful connection — the initial token refresh has completed and `client.claims` is populated. Studio's bootstrap top-level-awaits it, so components in Studio-generated apps always render with claims present (see [client.claims](#clientclaims)). **Rejects** with a `LoginRequiredError` (mesh's existing terminal-auth signal, also delivered via the `onLoginRequired` hook — there is no separate `AuthRequiredError`) on *terminal* auth failure (no valid session — e.g. the refresh endpoint returns 401 for a logged-out visitor). By then the factory's default `onLoginRequired` has acted: a top-level page goes to the platform host's login with `return_to` naming it, and a framed page posts to its parent instead. It stays **pending** through *transient* failures (network blips, server restarts), which the client retries with backoff — so a flaky connection shows a loading state, not an error. The bootstrap waits forever after a rejection, so a page with no session never mounts its app and no component runs without `client.claims`. |
| `use(middleware)` | `(mw: Middleware) => () => void` | Register an additional middleware. Returns a deregistration function. Synced-state middleware is always-on; user-supplied middleware layers on top. |
| `dispose()` | `() => void` | Same as [`client.dispose()`](#clientdispose): flush pending debounced writes, clear refcount + pending-unsubscribe timers, dispose internal scopes, and disconnect the underlying `MeshClient` WebSocket. |

### Example

The Studio-generated `nebula.ts` in a browser app:

```typescript @check-example('apps/nebula/container/app/src/nebula.ts')
// nebula.ts (the scaffold). The page names no scope: the client takes it from its first
// token. `ontologyVersion` arrives in the server-injected `<meta name="nebula-scope">`,
// and is absent until a build lands an ontology — a resource-free app boots without one.
const { ontologyVersion } = readInjectedScope();

// With no session, the factory sends a top-level page to log in and brings it back here, and a
// page framed in Studio tells Studio instead; `ready` rejects either way.
export const { client, store, ready } = createNebulaClient({ ontologyVersion });

// Top-level await: main.ts (and every component) imports this module, so the app mounts
// only after the first connection — client.claims is populated before any component
// renders. See § client.claims. With no session the factory has already acted on it, and
// this module never finishes loading, so the app never mounts.
await ready.catch(() => new Promise<never>(() => { /* never settles */ }));
```

All other fields auto-detect: `baseUrl` from `window.location.origin`, `platformOrigin` from the page's `lumenize-origin` meta, `parentOrigin` (in a frame) from `nebula-scope`, and `onShouldRefreshUI` from the default reload.

Admin/scripting form with all overrides explicit:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const { client, store } = createNebulaClient({
  baseUrl: 'https://tenant-a.app.acme.lumenize.dev',   // the page whose scope the client works in
  platformOrigin: 'https://platform.lumenize.dev',     // where its session lives
  ontologyVersion: 'v42',
  onShouldRefreshUI: () => {},    // opt out of auto-reload (null/undefined both KEEP the default reload)
});
```

See [Coding your UI § Building your UI on top of Resources](./coding-your-ui.md#building-your-ui-on-top-of-resources) for how `nebula.ts` fits into the Studio-managed bootstrap, and [tasks/nebula-studio.md § Bootstrap files](https://github.com/lumenize/lumenize/blob/main/tasks/nebula-studio.md) for what Studio scaffolds.

## `client.resources.subscribe` {#resourcessubscribe}

**Tag**: `implemented-in-spike` (return shape reshaped in v3 — now a `Disposable` handle for `using`-compatible scope binding).

```typescript @skip-check
subscribe(resourceType: string, resourceId: string): ResourceSubscription;

interface ResourceSubscription extends Disposable {
  /** Resolves on the first server answer for `(rt, rid)`: the snapshot, or `null` for an id
   *  nothing holds yet, whose create is then pushed. Later updates write through to bound state
   *  but do not re-resolve it. Rejects for a resource you cannot read (`PermissionDeniedError`),
   *  a wrong type, or an argument the Client refuses (see How a call fails). */
  readonly snapshot: Promise<Snapshot | null>;
  /** The `PermissionDeniedError` the subscription ended with once you lost `read`; absent while it is alive. */
  readonly readError?: Error;
  /** Fired once, when the subscription ends. */
  onChange(cb: () => void): void;
  /** Manual unsubscribe; equivalent to leaving a `using` scope. */
  [Symbol.dispose](): void;
}
```

Returns at once. The subscription joins the tab's next batch, whose answer writes the host's row and brings the **initial snapshot**, exposed on `.snapshot`.

### When you cannot read it

A subscriber without `read` on the resource's node is **refused**. Its `.snapshot` rejects with `PermissionDeniedError`, whose `nodeId` names the node. The store entry says the same: `store.resources.<rt>[rid].readError` is that Error, and the entry has no `value` or `meta`, so a `v-model` bound to it submits nothing. There is no `meta.validFrom` to submit against.

A subscription that loses `read` after it was made **ends**. The revoke shows at the resource's next update: the handle's `readError` and the store entry's `readError` fill in, `value` and `meta` go, and `onChange` fires once. A later grant does not bring it back. The page gets the value again by subscribing again, as a reload does. Show the refusal and offer to ask for access, as for a [query](#show-the-refusal-and-offer-to-ask).

### An id nothing holds yet

A subscribe to an id nothing holds yet is **alive**. Its `.snapshot` resolves `null`, as [`read`](#resourcesread) does, and the store entry `store.resources.<rt>[rid]` reads `null`. When someone creates that id, the create is pushed to the subscription and replaces the `null`. The check that you can read it runs then, at the node the create names, so a create you cannot read ends the subscription as above. A deleted resource is not absent: its subscribe answers the tombstone, with `meta.deleted: true`. To create a resource and start observing it in one step, use [`createAndSubscribe`](#resourcescreateandsubscribe).

If a pending subscribe for the same `(rt, rid)` already exists, the new handle's `.snapshot` piggybacks on that pending settlement instead of issuing a duplicate request. `[Symbol.dispose]()` decrements per-handle; the underlying server-side subscription releases when the last handle disposes (mirrors auto-subscribe's refcount-with-grace). A handle taken synchronously in a component's setup is disposed when the component unmounts, and so is every other subscribe handle on this page. One taken outside a component, or after an `await` in setup, is yours to dispose ([Coding your UI](./coding-your-ui.md)).

### Idiomatic usage with `using`

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
{
  using sub = client.resources.subscribe('todo', 'task-42');
  const snap = await sub.snapshot;            // wait for initial fanout if you care
  // ... work with the resource ...
}                                              // auto-unsubscribes here
```

### Manual control (subscribe and unsubscribe in different places)

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// Some setup code:
client.resources.subscribe('todo', 'task-42');                  // handle discarded; subscription stays live

// Some teardown code, possibly elsewhere:
client.resources.unsubscribe('todo', 'task-42');                // standalone API
```

**Typical usage**: rarely called directly. Most subscriptions happen via auto-subscribe (reading from the store inside a Vue component triggers `subscribe` on the underlying client). Call explicitly only when subscribing to a resource the UI doesn't yet bind to — warming a cache before navigation, scripting, headless tests. The `using` form is the idiomatic explicit pattern; the standalone `unsubscribe` is for cases where the subscribe and release sites legitimately differ.

**TypeScript requirement**: `Disposable` and the `using` keyword are ES2023 / TypeScript 5.2+. Studio-generated tsconfig includes the needed `lib: ["ESNext"]` or equivalent.

## `client.resources.createAndSubscribe` {#resourcescreateandsubscribe}

**Tag**: `new-in-v3`.

```typescript @skip-check
createAndSubscribe(
  resourceType: string,
  resourceId: string,
  nodeId: string,
  value: unknown,
): ResourceSubscription;
```

The ergonomic form of the **create-then-subscribe** pattern: this method sequences a `create` [transaction](#resourcestransaction) followed by a `subscribe`, client-side, so you get one call and a `using`-compatible handle. A plain [`subscribe`](#resourcessubscribe) sent first would resolve `null` and then hear the create. Returns the [`ResourceSubscription`](#resourcessubscribe) **synchronously** (refcount + `[Symbol.dispose]()` behave exactly as `subscribe`); the underlying server subscribe is deferred until the create commits, so `.snapshot` resolves with the **freshly-created snapshot**.

If the create does **not** commit (the resource already exists, or a permission / validation failure), `.snapshot` **rejects** with the transaction's own Error, such as `TransactionRefusedError` — use plain `subscribe` for a resource that already exists. Disposing the handle before the create lands cancels the pending subscription (the already-submitted create is not unwound). It routes to the active scope's Star binding like every other resource call (so it works against a dev Star too).

```typescript @check-example('apps/nebula/test/test-apps/baseline/nebula-client-create-and-subscribe.test.ts')
using sub = client.resources.createAndSubscribe('Todo', rid, TODOS_NODE_ID, { title: 'made', done: false });
const snap = await sub.snapshot;
```

## `client.resources.unsubscribe` {#resourcesunsubscribe}

**Tag**: `implemented-in-spike`

```typescript @skip-check
unsubscribe(resourceType: string, resourceId: string): void;
```

Unsubscribe from a resource. Fire-and-forget. Server drops the subscriber row.

**Equivalent to calling `[Symbol.dispose]()` on the matching [`ResourceSubscription`](#resourcessubscribe) handle.** Use this standalone form when the subscribe and unsubscribe sites legitimately differ (a parent component subscribes; an unrelated event handler later unsubscribes). When subscribe and unsubscribe live in the same scope, prefer `using` — see [`subscribe`](#resourcessubscribe) for the idiomatic form.

Auto-subscribe handles the common case (component unmount → grace period → unsubscribe). Call explicitly only when you subscribed explicitly.

## Queries {#queries}

**Tag**: `new-in-v3`

A query reads the resources of one type, under one node of the [org tree](./access-control.md), that match a filter. Every query call runs the same read. Each adds a clause to your filter, and the clause picks which snapshots of a resource the call answers:

| Call | The clause it adds | What it answers | What it reads |
|---|---|---|---|
| `queryCurrent`, `subscribeCurrent` | `{ 'meta.latest': true, 'meta.deleted': false }` | each resource that is not deleted | the index entries of the resources it answers |
| `queryDeleted`, `subscribeDeleted` | `{ 'meta.latest': true, 'meta.deleted': true }` | each deleted resource, as its tombstone | the index entries of the deleted resources, one for each however often it was deleted |
| `queryLatest`, `subscribeLatest` | `{ 'meta.latest': true }` | each resource's latest snapshot, a tombstone or not | the index entries of both |
| `querySnapshots` | none | every snapshot of every resource: its history | every snapshot of the type the host holds, unless the filter names `resourceId` or `'meta.latest': true` |

- **A `query…` call reads once, and a `subscribe…` call holds the list live.** [`queryCurrent`](#resourcesquerycurrent) and [`subscribeCurrent`](#resourcessubscribecurrent) document each pair, and [`querySnapshots`](#resourcesquerysnapshots) has its own section.
- **A page shows a list through the store:** [`store.queryCurrent`](#storequerycurrent), `store.queryLatest` or `store.queryDeleted`. The store subscribes and lets go for you. It holds each resource's latest snapshot and no history, so it has no `querySnapshots`.
- **A filter that names a path its call's clause fixes is refused,** wherever the path stands, inside `$or` too. The `QueryError` names the call to use: `queryCurrent` with `{ 'meta.deleted': true }` names `queryDeleted`. `querySnapshots` fixes nothing, so it takes every path.
- **Every condition of a filter tests the same snapshot.** On a tombstone, `'value.amount'` is the amount the Deal held when it was deleted, `'meta.validFrom'` is when it was deleted, and `'meta.recordedClaims.sub'` is who deleted it.
- **A read answers every resource as it stood when the read began.** A large result arrives in pages, and a write that lands between two pages changes nothing in a later page. A subscriber hears of that write by its own message, so its list ends right.

## `client.resources.subscribeCurrent`, `subscribeLatest` and `subscribeDeleted` {#resourcessubscribecurrent}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/client-resources.ts')
subscribeCurrent: (query: QueryDescriptor): QuerySubscription
// ...
subscribeLatest: (query: QueryDescriptor): QuerySubscription
// ...
subscribeDeleted: (query: QueryDescriptor): QuerySubscription
```

Subscribe to a **live query**: the resources of one type, under one node, that match a filter, kept current as resources are created, changed, deleted and undeleted. `subscribeCurrent` holds the resources that are not deleted, `subscribeDeleted` the deleted ones as their tombstones, and `subscribeLatest` both. The handle holds the whole result, each resource's value included, and a change reaches it as a patch of just what changed. It returns at once (the client computes the query's hash itself), so the result arrives asynchronously: `await handle.ready`.

```typescript @check-example('packages/resources/src/query-hash.ts')
interface QueryDescriptor {
  typeName: string;      // the type being matched, e.g. 'Deal'
  nodeId: string;        // the node to read under, and every node beneath it
  filter?: Filter;       // which of them, e.g. { 'value.stage': 'open', 'value.amount': { $gt: 1000 } }; left out, all of them
  allowScan?: boolean;   // read every resource of the type under the node; see "A query needs an index" below
}
```

**The node** is where the query reads: what sits at it, and at every node beneath it along every parent a node has. A caller is checked once, for `read` at that node, and reads every result or none of them: one who cannot read it is refused with `PermissionDeniedError` naming the node. Query a list at the node its resources are created under. A query that names no node is refused with a `QueryError`, *A query names the node it reads under as nodeId: \{ typeName: 'Deal', nodeId, filter \}*, and one naming a node the tree does not hold with a `NodeNotFoundError`, *The node 7c1e… is not in this tree, so no query can read under it*.

**A type holds at most 200 different live queries at one node.** Every page subscribed to the same query counts once, whichever call opened it, and a 201st is refused with a `QuotaExceededError`, *Deal already has 200 different live queries at this node, which is the most a type may have at one node. Filter one of them further in the page*. Filtering in the page, over a list the query already holds, keeps the count down.

**A page holds at most 1,000 subscriptions at one mesh node**, resources by id and lists together. The next one is refused in the page before anything is sent, with a `QuotaExceededError`, *A page holds at most 1000 subscriptions at one mesh node. Dispose of one before subscribing to another*. A subscribe of a resource or a list the page already holds adds nothing, so it is never refused.

**The filter** is an object of paths and conditions, MongoDB-style. Several paths are ANDed.

**A path is where the page reads the same thing in a snapshot.** A page reads a Deal's stage at `entry.value.stage` and the moment it was last written at `entry.meta.validFrom`, so a filter names them `'value.stage'` and `'meta.validFrom'`. Every key starts `value.` or `meta.`, or is an operator. A bare `stage` is refused, by the type check when the app is built and by the host, with a message that says to write `'value.stage'`.

| Condition | Meaning |
|---|---|
| `{ 'value.stage': 'open' }` | equals. A relationship field compares to the related resource's id: `{ 'value.owner': personId }`. |
| `{ 'value.amount': { $gt: 1000, $lte: 5000 } }` | `$gt`, `$gte`, `$lt`, `$lte` on a number, a string or a `Date`. |
| `{ 'value.stage': { $gte: 'open' } }` | the same four on a union of string literals, by the order the ontology declares its values in. With `stage: 'lead' \| 'open' \| 'won'` this selects `open` and `won`. |
| `{ 'value.stage': { $in: ['open', 'won'] } }` | any of a list; `$nin` is none of it. |
| `{ 'value.stage': { $ne: 'won' } }` | not equal. |
| `{ 'value.due': { $exists: true } }` | the field holds a value. `{ 'value.due': null }` and `$exists: false` select resources where it does not. |
| `{ 'value.title': { $startsWith: 'Ac' } }` | also `$endsWith` and `$contains`, on a string field. Case-sensitive. |
| `{ 'value.address.city': 'Raleigh' }` | a field inside an inline object, by a dotted path. |
| `{ 'meta.validFrom': { $gt: since } }` | what was written after a moment, an ISO string such as `'2026-12-01T00:00:00.000Z'`. |
| `{ 'meta.recordedClaims.act.sub': 'agent:lumenize' }` | a claim the write was recorded under: here, what the agent wrote for a person. |
| `{ $or: [f1, f2] }` | also `$and`, `$nor`, and `$not: f`. |

**A snapshot's own paths.** Beside a value's fields, a filter can name these:

| Path | Type | What it says of the snapshot |
|---|---|---|
| `meta.validFrom` | moment | when it was written |
| `meta.validTo` | moment | when it closed: the end of time while it is open, and its own `validFrom` on a tombstone |
| `meta.deleted` | boolean | it is a tombstone |
| `meta.latest` | boolean | it is its resource's latest snapshot |
| `resourceId` | id | whose snapshot it is. It has no prefix, and takes equality and `$in` |

A filter can also name `meta.nodeId`, `meta.typeName` and `meta.ontologyVersion`, and the fields of `meta.recordedClaims`, which holds who wrote the snapshot: `sub`, `profileId`, `aud`, `access.authScope`, `access.scopeAdmin`, and the `act` chain, each link with a `sub`, a `profileId` and the next `act`. Each compares as its own type, as a value's field does: `{ 'meta.recordedClaims.access.scopeAdmin': true }` matches and `1` is refused, as is a field the claims do not have. Those types are the platform's `_SnapshotMeta`, declared in `src/ontology/_platform.d.ts` beside `_OrgNode` and compiled into your ontology with your own types. A filter follows the `act` chain a few links down, and refuses a path deeper than the ontology does. `scopeAdmin` is left out of the claims when it is not true, so a write by someone who was no admin is `{ 'meta.recordedClaims.access.scopeAdmin': { $exists: false } }`.

- **A meta path gives no index anything to look up.** Put it beside a condition on an indexed field, as in `{ 'meta.validFrom': { $gt: since }, 'value.stage': 'open' }`, or pass `allowScan: true`.
- **`meta.recordedClaims.sub` answers who last changed a resource, never whose it is.** `{ 'value.stage': 'open', 'meta.recordedClaims.sub': me }` loses a Deal from "my open deals" as soon as a colleague edits it, and the page's console says so when it runs. To list what is someone's, give each person a node of their own and query at it ([Access control § Drawing the tree](./access-control.md#drawing-the-tree-a-node-for-each-audience)).

- A `Date` field compares to a `Date`, a boolean to `true` or `false`, and a union of string literals to one of its values. A value of the wrong type is refused, by a message naming the field.
- `$ne`, `$nin`, `$not` and `$nor` also match a resource whose field holds no value.
- An array, `Set`, `Map` or bigint field cannot be filtered on. Filter those in the page.
- A refused query rejects `handle.ready` with a `QueryError` giving the reason. Read it: it says what to change.

**A query needs an index.** A filter must give one of the type's indexes something to look up: equality, `$in`, a range or `$startsWith` on a field the ontology declares with [`@index`](./ontology.md#indexes), at the filter's top level or inside a top-level `$and`. The rest of the filter then tests only what that lookup found, so `$ne`, `$exists` and the others are fine beside it. A filter with no such condition is refused, because it would read every resource of the type, and the refusal lists the fields the type's indexes start with. Two indexes of the platform's own serve a filter too:

- **Each resource's latest snapshot is indexed by its node.** So a list of the current, the deleted or the latest resources needs no condition at all: `subscribeDeleted({ typeName: 'Deal', nodeId: DEALS_NODE_ID })` reads by node, with no `allowScan`.
- **The table's key is the resource's id.** A filter that names `resourceId` reads by it, with no `allowScan`.
- **`querySnapshots` reads every snapshot of the type** unless its filter names `resourceId`, or `'meta.latest': true` beside a condition an index can look up. Otherwise it needs `allowScan: true`.

An `@index` on a field orders each pair's entries by that field and then by `meta.deleted`. A range on the field, such as `'value.amount': { $gt: 1000 }`, therefore steps over the entries of the other kind: `subscribeCurrent` steps over the tombstones in the range. It reads no snapshot for an entry it skips, so this costs little unless most of a type is deleted, as finished jobs are.

Two ways out, and which is right depends on how many resources the type will hold:

- **Add `@index` to the field** when the type can grow: Deals, Messages, Orders. An index adds one row to every write of that type, so add one for a filter the app really runs, not for every field.
- **Pass `allowScan: true`** when the type will only ever hold a few resources, such as a workspace's five Pipelines. It reads them all each time, which costs nothing at that size and saves the index's write on every change.

**A call may leave its filter out.** An absent filter is `{}`, and matches every resource of the type under the node that the call answers. On the three pairs it needs neither an index nor `allowScan`.

**The whole result arrives, however long.** A large result arrives in parts, and `ready` resolves when the last has landed, so a long list makes the page wait: 10 MB takes about 4 seconds at 20 Mbit/s. Keep a list to what the page shows, with its filter or by querying at a lower node.

**Keyword search is the exception.** `$contains` is case-sensitive and no filter looks inside an array, so a page that searches all of an entry's text loads the whole list, with no filter, and searches it itself. This suits up to about 5,000 entries. [Coding your UI § Search a list by keyword](./coding-your-ui.md#search-a-list-by-keyword) has the code.

**Sort, count and total in the page.** The handle holds every result, so the order a list shows, how many it counts and what it adds up to are the page's own:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const deals = client.resources.subscribeCurrent({
  typeName: 'Deal', nodeId: DEALS_NODE_ID, filter: { 'value.stage': 'open' },
});
await deals.ready;
const amountOf = (id: string) => store.resources.Deal[id].value.amount ?? 0;
const largestFirst = [...(deals.resourceIds ?? [])].sort((a, b) => amountOf(b) - amountOf(a));
const pipeline = (deals.resourceIds ?? []).reduce((sum, id) => sum + amountOf(id), 0);
```

The handle is a `using`-compatible `QuerySubscription`:

```typescript @check-example('packages/resources/src/client-resources.ts')
interface QuerySubscription extends Disposable {
  readonly ready: Promise<void>;          // resolves once the whole result has arrived; rejects if the query is refused, or you can't read its node
  readonly resourceIds: string[] | undefined; // every result, in no order; undefined until the answer, and once refused
  readonly readError?: Error;             // the PermissionDeniedError it was refused with, or ended with once you lost `read`; absent while it is alive
  onChange(cb: () => void): void;          // fired on every change to the results, and once when it ends
}
```

**The query delivers each result's value too.** Read it the normal way, `store.resources.<typeName>[id].value.*`: the store already holds it, so reading it opens nothing more, however long the list. `resourceIds` carries no order. Sort on `store.resources.<typeName>[id].meta.validFrom` for the order of each resource's latest write, in which an edited resource moves; a list whose order a person sets by hand, by dragging, is a container resource's array of ids (see [Coding your UI § Lists](./coding-your-ui.md)).

**Everyone who reads the node gets the same list, and anyone else is refused.** A grant at a node reaches everything beneath it, so the one check at the query's node decides every result. A page whose viewers read different parts of a list queries at the node each viewer reads. A node added, moved or removed beneath the query's node moves the list's results with the tree change's own message. `[Symbol.dispose]()` is per-handle (refcounted). When the last handle releases, the Client's next batch leaves the list out, and the host drops its row.

### Show the refusal, and offer to ask

A page shows a query's result through [`store.queryCurrent`](#storequerycurrent), whose `readError` holds the refusal.

- **Someone who cannot read the query's node is refused.** `readError` holds a `PermissionDeniedError`, its `nodeId` names the node, and `ids` stays `undefined`. A handle's `ready` rejects with the same Error.
- **A grant removed at or above the node ends the subscription at once.** `readError` holds the same Error, and `ids` reads `undefined` again.
- **A grant given later does not bring it back.** The store lets go of the query once nothing on the page reads it, and a later read subscribes again. So a person told they now have access sees the list once the view showing it remounts, or the page reloads.
- **A page shows the refusal where the list would be, and never only logs it.** An empty list there would tell the person there is nothing, when they have no access.
- **It offers to ask for access on the spot.** Every page holds the whole tree ([Access control](./access-control.md)), so it finds who can grant access by climbing from the refused node to the nearest node holding an `admin` grant. The ask goes in a chat with those people, which [`client.chats.open`](#clientchats) opens.

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// In a component's <script setup>
// The people who can grant access at a node: those holding `admin` at the nearest node at or above it
function whoCanGrant(nodeId: string): string[] {
  const tree = buildOrgTreeView(store.resources._OrgNode);
  let level = [nodeId];
  while (level.length > 0) {
    const admins = level.flatMap((id) => Object.entries(tree.nodes[id]?.value.grants ?? {}))
      .filter(([sub, grant]) => grant.permission === 'admin' && isPersonSub(sub)).map(([sub]) => sub);
    if (admins.length > 0) return [...new Set(admins)];
    level = level.flatMap((id) => [...(tree.parentsByChild.get(id) ?? [])]);
  }
  return [];
}

const list = store.queryCurrent({ typeName: 'todo', nodeId: LIST_NODE_ID });
// `readError` holds the Error the list was refused with, or ended with when `read` went
const askWhom = computed(() => isPermissionDeniedError(list.readError) ? whoCanGrant(list.readError.nodeId) : []);

// Ask in a chat with them, and show it: `<AppChat v-model:chat="chatId" />` is on the page
async function askForAccess(nodeId: string, people: string[]) {
  const chat = await client.chats.open(people);
  const content = `Could I see ${store.resources._OrgNode[nodeId].value.label}?`;
  await client.resources.transaction({
    [crypto.randomUUID()]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content } },
  });
  chatId.value = chat;
}
```

```html @skip-check
<div v-if="isPermissionDeniedError(list.readError)" role="alert" class="alert alert-warning">
  You can't see {{ store.resources._OrgNode[list.readError.nodeId]?.value.label }}.
  <button v-if="askWhom.length > 0" class="btn btn-sm" @click="askForAccess(list.readError.nodeId, askWhom)">Ask for access</button>
</div>
<div v-else-if="list.readError" role="alert" class="alert alert-error">{{ list.readError.message }}</div>
```

- **The ask is a post in the chat the page already shows,** so the people asked see it when they next open the app. The app's agent is in that chat too. It can make the grant once one of them says yes there.
- **A grant's key that `isPersonSub` rejects is skipped,** such as `agent:lumenize`, since nobody reads an ask sent there.
- **`askWhom` is empty when nobody holds an `admin` grant at or above the node.** Someone who administers the whole workspace can still grant it, and holds no grant that would name them. Say so in place of the button: "Ask whoever runs this app."

**A page catches up in batches.** A batch is one call that brings everything a tab subscribes to at its host up to date, as of one moment. A tab sends one when a view subscribes, on every new connection, and after each change the host tells it of. It names the moment its lists hold and receives what was written since, in parts of up to 4 MB, applied as one step so two lists never disagree. A list whose moment the host cannot answer from, as after the app's data was reset, reads again from the start.

To watch **who is subscribed** to a current list (its live roster) rather than its data, see [`client.subscribeCurrentSubscribers`](#subscribecurrentsubscribers).

## `client.resources.read` {#resourcesread}

**Tag**: `implemented-in-spike`

```typescript @skip-check
read(
  resourceType: string,
  resourceId: string,
  options?: ReadOptions,
): Promise<Snapshot | null>;

interface ReadOptions {
  ontologyVersion?: string;   // override constructor's version for this call
}
```

Ad-hoc read of a resource. Each call gets its own `requestId`; concurrent reads to the same `(rt, rid)` are independently correlated.

**Does NOT write to the store.** `read` is for scripting and ad-hoc inspection. For reactive UI, use the store + auto-subscribe (or `subscribe` explicitly).

Resolves `null` only if the resource was **never created**. Rejects with `PermissionDeniedError` naming the node when you cannot read the resource. A deleted resource returns its tombstone, a real `Snapshot` with `meta.deleted: true` whose `meta.validFrom` is the moment of the delete and whose `value` is the last one it held (see [Snapshot](#snapshot)) — `null` never means "deleted."

## `client.resources.queryCurrent`, `queryLatest` and `queryDeleted` {#resourcesquerycurrent}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/client-resources.ts')
queryCurrent: async (query: QueryDescriptor): Promise<QueryReadResult>
// ...
queryLatest: async (query: QueryDescriptor): Promise<QueryReadResult>
// ...
queryDeleted: async (query: QueryDescriptor): Promise<QueryReadResult>
```

```typescript @check-example('packages/resources/src/query-hash.ts')
interface QueryReadResult {
  snapshots: Array<{ resourceId: string; value: any; meta: SnapshotMeta }>;  // every result, by latest write, oldest first
}
```

A list **read once**: the current, the latest or the deleted resources, as the [table of calls](#queries) says. Each takes the same [`QueryDescriptor`](#resourcessubscribecurrent) as its `subscribe…` call, and answers each result's whole snapshot, checked as a subscription's results are. A large result is read in parts, and the Promise resolves once the last has arrived. Nothing is subscribed: no later change reaches the page, and the snapshots do not enter the store.

**What a read once promises:** each result as it stood when the read began. A result written while the read runs arrives as it stood then, and so does one that left while it ran, deleted or no longer matching. A list that has to be exact as it changes is a subscription.

Subscribe to what stays on screen and can change, and read once what will not change or will not stay. A query a subscription would refuse — a filter the engine refuses, or one no index can look up — rejects the Promise with the same `QueryError`. Someone who cannot read the query's node is refused with `PermissionDeniedError` naming it, as a subscription is. A page on an old build is answered stale, as [`read`](#resourcesread) is.

## `client.resources.querySnapshots` {#resourcesquerysnapshots}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/client-resources.ts')
querySnapshots: async (query: QueryDescriptor): Promise<QueryReadResult>
```

**Every snapshot** of a type's resources under a node that matches a filter, read once: their history. It adds no clause to your filter, so beside each resource's latest snapshot it answers its past versions and its tombstones.

:::warning[An update or a delete removes no value]

Every value a resource ever held stays in its history. Anyone with `read` at its node reads each one through `querySnapshots`, so overwriting a field, or deleting the resource, hides the old value from nobody. A secret therefore belongs in no resource.

:::

- **The past is a filter.** `{ resourceId: dealId }` answers one Deal's history, through the table's key. `{ 'meta.validFrom': { $lte: m }, 'meta.validTo': { $gt: m } }` answers each resource as it stood at the moment `m`. `{ 'meta.latest': true }` answers what `queryLatest` answers.
- **It needs `allowScan` unless its filter names `resourceId`, or `'meta.latest': true`** beside a condition an index can look up ([A query needs an index](#resourcessubscribecurrent)). It then reads every snapshot of the type the host holds, so a type with a long history makes it slow.
- **Its rows never enter the store.** Each row is `{ resourceId, value, meta }`, named by its `resourceId` and `meta.validFrom`, and goes only to the code that called. The store holds each resource's latest snapshot alone.
- **It asks what a query asks:** `read` at the node, and someone who cannot read it is refused with `PermissionDeniedError` naming it. The tree's own history, `querySnapshots` of `_OrgNode`, asks passage alone, as the tree does ([Access control](./access-control.md)).
- **"Under a node" means under it in today's tree.** A snapshot is answered where the node it was written at sits under the query's node now, however old it is. A Deal moved from a node under Retail to one under Platform answers its snapshots from before the move under Retail, and the ones after it under Platform. A snapshot at a deleted node is in no result until the node is undeleted.

## `client.resources.transaction` {#resourcestransaction}

**Tag**: `implemented-in-spike` for single-resource happy path; `new-in-v3` for the per-resource handler invocations and the refusal that carries each op's fate.

```typescript @skip-check
transaction(
  ops: Record<string, OperationDescriptor>,
  options?: TransactionOptions,
): Promise<TransactionOutcome>;
```

Submit a transaction. It **resolves** with `{ kind: 'committed', resources }` once every op has committed, and **rejects** otherwise ([How a call fails](#how-a-call-fails)):

- **`TransactionRefusedError`** when the host refused an op, or a conflict ended in anything but your value. `err.resources` holds each op's [fate](#transactionresourceresolution).
- **`TimeoutError`** when no answer came while connected. The write may have landed, and a repeat of it is told it committed.
- **`OntologyStaleError`** when the host runs another ontology version. `onShouldRefreshUI` has already run.
- **`InvalidArgumentError`** for an op refused before it is sent, such as an `update` with no baseline (below), or one the host refuses whole, such as a create on an id that exists, an undelete of a resource that is not deleted, or an `ifUnchangedSince` later than the host's latest moment.

**A write made offline waits.** A transaction made while the Client is disconnected stays pending with no timeout running, and is sent once the socket is back. One already sent waits too: it is answered on the new socket, or sent again when the host could not keep its answer, and the host tells a repeat of a write that landed that it committed. A write still held when the session ends rejects with `LoginRequiredError`, since the Client stops. Held writes live in memory, so a page reload while offline drops what was not sent.

Each op's fate also reaches the per-type [`onTransactionResourceResolution`](#resourcesontransactionresourceresolution) handler, or its per-call override, before the Promise settles. The handler navigates or shows a field's error, and the `catch` is left to what the whole transaction needs.

### `ops` shape

`ops` is keyed by `resourceId`. Each value is an `OperationDescriptor`:

```typescript @skip-check
type OperationDescriptor =
  | { op: 'create';   typeName: string; nodeId: string; value: any }
  | { op: 'update';   typeName: string; value: any;     ifUnchangedSince?: string }
  | { op: 'move';     typeName: string; nodeId: string; ifUnchangedSince?: string }
  | { op: 'delete';   typeName: string;                 ifUnchangedSince?: string }
  | { op: 'undelete'; typeName: string; value?: any;    ifUnchangedSince?: string };
```

`typeName` is required on every op (needed for the client-side version lookup on every op but a create; matches `create`'s pre-existing requirement).

**`ifUnchangedSince` names a moment, and the op commits only if its resource is unchanged since then.** The host refuses the op as a conflict when the resource's current `validFrom` is later than the moment named.

**`ifUnchangedSince` auto-derives from the local store.** For every op but a create, omitting it causes the factory to look up `store.resources.<typeName>[<resourceId>]?.meta?.validFrom` at call time and name that moment, the version the edit was based on. This is the normal case — UI code never has to wire versions manually. If the resource isn't in the local store (e.g., admin/scripting code that hasn't subscribed), the transaction rejects with `InvalidArgumentError` before anything is sent; pass `ifUnchangedSince` explicitly to bypass auto-derive (see [Explicit version override](#explicit-version-override) below). The server mints each version: a committed transaction's one moment, its `validFrom`, is what every resource it wrote carries.

**`undelete` brings a deleted resource back, and no other op writes one.** It writes a new snapshot after the tombstone, at the tombstone's node, and its auto-derived `ifUnchangedSince` is the tombstone's `validFrom`.

- **With no `value` it writes the value the resource was deleted with,** and with one it writes that. The host checks either against the ontology, so a value today's type refuses fails as `validation-failed`.
- **An `update`, `move` or `delete` of a deleted resource answers `deleted`,** whatever moment it names.
- **An `undelete` conflicts as any op does** when the resource changed after the moment it names, as a second delete or someone else's undelete changes it.
- **An `undelete` of a resource that is not deleted is refused with `InvalidArgumentError`,** and so is one of an `_OrgNode`: a tree node comes back through [`client.orgTree.undeleteNode`](#clientorgtree).

[Coding your UI § Deleted resources: list them, and restore one](./coding-your-ui.md#deleted-resources-list-them-and-restore-one) shows a Restore button.

Multi-resource transactions are atomic: every op commits or none do.

### `TransactionOptions`

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `ontologyVersion` | `string` | constructor's `ontologyVersion` | Override for admin/scripting calls. |
| `onTransactionResourceResolution` | `Record<string, ResourceHandler>` | per-type registered, else framework default | Per-call handlers, **keyed by `resourceId`** — e.g. `{ 'task-42': handler }`. Each entry handles only its own resource; resources NOT in the map fall through to their per-type handler automatically (no defensive `rid` filtering needed). A listed resource's entry **layers in front of** its per-type handler — verdict-returning on `'conflict-pending'`, additive on terminal branches. See [Precedence](#precedence). |
| `maxRetries` | `number` | per-call value, else min across involved per-type values, else `5` | **Batch-level** cap on the conflict resolve-and-resubmit loop. On exhaustion the transaction rejects with `TransactionRefusedError` carrying `retryable: true`, with that resource at `'retries-exhausted'`. The retry budget is client-side policy (the server keeps no per-call state, and recognizes a repeat from the snapshots it wrote). In a multi-type batch the per-call value wins, else the **min** across the involved per-type values. |

### Example — single resource

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// ifUnchangedSince auto-derives from store.resources.todo['task-42']?.meta?.validFrom.
const outcome = await client.resources.transaction({
  'task-42': { op: 'update', typeName: 'todo', value: { title: 'New title' } },
});
```

### Example — multi-resource atomic batch

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const newId = crypto.randomUUID();
const outcome = await client.resources.transaction({
  [newId]: { op: 'create', typeName: 'todo', nodeId: TODOS_NODE_ID,
             value: { title, description: '', status: 'open' } },
  // per-user keying — see Coding your UI § Lists with v-for
  [client.claims.sub]: { op: 'update', typeName: 'todoList',
             value: { ...list, items: [...list.items, newId] } },
});
```

If either op fails (validation, conflict, permission), neither commits, and the transaction rejects with each op's fate: the sound one is `sibling-refused`. Use this shape when one resource references another by ID — atomicity prevents orphans and dangling references.

### Explicit version override {#explicit-version-override}

A write commits when its resource is unchanged since the moment it names as `ifUnchangedSince`. An update naming `2026-12-07T15:04:50.588Z` commits on a resource last written at that moment or earlier, and is refused as a conflict on one written at `2026-12-07T15:04:51.002Z`. The resource's own version is the earliest moment that passes, which is why auto-derive names it.

Pass `ifUnchangedSince` explicitly to bypass auto-derive. Real use cases:

1. **Resource not in the local store** — admin/scripting code that submits an update or a delete without first subscribing. Auto-derive would reject; passing `ifUnchangedSince` lets the call proceed.
2. **A second attempt after a conflict, which keeps the person's value** — name the refusal's `latestMoment`, as below.

**A refusal the conflict check made carries `latestMoment`,** the host's latest moment when it refused. No resource had changed after that moment then, so a second attempt naming `latestMoment` for every op commits, unless something changed in between. That attempt overwrites each change the first one was refused for. So send it only when the person chose to keep their value over what changed, as a form's second Save does:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
try {
  await client.resources.transaction(ops);
} catch (err) {
  if (err.name !== 'TransactionRefusedError' || err.latestMoment === undefined) throw err;
  // Bob saw what changed and saved again: overwrite it with his value.
  await client.resources.transaction(Object.fromEntries(Object.entries(ops)
    .map(([id, op]) => [id, { ...op, ifUnchangedSince: err.latestMoment }])));
}
```

A refusal for validation or permission carries no `latestMoment`. The host decides those before it checks any op for a conflict, so a stale op beside an invalid one was never checked, and a moment there would let a second attempt overwrite a change nobody was shown.

In typical UI code (every example outside this subsection), omit `ifUnchangedSince` and let the framework derive it.

## `client.resources.onTransactionResourceResolution` {#resourcesontransactionresourceresolution}

**Tag**: `new-in-v3`. Replaces the shipped `onETagConflict(rt, resolver, options?)` — it absorbs the conflict-resolver job and adds reactions for every per-resource outcome (committed, validation-failed, permission-denied, etc.).

```typescript @skip-check
onTransactionResourceResolution(
  resourceType: string,
  handler: ResourceHandler,
  options?: OnTransactionResourceResolutionOptions,
): void;

type ResourceHandler = (
  resourceId: string,
  resolution: TransactionResourceResolution,
) =>
  | ConflictResolverVerdict
  | Promise<ConflictResolverVerdict>
  | void;

interface OnTransactionResourceResolutionOptions {
  /** Per-type contribution to the **batch-level** `'use-this'` retry cap (the min across a
   *  batch's involved types is used; a per-call `maxRetries` overrides). On exhaustion the
   *  transaction rejects with `TransactionRefusedError`, `retryable: true`, with this resource
   *  at `'retries-exhausted'`. Default 5. */
  maxRetries?: number;
}
```

Register a per-type handler. Fires once per resource per transaction with a [`TransactionResourceResolution`](#transactionresourceresolution). The handler does two jobs in one place:

1. **Decide conflict resolutions** — when called with `{ kind: 'conflict-pending', local, server, base, context }`, the handler returns a [`ConflictResolverVerdict`](#conflictresolververdict) that drives the next step (`'use-server'` / `'use-this'` / `'human-in-the-loop'`). Return `undefined` to fall through to the next handler in the chain (a per-type handler if this is a per-call override, then the framework default `{ kind: 'use-server' }` — see [Precedence](#precedence)). `base` is the common ancestor needed for a correct 3-way merge — see [`textMerge`](#textmerge).
2. **React to terminal outcomes** — for all other resolution values, the handler's return is ignored; the handler is purely informational (surface validation errors, navigate, etc.).

The same handler can fire multiple times for a single resource in a single transaction if the chain involves `'use-this'`: first call is `'conflict-pending'` → handler returns `{ kind: 'use-this', value }` → framework re-submits → maybe conflicts again → handler fires with `'conflict-pending'` again → eventually terminates at `'committed'` or `'retries-exhausted'`.

### A write the page did not await

A store write, a `v-model` field or an assignment under `store.resources`, has no caller to reject to. So the store says what became of it, in two places:

- **`store.resources.<rt>[rid].writeError`** holds the Error the write ended with: a [`TransactionRefusedError`](#transactionrefusederror) whose `resources` holds this entry's resolution, an `OntologyStaleError`, a `TimeoutError`, or the Error the Client stopped with. A later write of the entry that commits clears it.
- **`store.lmz.toasts`** gains one toast, its message the Error's sentence, such as *"You do not have permission to make this change."* A `'human-in-the-loop'` end adds a `warning` toast, and an `OntologyStaleError` a `warning` one with a reload button. A toast with the same message and color as one already showing is not added again.

| End | Toast | `writeError` |
| --- | --- | --- |
| `'committed'` | none | cleared |
| `'use-server'`, a lost conflict | none | none |
| `'validation-failed'`, `'permission-denied'`, `'deleted'`, `'retries-exhausted'`, `'human-in-the-loop'` | one | `TransactionRefusedError` |
| an `OntologyStaleError`, a timeout, a failed send or batch, an answer the Client does not recognize | one | that Error |
| a stop of the Client | none; an `OutOfSyncError` stop adds one, with a reload button, for the page | the stop's Error |

An awaited [`transaction()`](#resourcestransaction) adds neither, since it rejects to its caller, and so does a store edit that a `transaction()` call took into its batch.

### Precedence

The per-call `options.onTransactionResourceResolution` is a **map keyed by `resourceId`** (`Record<string, ResourceHandler>`), so each entry handles exactly one resource and resources absent from the map fall through to their per-type handler with no defensive filtering. A listed resource's per-call entry **layers in front of** that resource's per-type handler (it does not replace it):

- **`'conflict-pending'`** (verdict-returning): the resource's per-call entry first; returning `undefined` falls through to the per-type handler; *its* `undefined` falls through to the framework default (`{ kind: 'use-server' }`). The first non-`undefined` verdict wins.
- **Terminal branches** (return ignored): the per-type handler fires for every resource; a per-call entry's terminal reaction layers on top (additive) for its own resource.

Concretely: a form's `transaction(ops, { onTransactionResourceResolution: { 'task-42': handler } })` handles `task-42` and leaves a sibling `todoList` in the same batch to its per-type set-union handler — the override **can't** shadow it, because `todoList` isn't a key in the map. (The map values are ordinary `ResourceHandler`s; the `resourceId` first arg equals the key.)

See [TransactionResourceResolution](#transactionresourceresolution) for the input shape and [ConflictResolverVerdict](#conflictresolververdict) for the return shape on `'conflict-pending'`.

## `client.resources.transactionDebounce` {#resourcestransactiondebounce}

**Tag**: `new-in-v3`. Runtime override only — for normal use, debounce config is declared in the ontology and emitted into the validator bundle Studio ships with each app.

```typescript @skip-check
transactionDebounce(
  resourceType: string,
  opts: {
    quietMs?: number;       // type default for fields without an explicit setting
    maxWaitMs?: number;
    fields?: Record<string, { quietMs?: number; maxWaitMs?: number }>;
  },
): void;
```

**The primary surface for debounce config is the ontology**, not this call. Field-type-derived defaults (e.g., `boolean` → `quietMs: 0`) and explicit `@debounce(q, m)` / `@longform` annotations on the .d.ts compile into the bundle the factory loads at startup. See [Ontology § Annotations](./ontology.md#annotations).

`transactionDebounce` exists as a **runtime override** for edge cases the annotation model doesn't cover — A/B testing different debounce values, slower-network modes, role-based tuning. Precedence: runtime override > ontology annotation > type-based default > framework default (`1000` / `3000`).

**Resource-level merge rule** when multiple fields have pending writes with different timings: **shortest active timer wins** for both `quietMs` and `maxWaitMs`. Clicking a `@debounce(0)` checkbox flushes the entire pending resource transaction immediately, including any pending text-field edits — which matches the intuition that the click was a deliberate commit. While the page catches up with its host, the flush waits for the batch to end.

Other middleware-level behaviors (always-on, not configurable per-call): pending writes flush on input blur (a `focusout` on the bound input) and on `client.dispose()` (component unmount does not itself flush — the quiet/max-wait timers, which are per-`(rt, rid)` not per-component, still submit a buffered write on schedule). At most one transaction in flight per `(rt, rid)`; subsequent writes buffer and submit using the in-flight transaction's resulting version. State machine + property tests at [tasks/archive/debounce-serial-queue.md](https://github.com/lumenize/lumenize/blob/main/tasks/archive/debounce-serial-queue.md).

## `client.dispose` {#clientdispose}

**Tag**: `new-in-v3`

```typescript @skip-check
client.dispose(): void;
// Also available on the factory return as `dispose()`.
```

Tear down the factory:

1. Flush every pending debounced write through the serial-per-resource queue.
2. Clear refcount + pending-unsubscribe timers.
3. Dispose internal effectScopes.
4. Disconnect the underlying `MeshClient` WebSocket.

After dispose, the store remains readable (Vue reactivity is independent) but writes no longer trigger transactions and no new subscribes fire. Typically called only in tests or at full page teardown.

## `client.logout` {#clientlogout}

**Tag**: `new-in-v3`

```typescript @skip-check
client.logout(): Promise<void>;
```

User-initiated **sign-out**, ending every session this browser holds: drops the in-memory access token, sets `store.lmz.connection.state` to `'disconnected'`, and sends the page to the platform host's logout page, which ends the sessions. Every session lives on the platform host, so a page cannot end one itself. A page framed inside Studio tells Studio instead. A client from `impersonate()` only ends itself, since the session it would end is the admin's, and so does a page whose own token carries `act`, as a persona's does when it is opened in a tab of its own.

Distinct from [`client.dispose()`](#clientdispose), which tears down the client/connection **without** ending the session (a disposed client could reconnect with the same valid cookie; a logged-out one cannot).

## `client.orgTree` {#clientorgtree}

**Tag**: `new-in-v3`. The client-facing namespace is built in v3; each method calls the host's method of the same name, in [`packages/resources/src/org-tree.ts`](https://github.com/lumenize/lumenize/blob/main/packages/resources/src/org-tree.ts).

Calls that change the app's **org/permission tree** (the DAG that resources attach to for tenancy and access control). The conceptual model — cascading permissions, the two sharing approaches — is in [Resources § Access control](./access-control.md); the usage patterns and worked examples are in [Coding your UI § Mutating the org/permission tree](./coding-your-ui.md#mutating-the-orgpermission-tree).

**A page reads the tree from its store.** Every node is a resource at [`store.resources._OrgNode`](#orgnode), held from the moment the page connects and kept current. Bind to it reactively rather than asking for it. Two calls read it for code written to run where there is no store. `client.orgTree.getState()` answers that same object once the tree is ready. `client.orgTree.checkPermission(nodeId, permission, sub)` answers whether `sub` holds `permission` at `nodeId`, through a grant there or above it. Everything else in this namespace changes the tree.

**`checkPermission` reads grants alone, from the page's copy of the tree.** A scope admin who holds no grant at a node gets `false`, though the host lets them act there. A page deciding what to offer its viewer reads [`permissionAt`](#resourcespermissionat), which counts that. The answer can trail the host's by a push. It waits for the tree as `getState()` does, so a page that asks at mount gets the host's answer. It rejects with `NodeNotFoundError` for a node the tree does not hold, and `sub` is required: pass `client.claims.sub` to ask about the current user.

**Each method that changes the tree resolves when the tree changed, and rejects otherwise** ([How a call fails](#how-a-call-fails)): a missing permission with `PermissionDeniedError`, a cycle or a bad argument with `InvalidArgumentError`, a slug a sibling holds with `SlugTakenError`, and a node the tree does not hold with `NodeNotFoundError`.

**While disconnected:** a tree call holds no optimistic store state to roll back, so its wait runs while the socket is down, unlike a resource write's. A call issued while offline is queued and sent on reconnect, or rejects with `TimeoutError` when its wait runs out first. An `ensureNode` already in flight when the socket drops is sent again on the new socket, since a repeat finds the node it made. Any other tree call in flight is **not** sent again, since a repeat landing late could undo a change someone made meanwhile. It rejects with `TimeoutError` unless its answer reaches the new socket.

Every method that changes the tree requires the caller to hold a permission on the relevant node, resolved by the same cascading rules as resource access (`admin` on the node grants everything below it). Node ids are **client-supplied UUID strings** (`crypto.randomUUID()`); `sub` is a JWT subject claim — a bare UUID as minted by Mesh's auth layer (the current user's is `client.claims.sub`; grants are matched by exact string equality against the JWT `sub`). A grant read back from the tree can also be keyed by what holds it, as `agent:lumenize` is; `isPersonSub` tells the two apart (see [Access control § Permissions table and resolution](./access-control.md#permissions-table-and-resolution)). `ROOT_NODE_ID` (a reserved sentinel node) cannot be deleted, undeleted, or renamed. `ensureNode` is deliberately **not** one of the before-permission short-circuits below — its answer says whether the node exists, so it checks `write` on the parent *first*, then looks the id up. (One nuance: an **idempotent no-op** — adding an edge that exists, removing one that doesn't, revoking an absent grant, deleting an already-deleted node, or undeleting a live one — short-circuits to success *before* the permission check, so it neither mutates nor requires permission. This short-circuit is non-disclosing **only because** the tree is universally visible (M7) — a caller can already see every edge/grant, so "exists" (success) vs "absent" (permission-checked) reveals nothing new. If tree visibility is ever scoped per-branch, these short-circuits must move *after* the permission check, or they become an existence oracle for unauthorized callers.)

### Structural mutations (require `write`)

```typescript @skip-check
// Make sure a child node is there under `nodeId`. The CALLER supplies the id (a v4
// UUID, `crypto.randomUUID()`, or a constant in your source for a node your code
// names). `slug` follows the scope grammar — at most 30 characters of lowercase
// letters, digits and single hyphens, with no leading or trailing hyphen — and is
// unique among siblings. The slug, label, parent and `grants` are used only when the
// node is created; a node already there is left as it stands. Resolves with whether
// this call created it, and the node as it stands now, value and meta. Passing any
// `grants` requires `admin` on the parent, as setPermission does.
ensureNode(
  nodeId: string, parentNodeId: string, slug: string, label: string,
  grants?: Array<{ sub: string; permission: 'read' | 'write' | 'admin' }>,
): Promise<{ created: boolean; node: { value: _OrgNode; meta: SnapshotMeta } }>;

// Add a second parent edge (the co-ownership pattern — see Resources §
// Access control for the two-party share-accept flow). Requires `write` on
// the new parent AND `admin` on the child: adding a parent edge is an access
// grant in structural clothing (everyone with grants on/above the new parent
// gains cascaded access to the child's subtree), so the child side demands
// the permission setPermission demands. Idempotent; cycle- and sibling-slug-uniqueness-checked.
addEdge(parentNodeId: string, childNodeId: string): Promise<void>;

// Remove a parent edge ("remove from my account"). Idempotent.
removeEdge(parentNodeId: string, childNodeId: string): Promise<void>;

// Move a node from one parent to another in one step. Requires `write` on BOTH
// the old and the new parent, PLUS `admin` on the child — re-parenting adds a
// parent edge, so it has addEdge's access-widening property (see addEdge above).
// Cycle- and slug-uniqueness-checked. Idempotent: a node already under the new
// parent and not the old one is left as it stands.
reparentNode(childNodeId: string, oldParentId: string, newParentId: string): Promise<void>;

// Delete the node: it leaves the tree, and its tombstone is in store.queryDeleted of _OrgNode.
// Its children keep their edge to it. Idempotent.
deleteNode(nodeId: string): Promise<void>;

// Bring a deleted node back as it was. Refused where that would make a loop, or put two
// nodes with one slug under a parent. Idempotent.
undeleteNode(nodeId: string): Promise<void>;

// Change the slug (the URL/path segment). Validated and re-checked for
// uniqueness under every parent of the node.
renameNode(nodeId: string, newSlug: string): Promise<void>;

// Change the human-readable display label (non-empty, ≤ 500 chars).
relabelNode(nodeId: string, newLabel: string): Promise<void>;
```

The `write` permission is checked on the node being changed — for `ensureNode`/`removeEdge` that's the parent; for the node-targeting methods it's the node itself. Both edge-*adding* operations also require **`admin` on the child** because they widen who has cascaded access to it: `addEdge` checks `write` on the new parent **plus `admin` on the child**, and `reparentNode` checks `write` on **both** parents **plus `admin` on the child** (see the comments above).

**`ensureNode` is safe to repeat** — the caller supplies the node's id, so a repeat with the same id resolves `{ created: false, node }` rather than creating a duplicate, and code can call it every time it starts. Because the client already holds the id it minted, it can always address the node it may have created, even if the response was lost. A node an admin has since renamed or moved is left as it stands, and `node.value` shows its slug, label and parents now: the id names the node's role in your code, and its slug and label are what people see and may change. Compare what you asked for with `node.value` to see such a change.

`ensureNode` rejects when no node can be there: with `NodeNotFoundError` for an id a deleted node holds, as every other tree call answers it, and with `InvalidArgumentError` for an id another type's resource holds. A slug another node under the same parent already holds rejects with `SlugTakenError`, on a create, a rename or a move. A call whose answer never arrives rejects with `TimeoutError`, and the page calls again with the same id.

### Permission management (require `admin`)

```typescript @skip-check
// Grant or upsert a permission for `sub` on `nodeId`. Cascades to all
// descendants.
setPermission(nodeId: string, sub: string, level: 'admin' | 'write' | 'read'): Promise<void>;

// Revoke `sub`'s direct grant on `nodeId`. Idempotent — no-op if absent.
revokePermission(nodeId: string, sub: string): Promise<void>;
```

`setPermission` only manages grants attached directly to `nodeId`; a user can still hold an effective permission via a grant on an ancestor. To narrow effective access, attach the resource deeper rather than revoking ancestor grants.

**A grant to `anyone` lets anyone at all read what the node and its descendants hold:** a member or not, with a login or without one. Until a page opens for a visitor with no login, a reader still has to log in first. The key is `ANYONE`, exported from `@lumenize/resources/frontend`. It is only ever `read`, so `setPermission` and `ensureNode`'s starting grants refuse `write` or `admin` for it with `InvalidArgumentError`. An app that means every member names its members in grants.

### The tree's nodes: `_OrgNode` {#orgnode}

**Tag**: `new-in-v3`. Each node of the tree is a resource of the platform type `_OrgNode`, and a page holds them all at `store.resources._OrgNode`, keyed by node id. Every client `createNebulaClient` builds holds the tree as one live query from the moment it connects, so a change arrives as a patch to the one node it wrote. The tree is visible by design to anyone with passage into the host, whatever they hold in it (see [Access control](./access-control.md)).

```typescript @skip-check
// store.resources._OrgNode[nodeId].value
interface _OrgNode {
  slug: string;
  label: string;
  parents: string[];   // the ids of this node's parents
  // sub → the direct grant here: its permission, and the Profile of who holds it
  grants: Record<string, { permission: 'admin' | 'write' | 'read'; profileId?: string }>;
}
```

- **Read-only.** A write to `store.resources._OrgNode` throws `InvalidArgumentError` in the page before anything is sent, since an assignment has no Promise to reject. That holds through [`store.at`](#storeat) too. Change the tree with [`client.orgTree.*`](#clientorgtree), never with `transaction()`, which refuses the type too. [The platform's types](#platform-types) says what a page may write of the others.
- **A deleted node is not there.** `deleteNode` takes the node out, and `undeleteNode` brings it back. A page lists the deleted ones with [`store.queryDeleted`](#storequerycurrent)`({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID })`, which needs no `allowScan`. An edge to a deleted parent stays in the child's `parents`, and a view leaves it out.
- **A grant's `profileId` is the host's to fill in, and no call takes one.** A grant that an invite writes always has it. A grant to `anyone` never does. One written by `setPermission` or `ensureNode` lacks it when the person holds no other grant in the tree, and the host fills it in when a page of theirs is next open. It is for showing who holds a grant ([`store.lmz.profiles`](#lmzprofiles)), and no permission check reads it.
- **Every node is held, wherever it sits,** one with no path to the root included.
- **Walk the tree through a view.** An entry is not always a live node: a read of an id the tree does not hold leaves an entry with no `value`, and a deleted node a page has read by id is its tombstone, with `meta.deleted`. `buildOrgTreeView` leaves both out, so `view.nodes` holds the live nodes alone.
- **A query can filter it** like any type: `client.resources.subscribeCurrent({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: { 'value.slug': 'lists' } })`.

For O(1) parent/child lookups during a tree walk, build an `OrgTreeView` with `buildOrgTreeView(store.resources._OrgNode)` (exported from `@lumenize/resources/frontend`) — it derives `childrenByParent` and `parentsByChild` from each node's `parents`, and holds the nodes as `view.nodes`. See [Coding your UI § Worked example: rendering the built-in tree](./coding-your-ui.md#worked-example-rendering-the-built-in-tree).

`ROOT_NODE_ID` (a reserved sentinel UUID, the root node every Star is provisioned with) is also exported from `@lumenize/resources/frontend`, and the admin-gating example in Coding your UI imports it. An app attaches its own records to a node beneath the root ([Access control § What everyone shares](./access-control.md#what-everyone-shares-gets-a-node-too)).

### `resources.permissionAt` {#resourcespermissionat}

**Tag**: `new-in-v3`

```typescript @skip-check
client.resources.permissionAt(nodeId: string): 'admin' | 'write' | 'read' | null | undefined;
```

The permission the person on this page holds at a node of the page's own tree, worked out in the page with no call. It reads the tree and the claims the Client already holds, so it takes the node id alone. It answers `'admin'` at every node for an admin of the page's scope, who holds no grant and acts through their token, and otherwise the person's best grant at the node or above it. `undefined` means the page does not hold the tree yet, before its first token included, so a page waits rather than hides what it would offer. `null` means they hold nothing there, or the tree does not hold the node. Read inside a `computed`, it follows the tree as it changes.

It answers for the page's own mesh node alone, since that is the only tree a page holds. `client.at(target).resources` has no `permissionAt`: to act at another mesh node, make the call, and the mesh node refuses it if the caller lacks the permission.

Build a node's menu from it: `write` renames, relabels, adds a child or deletes, and `admin` also grants, invites and moves the node. It decides what a page offers and never what a call may do: the host checks every call, so after a demotion a menu can offer an action until the token's next refresh, and the call is refused. `resolvePermission` and `getEffectivePermission`, exported from `@lumenize/resources/frontend`, read grants alone, for a view of who was granted what.

## `client.at` {#clientat}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/resource-key.ts')
export interface MeshNodeAddress {
  bindingName: string;
  instanceName: string;
}

export type MeshNodeTier = 'universe' | 'galaxy' | 'star';

export type MeshNodeTarget = MeshNodeAddress | MeshNodeTier;
```

`client.at(target)` takes a `MeshNodeTarget` and answers an object with `resources` and `orgTree`, each shaped as the client's own.

Every call on `client.resources` and `client.orgTree` reaches the page's own mesh node, the one its address spells: a workspace's page reaches that workspace's Star. `client.at(target)` hands back the same two namespaces for another mesh node, so a workspace's page reads the tree of the app above it with the call it already knows.

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// On a workspace's page: the tree of the app above it, read once.
const appTree = await client.at('galaxy').orgTree.getState();
const appRoot = appTree[ROOT_NODE_ID];
```

**A tier names a mesh node at or above the page's own.** The page's address is its scope, and each tier is a prefix of it:

| Tier | The mesh node it names | From the page `tenant1.crm.acme.lumenize.dev` |
| --- | --- | --- |
| `'universe'` | the account's | `acme` |
| `'galaxy'` | the app's | `acme.crm` |
| `'star'` | the workspace's | `acme.crm.tenant1` |

The page's own tier is the page's own mesh node, so on a workspace's page `client.at('star').orgTree` is `client.orgTree`. A tier below the page's own names nothing, since an app's page sits above many workspaces: each call made through it rejects with `InvalidArgumentError`.

**An address names a mesh node outright.** It is the pair every mesh call takes, a binding's name and an instance's name. `client.resolveAddress(tier)` answers the pair a tier resolves to, so no code cuts a scope's name apart. It answers `undefined` until the page has connected, and throws `InvalidArgumentError` for a target it cannot read or a tier beneath the page's own:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const address = client.resolveAddress('galaxy');
const sameTree = await client.at(address).orgTree.getState();
```

**`at` never throws.** It can be called before the page has connected, and a call made through it waits for the page's address as a call on `client.resources` does. A target it cannot read, such as a pair with an empty name, rejects each call made through it with `InvalidArgumentError` ([How a call fails](#how-a-call-fails)).

**At another mesh node a page reaches the platform's types alone**, the ones whose names start with `_`, such as [`_OrgNode`](#orgnode). An app's own types belong to the version of the app the page was built with, and only the page's own mesh node runs that version. So a call that names one of the app's types rejects in the page with `InvalidArgumentError`, and nothing is sent:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const refused = await client.at('galaxy').resources.read('Deal', dealId).catch((err) => err);
```

A platform type is the same at every version: a field is only ever added to one, as optional, so code written against today's `_OrgNode` reads tomorrow's.

**The other mesh node decides what the call may do, as the page's own does.** Passage runs upward, so anyone a workspace admits reaches the app's and the account's mesh nodes, and reads their trees, which are visible to everyone admitted. A change there, such as `client.at('galaxy').orgTree.ensureNode(...)`, needs the permission that node's tree asks, and rejects with `PermissionDeniedError` without it.

For data a component shows, read [`store.at`](#storeat), which stays current, rather than calling `getState()` again.

## `client.resources.invite` {#resourcesinvite}

**Tag**: `new-in-v3`

```typescript @skip-check
client.resources.invite(
  invitees: Array<{
    email: string;
    grants: Array<{ nodeId: string; permission: 'admin' | 'write' | 'read' }>;
  }>,
): Promise<{ accepted: number; errors: Array<{ email: string; error: string }> }>;
```

Invite people onto **nodes** of the org tree. Each invitee names every grant the invite gives them: a node and a permission there, which cascades to everything beneath it. Each becomes a member of the page's scope, if they are not one already, and gets one email however many grants they are given. The caller needs `admin` on every node named, and an invite that names a node where they lack it is refused whole.

The Promise resolves once the invites are submitted, with how many were accepted and why any was not. The membership, the grants and the email land a moment later. Inviting someone who is already a member adds the grants and sends them no new link. An invite never lowers a grant: where the person already holds the permission, or a higher one, at the node or above it, nothing is written there.

```typescript @skip-check
// One person, one node.
const ack = await client.resources.invite([
  { email: 'pat@example.com', grants: [{ nodeId: listsNodeId, permission: 'write' }] },
]);
// { accepted: 1, errors: [] }

// One person, two nodes: read the list, and write its items.
await client.resources.invite([
  { email: 'sam@example.com', grants: [
    { nodeId: listNodeId, permission: 'read' },
    { nodeId: itemsNodeId, permission: 'write' },
  ] },
]);
```

A malformed address is reported in `errors` and the other invitees go on. The call is refused whole for an invitee with no grants, a permission outside the three, an address named twice, or one node named twice for one address.

## `client.invite` {#clientinvite}

**Tag**: inherited from `MeshClient`

```typescript @skip-check
client.invite(
  targetScope: string,
  invitees: Array<{ email: string; scopeAdmin?: boolean }>,
  inviterName?: string,
): Promise<InviteSummary>;
```

Invite people into a **scope**, with no grant on any node. With `scopeAdmin: true` the invitee administers the scope, which only someone who administers it themself may give. `targetScope` is the page's own scope, `client.claims.aud`, or one beneath it. Use [`client.resources.invite`](#resourcesinvite) when the person should reach one part of the tree.

## `client.subscribeProfile` {#subscribeprofile}

**Tag**: `new-in-v3`

```typescript @skip-check
subscribeProfile(profileId: string): ProfileSubscription;
```

Subscribe to a person's **public profile** (`name` / `nickname` / `picture`) by their `profileId` — a global, cross-Star identity handle, delivered on a dedicated channel to [`store.lmz.profiles[profileId]`](#lmzprofiles). Returns a `using`-compatible `ProfileSubscription`: `.snapshot` resolves with the first snapshot, `{ value, meta: { eTag } }`. A profile nobody has written yet resolves as `{ value: {}, meta: { eTag: '00000000000000000000000000' } }`. Once the person sets a name it arrives at `store.lmz.profiles[profileId]` on their own page at once, and on any other page at its next reconnect or reload. The handle's `[Symbol.dispose]()` releases on the last handle. No permission ever denies a profile, so no read of one is refused for access.

You rarely call this directly — **reading `store.lmz.profiles[profileId].value` inside a component auto-subscribes it** (refcounted, grace-period-aware, windowed), exactly like reading a resource. The common pattern is resolving display identity for ids you already hold (the current user's own `client.claims.profileId` for the app chrome, or each `profileId` in a roster).

Profiles are read-only through the store; the owner edits their own profile with [`client.patchMyProfile`](#patchmyprofile). A profile is a **shape**, not a resource — it lives under `store.lmz.*` (never `store.resources.*`), so a dev-user ontology type named `Profile` does **not** collide with it.

## `client.patchMyProfile` {#patchmyprofile}

**Tag**: inherited from `MeshClient`

```typescript @skip-check
client.patchMyProfile(patch: { name?: string | null; nickname?: string | null; picture?: string | null }): Promise<void>;
```

Change public fields of the signed-in person's own profile, the one `client.claims.profileId` names, by a merge patch ([RFC 7396](https://www.rfc-editor.org/rfc/rfc7396)):

- **A field given a string is set.**
- **A field given `null` is removed.**
- **A field left out is kept.**

```typescript @skip-check
await client.patchMyProfile({ name: 'Pat Participant' });          // nickname and picture stay
await client.patchMyProfile({ nickname: 'pat', picture: null });   // sets the nickname, removes the picture
```

A field given `undefined` is refused with a `TypeError`, because it reads as either "keep" or "remove": leave the field out, or give it `null`. A key that is not one of the three is refused too. The change reaches every subscriber of the profile, this page included, and a patch that changes nothing sends nothing.

## `client.chats` {#clientchats}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/nebula-client.ts')
get chats(): { open(others: string[]): Promise<string> }
```

`open(others)` resolves with the id of the orgTree node that is the chat of the person on the page and the people named, each by their `sub`. The app's agent is in every chat. It creates the node where the chat is new, and a repeat answers the same node, so `open([])` is always the person's own chat with the agent.

- **Show it** by setting what `<AppChat v-model:chat="chatId" />` holds. **Post in it** with a `create` of a `_ChatMessage` at that node. [The app's agent](./app-agent.md) has both.
- **A chat is the people in it.** Adding someone is a new chat, with none of what was said in the old one.
- **It rejects with `InvalidArgumentError`** for a `sub` that is no person's, such as `agent:lumenize`.
- **Only a workspace has chats.** On the page of an app or of an account it rejects.

## `client.personaAddress` {#clientpersonaaddress}

**Tag**: `new-in-v3`

```typescript @skip-check
client.personaAddress(slug: string): Promise<string>;
```

The email address of a **persona**: a test member of an app's `dev` workspace, who has a tab of their own in Studio's preview. Inviting that address makes the persona a member with no link to click, because the platform receives the mail and accepts it. The address is spelled from the page's own host, so nothing else should compose one:

```typescript @skip-check
await client.personaAddress('gerry');
// on https://dev.crm.acme.lumenize.dev/  →  'gerry--dev.crm.acme@lumenize.dev'
```

A persona's address is invited only into the workspace it names. Sent anywhere else, into the app say, the invite is refused for that invitee: its entry in `errors` says so and no membership is made.

It rejects on any page but a `dev` workspace's, which alone has personas, and for a `slug` that is not 3 to 30 characters of lowercase letters, digits and single hyphens. A workspace with long names gets a shorter address than its host, which is one more reason to ask for it.

## `client.resources.resetDevData` {#resourcesresetdevdata}

**Tag**: `new-in-v3`

```typescript @skip-check
client.resources.resetDevData(): Promise<void>;
```

Erase the test data of an app's `dev` workspace: every record, every node of the org tree but its root, every grant, and the installed ontology, which the next operation installs again. Memberships survive, so each persona is still a member afterwards, holding no grant. The caller must administer the workspace, as the app's owner and its collaborators do.

It rejects on any workspace but `dev`, so a tenant's data cannot be erased this way. Every page open on the workspace is told, and takes its subscriptions again without reloading.

## `client.resources.files` {#resourcesfiles}

**Tag**: `new-in-v3`

A file is a `_File` value in a field of the resource that holds it. [Files and pictures](./files.md) teaches the whole path, and `FileImage` from `@lumenize/ui` shows a picture without either call below.

```typescript @check-example('packages/resources/src/client-files.ts')
async upload(file: UploadableFile, options: { nodeId: string }): Promise<_File> {
  // ...
}
```

Store `file`, a `File` or a `Blob`, for a resource at the orgTree node `nodeId`, where the caller needs `write`. It resolves with the `_File` value to write into that resource. A JPEG, PNG or WebP picture wider or taller than 1600 pixels also gets a display copy, which the value's `display` names. It rejects with `QuotaExceededError` for a file over 25 MiB, before anything is sent, with `PermissionDeniedError` without `write` at `nodeId`, and with `NetworkError`, `retryable`, when the bytes got no answer.

```typescript @check-example('packages/resources/src/client-files.ts')
async url(version: { id: string; validFrom: string }, file: _File, options?: FileUrlOptions): Promise<string> {
  // ...
}
```

```typescript @check-example('packages/resources/src/client-files.ts')
export interface FileUrlOptions {
  original?: boolean;
  signal?: AbortSignal;
}
```

A `blob:` address of the bytes of `file`, which the version `{ id, validFrom }` of a resource holds: its display copy where it names one, or the original with `original`. A picture's address carries the picture's type, so an `<img>` shows it, and any other file's is `application/octet-stream`, which a link saves. The `url` calls a page makes in one tick share one request for their tickets. Aborting `signal` rejects the call with `AbortError`. Free the address with `URL.revokeObjectURL` once nothing shows it. It rejects with `PermissionDeniedError` when the caller may not read the resource, and with `InvalidArgumentError` when that version does not hold the file.

`validFrom` is the `meta.validFrom` of the version the page shows, a past one read through `querySnapshots` included. The Star reads only that version, so a file the page shows is always one it may ask for: `url({ id: entryId, validFrom: entry.meta.validFrom }, photo)`. A file the page just added shows before its write commits, while `entry.meta.validFrom` still names the version before it. A read refused then waits for the write, and is asked once more under the version it made.

## `client.subscribeCurrentSubscribers` {#subscribecurrentsubscribers}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/nebula-client.ts')
subscribeCurrentSubscribers(query: QueryDescriptor): SubscriberListSubscription
```

Subscribe to a current list's **roster**: who holds `subscribeCurrent` or `store.queryCurrent` of that query right now, one entry a person, without subscribing to the data itself. "Who's here" for a shared view. The handle holds the roster as `subscribers`, kept current as people join and leave, and calls `onChange` on each change, as a live query's handle does.

```typescript @check-example('packages/resources/src/client-resources.ts')
interface SubscriberListSubscription extends Disposable {
  readonly ready: Promise<void>;              // resolves on the first roster; rejects if the query is refused
  readonly subscribers: SubscriberEntry[];    // { sub, profileId } for everyone subscribed to the query's data
  onChange(cb: () => void): void;             // called on every change to subscribers
}
```

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// In a component's <script setup>
const people = shallowRef<SubscriberEntry[]>([]);   // [{ sub, profileId }, …]
const here = client.subscribeCurrentSubscribers({
  typeName: 'Deal', nodeId: DEALS_NODE_ID, filter: { 'value.stage': 'open' },
});
here.onChange(() => { people.value = here.subscribers; });
onBeforeUnmount(() => here[Symbol.dispose]());
```

`subscribers` is a plain array, so a template redraws the roster from a ref that `onChange` sets, as above, and `onChange` fires for the first roster too. Resolve each entry's `profileId` to a name and picture by reading [`store.lmz.profiles[profileId]`](#lmzprofiles), for the rows you render. The roster is for display and carries no permission data. Hold the handle for as long as the page shows the roster.

## Reserved state paths

**Tag**: `implemented-in-spike`

The store's own top-level names are `resources`, `at`, `queryCurrent`, `queryLatest`, `queryDeleted` and `lmz`, and every other top-level name is the app's. "Reserved" doesn't mean read-only. `store.resources.<rt>.<rid>.value.*` is the **primary write surface**: `v-model` and assignments there flow through the synced-state middleware → optimistic apply + transaction (see the `set`-trap note below). What's restricted is narrower: `meta.*` is server-owned (writes pass through but are warned in debug builds), a type whose name starts with `_` is the platform's, so a page writes one only as [that type allows](#platform-types), and an app writes under `store.lmz.*` only by a `push` onto `store.lmz.toasts`; the prefix also holds `store.lmz.connection.*` (connection state) and `store.lmz.profiles`, which an app reads and never writes. For when to read off `store` vs when to call methods on `client`, see [Coding your UI § `store` vs `client`](./coding-your-ui.md#store-vs-client--what-goes-where).

- **`store.resources.*`** — Synced resource snapshots, written by the framework on every server push. `store.resources.{type}.{id}.value` holds the resource value; `store.resources.{type}.{id}.meta` holds the version (`validFrom`), change metadata, etc. Another mesh node's entries are read through [`store.at`](#storeat).
- **`store.at`** — the store's own function, which no app state can replace.
- **`store.queryCurrent`, `store.queryLatest` and `store.queryDeleted`** — the store's own functions, which no app state can replace ([store.queryCurrent](#storequerycurrent)).
- **`store.lmz.*`** — Other framework-owned state, which an app never assigns whole. It holds `store.lmz.connection.*` (connection state — see [below](#lmzconnection)), `store.lmz.profiles[profileId]` (public profiles — see [store.lmz.profiles](#lmzprofiles)), each on its own dedicated channel, and `store.lmz.toasts`, the toasts the page shows, which an app adds to with a `push` ([Coding your UI § Toasts](./coding-your-ui.md#toasts)). Future framework-meta paths land under this prefix too.

Every other top-level segment is yours. Common conventions:

- `store.ui.*` — transient UI state (modal open/closed, conflict tracking). A form's fields live in the form's own refs.
- `store.app.*` — application-wide local state (active view, current user prefs).
- Anything else — free.

The factory pre-seeds `store.ui` and `store.app` as empty objects so first-level access works with no setup. They are conveniences, not reserved — the framework never touches them after seeding. Deeper intermediate objects are app-created (no auto-vivification under non-reserved prefixes).

The factory's `set` trap routes writes under `store.resources.<rt>.<rid>.value(\.|$)` to the synced-state middleware. Writes to `store.resources.<rt>.<rid>.meta.*` pass through middleware unchanged (server-owned, intentional) — but those paths are still server-managed in practice; user-code writes to `meta.validFrom` will be warned-on in debug builds.

## The platform's types {#platform-types}

**Tag**: `new-in-v3`

A type whose name starts with `_` is the platform's. It is part of every app's ontology, so an app declares none of them and reads each as it reads its own types. A page writes one only as the type allows, and the permission at the resource's node decides the rest, as for an app's own type:

| Type | What one is | What a page's `transaction` may send |
| --- | --- | --- |
| `_OrgNode` | A [node of a tree](#orgnode). | Nothing. Change the tree through [`client.orgTree`](#clientorgtree). |
| `_InviteStatus` | How the email of one [invite](#resourcesinvite) went, at the node the invite named. | Nothing. Invite through [`client.resources.invite`](#resourcesinvite). |
| `_About` | The name, picture and description of the account, the app or the workspace a tree belongs to, one in each tree, at the id `ABOUT_ID`. | `update` |
| `_ChatMessage` | One post in a chat with the app's agent, at that chat's node. | `create` |
| `_ChatRound` | One step of what the agent did for the posts it was answering. | Nothing. |
| `_AgentsFile` | A file of what the app's builders tell its agent, such as `AGENTS.md`. Each is on the app's own mesh node, above its workspaces. | `create`, `update`, `delete`, `undelete` |
| `_AgentSettings` | What the agent does before it is asked, such as the line that opens a chat. One, on the app's own mesh node. | `update` |

- **A type that allows `update` takes a write in the store,** beneath an entry's `value`: `store.resources._About[ABOUT_ID].value.name = 'Groceries'`. Every other change to it is a [`transaction`](#resourcestransaction).
- **Anything else throws or rejects with `InvalidArgumentError`,** whose message says what to call instead. An assignment in the store throws in the page, and a `transaction` rejects.
- **Each can be read and written at another mesh node too,** through [`store.at`](#storeat) and [`client.at`](#clientat).

## `store.queryCurrent`, `queryLatest` and `queryDeleted` {#storequerycurrent}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/frontend/types.ts')
readonly queryCurrent: (descriptor: QueryDescriptor) => StoreQuery;
readonly queryLatest: (descriptor: QueryDescriptor) => StoreQuery;
readonly queryDeleted: (descriptor: QueryDescriptor) => StoreQuery;
```

A live list as a value a component reads, for every place the list goes on the page: `queryCurrent` holds the resources that are not deleted, `queryDeleted` the deleted ones, and `queryLatest` both, as the [table of calls](#queries) says. Read it in a component's `<script setup>`, a `computed` or a template: the store subscribes for the scope that reads it, so a read outside any scope is never answered and stays at `ids: undefined`. Each takes the [`QueryDescriptor`](#resourcessubscribecurrent) its `subscribe…` call takes, and hands back one reactive object:

```typescript @check-example('packages/resources/src/frontend/types.ts')
interface StoreQuery {
  readonly ids: string[] | undefined;   // every result, in no order; undefined until the answer, and once refused
  readonly readError?: Error;           // the PermissionDeniedError it was refused with, or ended with once you lost `read`
}
```

- **Reading it is what subscribes, and the component's unmount lets go.** A page writes no dispose. A `computed` whose descriptor changes lets go of the old query while the component lives.
- **One call and descriptor are one object.** The store keys it by the hash of the query its call stores, so the same descriptor read in two components, or written out in a template on every render, is one query, whatever the order of its filter's keys.
- **The object leaves the store once nothing holds it** and a short grace period has passed. A later read starts again at `ids: undefined`.
- **Each result's value is in the store,** at `store.resources.<typeName>[id]`, as for [`subscribeCurrent`](#resourcessubscribecurrent). A deleted resource's entry holds its tombstone, which a "Deleted" list renders.
- **A delete moves a resource from one list to the other in one step.** Its message reaches the page once, and the store applies it to every list at once. So no render shows a deleted Deal in both `queryCurrent` and `queryDeleted` of one descriptor, or in neither.
- **Use the handle instead when nothing goes on the page,** or when the result needs handling before it does.
- **`queryCurrent`, `queryLatest` and `queryDeleted` are the store's own names.** An app's state cannot use them, and assigning one throws.

[Coding your UI § Data several people share](./coding-your-ui.md) shows it in a component, and [Show the refusal, and offer to ask](#show-the-refusal-and-offer-to-ask) shows its `readError`.

## `store.at` {#storeat}

**Tag**: `new-in-v3`

```typescript @check-example('packages/resources/src/frontend/types.ts')
readonly at: (target: MeshNodeTarget) => MeshNodeView;
```

Another mesh node's entries, shaped as `store.resources` is: the type, then the id, so the app's root node is `store.at('galaxy')._OrgNode[ROOT_NODE_ID]`. It takes what [`client.at`](#clientat) takes. Reading an entry subscribes to it at that mesh node, as a read under `store.resources` subscribes at the page's own, and the subscription is let go when the last reader unmounts.

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const appRootNode = computed(() => store.at('galaxy')._OrgNode[ROOT_NODE_ID]);
```

- **Another mesh node's view holds the platform's types alone,** for the reason `client.at` reaches only those. The page's own tier, `store.at('star')` on a workspace's page, is `store.resources`: the app's types too, and writable.
- **Another mesh node's view takes what [its platform types](#platform-types) take.** A write beneath an `_About` entry's `value` is sent to that mesh node, as one under `store.resources` is sent to the page's own. An assignment a type does not allow throws `InvalidArgumentError`, as one under `store.resources._OrgNode` does, and so does an assignment to the view whole. Change another mesh node's tree with `client.at(target).orgTree.*`.
- **An id names one resource per mesh node.** Every tree's root has the id `ROOT_NODE_ID`, so `store.at('galaxy')._OrgNode[ROOT_NODE_ID]` and `store.resources._OrgNode[ROOT_NODE_ID]` are two entries: the app's root and the page's own.
- **It can be read before the page has connected.** The view is empty until the page's address is known, and a `computed` or a template that read it then fills in when the address arrives.
- **A tier the page's scope lacks is an empty view.** A read cannot reject, so the `InvalidArgumentError` is logged once at `warn`.
- **`at` is the store's own name.** An app's state cannot use it, and assigning `store.at` throws.

The view `store.at(target)` hands back also sits in the store under the mesh node's address, beside the page's own types. An app reads it through `store.at`, and meets the address only as a [middleware](#middleware)'s `path`.

## `store.lmz.connection` {#lmzconnection}

**Tag**: `implemented-in-spike`

The factory mirrors the underlying `MeshClient` connection state to reserved paths so the UI can bind declaratively without event listeners:

| Path | Type | Description |
| --- | --- | --- |
| `store.lmz.connection.state` | `'connecting' \| 'connected' \| 'reconnecting' \| 'disconnected'` | Initialized to `'disconnected'`. Updated on every connection-state transition. |
| `store.lmz.connection.connected` | `boolean` | Initialized to `false`. `true` iff `state === 'connected'`. |
| `store.lmz.connection.lastConnectedAt` | `number \| undefined` | Set on each `'connected'` transition (`Date.now()`). Unset before first connect. |
| `store.lmz.connection.batchesCutOff` | `number` | Initialized to `0`. How many batches in a row a dropped connection cut off, the most at any one mesh node. Set back to `0` when a batch lands or the Client stops. From `3`, the Client logs each cut-off at `error` and the platform adds one toast ([Coding your UI § Toasts](./coding-your-ui.md#toasts)). A cut-off counts toward no `OutOfSyncError`. |

The factory writes to these paths on every transition; user code never registers a connection-state listener. The initial seed values are intentional so first-paint reads never return `undefined`.

## `store.lmz.profiles` {#lmzprofiles}

**Tag**: `new-in-v3`

Public profiles keyed by `profileId`, delivered on a dedicated channel (never `store.resources.*`). **Reading a path auto-subscribes** the profile (refcounted, grace-period-aware, windowed) — the same auto-subscribe as resources. The entry reads `undefined` until the profile's first answer arrives, so read it as `store.lmz.profiles[profileId]?.value?.nickname`.

| Path | Type | Notes |
| --- | --- | --- |
| `store.lmz.profiles[profileId].value.name` | `string \| undefined` | Full name (OIDC). |
| `store.lmz.profiles[profileId].value.nickname` | `string \| undefined` | Display / casual name. |
| `store.lmz.profiles[profileId].value.picture` | `string \| undefined` | Avatar image URL. |

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// The name to show for a `profileId`: the nickname, else the full name, else yours.
const nameOf = (profileId?: string) => displayNameOf(store, profileId) ?? 'Someone';
```

`displayNameOf(store, profileId)` comes from `@lumenize/resources/frontend`. It answers `undefined` when there is no name to show: the grant has no `profileId`, the profile has not answered yet, or it holds neither name. Call it from a template or a `computed`, and what it shows follows the profile as it changes.

Read-only through the store. Resolve `profileId`s you already hold — `client.claims.profileId` for the current user, the `profileId` in a grant of the [org tree](#orgnode), or the ids in a roster. See [`client.subscribeProfile`](#subscribeprofile).

## `client.claims` {#clientclaims}

**Tag**: inherited from `MeshClient`

NebulaClient extends [`MeshClient`](/docs/mesh/lumenize-client), so `client.claims` (the decoded JWT payload — `sub`, `aud`, `access`, etc.) is available with no Nebula-specific wrapping. See [mesh: the Client § Client identity](/docs/mesh/lumenize-client#client-identity-clientclaims) for the full surface. Idiomatic Nebula use is per-user keying: `store.resources.todoList[client.claims.sub]`. For admin-only UI, gate on **both** `client.claims.access?.scopeAdmin` (Galaxy/Universe scope admin) and an `admin` grant in the org-tree (app admin) — see [Coding your UI § Gating admin-only UI](./coding-your-ui.md#gating-admin-only-ui).

**Type — non-null on NebulaClient.** `MeshClient` is generic over its claims payload — `MeshClient<TClaims extends AuthClaims = AuthClaims>` with `get claims(): Readonly<TClaims> | null` (it has a genuine null window before first refresh). `NebulaClient extends MeshClient<AuthClaims>` and **re-declares the getter to drop the `| null`** — `get claims(): Readonly<AuthClaims>` — because the availability contract below guarantees it's populated by the time app code runs. The re-declaration is behaviorally neutral (the runtime getter is the inherited one; it only narrows the type). This is what lets the doc examples write `client.claims.sub` without a `!` or `?.` and still pass strict TypeScript.

The fields app code relies on (full payload is minted by Mesh's auth layer):

```typescript @check-example('packages/mesh/src/auth/types.ts')
export interface AuthClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  iat: number;
  jti: string;
  access: AccessEntry;
  profileId: string;
  act?: ActClaim;
}
```

`access` carries `authScope` (the membership this token rests on, verbatim — e.g. `"george-solopreneur"` for a Universe-level member) and `scopeAdmin` (`true` for a Galaxy/Universe scope admin, omitted when false). `aud` is the scope of the page's host, and it is what the token acts from: with `scopeAdmin`, it administers that scope and everything beneath it, and every token reaches the scopes above it by passage alone. A scope covers itself and every scope beneath it, by whole dot-separated segment. `profileId` is the bearer's own public profile handle; `act` is present only under impersonation.

**Availability contract (pinned).** Under the hood `claims` is `null` until the client's first token refresh completes, and `client` is not Vue-reactive — claims-gated bindings never re-evaluate on their own. Studio-generated apps close this window structurally: the bootstrap top-level-awaits the factory's [`ready`](#createnebulaclient) promise, so **`client.claims` is populated by the time any component renders** — which is exactly what makes the non-null narrowing sound. A page whose `ready` rejects never mounts its app, so no component meets a null `claims` there either. Code that runs *outside* that contract (admin tools, scripts, anything before `ready`) is the one place the narrowing over-promises: there, treat `claims` as possibly-null and guard with `?.`.

`sub` is a bare UUID minted by Mesh's auth layer — the same string that keys org/permission-tree grants (see [client.orgTree](#clientorgtree)).

## `Snapshot` and `SnapshotMeta` {#snapshot}

**Tag**: `implemented-in-spike` (shape shipped server-side in [`packages/resources/src/snapshots.ts`](https://github.com/lumenize/lumenize/blob/main/packages/resources/src/snapshots.ts); `mimeType` lands new-in-v3 alongside files-as-resources)

What `resources.read` and `resources.subscribe` resolve with, and what every store entry holds: `store.resources.<rt>[<rid>].value` is `Snapshot.value`; `store.resources.<rt>[<rid>].meta` is `Snapshot.meta`.

```typescript @skip-check
interface Snapshot {
  value: unknown;          // structured-clone-capable; shaped by your ontology
  meta: SnapshotMeta;
}

interface SnapshotMeta {
  validFrom: string;   // the resource's version: ISO 8601, the moment the write that produced this snapshot committed
  nodeId?: string;     // org/permission-tree node the resource is attached to (present on every resource snapshot)
  typeName?: string;   // ontology type name
  deleted?: boolean;   // true for soft-deleted (tombstoned) resources
  mimeType?: string;   // IETF media type, set where MIME is meaningful (file resources, blobs)
}
```

- **User code reads `meta`; only the framework writes it.** Writes to `meta.*` pass through middleware unchanged but are warned-on in debug builds.
- **Tombstones are real snapshots.** A deleted resource keeps its last `value`; `meta.deleted: true` is the only deletion signal — check it *before* any `value` truthiness test (see [Coding your UI § Loading and first paint](./coding-your-ui.md#loading-and-first-paint)). A `null` from `read` means "never created", not "deleted".
- `meta.nodeId` and `meta.typeName` are on a resource the page has just created too: the store writes them from the create's own op, before any push arrives.
- `meta.nodeId` is how UI code attaches new resources next to existing ones — [Coding your UI § Atomic append](./coding-your-ui.md#atomic-append--adding-to-a-collection) creates a todo at the list's `meta.nodeId`.
- `meta.recordedClaims` is on every snapshot a page receives: who wrote it, as `sub`, `profileId`, `aud`, `access` and any `act` chain, whole. `meta.validTo` and `meta.ontologyVersion` ride with it. Treat `meta` as an open, read-only shape.

## `textMerge` {#textmerge}

**Tag**: `new-in-v3`

```typescript @skip-check
function textMerge(server: string, local: string, base: string): string;
```

Three-way merge helper (LCS-based) for long-form text fields, used inside a `'use-this'` resolver to preserve both the local user's edits and a concurrent server-side commit. Exported from `@lumenize/resources/frontend`'s top level.

`base` is the **common ancestor** — the value both `local` and `server` diverged from — and it is required for the merge to preserve both sides: pass `resolution.base.value.<field>`, never `resolution.server.value.<field>`. (With `base === server` the server→base diff is empty and the merge collapses to "local wins," silently dropping the concurrent edit.) The `'conflict-pending'` resolution supplies `base` directly (see [TransactionResourceResolution](#transactionresourceresolution)) — your handler just reads `resolution.base.value`. The framework sources it client-side as the value the local edit was based on and keeps it current as that baseline advances (across a clean commit, and across a chained `'use-this'` re-conflict, where `base` becomes the previous conflict's `server` snapshot). It is never a server-side history lookup.

**Registration**: annotating a field [`@longform`](./ontology.md#annotations) does not register a resolver yet. A type with a long-form field needs its own [`onTransactionResourceResolution`](#resourcesontransactionresourceresolution) handler, calling `textMerge` for each such field. See [Resources § Text fields specifically — don't leave the default](./resources.md#text-fields-specifically--dont-leave-the-default).

**Limitations**: `textMerge` preserves *non-overlapping* concurrent edits but can garble or drop characters when two edits overlap the same span. Full protection for keystrokes typed *before* a concurrent fanout arrives is provided by the synced-state middleware holding fanouts while a resource has pending optimistic writes (shipped alongside this helper in v3). Conflict-free collaborative editing under arbitrary interleaving needs a CRDT — out of scope for 5.3.7 (see [tasks/archive/nebula-frontend.md § Out of scope](https://github.com/lumenize/lumenize/blob/main/tasks/archive/nebula-frontend.md)). The sibling `setUnion` / `counterMerge` helpers remain deferred-post-5.3.7.

## Handler bindings {#handler-bindings}

**Tag**: `deferred-post-5.3.7`

When the handler is called with `'conflict-pending'`, the resolution carries a `context.bindings` field intended to expose the per-field DOM bindings under the conflicting resource, so the handler can trigger custom UX of its own (apply a class to a parent card, fire a JS animation, jump-scroll to the conflict, etc.).

```typescript @skip-check
// Shape, when the resolution is 'conflict-pending':
type ConflictPending = {
  kind: 'conflict-pending';
  local:  { value: unknown; ifUnchangedSince: string };
  server: Snapshot;
  base:   { value: unknown; ifUnchangedSince: string };
  context: { bindings: Map<string, HTMLElement[]> };
};
```

**Status**: `context.bindings` is always an empty `Map`. No element is mapped to a path, and a refused store write shows through the entry's `writeError` and a toast instead ([Coding your UI § Toasts](./coding-your-ui.md#toasts)). The argument's shape stays, so a handler's signature does not change if binding discovery lands.

## `TransactionOutcome` {#transactionoutcome}

**Tag**: `implemented-in-spike` for the `'committed'` shape; **`new-in-v3`** for `TransactionRefusedError` and the per-op fates it carries.

What `transaction()` resolves with, once every op has committed:

```typescript @check-example('packages/resources/src/frontend/conflict-outcome.ts')
type TransactionOutcome = { kind: 'committed'; resources: ResourceMap };
```

`resources` holds each op's [`TransactionResourceResolution`](#transactionresourceresolution) by resource id: `committed`, with the `value` that landed, which is a handler's merge when one answered `'use-this'`. Every other end rejects ([How a call fails](#how-a-call-fails)), so a caller reads the outcome only to see a merge.

### `TransactionRefusedError` {#transactionrefusederror}

What `transaction()` rejects with when nothing committed: the host refused the transaction, or the tab caught up and decided from what it then held that the host would refuse it.

| Field | Holds |
| --- | --- |
| `name` | `'TransactionRefusedError'` |
| `resources` | each op's fate by resource id, the same map a commit resolves with |
| `retryable` | `true` when every op that did not commit is `'retries-exhausted'` or `'sibling-refused'`, since a repeat of the whole batch may then commit; absent otherwise |
| `latestMoment` | present only when a conflict refused the round that ended the transaction. It is the host's latest moment when the host refused, or the moment the tab caught up to when the tab decided. It is absent when the last refusal was for validation or permission. A second attempt may name it ([Explicit version override](#explicit-version-override)) |

Each op's fate says what to show:

- **`'permission-denied'`, with `nodeId` and `permission`:** whom to ask, found by climbing the org tree from that node to the nearest person holding `admin` there.
- **`'validation-failed'`, with `errors`:** the fields to fix.
- **`'use-server'` and `'human-in-the-loop'`, with the server's `snapshot`:** a conflict ended with the server's value, or was left for the person to merge. The tab takes that snapshot from the batch the conflict started, not from the refusal. Neither carries `retryable`, since a blind resubmit would overwrite the value the page chose to keep.
- **`'deleted'`, with its `tombstone`:** the resource was deleted, and an `undelete` brings it back.
- **`'sibling-refused'`:** another op of the batch sank this one: it was sound, or its conflict was being merged.

What each end does to the optimistic store:

| End | Optimistic store |
| --- | --- |
| Resolves | Per op, as its [`TransactionResourceResolution`](#transactionresourceresolution) says. The per-type handler has already run. |
| `TransactionRefusedError` | Per op, as its fate says: most roll back, `'use-server'` writes the server's value through, `'human-in-the-loop'` stays painted, `'deleted'` writes the tombstone. The per-type handler has already run. |
| `TimeoutError`, or the send's own Error | Every optimistic write rolls back, and no handler runs. |
| `OntologyStaleError` | Nothing changes: `onShouldRefreshUI` has run, and a reload follows. |

The transaction's own 10 s timeout runs only while the Client is connected. A write made offline waits, so a blip never rolls it back, and a "your changes are queued" banner stays honest. A write already sent when the connection drops waits as well, and is sent again when the host could not keep its answer. Only a stop of the Client ends the wait, with the Error it stopped with: `LoginRequiredError` when the session ends, `HostDeletedError` when the scope was deleted, and `OutOfSyncError` when batches keep failing. (Held writes live in memory only; a full page reload while offline drops anything unsent.)

## `TransactionResourceResolution` {#transactionresourceresolution}

**Tag**: `new-in-v3` (replaces the shipped flat `TransactionResolution` shape).

What the per-type handler receives for each resource in a transaction. The handler fires once per resource per transaction for terminal branches; for the non-terminal `'conflict-pending'` branch, it may fire multiple times across a `'use-this'` chain before the resource reaches a terminal resolution.

```typescript @check-example('packages/resources/src/frontend/conflict-outcome.ts')
type TransactionResourceResolution =
  // Non-terminal — handler MAY return a ConflictResolverVerdict to drive the chain.
  // Undefined return falls through to the framework default ({ kind: 'use-server' }).
  | {
      kind: 'conflict-pending';
      local:  { value: unknown; ifUnchangedSince: string };   // your in-flight edit + the moment its write named
      server: Snapshot;                            // the conflicting committed version
      base:   { value: unknown; ifUnchangedSince: string };    // common ancestor — the value `local` diverged from (see below)
      context: { bindings: Map<string, HTMLElement[]> };  // deferred-post-5.3.7; empty Map in 5.3.7
    }

  // Terminal — handler return is ignored.
  | { kind: 'committed';         validFrom: string; value: unknown }   // value: what landed, yours or a handler's merge
  | { kind: 'use-server';        snapshot: Snapshot }
  | { kind: 'human-in-the-loop'; snapshot: Snapshot }
  | { kind: 'retries-exhausted'; snapshot: Snapshot; attempts: number }
  | { kind: 'validation-failed'; errors: unknown }
  | { kind: 'permission-denied'; nodeId: string; permission: PermissionTier }   // the node and permission to ask for
  | { kind: 'sibling-refused' }                                          // sunk by another op of the batch
  | { kind: 'deleted';           tombstone: Snapshot };
```

Effect on the optimistic store, per branch:

| Resolution | Optimistic state for that resource | Notes |
| --- | --- | --- |
| `'conflict-pending'` | Optimistic state unchanged from pre-resolution. Handler is deciding. | Handler returns a [`ConflictResolverVerdict`](#conflictresolververdict) to drive the next step. |
| `'committed'` | `meta.validFrom` updated to the moment the write committed at. | The write landed; `value` is what landed, a handler's merge included. |
| `'use-server'` | Server's `value` + `meta` already written through. | The user's write was reverted to the server's authoritative value, and the transaction rejects. |
| `'human-in-the-loop'` | Optimistic stays painted. | App owns the eventual resolution submission (typically a "review later" UI). |
| `'retries-exhausted'` | Roll back to the baseline (the value at the version the failed submission named; for a `use-this` chain, the last conflict's server snapshot). `snapshot` is the latest server snapshot; `attempts` is how many `'use-this'` re-submits ran. | Surface to user. |
| `'validation-failed'` | Roll back to the baseline (the value at the version the failed submission named; for a `use-this` chain, the last conflict's server snapshot). `errors` carries the server's per-field messages. | Surface validation messages. |
| `'permission-denied'` | Roll back to the baseline (the value at the version the failed submission named; for a `use-this` chain, the last conflict's server snapshot). | Surface "not authorized", naming whom to ask from `nodeId` and `permission`. |
| `'sibling-refused'` | Roll back to the baseline, or, for an op whose conflict a handler was merging when another op's verdict sank the batch, the server's value is written through. | Another op of the batch was refused, and nothing committed. |
| `'deleted'` | The tombstone is written through, so `meta.deleted` is `true`. No resolver runs and nothing is sent again. | The resource was deleted before the write arrived. Tell the user it was deleted, and offer to restore it with an `undelete`. |

The `'use-this'` verdict from the handler is intermediate — never appears as a `TransactionResourceResolution` branch — it triggers a re-submission of the whole batch: this op with the handler-returned value at the server's current version, and every other op with its own value at its own version. A sound op stays painted while a handler decides, since nothing has committed. A successful chain terminates in `'committed'`; a failed one terminates in `'retries-exhausted'`.

**Atomicity invariant**: the server is atomic (all-or-nothing), so a transaction commits every op or none. It resolves when every op landed with the value the page sent or a handler merged, and rejects with [`TransactionRefusedError`](#transactionrefusederror) otherwise, including when a conflict ended at `'use-server'` or `'human-in-the-loop'`. `resources`, on the outcome or on the Error, holds each resource's final state.

## `ConflictResolverVerdict` {#conflictresolververdict}

**Tag**: `implemented-in-spike` for the shape (under the old name `ConflictResolution`); renamed to disambiguate from `TransactionResourceResolution`.

What the handler returns from the `'conflict-pending'` branch.

```typescript @skip-check
type ConflictResolverVerdict =
  | { kind: 'use-server' }
  | { kind: 'use-this'; value: unknown }
  | { kind: 'human-in-the-loop' };
```

- `'use-server'` — accept the server's value, abandon local changes for this resource.
- `'use-this'` — re-submit the whole batch, this op with `value` and the server's new version. The verdict `value` is also painted optimistically (it's a fresh optimistic write at the server baseline — the merged text is visible while the re-submission is in flight and stays painted when it commits). Bounded by `maxRetries` — on cap, the resource lands at `'retries-exhausted'`.
- `'human-in-the-loop'` — defer to the user. Optimistic state stays painted; the handler (or app code outside it) is responsible for any follow-up `transaction()`.

The handler can be sync or async. The in-flight queue's 10 s timeout is **suspended** during handler execution at `'conflict-pending'` — a modal can sit open for minutes without a `TimeoutError`.

Returning `undefined` (or omitting the return) from `'conflict-pending'` falls through to the framework default `{ kind: 'use-server' }`. The handler is required for nothing — without one, the framework still applies sensible defaults (server-wins on conflict, and a toast for a store write that was not saved).

For details on `context.bindings`, see [Handler bindings](#handler-bindings).

## Internal mechanics

The following surfaces are not user-facing API but are listed for completeness — they show up in error messages, debug builds, and source spelunking.

### Middleware

```typescript @skip-check
type Middleware = (args: {
  path: string;
  oldValue: unknown;
  newValue: unknown;
  context: WriteContext;
}) => unknown;

type WriteContext = { source: 'local' | 'remote' | 'rollback' | 'computed' };
```

Fires on every write through the Proxy `set` trap — and on intercepted collection-mutator calls (`Map.set/delete/clear`, `Set.add/delete/clear`) on values under `store.resources.*.value`, which run the identical middleware chain as property assignments (see [tasks/archive/factory-collection-sync.md](https://github.com/lumenize/lumenize/blob/main/tasks/archive/factory-collection-sync.md)). For a mutator-driven invocation: `path` is the owning collection's path (e.g. `resources.todo.t1.value.tags`), `oldValue` is a pre-mutation snapshot of the collection, and `newValue` is the post-mutation value; returning a substitute collection applies it in place of the mutation. No-op mutations (`add` of an existing element, `set` to a deep-equal value, `delete` of an absent key, `clear` on empty) skip the chain entirely — parity with the `set` trap's deep-equal dedup. Return a value to substitute for `newValue`; return `undefined` to leave `newValue` unchanged; throw to abort the write entirely.

`context.source` discriminates origin:

- `'local'` — user-driven write (v-model, direct assignment). Synced-state middleware processes these.
- `'remote'` — server fanout. Synced-state middleware skips.
- `'rollback'` — framework restoring a pre-write value after a failed transaction. Synced-state middleware skips.
- `'computed'` — the factory filing the `resources` an app passed as its initial state. Synced-state middleware skips.

Register additional middleware via `use()` from the factory return. Synced-state middleware is always-on and runs LAST, after the user chain: a user middleware abort (throw) therefore also aborts the submission, and synced-state sees the final post-substitution value.

**`path` is a lodash-style path, and a segment that holds a dot is quoted.** An entry of the page's own mesh node is `resources.Todo.<id>.value.title`, and an id with a dot in it is `resources.Todo["list.1"]`. An entry of another mesh node carries that node's address as its second segment, the binding's name and the instance's name joined by `/`: `resources["GALAXY/acme.crm"]._OrgNode.<id>.value`. lodash's `toPath` splits either back into its segments.

**Contract**: a middleware MUST NOT write to its own path inside its callback (would re-enter the `set` trap). Cross-path writes from inside a middleware ARE allowed and fire their own middleware chains.
