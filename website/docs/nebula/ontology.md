---
title: Ontology
description: How you define resource types in Nebula — the .d.ts schema, per-type configuration, references, and how the ontology becomes a runtime parser-validator.
---

# Ontology

:::warning Outline only
This page is a stub outlining planned content. Sections list what they'll cover but bodies are not yet written. Drafting begins after the `coding-your-ui.md` manual review pass and a separate review of `resources.md` and `api-reference.md`.
:::

The **ontology** is the single declaration of what resource types exist in your Nebula app, what shape each one has, how it references other types, and how it behaves under conflict. It's the first conversation Studio has with a user-developer — before any UI work happens, you and Studio agree on the data model. From the LLM's point of view, the ontology is the cornerstone context for everything else.

## What an ontology is

- The folder `src/ontology/`. Its `types.d.ts` holds the types, and its `index.ts` holds `export type * from './types';`, so the rest of the app imports them from `./ontology`. `index.ts` also exports the ids of the app's own nodes and the hook that creates them, as [The app's nodes](#app-nodes) shows. Lumenize writes the platform's own declarations, `_OrgNode` among them, into `_platform.d.ts` beside them before each build.
- Defines resource types via standard TypeScript `interface` / `type` declarations.
- Annotated with JSDoc-style tags (`@title`, `@description`, `@inverse`, etc.) that Studio's LLM and the runtime parser-validator both consume.
- Compiled by [typia](https://typia.io), when a build changes the file, into a runtime parser-validator (see [@lumenize/ts-runtime-parser-validator](../ts-runtime-parser-validator/index.md) for the compilation pipeline).
- The single source of truth: the server validates every transaction against it; the client uses it for typed `store.resources.<type>` access (typed access is a planned addition — currently `Record<string, any>`).

## The app's nodes: the `onNewOntologyVersion` hook {#app-nodes}

An app's pages query at nodes its code names, such as a `deals` node every page lists Deals under. Those nodes have to be in the tree before a page asks. So `src/ontology/index.ts` exports each one's id as a constant, and exports the `onNewOntologyVersion` hook, which creates them:

```typescript @check-example('packages/resources/test/fixtures/deals-ontology/index.ts')
import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every page lists Deals under. */
export const DEALS_NODE_ID = '6f1c2a90-0000-4000-8000-00000000d001';
/** The node closed Deals move to. */
export const ARCHIVE_NODE_ID = '6f1c2a90-0000-4000-8000-00000000d002';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(DEALS_NODE_ID, rootNodeId, 'deals', 'Deals'),
    orgTree.ensureNode(ARCHIVE_NODE_ID, rootNodeId, 'archive', 'Archive'),
  ]);
}
```

A page imports the ids from the same place, `import { DEALS_NODE_ID } from './ontology'`, so the page and the hook never disagree about a node.

- **A Star runs the hook when it moves onto a new ontology version, and answers no call at that version until the hook is done.** Every change to a file in `src/ontology/` is a new version. On the `.dev` Star that is each build that changes the folder, and the first page that loads after a wipe of the test data. A page at the new version waits while the hook runs, and then gets its data.
- **The hook makes the tree calls a page makes.** `orgTree` is a page's `client.orgTree`, and `rootNodeId` is the root's id. Reading, writing and querying records answer `OntologyStaleError` for now, because writing records at a new version is what data migrations will do.
- **The hook reaches only the Star it runs in.** Its context has a page's `at` too, and `at('star')` is the hook's own `resources` and `orgTree`. A call through `at` for any other mesh node, such as `at('galaxy').orgTree.getState()`, rejects with `InvalidArgumentError`: a mesh node never waits on another, so the hook has nothing there to await.
- **Send the calls together, with `Promise.allSettled`.** One call that is refused, such as an `ensureNode` whose slug another node already took, then leaves the others to run, and the version installs without that node. The platform logs each refused call at `warn`, and on `.dev` Studio hears of it in the turn that built the version. Awaiting each call in turn is slower: a hundred `ensureNode` calls took 2 s one by one, and 0.1 s together.
- **A hook that throws leaves the Star on the version it had.** The new version is not recorded, and the error is logged at `error`. A page built against the new version is told it is stale. A call the hook made before it threw stays done.
- **The hook runs again at every version, so every call it makes has to be safe to run again.** `ensureNode` creates a node only where its id is absent, and otherwise leaves the node as it stands, an admin's rename or move included. So the hook ignores what `ensureNode` resolves, and nothing needs to check it. `renameNode`, `relabelNode` and `setPermission` write their value again at every version, undoing an admin's change, so the hook calls them only for what the app needs back.
- **A grant the app needs at every version goes through `setPermission`, after `checkPermission` says it is missing.** The check lets an admin's raised permission stand. A starting grant an admin may change later goes in `ensureNode`'s `grants` instead, since `ensureNode` writes nothing to a node that is already there.
- **The folder imports nothing from outside itself, except types with `import type`.** The hook runs on the Star, with no network, so an import of a package or of a file outside `src/ontology/` fails the build with a message naming it.
- **A node the app's code names is not offered for deletion on any page.** An admin can still delete one. The hook's next `ensureNode` of it is then refused, and the platform logs that.
- **Every Star's tree already holds a node slugged `about` beneath the root, and anyone at all can read what sits on it.** It holds the Star's `_About`, its name, picture and description, at the id `ABOUT_ID`. So the slug `about` is taken beneath the root: an `ensureNode` that asks for it there is refused with `SlugTakenError`. Give the app's own node another slug, and put none of the app's data on `about`, since its grant would let anyone read it.
- **The slug `chats` is taken beneath the root too.** It is the node above every chat with [the app's agent](./app-agent.md), and an `ensureNode` that asks for the slug there is refused the same way. An app with chats of another kind puts their node elsewhere, or calls it something else, such as `team-chats`.

## Defining a type

Will show:

- `interface MyType { ... }` shape declarations.
- Primitive fields (`string`, `number`, `boolean`, `Date`, ULID/UUID `string` typedefs).
- Embedded objects and arrays of embedded objects.
- Optional vs required (`field?:` vs `field:`) — per the project's `optional-over-nullable` preference, default to `field?: T`, not `field: T | null`.
- Default values (via TypeScript's default-value tricks or annotations — open: which mechanism to prefer).
- Constraints: numeric ranges, string patterns, enum literal unions, etc. (via typia tags).

> **Open**: how to express constraints. typia supports JSDoc tags like `@minimum 0`, `@pattern "..."`, but also branded types. Both work; need to pick a canonical idiom for Studio's LLM to use consistently.

## References between types

A field whose type is another ontology type is a **relationship**, and Nebula models relationships **by id (foreign key) — never by embedding**. This is a hard contract ([ADR-006](https://github.com/lumenize/lumenize/blob/main/docs/adr/006-resources-reference-by-id.md)):

- **A reference field holds the *id* of the related resource, not the resource itself.** You write the related *type* in the schema (`list: TodoList`); on the wire and in storage that field is the related resource's id `string` — Nebula derives this "write shape" automatically. A to-many reference (`members: User[]`) is an array of ids (`string[]`).
- **Related resources are created and updated as separate ops in one transaction.** A `transaction(...)` is a map of independent ops that commit atomically, so "create a parent and its children together" is several ops in a single call — each with its own client-supplied id, each reference field pointing at a sibling's id. The client owns every id (Nebula never generates them) and wires the relationships explicitly.
- **Embedding is for composition *within* one resource, not for references.** Inline object/array fields (`address: { city: string }`) are part of that one resource's value and its single snapshot. A resource's value round-trips the full structured-clone space — `Map`, `Date`, cycles, shared (aliased) sub-objects — but that richness lives *inside* one value; it does not reach *across* resource references, which are always ids.
- **Embedding an object where an id belongs is rejected loudly.** Passing the related object (or a nested/cyclic object) into a reference field fails validation with a message that names the field and its target type and tells you to reference by id — not a cryptic type error.

Example — a todo that references its list by id, created with the list in one atomic transaction:

```typescript @skip-check
// ontology
interface TodoList { title: string }
interface Todo {
  title: string;
  list: TodoList;     // a relationship — sent/stored as the TodoList's id string
  done: boolean;
}

// client: create the list and a todo that references it, atomically
const listId = crypto.randomUUID();
const todoId = crypto.randomUUID();
await client.resources.transaction({
  [listId]: { op: 'create', typeName: 'TodoList', nodeId, value: { title: 'Groceries' } },
  [todoId]: { op: 'create', typeName: 'Todo',     nodeId, value: { title: 'Milk', list: listId, done: false } },
});
```

Still to document (mechanism, not yet settled):

- The `@inverse` annotation for declaring back-references (e.g., `User.todos` is the inverse of `Todo.ownerId`).
- One-to-one, one-to-many, many-to-many — how each shows up in the ontology and on the store.
- **Reference integrity is deferred.** Today validation checks only that a reference is a well-formed id `string` — it does **not** verify the referenced resource exists, so a dangling id is accepted. Enforcing "the referenced resource exists, or is created in the same transaction" is a planned, **intra-Star, same-transaction**-scoped feature (cross-Star references are ids that can't be checked at write time and stay eventually-consistent). Tracked in the backlog.

## Annotations

Two categories of annotation, named consistently within each category:

- **Pure-config annotations** — named after the knob they set. Example: `@debounce(quietMs, maxWaitMs)`.
- **Semantic field-shape annotations** — named after what the field IS. Effects derive from the shape and may span multiple concerns. Example: `@longform`.

The asymmetry is intentional. Config-named annotations are unambiguous about scope ("ah, this sets debounce"). Semantic-named annotations let the framework decide what behaviors that shape implies, so the user-developer declares intent once and gets multiple right defaults across resolver registration, debounce timing, UI rendering, etc.

### Inventory

| Annotation | Category | Effect |
|---|---|---|
| `@title` | metadata | Display name for Studio's UI surfaces (form labels, list headers). |
| `@description` | metadata | Human/LLM explanation; Studio consults when reasoning about the type. |
| `@inverse` | reference | Back-reference declaration for relationships. |
| `@index` | query | Declares an index, so a query can filter on the field. See [Indexes](#indexes). |
| `@deprecatedValues` | query, UI | Names the values of a union of string literals that are no longer offered for a new choice. See [A field with a fixed list of values](#fixed-values). |
| `@debounce(q?, m?)` | config | Debounce timing for writes to this field. `@debounce(0)` makes the field commit immediately (no debounce) — used for booleans, enums, anything click-to-commit. |
| `@longform` | semantic | This field is long-form text. Effects: a longer maximum wait than the framework default (default `quietMs: 1000`, `maxWaitMs: 5000`), auto-register a text-merge conflict resolver, Studio renders as `<textarea>` in generated UI. |
| typia validation tags (`@minimum`, `@maximum`, `@pattern`, `@format`, etc.) | validation | Standard typia constraints; see [@lumenize/ts-runtime-parser-validator](../ts-runtime-parser-validator/index.md). |

### Indexes {#indexes}

A query filters on a field only when an index lets it look the value up ([`subscribeCurrent`](./api-reference.md#resourcessubscribecurrent)). Declare one with `@index`:

```typescript @skip-check
/** @index stage, amount */
export interface Deal {
  title: string;
  /**
   * @title Owner
   * @index
   */
  owner: Person;
  stage: 'lead' | 'open' | 'won';
  amount?: number;
}
```

- **On a field,** `@index` takes no text and indexes that field. `{ 'value.owner': personId }` can now be looked up.
- **On the interface,** `@index stage, amount` indexes several fields together, in that order. It serves a filter on `stage`, or on `stage` and `amount`, and not one on `amount` alone.
- **Put each JSDoc block on a line of its own,** directly above what it belongs to. `{ /** @index */ owner: Person }` on one line is refused at build, because TypeScript attaches that comment to nothing.
- **A field inside an inline object** takes `@index` on itself, or a dotted path on the interface: `@index address.city`.
- **What can be indexed:** a string, a number, a boolean, a `Date`, a relationship to one resource, and a union of string literals. An array, `Set`, `Map`, bigint or inline object cannot, and declaring one is refused at build.

**Index what the app filters by, and nothing else.** Every index adds one stored row to each write of its type, and a write costs about a thousand times what a read does. Declare `@index` on each relationship a query filters by, and on the other fields a filter really uses. For a type that will only ever hold a few resources, skip the index and pass `allowScan: true` in the query.

### A field with a fixed list of values {#fixed-values}

A union of string literals is a field with a fixed list of values, and the order they are written in is their order:

```typescript @skip-check
export interface Deal {
  /**
   * @title Stage
   * @index
   * @deprecatedValues qualified, stalled
   */
  stage: 'lead' | 'qualified' | 'open' | 'stalled' | 'won';
}
```

- **A query compares by that order.** `{ 'value.stage': { $gt: 'open' } }` selects `stalled` and `won`, and `{ 'value.stage': { $lt: 'open' } }` selects `lead` and `qualified`. An index on the field serves it.
- **Never remove a value that a resource has held.** History keeps every value ever written, and a removed value fails validation when an old resource is next saved. Add new values where they belong in the order.
- **Mark a value nobody should pick any more with `@deprecatedValues`.** It stays valid to store and to query, and keeps its place in the order.
- **A dropdown offers the values that are not deprecated, plus the one the resource holds now.** A Deal still at `stalled` shows `stalled` selected, and a Deal at `open` is not offered it.
- **Moving a value changes what every comparison on the field means**, from the build that moves it.
- A value named in `@deprecatedValues` that the union does not hold is refused at build, and so is the tag on any other kind of field. A value with a comma in it cannot be named.

**A number field holds a finite number.** A write holding `Infinity`, `-Infinity`, `NaN` or `-0` in a `number` field is refused, as is an invalid `Date`, because no query could compare it. Leave the field out when there is no value.

### Type-derived defaults (no annotation needed)

Most fields get sensible debounce config from their type. Studio's LLM relies on these so the user-developer doesn't have to think about timing for routine fields:

| Field type | Default debounce |
|---|---|
| `boolean` | `{ quietMs: 0 }` (eager — click-to-commit) |
| enum / literal union (e.g., `'open' \| 'done'`) | `{ quietMs: 0 }` (eager) |
| `string` (short) | inherits type default (`1000` / `3000`) |
| `string` with `@longform` | inherits the `@longform` config |
| `number` | inherits type default |
| arrays / objects / embedded | inherits type default |

Explicit `@debounce(q, m)` always overrides the type-derived default.

### Example

```typescript @skip-check
interface Todo {
  /** @title("Title") */
  title: string;                  // short string → inherits type default

  /** @longform */
  description: string;            // long-form → longer maximum wait + text-merge + <textarea>

  done: boolean;                  // boolean → @debounce(0) implied

  status: 'open' | 'done';        // enum → @debounce(0) implied

  /** @debounce(2000, 10000) */
  notes: string;                  // explicit override — used for, e.g., journal entries
}
```

Studio's LLM, when generating the ontology, picks annotations from a small rule table (covered in [tasks/nebula-studio.md § Code Generation](https://github.com/lumenize/lumenize/blob/main/tasks/nebula-studio.md#code-generation)). The user-developer typically only sees explicit annotations during review.

### How annotations reach the runtime

The compiler (typia or our extension) reads the .d.ts when a build compiles it and emits a config map alongside the validator bundle. The factory loads the bundle at startup and applies the per-field debounce config to its synced-state middleware automatically. For runtime overrides (rare — A/B testing, dynamic config), [`client.resources.transactionDebounce(rt, opts)`](./api-reference.md#resourcestransactiondebounce) is the override surface.

*(Status: the per-field debounce-config emission is post-demo. The initial release ships the global framework defaults — 1000 ms quiet / 3000 ms maxWait — for every field, with `transactionDebounce` as the per-type override; per-field annotations take effect once the emission lands, the global defaults remaining the fallback for unannotated fields. `@longform` registers no conflict resolver yet either, so a type with a long-form field registers its own text-merge handler — see [Resources § Text fields specifically](./resources.md#text-fields-specifically--dont-leave-the-default). Its `<textarea>` effect is Studio's to apply, and applies now.)*

Precedence: runtime override > ontology annotation > type-based default > framework default.

## Per-type conflict resolvers

Conflict-resolver registration is **per resource type** — the right merge strategy for a text-body field is different from the right strategy for a status enum or a set-of-tags. Conceptually the resolver is a property of the type, alongside its shape.

Will cover:

- Where the registration lives in code (see open question below).
- The handler signature and the `TransactionResourceResolution` shape (link to [Resources § Per-resource behavior](./resources.md#per-resource-behavior--the-ontransactionresourceresolution-handler) for the full union; this section just shows per-type recipes).
- Common per-type patterns and when to use each:
  - **Text-body fields** (descriptions, comments, document bodies) — register a 3-way text-merge handler. The default `'use-server'` policy will yank typing mid-keystroke during concurrent edits; text-merge preserves both edits.
  - **Set-of-tags / set-of-IDs** — `'use-this'` with set-union merge so neither client's adds get lost.
  - **Enums / IDs / single-line labels** — `'use-server'` is usually fine (default; no handler needed).
  - **High-stakes user choice** (e.g., scheduled meeting time) — `'use-this'` with async modal; user picks.
  - **Deferred-review conflicts** — `'human-in-the-loop'`; app stashes for later review.
- Resolver-as-property-of-type philosophy: when you change a type's shape, you may also need to change its resolver. Co-locating reduces the chance of drift.

> **Resolved direction (2026-05-18)**: per the [Annotations](#annotations) section above, per-type config (debounce, resolver registration, default UI rendering) flows from the ontology. For resolvers specifically, the cleanest endpoint is **annotation-driven registration** — the same compile-time pass that emits debounce config also emits resolver registration for fields/types that carry semantic annotations (`@longform` auto-registers a text-merge resolver, etc.). Custom resolvers that need code (a domain-specific merge function, a modal flow) get a sibling `resolvers.ts` (or `ontology/resolvers.ts`) that the bootstrap imports. The user-developer rarely sees this file — annotations cover the common cases. Implementation detail to settle during v3; the API surface (`client.resources.onTransactionResourceResolution(rt, handler)`) stays as-is, just with fewer direct callers now that annotations handle the typical patterns.

## Default permissions and DAG attachment

Will cover:

- Every resource has a `nodeId` at create time — which DAG (org/permission) tree node it attaches to. See [Resources § Access control](./access-control.md) for the conceptual model.
- The ontology can declare a **default attachment pattern** per type. Common patterns:
  - **Per-user subtree** — every `Todo` attaches under the creating user's `user-<sub>` node (the consumer SaaS pattern from the todo-list sharing example in resources.md).
  - **Shared workspace** — every `Document` attaches under a `workspace-<id>` node specified at create time (the team-collab pattern).
  - **One node for what everyone shares** — every resource attaches under a node the app's hook made, such as `household`, and each person is granted that node (the small-app pattern). It is not the root, whose grants cover everything in the app ([Access control § What everyone shares](./access-control.md#what-everyone-shares-gets-a-node-too)).
- Open: what's the annotation/declaration syntax for the default pattern. Possibly an `@attachment` tag, or a registered factory function, or just convention in the resolver/code.

## How the ontology becomes a validator

Will cover briefly (link out for depth):

- typia compiles the .d.ts into a runtime parser-validator when a build changes it, and the `.dev` Star runs it once that build lands.
- The validator runs on every transaction (server-side, before write).
- Validation failures surface per-resource as `{ kind: 'validation-failed', errors }` in the `TransactionResourceResolution` (see [Resources § Per-resource behavior](./resources.md#per-resource-behavior--the-ontransactionresourceresolution-handler)).
- Detailed pipeline + the typia tag vocabulary live in [@lumenize/ts-runtime-parser-validator](../ts-runtime-parser-validator/index.md).
- The validator bundle moves with the app's page (lock-step with `ontologyVersion`); a page on an old build has its call rejected with `OntologyStaleError` and reloads.

## When to evolve the ontology

Will cover:

- **Backward-compatible changes** — adding optional fields, adding new types, adding non-required references. Old clients keep working; new clients use the new fields.
- **Breaking changes** — removing fields, renaming, making optional fields required, changing field types. On the `.dev` Star the existing test data needs a reset; ask the user-developer for one.
- The version lock-step model: the version is git's tree id for the folder `src/ontology/`, so it moves whenever a file in the folder does, and every page carries the version it was built against. The host runs an op only at the version it has installed; a mismatch rejects the call with `OntologyStaleError`, and a page on an old build reloads via `onShouldRefreshUI` (see [API reference § createNebulaClient](./api-reference.md#createnebulaclient)).
- Migrations: link to wherever the migration story ultimately lives (`tasks/on-hold/nebula-lazy-schema-migrations.md` references this; the user-facing doc TBD).

## Authoring with Studio

Will cover:

- Studio's typical conversation flow: the user-developer describes their app, Studio asks clarifying questions about entities and relationships, Studio drafts the ontology, the user-developer reviews in chat (no file editor — per [nebula-studio.md § Chat-first UI direction](https://github.com/lumenize/lumenize/blob/main/tasks/nebula-studio.md)).
- How the LLM consults this doc when generating ontology files.
- What gets generated alongside: per-type resolvers ([§ Per-type conflict resolvers](#per-type-conflict-resolvers)), default attachment configuration, Studio's seed data for the dev preview.
- Iteration: when the user-developer asks for a behavior change that requires a schema change, Studio updates the ontology AND the dependent code in lock-step.
