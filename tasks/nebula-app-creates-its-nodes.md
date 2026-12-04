# An app's own code creates its nodes when a Star moves onto a new ontology version

**Status:** Ready for `/build-task`. Stage 1 reviewed it on 2026-11-24 and again on 2026-11-26, and Larry answered both gates by 2026-11-26 and waived his full read. Stage 2's panel read the phases on 2026-11-26 and again on 2026-12-02, and its findings are applied. Larry decided D45 on 2026-11-27, and D47, D48 and D49 on 2026-12-02. He decided D50 on 2026-12-03, after a check of C27 against Cloudflare's docs. [nebula-query-upgrade.md](archive/nebula-query-upgrade.md), which changed `query`, is built. [nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md) is built too (2026-12-01). [nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md) is built too (2026-12-02). Its Phase 6 edited this file on 2026-12-01: `ensureNode` for the tree's old create, and a rejection where a call resolved a failure (ADR-026). This file builds before the first invite (§ *Relationships*). On 2026-12-02 it was brought in step with what those builds left built, the Client outcome close-out's last commits included.

## Conventions

Items carry IDs, numbered in the order they were raised and never reused: `B` is something in today's code that stands in the way, `DI` an item of design intent, `C` a claim the design rests on that someone can check, `D` a decision Larry made, and `Q` an open question. C4 is the fourth claim raised, wherever it sits. A gap is an item removed or answered. Items raised before the split keep their numbers, so a gap may also be an item that stayed in nebula-galaxy-builds-its-tree.md, whose decisions this file cites by name, as in nebula-galaxy-builds-its-tree.md's D6.

## Objective

**An app's own code creates the orgTree nodes its pages name, in every Star, before the Star answers any call at the version that names them. The code is the app's `onNewOntologyVersion` hook, exported from its `src/ontology/` folder beside its types, and it runs in a facet. It calls only the operations a page calls, sandboxed with no network, as the Star's own system principal, `system:acme.crm.tenant1` (`system:acme.crm.dev` on `.dev`), which holds dominion over the Star, so it needs no grant.**

```ts
// src/ontology/types.d.ts — the app's types, the schema the compile reads
export interface List { title: string }
export interface Item { list: List; title: string; done?: boolean }

// src/ontology/index.ts — what pages import, and the hook the platform calls
import type { NewOntologyVersionContext } from '@lumenize/resources/client';
export type * from './types';
export const LISTS_NODE_ID = '7c1e9a4b-2f0d-4e8a-9b3c-5d6e7f809a1b'; // every List lives here

// Runs in each Star, at least once per version it installs
export async function onNewOntologyVersion(
  { orgTree, rootNodeId }: NewOntologyVersionContext,
) {
  // Creates the node, with any starting grants, only where it is absent, so a Star
  // whose admin renamed or moved `lists` keeps it as the admin left it.
  // allSettled: a create an admin's change refuses, such as a slug another node
  // holds, leaves the rest to run, and the platform logs the refusal (D40)
  await Promise.allSettled([
    orgTree.ensureNode(LISTS_NODE_ID, rootNodeId, 'lists', 'Lists'),
  ]);
}

// src/App.vue — a page imports from the folder and queries at the node, in any Star
import { LISTS_NODE_ID } from './ontology';
client.resources.subscribeQuery({ typeName: 'List', nodeId: LISTS_NODE_ID, filter: {} });
```

What happens when a page built against version `3f2a9c…` makes its first call on a Star that runs `8d10e4…`:

1. The Star asks its Galaxy for its current row, as today, and receives `3f2a9c…`'s.
2. The Star keeps `3f2a9c…` in memory as its new ontology version and runs the `onNewOntologyVersion` hook against it. Calls pinned to the new version are answered `checking` meanwhile, and calls pinned to `8d10e4…`, the installed version, still run.
3. When the hook finishes, the Star records `3f2a9c…` as installed, tells each page on `8d10e4…` to reload, and tells each page it answered `checking` that `3f2a9c…` is ready.
4. If the hook throws, the Star discards the new version and stays on `8d10e4…`.

## Context

**An app has no way to create its own nodes.** [nebula-query-upgrade.md](archive/nebula-query-upgrade.md)'s D9 has a page query at a node its source names as a constant, as our Galaxy's pages query at `MESSAGES_NODE_ID`. Something has to create that node in every Star, and nothing an app writes runs on a Star. A page can create one only for a viewer holding `write` at the parent. So the `define-the-cast` skill writes each such id as a constant in `src/nodes.ts` and creates the node from the `me` tab. The node then exists only where a cast run made it: on `.dev` until its next wipe, and in no tenant Star.

**Our Galaxy does the same work first, in-process** (nebula-galaxy-builds-its-tree.md's D9 and D11). Its `onStart` creates `chat`, `messages` and `rounds` at every start through the idempotent `ensureNode`, inside `lmz.asSystemPrincipal`, which builds `system:acme.crm` from the node's name with dominion over its scope and no grant. This file gives an app a hook of its own, `onNewOntologyVersion`, defines the object it receives, runs it across a facet, and has the Galaxy's `onStart` call that same object in-process (D33).

**The hook, and the ids it shares with pages, live in a `.ts` file beside the types (D1, D2).** The ids a page imports have to exist at runtime, and B1 says why a `.d.ts` cannot give them that.

What stands in the way today:

- **B1. The ontology is one declaration file, `src/ontology.d.ts`, so it holds no value a page can import.** A declaration file emits nothing, so a constant written there is `undefined` at runtime. D2 and DI1 remove it.
- **B2. Nothing async can run between receiving a version and answering at it.** `#install` records the row in one synchronous write and returns nothing to wait on, and neither of its callers, `#settle` and `#onOntologyPulled`, can wait either (C1). The `onNewOntologyVersion` hook answers across a facet, so it has nowhere to run. DI2 removes it.
- **B3. A version covers only the two declaration files.** `#readOntology` names it as the tree id over `src/ontology.d.ts` and `src/_platform.d.ts` (C14), and `#land` refuses a row whose `files` do not hash to it (C10). A change to the hook alone would make no new version, so no Star would run it. `ontologyVersionOf` also refuses a file name holding a `/`, so a folder the model splits into subfolders has no version. D5, D47 and DI7 remove it.
- **B4. Nothing loads app code into a Star except the validator.** `getParserValidatorFacet` loads one generated module through the Worker Loader, and a Star calls only `parse` and `parseBatch` on it. DI4 removes it.
- **B5. The Galaxy cannot call its `.dev` Star.** A call made under claims Mesh builds for a node starts a fresh chain with none (`lmz-api.ts`). So a chain the Galaxy starts reaches a Star as a plain member of `acme.crm`, which has passage only upward (`hasPassageInto`), and no Galaxy code calls a Star today. D30 removes it.

The sections that follow say what the install step becomes for an app, the claims that design rests on, and the decisions Larry made before phases are written.

## Goals

1. **Every node a page names exists in every Star before the Star answers a call at the version that names it.** Today an app's node exists only where a cast run created it (Context). A tree call names no version, so one made after a wipe and before any call that does can find the node absent (DI10).
2. **An admin's change to a node survives every later version, unless the hook writes it back.** nebula-galaxy-builds-its-tree.md's D6 makes the idempotent create, now `ensureNode`, leave an existing node as it stands, and most other tree calls leave what they find too. `setPermission`, `renameNode` and `relabelNode` write their value again at every version, so the hook uses them only for what the app needs to hold (D39).
3. **The hook calls only the operations a page calls, and its writes say who made them.** Each call is checked as a page's is, and each write records the principal it ran as (ADR-016), a tree write on the node's snapshot. That principal holds dominion over the Star, so the hook needs no grant, and what limits it is which operations it can reach, not which nodes.

## Relationships

- **After [nebula-galaxy-builds-its-tree.md](archive/nebula-galaxy-builds-its-tree.md).** This file builds on these of its decisions, which stay there:
  - D3, that our own code creates the platform's nodes through the calls a page makes, which D33 carries into the one object both call;
  - D4 and D17, the system principal and its dominion, which D29 gives the Star where D17 expected the Galaxy;
  - D6 and D12, the one idempotent create, now `ensureNode`, whose answer D34 reads, with that file's note on a member who takes a fixed id first;
  - D8 and D11, the Galaxy's creates and restores at each start, beside which D32 leaves an app's `onStart` for later;
  - D9, that an app's hooks run in a facet.
- **After [nebula-query-upgrade.md](archive/nebula-query-upgrade.md)** (Larry, 2026-11-22). A page's `subscribeQuery` at an app's node, as the Objective shows it, takes the descriptor that task built. This file delivers that task's DI22, which has every Star create an app's nodes at install. Until it lands, a generated app has no node of its own to name in a query, which costs only our own scenarios, since nobody else builds apps before the first invite.
- **After [nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md), built 2026-12-01.** It made each node a resource holding its parents and grants, written with the claims of the call that made it, so every tree write the hook makes records them, and every write the hook makes is a tree write until migrations exist (D31). It also lets the tree tell who created a node, which the squat consideration in § *Beyond this task* waits on. Its build also built part of what this file's Phase 3 and Phase 2 name. A version became git's tree id over the app's types and the platform's declarations, and a row carries those files (C10, C14). A page's `client.orgTree` gained `getState()` (C24).
- **After [nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md), built 2026-12-02,** whose phases renamed the tree's create to `ensureNode` here and changed what the hook's object resolves and rejects with (ADR-026).
- **Before the first invite in [nebula-pre-alpha.md](nebula-pre-alpha.md).** Moving `src/ontology.d.ts` into `src/ontology/` breaks every Workspace that holds it, and before the invite no Workspace belongs to anyone but us.
- **Before [nebula-pre-alpha-fast-follow.md](nebula-pre-alpha-fast-follow.md) § *Item 4: The prod ontology install path*,** whose `publish()` first runs the hook in a tenant Star (C12). The build adapts Item 4: a publish promotes the hook's bundle with the validator, a version is the folder's tree id rather than the tree id over two declaration files, a tenant Star moving to a newly published version runs the hook, and Item 4 takes up the migrations sketch and the design considerations in § *Beyond this task*. It adapts the backlog row *Studio: breaking-ontology-change → deterministic Reset-data/Revert prompt* too, which then triggers on a change to `types.d.ts` between rows, since a change to the hook alone also makes a new version.

## Current state

Built already:

- **The scaffold's `src/ontology.d.ts`** (`container/app/src/ontology.d.ts`, embedded by `gen-scaffold.mjs`). *Adapted:* it moves to `src/ontology/types.d.ts`, beside a new `src/ontology/index.ts` (DI1).
- **The build box's ontology step**, `runJob` step 1 in `container/compiler/job.ts`, which reads `src/ontology.d.ts` and calls `compileOntologyVersion`. *Adapted:* it reads `src/ontology/types.d.ts` and also bundles `src/ontology/index.ts` (DI7).
- **The build box's type check**, `runJob` step 2, which checks only `.vue` files and never gates. *Adapted:* it also checks `src/ontology/**/*.ts`, still advisory, so a mistake in the hook reaches the build report with its line, and `@lumenize/resources/client` exports `NewOntologyVersionContext` for it (D44).
- **`compileOntologyVersion` and `extractTypeMetadata`.** *Carried over unchanged:* they are handed the types as text, never a path (C7).
- **`OntologyVersionRow`**: `version`, `files`, `validatorBundle`, `relationships`, `fields`, `indexes`. The org-tree build gave it `files` in place of `types`: `ontology.d.ts` and `_platform.d.ts`, so `#land` can hash them again (C10). *Adapted:* `files` holds every file of the folder, keyed by its path within it, and the row gains the bundle of `index.ts`, which the Galaxy's chat seed has none of.
- **`ontologyVersionOf`** in `packages/resources/src/ontology-version.ts`, which builds git's tree id by hand over files with plain names. *Adapted:* a name may hold a `/`, and each folder in it becomes a subtree, as git stores one (D5).
- **The Galaxy's `ONTOLOGY_PATH`, `#readOntology`, `#pendingOntology` and `#land`'s hash check.** *Adapted:* they hash the folder `src/ontology/` (D5).
- **`PLATFORM_TYPES_PATH`, the path `src/_platform.d.ts`.** `#readOntology` writes the file from the deploy when it differs, and `assertModelPath` refuses it to the model (C14, C23). *Adapted:* it moves to `src/ontology/_platform.d.ts` (D47), and the Galaxy commits each changed copy it writes (D48).
- **`Resources.#install`,** which records a version's row and calls no code of a host's or an app's. *Adapted:* for an app it holds the new ontology version, runs the `onNewOntologyVersion` hook in the facet, and only then records it (DI2).
- **`#settle`, `#askedAt`, `#install` and `#onOntologyPulled`.** `#settle` answers `checking` while an ask waits, and `#onOntologyPulled` ends the ask before it installs. *Adapted:* while the hook runs, a call at the new version is answered `checking` without a new ask, a row for that version starts no second run, and a row for a different version replaces the run (DI2).
- **`getParserValidatorFacet`**, the precedent for loading a row's bundle as a facet. *Carried over* as the pattern the hook's facet follows.
- **The Galaxy's `#buildTree`**, which `onStart` runs. It creates `chat`, `messages` and `rounds` through `requests.orgTree` inside `asSystemPrincipal`, undeletes one someone deleted, and writes the agent's grant back. Its grant restore, `#writeAgentGrantBack`, already asks `checkPermission(CHAT_NODE_ID, 'write', NEBULA_SUB)` before it writes. `#restoreOwnNode` brings a deleted node back at once through the same door. *Adapted:* all of them call the object this file hands the hook (D33).
- **What names the ontology's path,** in source, guidance, docs, tests and scenarios alike, which `grep -rln 'ontology\.d\.ts' apps packages website docs tasks --exclude-dir=archive --exclude-dir=.artifacts --exclude-dir=node_modules` lists. Among them are `sfc-check.ts`'s `ontologyTypesDts`, the message `NoOntologyInstalledError` gives the model, `SKIPPED_FOR_ONTOLOGY`, the `build` tool's description in `codegen-loop.ts`, and ADR-024's version wording. *Adapted:* they name the new path, the tests and scenarios mechanically. The global `LumenizeOntology` that `ontologyTypesDts` writes imports `./ontology`, which then finds the folder's `index.ts` and the types it re-exports (C13).
- **`OrgTree.reparentNode`,** which leaves a node already moved to its new parent as it stands, so a repeat resolves (C28). *Carried over:* the hook's repeat of a move resolves as a page's does (D39).
- **A page's `client.orgTree`:** its mutations, and `getState()`, which the org-tree build added (C24). *Adapted:* it gains `checkPermission(nodeId, tier, sub)`, answered from the nodes `getState()` resolves (D39).
- **`#land`, the `build` case in `codegen-loop.ts`, and the round's call record.** `#land` calls no Star, and the `build` case awaits the build and records its report in one step; only `run_in_tab` returns `'waiting'`. *Adapted:* a landing sends `.dev` the new row through its new `installOntologyVersion(row)`, a turn's `build` call that stored a row records its report before that send and returns `'waiting'`, and a new Galaxy result handler writes the answer on the call record (DI17).
- **`src/nodes.ts`**, where the `define-the-cast` skill writes the ids of an app's named nodes, and which pages and `coding-your-ui.md` import from. *Adapted:* its constants move into `src/ontology/index.ts` and the file goes, the skill stops creating those nodes, and every import names `./ontology` (DI9). A builder's grep keys on `nodes\.ts` and `from './nodes'`, not on `_NODE_ID`, which also matches our own `MESSAGES_NODE_ID`.
- **The guidance the model reads**: `platform/AGENTS.md`'s declared files, the `define-ontology`, `wire-a-view` and `define-the-cast` skills, and `ontology.md` and `coding-your-ui.md`. *Adapted:* they say where nodes come from (DI9).

## Design intent

- **DI1. An app's ontology is the folder `src/ontology/`** (D2).
  - **`types.d.ts` holds the types, the schema the compile reads.** A declaration file can hold no value, so only types reach the compile.
  - **`index.ts` re-exports the types, and exports the ids pages share with the hook, and the hook itself,** `onNewOntologyVersion`, which the platform calls. A page imports all of it from `./ontology`, and the types reach the store through `LumenizeOntology`, as today (C13).
  - **The model may split `index.ts` into more files,** importing each into `index.ts` and re-exporting it, as a Worker's `src/index.ts` gathers its handlers.
- **DI2. A Star runs an app's `onNewOntologyVersion` hook between receiving a new ontology version and recording it, and answers no call at the new version until it has recorded it.**
  - **It keeps the new version's row in memory, runs the hook, and then records the row as installed.** A row for the version already in flight starts no second run, whether a page's ask or a landing brought it, and a call pinned to it is answered `checking` without asking the Galaxy again.
  - **A row for a different version replaces the run in flight, and every step that settles a run happens only while that run is still the one in memory.** A Star runs the version its Galaxy calls current (ADR-024), and versions have no order. So when `9b47d2…` lands while `3f2a9c…`'s hook runs, the Star stops that run by deleting its facet (D45) and runs `9b47d2…`'s hook. `3f2a9c…` is never recorded, and its pages reload onto `9b47d2…`. When `3f2a9c…`'s run settles later, it deletes no facet, drops no marker and logs no `error`, since each of those now belongs to `9b47d2…`'s run. A landing's call for `3f2a9c…` rejects with `OntologyStaleError` naming `9b47d2…`.
  - **The run is handed to `ctx.waitUntil`**, which keeps the Star in memory until it finishes. An eviction mid-run all the same leaves the new version unrecorded, and the next call runs the hook again from the beginning, so every call the hook makes must be safe to run again, which DI4 says of each tree call (D39).
  - **Other calls keep running while it runs (D26).** A call at `8d10e4…` is answered between the hook's own calls. A hook stuck in a loop makes no calls to answer between, so it holds the Star until its CPU limit ends it. Each of its writes commits in one synchronous step, so such a call can see a node the hook has made already, and never half of a write.
  - **A run that outlasts its bound is treated as a throw (DI3).** The phases set the bound. A hook that spins without awaiting is stopped by its CPU limit (DI4), which throws inside the facet. A Client retries `checking` for under two seconds (C2) and then gives up, and its reload guard lets it reload only once, so a page could sit refused for good behind a hook that runs four seconds. The Star therefore keeps, for the run, each Client it answered `checking`, and when the version records it tells each one, which sends again what it was refused. A create the hook awaits costs about 20 ms (C18), so awaiting 100 of them one by one takes those whole two seconds.
  - **A hook that creates many nodes sends the creates together, with `Promise.allSettled` (D40).** Sent together, 100 creates took 0.1 s where awaiting each took 2.0 s (C18). The guidance says so (DI9). One call carrying every node would be faster still, but it is a call no page makes, and the hook makes a page's calls (D31).
  - **A Star that is awake on `8d10e4…` installs `3f2a9c…` without restarting.** A Durable Object runs one event at a time, and another event runs only where the first awaits. Recording the row is one synchronous write, so no call ever sees a version half recorded.
  - **A transaction paused at validation when the row is recorded writes nothing, and is answered stale.** It validated against `8d10e4…`'s types, and it is the one call in flight that a new version can spoil. Today only a wipe refuses it (C15), so this is a gap in today's install too.
- **DI3. A hook that throws leaves the Star on the version it had.** The new version is discarded, and the error is logged at `error`, which raises a Workers Issue. A waiting page's retries each run the hook again, as the last bullet says, and once they and its one reload are spent the page is told it is stale. On `.dev` the model learns of it in the turn that wrote the code, through the landing's call (DI17).
  - **Deleting the facet when the run settles ends the run's calls, whatever its outcome (D49).** An overrun stops the Star waiting, and the delete stops the code, so it calls back no more once the version is discarded.
  - **`run` returns only once none of the hook's calls is in flight (D50).** Workers RPC keeps the order of calls on one stub and promises none between two (C27). Without the wait, a call the hook forgot to await could reach the Star after `run()`'s return, and the version would record without its node. A call answers only once the Star has run it, so waiting makes the order irrelevant, as Goal 1 needs. The Star logs each call `run` waited for at `warn`, and one that rejects discards nothing, since the hook did not let it throw (D40).
  - **A landing does not wait for the install (D41).** If the hook throws on `.dev`, `.dev` serves the new build while its Star stays on the version it had. The page reloads once, and its ops answer stale until the turn's fix lands as a new version.
  - **The run's writes stay.** A write made before a throw survives it (C3), and the next run's `ensureNode` resolves `created: false` for each one.
  - **A call the object refuses does not discard the version, unless the hook lets it throw (D40).** The object logs each refusal at `warn`, naming the call and the Star, and a `.dev` install's answer to the turn lists it whether or not the hook catches it. Any other rejection is a bug of ours, logged at `error`, which raises a Workers Issue. A hook that sends its calls with `Promise.allSettled` then installs without the refused node, which a later version's hook creates once someone resolves the clash. A throw from the hook's own code still discards the version.
  - **Nothing remembers the failure.** The next op at that version receives it again and runs the hook again, bounded as before. A page does not loop, since `ClientResources`' reload guard reloads at most once between the same two versions, and a fix arrives as a new version, since every change to the folder is one (DI7).
- **DI4. The hook runs in a facet that keeps nothing between runs, and reaches the plane only through what the Star hands it.**
  - **The facet is loaded through the Worker Loader with `globalOutbound: null`, from two modules: the platform's class, which the Star supplies, and the row's bundle of the app's code (D43).** It has no network and no binding (C3).
  - **Its bundle id names the Star, the version and the run, as `acme.crm.tenant1/3f2a9c…/hook/7c41…`, where the last part is a random id each run draws.** The loader caches one Worker per id across the whole Worker (C4), and a cached Worker keeps its module state. An id naming only the app would hand every tenant Star one warm isolate, where a module-level variable could carry `tenant1`'s tree into `tenant2`'s run. An id reused for a rerun would carry a variable from the run that threw into the next one, or from before a `.dev` wipe into the first install after it. A fresh id also loads the platform's class as deployed. A hook runs once per Star per version, and again only after a throw or an eviction, so a load per run costs little.
    ```ts
    // What the Star hands loader.get for the hook's facet
    {
      compatibilityDate: '2026-10-01',
      mainModule: 'host.js',
      modules: {
        'host.js': HOOK_HOST_SOURCE,  // the platform's class, in the Star's source
        'app.js': row.indexBundle,    // index.ts bundled alone (DI7)
      },
      globalOutbound: null,
      limits: { cpuMs: 1_000 },     // HOOK_CPU_MS: stops a spin the 10 s race cannot
    }
    ```
  - **`limits.cpuMs` stops a hook that spins without awaiting, which the wall-clock bound cannot (C26).** A facet runs on the Star's machine (C22), so a spin holds the Star until the limit throws inside the facet. Sending 100 creates together spends most of its time awaiting, so a second of CPU leaves a hook that makes hundreds of calls far below the limit. `subRequests` stays unset: the facet has no network, and whether a call back to the Star counts against it is unmeasured.
  - **The Star passes in `resources` and `orgTree`, typed from a page's `client.resources` and `client.orgTree`, and the root's id as `rootNodeId` (D27, D37).** So the hook writes `orgTree.ensureNode(...)` where a page writes `client.orgTree.ensureNode(...)`, and `index.ts` imports nothing from a package but this type, with `import type` (D44).
    ```ts
    // What the platform hands the hook, typed from a page's own client and
    // exported from @lumenize/resources/client (D44)
    export interface NewOntologyVersionContext {
      // No subscribes or store writes, since a hook has no store or page (D37),
      // and no invite or resetDevData (D38)
      resources: Pick<NebulaClient['resources'],
        | 'read'          // rejects as stale until migrations exist (D39)
        | 'transaction'   // rejects as stale until migrations exist
        | 'query'         // rejects as stale until migrations exist
      >;
      // Every tree call a page has (D39), less open(), which opens a page's query
      orgTree: Omit<NebulaClient['orgTree'], 'open'>;
      rootNodeId: string;                // the root a page imports as ROOT_NODE_ID
    }

    // Optional: a version whose index.ts exports none installs with nothing run
    export async function onNewOntologyVersion(
      { resources, orgTree, rootNodeId }: NewOntologyVersionContext,
    ): Promise<void>;
    ```
  - **Until migrations exist, `orgTree` works during an install, and `read`, `transaction` and `query` answer as a page's do at a version not installed (D31, D39).** Each passes the gate a page's call passes, pinned to the new version, which is not installed until the hook finishes. `read`, `query` and `transaction` reject with `OntologyStaleError`. During its own run the gate answers the hook's version `checking`, and the object passes that answer back at once, where a page would retry. Migrations let the gate admit the new version's own hook (§ *Beyond this task*), and all three then work. The tree holds no version, so its calls work now.
  - **Run again, each tree call leaves what it finds or writes its value again (D39).** A call still rejects where an admin's change since stands in its way, such as a slug another node now holds.
    - `ensureNode`, `addEdge`, `removeEdge`, `deleteNode`, `undeleteNode` and `revokePermission` leave what they find. So does `reparentNode`, whose repeat of a move that landed resolves and writes nothing (C28).
    - `setPermission`, `renameNode` and `relabelNode` write their value again at every version, which undoes an admin's change to it. The hook uses them for what the app needs to hold. It checks first with `checkPermission`, as the Galaxy's restore does with `checkPermission(CHAT_NODE_ID, 'write', NEBULA_SUB)`, so a tier an admin raised is not lowered.
    - A starting grant an admin may change goes in `ensureNode`'s grants, which are written only when the node is created.
  - **A page's `client.orgTree` has `getState()` already (C24), and gains `checkPermission(nodeId, tier, sub)`, so the hook's tree calls are a page's exactly (D39).** A page answers both from the tree its client holds, which can trail the Star by a push, and the hook from the Star's live tree. A client holding no tree yet opens the tree's query and waits for it, so a page that asks at mount gets the server's answer. Both return a Promise, since the hook's cross the facet. `sub` is required on `checkPermission`, since the hook's own principal is never what it asks about, and a page passes `client.claims.sub`. Templates keep reading `store.resources._OrgNode`, which re-renders on each push.
    - **`checkPermission` reads grants alone, as the server's does.** A scope admin holding no grant gets `false`, though the Star lets them act. A page deciding what to offer its viewer reads `tierAt` in a `computed`, which counts dominion over the page's host and re-renders on each push. `api-reference.md` says so beside `checkPermission`.
  - **Each call crosses a trust boundary, so the Star checks it as it checks a Client's** (`security.md`). It wraps every member's call, `read`, `query` and `transaction` as well as the tree's, in `lmz.asSystemPrincipal`, so the call runs as the Star's own principal whatever set the install off (D29), and calls the plane's operation, which validates its arguments and checks the tree under those claims.
  - **The Galaxy's `onStart` calls the same object in-process, and a test runs one hook both ways (D33).** One class wraps the plane's operations for both callers, so a call behaves the same whichever side of the facet made it, and the test requires the same tree and the same refusal from each. A throw arrives as the original error in-process and as a copy carrying `remote: true` from the facet (C19), so nothing that handles one branches on `remote`.
  - **The facet's database holds nothing between runs (D45).** Every facet has a SQLite database of its own (C20). The platform's class hands the app's function only `resources`, `orgTree` and `rootNodeId`, but the app's module shares one JavaScript realm with that class, so its code can reach the database during a run. The Star deletes the facet with `ctx.facets.delete` before each run and again when the run settles, which stops a run still going and deletes the database (C21). So nothing the app writes there outlives its run, and no wipe, teardown or history has a store to miss.
  - **Each Star runs the platform's class that is deployed, whichever version it installs,** so a change to it reaches a rerun, an install after a wipe and a published version alike (D43).
  - **A node `ensureNode` resolves unlike what the hook asked for is logged at `warn`, a refused call is logged at `warn`, and a `.dev` install's answer to the turn lists both (D34, D40).** The object compares the slug, label and parent it asked for with the node `ensureNode` resolved, and lists a mismatch's id under `differs`. An admin's rename or move looks the same as an id the model wrote twice or one a member took first, so nothing acts on it, and the hook ignores what the call resolves. A node an admin deleted rejects `ensureNode` with `NodeNotFoundError`, which the object logs at `warn` and lists under `refused`, as any refusal (nebula-client-resolves-its-outcome-or-rejects.md's D27).
- **DI7. The version is the hash of the folder `src/ontology/`, git's tree id for it** (D5). A change to any file there, or a file added, removed or renamed, is a new version, which every Star installs and runs. An `import type` is erased before the bundler resolves anything, as TypeScript always erases one, so the hook's import of its type passes (D44).
  - **The folder holds the platform's `_platform.d.ts` beside the app's files (D47).** The Galaxy writes it before it hashes, when the deploy's declarations differ, so a deploy that changes them is a new version at each app's next build, as today. It commits each copy it writes (D48), so `git rev-parse <commit>:src/ontology` prints the version a build at that commit named.
  - **The box's bundle step refuses every import that does not resolve inside the folder, a package's included, so the bundle it writes holds only code the folder's hash covers.** It runs after the app's `vite build`, as a process of its own with a fixed config, so no `vite.config.ts` shapes it.
  - **`#land` hashes the row's files, not its bundle, so the bundle is trusted as the box wrote it.** Code the build ran earlier still shares the box, and a `vite.config.ts` that rewrote the bundler could swap what the step writes. That gains its author nothing: whoever can write `vite.config.ts` can write `index.ts`, whose hook runs as the Star's system principal anyway. ADR-024's Negative bullet records it beside the validator's same exposure.
  ```ts
  // The row a Star receives for 3f2a9c… (OntologyVersionRow), new fields commented
  {
    version: '3f2a9c…',   // git's tree id for src/ontology/ (D5)
    files: {              // the folder, so #land can hash it again
      'types.d.ts': 'export interface List { title: string } …',
      'index.ts': "export type * from './types'; …",       // new
      '_platform.d.ts': '// Written by Lumenize before each build …',   // moved in (D47)
    },
    indexBundle: '…',     // new: index.ts bundled alone, no platform code (D43)
    validatorBundle: '…', relationships: {…},   // as today
    fields: {…}, indexes: […],
  }
  ```
- **DI9. The guidance says where an app's nodes come from, each line in the home `studio-guidance.md`'s placement table gives it.** Every home calls it the `onNewOntologyVersion` hook, which a Star runs when it moves onto a new ontology version (D36).
  - **`platform/AGENTS.md`**, the platform's conventions and declared files, lists the folder and both its files, and says the folder imports nothing from outside itself, a package included, except with `import type` (DI7, D44).
  - **The `define-ontology` skill** writes the types in `types.d.ts`, and the ids and the hook in `index.ts`, where the constants `src/nodes.ts` holds today move.
  - **The `define-the-cast` skill** creates only nodes for one person or one record, under nodes the hook made, and no longer writes `src/nodes.ts`. A page's `ensureNode` under a fresh `crypto.randomUUID()` always creates the node, so it needs no check (D34).
  - **`ontology.md`** documents the hook, typed with `NewOntologyVersionContext` from `@lumenize/resources/client` (D44). It makes tree calls, and reading, writing and querying records wait for migrations (D31). It says which tree calls write their value again at every version, that a grant the app needs back goes through `setPermission` after `checkPermission`, and that a starting grant an admin may change goes in `ensureNode`'s grants (D39). A hook sends its calls together with `Promise.allSettled`, so one refused call leaves the rest to run, and the platform logs the refusal (C18, D40). It ignores what `ensureNode` resolves (D34). Its blocks are `@check-example` once a phase makes them real.
  - **`api-reference.md`** gives `client.orgTree` its `checkPermission()` beside `getState()` (D39).
  - **The embed and the scaffold are regenerated** when these land (`studio-guidance.md`).
- **DI10. A `.dev` wipe is followed by a first install, so the hook makes the app's nodes again** (C9). The install runs at the first call that names a version. A tree write names none, but a page's tree rides a query pinned to its version, so a page that opens its tree installs. A cast run's create under an app's node, made after the wipe and before any such call, is refused with `NodeNotFoundError`, and the refusal reaches the turn in the run's result, as a failed tab call's does.
- **DI17. At a landing, the Galaxy hands `.dev` the new row, and `.dev` answers with what its install did (D28, D30, D42).**
  - **The call is a new operation on the Star's `resources` door, `installOntologyVersion(row)`, which the plane gains.** It admits only a caller whose `sub` is its source's installer, its own Galaxy's system principal, `system:acme.crm` for `acme.crm.dev`, and a host whose source names no installer refuses every caller. No Client reaches it, and the row comes only from the source a Star's pull already trusts.
  - **The Galaxy calls it under its system principal, so the call carries the Galaxy's claims (D30).** A `buildNow` landing sends it once `#land` has copied `index.html`, stored the row and recorded the `ServedBuild`. A turn's landing sends it once the `build` call has also recorded the build's report on its round, so the answer always finds the report there. Neither waits for it (D41).
  - **The Star installs the row as `onOntologyPulled` would, runs the hook, and returns its answer by the call's continuation.** Running the hook awaits a facet inside the Star, which is no hop, so nothing holds a reply across one (ADR-003). A row for the version already in flight waits for that run and answers its outcome, starting no second run (DI2). The Star records a run's lists with its row, in the same write, so a row already installed answers `'already-installed'` with them.
    ```ts
    // What installOntologyVersion resolves, read by the Galaxy's result handler
    type InstallOntologyVersionAnswer = {
      outcome: 'installed' | 'already-installed';  // lists from the run that installed it
      version: string;
      differs: string[];                           // node ids (D34)
      refused: { call: string; error: Error }[];   // refused calls (D40)
    };
    // A hook that throws or outlasts its bound rejects the call with
    // OntologyHookError, carrying the version and the hook's error as its cause.
    // A run another version replaced rejects with OntologyStaleError (DI2).
    ```
  - **The call resolves only when the version installed, and rejects for anything else (ADR-026).** A result handler receives the value or the Error, so a hook that threw arrives on the same path as a refusal of the call itself.
  - **The `build` call records the build's report, and when the landing stored a new row it sends the install and goes `'waiting'`. The Galaxy's result handler writes the answer on that call beside the report and continues the turn,** as `onTabAnswer` does for a tab call (C11). The model reads it with the build's result, so a hook that threw or a call it refused makes the next round a fix round. An `OntologyStaleError` says a later build replaced this one, which needs no fix. A build that stored no row has no install to wait for, and goes on to the next round.
    - The turn's place reaches the landing only through a loop entry with no `@mesh()`. `buildNow`, which a chat collaborator may call, takes none, so no caller can name a round in someone else's turn.
    - An answer that has not come within a bound is ended by an alarm job, which writes on the call that none arrived and continues the turn, as a silent tab's call is ended. An answer arriving after that, or after a wake moved the turn past the build, finds the round moved on and is logged as a `buildNow` landing's answer is.
  - **A `buildNow` landing has no turn, so its handler logs the answer,** and an `OntologyHookError` or a refusal logs at `error`, which raises a Workers Issue.

Claims the design rests on:

- **C1.** `#install` records a row in one `transactionSync` and returns nothing to wait on. Its callers are `#settle`, which every Client op's gate reaches, and `#onOntologyPulled`, a fire-back handler.
- **C2.** While an ask waits, `#settle` answers `OntologyStaleError` with `checking: true`, and `ASK_BOUND_MS`'s JSDoc says a Client's retries span under two seconds.
- **C3.** A Dynamic Worker reaches only what it is handed, and each call on a stub it was given is an RPC back into the code that gave it (Cloudflare's Dynamic Workers docs, *Bindings* § *Capability-based sandboxing*). Measured deployed on 2026-11-24 (`experiments/facet-callback/RESULTS.md`): a facet calls back on an `RpcTarget` it was handed, in a request, in a run handed to `ctx.waitUntil`, and inside `blockConcurrencyWhile` in a request and in the constructor. Other requests are answered between the calls back of a run handed to `ctx.waitUntil`.
- **C18.** A call back that writes costs about 20 ms when the facet awaits each one, so 100 awaited creates took 2.0 s. Sent together they took 0.1 s, and a call that only reads costs under 0.1 ms (the same experiment).
- **C19.** In a second session of the same experiment (`results/time-direct.txt`), called in-process on the same `RpcTarget`, the same function's 100 awaited creates took 25 ms, against 1,701 ms through the facet, and 100 sent together took 18 ms, against 96 ms. A throw reaches the caller as the original error, with no `remote` field (the same experiment, 2026-11-25).
- **C20.** A facet has a SQLite database of its own, and neither it nor the Durable Object that loaded it can read the other's (Cloudflare's Dynamic Workers docs, *Durable Object Facets* § *Isolate storage*). `experiments/facet-callback` did not test it.
- **C21.** `ctx.facets.delete(name)` stops the facet if it runs and permanently deletes its database, and a later `get` under that name starts with an empty one (the same page, § *`delete`*).
- **C22.** A facet runs on its parent's machine, since its database is stored as part of the parent Durable Object, and the Agents docs say a sub-agent, which is a facet, shares its parent's machine. A plain entrypoint taken from the same Dynamic Worker usually runs on the loader's machine, often its thread, which Cloudflare's Dynamic Workers post says and its reference docs do not promise. `experiments/facet-callback` measured a read called back through either at about 0.3 ms.
- **C4.** `env.LOADER.get` caches by bundle id across the whole Worker (`durable-objects.md` § *Dynamic Worker Loader cache*). The validator's id names the app and the version, so a tenant Star shares its app's bundle, and `.dev` names itself (`star.ts`'s `#ontologySource`).
- **C7.** `compileOntologyVersion` takes `{ version, types }`, the types as text, and `runJob` reads that text from one fixed path, so moving the file changes only that path.
- **C9.** A `.dev` wipe drops the tree's tables and every `ontology:` key, so the next call's install is a first install (`#wipe`'s JSDoc).
- **C10.** `#land` hashes the row's `files` with `ontologyVersionOf` and refuses the row unless that id is the version the build asked for. `dev-studio.test.ts` checks it for a job that compiled a platform file other than the one the Galaxy hashed.
- **C11.** A tab call's answer reaches its turn through a result handler, `onTabAnswer`, and nothing waits on it (`runInTab`'s JSDoc).
- **C12.** Nothing is published yet, so today an app version installs only on `.dev` (`getCurrentOntology`'s JSDoc).
- **C13.** Under tsc 5.9 with the scaffold's tsconfig, `src/ontology/types.d.ts` stays in the program, `./ontology` resolves to `src/ontology/index.ts`, and `export type *` carries the types to `LumenizeOntology`, so a page writing a field `Item` lacks fails the check. With `src/ontology.ts` beside `src/ontology.d.ts`, tsc leaves the `.d.ts` out, `./ontology` resolves to the `.ts`, and under the scaffold's `skipLibCheck` every type in `LumenizeOntology` becomes `any` without an error. Measured in scratch projects on 2026-11-22.
- **C15.** A transaction takes `#generation` when it starts and refuses to commit if it changed while validation awaited the facet (`doTransaction`'s `stillCurrent`). Only `#wipe` bumps it, so a row installed during that await does not stop the commit.
- **C16.** The Mesh base constructor calls `onStart` inside `ctx.blockConcurrencyWhile` (`packages/mesh/src/mesh-do.ts`). That block pauses every other event to the object, and Cloudflare resets an object whose block runs past 30 seconds (Cloudflare's Durable Objects docs, *Durable Object State*).
- **C17.** `ROOT_NODE_ID` is a constant in `packages/resources/src/org-ops.ts`, exported from `@lumenize/resources/client` beside `NebulaClient`, `ClientResources` and what they import from Mesh. Nothing in `@lumenize/resources` imports an app's ontology, so importing it into `index.ts` would make no cycle at runtime.
- **C14.** `#pendingOntology` names the version from the Workspace before the build, through `#readOntology`. That writes `src/_platform.d.ts` from the deploy's `PLATFORM_TYPES_DTS` when the file differs, and returns `ontologyVersionOf` over it and `src/ontology.d.ts`, git's tree id for a folder holding the two. The build box compiles the ontology only when the Galaxy hands it a version (`runJob` step 1).
- **C23.** The Galaxy writes `src/_platform.d.ts` with `fs.writeFile` and never commits it. The Workspace commits only when the scaffold is seeded and in `writeSource`, which adds only the path it wrote (`galaxy.ts`).
- **C24.** `client.orgTree.getState()` is built. It opens the tree's query and resolves the nodes keyed by id, each an `_OrgNode` resource. With a store bound, that is the store's own `_OrgNode` object, a write to which throws `InvalidArgumentError` (`api-reference.md` § *The tree's nodes: `_OrgNode`*). With none, it is a fresh object over the values the Client holds. A Client with no ontology version asks the host's `getState()`.
- **C25.** On workerd a call context is an `AsyncLocalStorage` run (`runWithCallContext` in `packages/mesh/src/lmz-api-context.workerd.ts`), so the claims an `asSystemPrincipal` block builds cover what its function awaits.
- **C26.** The `WorkerCode` a Worker Loader is handed takes `limits: { cpuMs, subRequests }`, and a Dynamic Worker that reaches either throws at once (Cloudflare's Dynamic Workers docs, *Custom resource limits*). Neither the docs nor `experiments/facet-callback` say whether the limit applies to a facet's class.
- **C27.** Workers RPC delivers the calls sent on one stub in the order they were sent, and promises no order between different stubs (Cloudflare's Durable Objects docs, *Stub* § *Description*). A call the hook makes on `orgTree` and `run()`'s return travel on different stubs, so nothing promises the call reaches the Star first. A call's answer leaves the Star only once the call has run there, and `OrgTree.ensureNode` writes synchronously (`packages/resources/src/org-tree.ts`). An `ensureNode` that has answered has therefore written its node, whatever the order.
- **C28.** `OrgTree.reparentNode` leaves a child already under its new parent and not under its old one as it stands, returning before its permission checks as `addEdge` does for an edge already there. A repeat therefore resolves and writes nothing, and a child under neither parent still throws `Edge from … does not exist` (`reparentNode` in `packages/resources/src/org-tree.ts`). The Client outcome close-out built it, with cases in `packages/resources/test/org-tree.test.ts` and a limb in the `client-outcome` scenario.

## Constraints

- **[ADR-001](../docs/adr/001-typescript-as-schema.md)**: the types in `src/ontology/types.d.ts` stay the schema, and the ids in `index.ts` are values, not a second schema.
- **[ADR-003](../docs/adr/003-continuation-messaging.md)**: the facet call stays inside one Durable Object. A `.dev` install's answer reaching the Galaxy crosses a hop, so it comes back by continuation (D28).
- **[ADR-007](../docs/adr/007-shared-node-security-core.md)**: the install step is the plane's, so every host runs it by composition.
- **[ADR-010](../docs/adr/010-random-opaque-keys.md)**: a node the app names is a random id written as a constant, never found by its slug.
- **[ADR-016](../docs/adr/016-record-the-acting-principal.md)**: every write the `onNewOntologyVersion` hook makes records the claims it ran under, a tree write on the node's snapshot.
- **[ADR-023](../docs/adr/023-the-mesh-boundary-is-crossed-at-a-bridge.md)**: the hook is a user-developer's code running in a Worker Loader isolate given no bindings, as the validator is, and it reaches the plane only through the object the Star hands it, whose calls are checked as a Client's are. ADR-023's list of where a user-developer's code runs gains it.
- **[ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)**: a call runs only at the version its page was built against, and only once the Star has installed it. ADR-024 defines the version as the types and everything derived from them: the tree id of a folder holding `src/ontology.d.ts` and the platform's `src/_platform.d.ts`. D5 and D47 make it the tree id of `src/ontology/`, which holds both and the code that sets a version up, which brings back a cost ADR-024 § *Alternatives considered* weighed (§ *Beyond this task*). Its definition, that Alternatives entry and its Negative bullet on `vite.config.ts`, which gains the hook's bundle (DI7), change with the code.
- **[ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md)** § *A system principal holds dominion over its node's scope and no grant*: its bullets describe our own code's bookkeeping. It gains a bullet that a Star's system principal also runs the app's `onNewOntologyVersion` hook, sandboxed and through only the operations a page calls (D29), and one that a Galaxy's tells its `.dev` Star to install a build it just landed (DI17). Its bullet that a call made under those claims starts a fresh chain changes with `security.md`'s (D30).
- **`durable-objects.md`**: the run is handed to `ctx.waitUntil`, nothing depends on the Star staying awake, and a bundle id names its host.
- **`mesh.md`** § *Nebula reaches its resources the way an app does*: `installOntologyVersion` is the Galaxy's one call on the plane that no page makes (D42), and the section names it and why.
- **`security.md`** § *Trust-boundary crossings*: the facet's calls are checked as a Client's are (DI4).
- **`security.md`** gains a line that `installOntologyVersion` refuses every `sub` but its source's installer before it reads the row, and its `runInTab` bullet gains `onInstallAnswer` and the `build` loop entry, each with no `@mesh()`. Its bullet that a chain a node started carries no `scopeAdmin` no longer fits a system principal's call (D30), nor does `docs/vision/auth.md` § *`activeScope`*.
- **`security.md`**'s `lmz.asSystemPrincipal` bullet is amended with the code, in these places:
  - its sentence that a call made inside starts a fresh chain with no claims holds for an agent principal only, since a system principal's call carries its claims (D30);
  - its MUST that a block runs only the node's own bookkeeping, and no work a caller's call asked for, gains the Star's run of an app's hook (D29) and the Galaxy's call telling `.dev` to install a build it just landed, in which nobody chooses anything (DI17);
  - its grep proof still lists every place our code enters it, the hook's wrapper in `resources.ts` and the landing's call in `galaxy.ts` among them.
- **[`docs/vision/auth.md`](../docs/vision/auth.md)** § *How the claims travel*: its paragraph on a node's own system principal names work no person asked for, and gains the hook's run and the landing's call.
- **`live.md`**: a `/live` scenario builds an app whose hook creates a node, renames that node as its admin, builds a new version, and finds the node as the admin left it. It then gives another node the slug a new version's node needs, builds that version, and finds the version installed and the refusal in the Worker's log. It builds through `buildNow`, which has no turn, so the dev-studio lane, which scripts the model's calls behind the real commit path, finds the refusal in the turn's answer: the real model cannot be made to write a hook that meets a taken slug.
- **`studio-guidance.md`**: the platform layer and the scaffold are regenerated and committed with the guidance.

## Beyond this task

- **More hooks could be exports of `src/ontology/index.ts`, as `onNewOntologyVersion` is** (Larry, 2026-11-21 and 2026-11-22). An app's `onStart` is the likeliest next one (D32), for instance to restore something the app needs that an admin removed, as our Galaxy restores the agent's grant. It would run in the Star, be handed the same object, run the installed version's bundle, and be bounded well under the 30 seconds after which Cloudflare resets a Star stuck in its start (C16).
- **Migrations let the hook read, write and query records.** Fast-follow Item 4 owns migrations and takes up this sketch (§ *Relationships*, D31). The hook is pinned to its own version through the plane's gate, as a page is, and the gate lets the new version's own hook run at it. Only the object handed in reaches that rule, since no Client reaches it. The new version's validator loads beside the installed one, its new indexes are made when the Star receives it, and the indexes only the old version needed are dropped when the row is recorded. A failed install leaves what it wrote, as installing never wipes.
- ⚠️ Design consideration: **in a tenant Star, the hook runs as that Star's system principal, which holds dominion over it.** Today it reaches no tenant Star, since nothing is published (C12), and it has no network to send data out with. When a publish runs it in tenant Stars, Larry's line that collaborators never see a tenant's data rests on what the code grants, which matters once a node can grant `read` to `anyone`, meaning every visitor (nebula-accounts-and-apps-have-names.md's D7).
- ⚠️ Design consideration: **a member can take one of an app's ids before the install creates it** (D34). The ids are in every page's bundle, and a tenant Star installs on the first op at a version, so a member holding `write` at a node `P` can create `LISTS_NODE_ID` under `P` first. Everyone granted at `P` then reaches every List as well, the member included. Every member sees the node under `P` (ADR-008), and an admin who moves it under the root brings its records along. A squat can be told from an admin's move, since a node's first snapshot records the claims of whoever created it, and Phase 4's `warn` line names them.
- ⚠️ Design consideration: **a publish can carry a hook that fails in a tenant Star** (D35). That Star stays on the version it had while its pages are served the new build, and every op at the new version runs the hook again. Publish is not built (C12), so whether it refuses a build whose install failed on `.dev` is its decision.
- ⚠️ Design consideration: **a change to `index.ts` alone makes a new version, though the types are unchanged** (D5). Each Star's next install then drops its subscriptions and reloads its pages, and `.dev` counts failing rows, for a version no record has to move to. ADR-024 § *Alternatives considered* turned down one version over types and code together for that cost. The row carries the folder's files, so fast-follow Item 4's migrations and the backlog's Reset-data/Revert prompt can tell such a version by comparing `types.d.ts`, and nothing is built for it now.

## Decisions

The decisions this file inherits from nebula-galaxy-builds-its-tree.md are listed in § *Relationships*.

| Decision | Alternatives weighed |
|---|---|
| **D1. An app's own code runs when a Star moves onto a new ontology version, in a facet, as a system principal holding dominion over the Star, with only the operations a Client's calls reach** (Larry, 2026-11-21; nebula-query-upgrade.md's D12 points here) | A declared list of nodes in the ontology, read by the compile, which would be a second way to create nodes beside the code. Creating the nodes in `onStart`: a version arrives while a Star runs, so its nodes have to exist before calls at it, which only an install comes before, and every app would load its facet on every start, inside the block that holds every call until the start finishes (C16). Pages creating the nodes, which only a viewer with `write` at the parent can do |
| **D2. The ontology is the folder `src/ontology/`: `types.d.ts` holds the types, and `index.ts` re-exports them and exports the ids and `onNewOntologyVersion`** (Larry, 2026-11-22; was Q1). Larry: paying for the rename now buys a structure we live with for good, and one file of standard exports leaves no special filename per hook | `src/ontology.ts` beside `src/ontology.d.ts`: tsc leaves the `.d.ts` out, so the store's types become `any` with no error (C13). `src/ontology-version.ts` or `src/star.ts` beside an unchanged `src/ontology.d.ts`: no rename, but pages import from two paths for good. One `src/ontology.ts` holding the types and the ids: the compile would have to refuse a value or an `import`. A file per hook, `src/on-new-ontology-version.ts`: each later hook adds another special file |
| **D5. The version is the hash of the folder `src/ontology/`, git's tree id for it** (Larry, 2026-11-22; was Q5). The Galaxy takes it from the Workspace before the build, as it takes today's version (C14), and `#land` hashes the files the row carries again. The box's bundle step refuses every import that resolves outside the folder | `types.d.ts` and the bundle of `index.ts`: the bundle exists only once the box has run, so the Galaxy could not name a version before the build, and a new bundler output would make a new version. The declaration files alone, as today: a hook changed on its own would run nowhere |
| **D26. Other calls keep running while the hook runs, and a run that outlasts a bound is discarded as a throw is** (Larry, 2026-11-24; was Q21). A hook that awaits then costs the version real users are on nothing. A hook stuck in a loop holds every call on the Star until `HOOK_CPU_MS` ends it, about 3.3 s measured deployed, and Larry accepted that hold (2026-12-03) | Inside `ctx.blockConcurrencyWhile`: no `checking` answer for a new version, but a hook that hangs stops the Star for 30 seconds and resets it (C16), again at each new page's call. Lowering `HOOK_CPU_MS` to 200 ms: it saves about 1 s of each hold, at a cost to a large legitimate hook's CPU that nobody measured. Running a failed version's hook only when the Galaxy sends the row again: it caps a loop at one run, but a page stays refused until a new build lands. Refusing new calls, waiting for those in flight, and restarting: a count of calls in flight and a `ctx.abort()` that fails any still open, to protect only the paused transaction DI2 already refuses |
| **D27. The hook is handed the root's id as `rootNodeId`, beside `resources` and `orgTree` (D37)** (Larry, 2026-11-24; was Q20). `index.ts` then imports nothing from a package, and a page keeps importing `ROOT_NODE_ID` as today | Importing `ROOT_NODE_ID` from `@lumenize/resources/client` into `index.ts`: no cycle (C17), but the facet's bundle takes in that entry's other exports unless the bundler drops them, and the bundle step would have to allow one package, whose code sits outside the folder's hash (DI7). `ensureNode` taking the root as its default parent: the parent is its second argument of five, so they would be reordered or the root passed as `undefined` |
| **D28. A landing asks `.dev` to install at once, and the Star's answer reaches the turn by a result handler, as a tab call's answer does (C11)** (Larry, 2026-11-24; was Q6). The turn that wrote a mistake reads the failure and can fix it | The failure staying on the Star, logged at `error` with the page answered stale: the model hears of it only from a person. The build box running the hook against an empty tree before the landing: it catches code that throws on any tree, not code that throws only on the tree a Star holds, and needs a stand-in for the plane in the box |
| **D29. The hook runs as the installing Star's own system principal, `system:acme.crm.tenant1`, whatever set the install off** (Larry, 2026-11-25). A person's call that finds a version mismatch is only the trigger. The Star's own code pulls the row and runs the hook, switching to its own principal for each call back, so the person's claims never reach the hook and each record names the Star | The Galaxy's `system:acme.crm`, as nebula-galaxy-builds-its-tree.md's D17 expected: each record would name the app the same way in every Star. The Star would need a builder to run the hook's calls back under the claims the Galaxy's call brought, though D30 now lets them travel, and the Galaxy's wider dominion has no path to be used from a hook that reaches one Star |
| **D30. A call made under a node's system principal carries its claims, so the Galaxy reaches its Stars by dominion; the landing uses it to tell `.dev` to install at once** (Larry, 2026-11-25; removes B5). `system:acme.crm` holds dominion over `acme.crm.dev` and every tenant Star, so the Star's door admits the call. Larry expects other uses soon. The install the call sets off still runs as the Star (D29), so no builder is needed to run the hook's calls back under the Galaxy's claims. An agent principal's claims still stay in the node | The Star reporting each install's outcome up to its Galaxy, with a page call as the trigger: no Mesh change, but a landing with no page open installs nothing, and the turn hears nothing. An `@rawRpc()` nudge from the Galaxy carrying no claims: the same Galaxy-to-Star call by a side door. Dropping the push: a failure reaches the model only when a person reports it |
| **D31. The hook is handed the operations a page gets (D37, D38, D39); until migrations exist, `orgTree` works during an install, and `read`, `transaction` and `query` answer stale** (Larry, 2026-11-25). Nothing is published, so today a version installs only on `.dev` (C12), and writing records at a new version is the machinery migrations need. It is sketched in § *Beyond this task* and built with migrations | Handing only the tree and `read`: a second object shape, where a page and the hook should write the same calls. Letting `transaction` and `query` run against the installed version: a record of a type the new version adds is refused, and on a Star's first version nothing is installed, so they would work on some installs and fail on others. Pinning the hook to its own version through the plane's gate now: the migrations design, built before anything needs it |
| **D32. An app's `onStart` export waits for a use, and this file builds only `onNewOntologyVersion`** (Larry, 2026-11-25). This changes what nebula-galaxy-builds-its-tree.md's D8 expected: there an app's `onStart` ran after the Galaxy's restores | Building `onStart` now: it runs app code inside the constructor's `blockConcurrencyWhile` at every start, in every Star of the app, where a hang resets the Star after 30 seconds and again at the next start (C16), and every start pays a facet load. A Star's own `onStart` writes no grant, so that file's D8 ordering has nothing to follow in a Star |
| **D33. One object is what an app's hook is handed across the facet and what the Galaxy's `onStart` calls in-process, and a test runs one hook both ways** (Larry, 2026-11-25). The hook still runs in a facet (D45). The Galaxy's restore of the agent's grant reads before it writes, and goes through the object with `checkPermission` (D39) | Running the Galaxy's own nodes through the facet as well, to exercise the boundary in production: every app's install crosses it already, a create awaited there costs about 17 ms against 0.2 ms in-process (C19), and the Galaxy would ship that code as a string module and load a facet inside every start's block (C16). Loading the hook's bundle as a plain entrypoint rather than a facet: D45 weighs it, since this row's first reason, that the facet's database is out of the app's reach, turned out false |
| **D34. A node `ensureNode` resolves unlike what the hook asked for is surfaced and accepted: the object handed to the hook compares the slug, label and parent it asked for with the node resolved, logs a mismatch at `warn`, lists the id in a `.dev` install's answer under `differs`, and the guidance says nothing need check it** (Larry, 2026-11-25; reworded 2026-12-01 for `ensureNode`, which resolves `{ created, node }`). The comparison stays: without it an id the model wrote for two nodes would make one node of them, sharing their records and grants, with no signal. When `ensureNode` rejects because an admin deleted the node, the object logs it at `error` under `refused`, as any refusal (nebula-client-resolves-its-outcome-or-rejects.md's D27) | Restoring the node, moved back under its parent with its slug: it reverses nebula-galaxy-builds-its-tree.md's D12, that an admin's rename, move or delete stands, and would undo an admin's move at every install. Dropping the comparison, so the object reads only `created`: no code reads it today, and model-written pages call it on a fresh id where a mismatch cannot occur, but an id used twice would then read as a harmless retry. Accepting a squat silently |
| **D35. A discarded run's writes stay, and nothing remembers the failure** (Larry, 2026-11-25). The next op at the version runs the hook again, and the sample says it runs at least once per version | Remembering a failed version in the Star's storage and answering stale until another arrives: it saves the reruns, but a run that outran its bound once by chance would hold the Star until the next version. Undoing a failed run's writes: it needs a record of what the run created, and the next run creates the same nodes again |
| **D36. The file, the guidance and the code say "the `onNewOntologyVersion` hook" and "the new ontology version", set against the installed version** (Larry, 2026-11-25). Both match the export's name and read the same in a user-developer's docs as in the Studio agent's guidance, and neither coins a word. Vue, which user-developers build on, already calls `onMounted` a lifecycle hook. The code names its field to match, as in `#newOntologyVersion` | "Install code" and "staged", this file's first words: each a coinage a user-developer would learn only from our docs. Plain "installing": "the installing version" and "the installed version" differ by a suffix, where the file turns on the difference. "Pending": the Galaxy's `#pendingOntology` names something else |
| **D37. The hook is handed `orgTree` beside `resources`, as a page's client has them, each typed from the page's own** (Larry, 2026-11-25). A page writes `client.orgTree.ensureNode(...)`, so the hook writes `orgTree.ensureNode(...)`, and the model learns one spelling. The server's own door keeps the tree under `resources`, but that door is the wire protocol: each record operation there takes the ontology version first, and the object fills it in. A page's subscribes and its store's write path are left out, since a hook has no store and no page | Keeping `resources.orgTree`, the server's shape: a second spelling of every tree call for the model. Moving a page's `client.orgTree` under `client.resources`: the tree's writes would sit beside `transaction()`, which refuses `_OrgNode` and every type whose name starts with `_`, and every page would change its spelling |
| **D38. The hook is handed neither a page's `invite` nor its `resetDevData`** (Larry, 2026-11-26; was Q22). Once a publish runs the hook in tenant Stars, one `invite` line would email the same address from every one of them and make it a member of each, a collaborator who then sees that tenant's data included, and a sent email cannot be unsent. `resetDevData` would erase on `.dev` the nodes and the ontology the hook exists to set up, and every other Star refuses it. Handing `invite` later is one line of the type | Handing `invite`, refusing as `transaction` and `query` do until migrations exist: closer to a page's shape, but whether it should ever run is left to whoever builds migrations. Handing both: `resetDevData` takes no version, so the hook would need a refusal written for it alone |
| **D39. Each operation the hook is handed works as it does on a page: every tree call now, with `reparentNode` made idempotent, and `read`, `transaction` and `query` once migrations exist. A page's `client.orgTree` and the hook's both gain `getState()` and `checkPermission(nodeId, tier, sub)`** (Larry, 2026-11-26). Larry: keep a page's use of `resources` and the hook's as close as they can be, make work what can work now, and the rest works with migrations. Only `reparentNode` threw when run again. `setPermission`, `renameNode` and `relabelNode` write their value back, which restores what an app needs, and `checkPermission` lets a restore skip a tier an admin raised. On a page both reads answer from the tree it holds, and the hook cannot import `resolvePermission` itself (DI7) | Handing only `ensureNode` and `rootNodeId`, as the second Stage 1 proposed: the hook and a page would differ, and each call left out returns later. A `read` below the gate, returning a record as stored: a path no page has. `getState()` alone: the hook would walk inherited grants itself, over the value the tree's history reshaped. Both reads on the hook only: calls a page lacks |
| **D40. A call the hook's object refuses is logged at `warn` and listed in a `.dev` install's answer, any other rejection is logged at `error`, and the hook sends its calls with `Promise.allSettled`, so the version installs without what was refused** (Larry, 2026-11-26; his instruction that day also resolves Stage 2's findings of the same kind, listed under D46). Run again, a tree call rejects where an admin's change since stands in its way: a slug another node now holds refuses `ensureNode`, `renameNode` and `addEdge`, and a node moved elsewhere refuses `reparentNode`. Discarding the version on such a throw would keep the Star off it, and off every later version making the same call, while its pages move on. The Galaxy's `#buildTree` already catches each create and logs it, which nebula-galaxy-builds-its-tree.md's D16 assumed when it kept a taken slug loud. A refusal is a named Error class and the design working, and the install's answer carries it to the model; a built-in Error signals a bug of ours, and only a Workers Issue reaches us (Larry, 2026-12-04). The Galaxy's own step still logs its failure at `error`, since without its nodes every post throws | Every rejection at `error`: an admin's rename, the design working, raises an Issue at every rerun and on every tenant Star. Every rejection at `warn`: a bug in our tree code raises no Issue. `createNode` answering a taken slug as an outcome: that file's D16 turned down both `'differs'` and a fourth outcome, and it would cover `createNode` alone. Letting the throw discard the version: the Star waits until an admin renames one of the two nodes |
| **D41. A landing does not wait for `.dev`'s install, so a hook that fails there leaves `.dev` serving the new build on the version it had until a fix lands** (Larry's instruction of 2026-11-26: a failure of our code or an app's is recorded and reaches whoever can fix it, rather than being guarded against). The page reloads once and its ops answer stale meanwhile. The error raises a Workers Issue, and the turn that landed the build reads it (D28) and writes the fix | Finishing the landing only once `.dev`'s install succeeds, in the handler that brings the Star's answer back: a page and its types would stay together, but the `build` call would wait on another node, to guard against a failure the turn already hears of |
| **D42. At a landing the Galaxy hands `.dev` the new row through a new door operation, `installOntologyVersion(row)`, which only the Star's own Galaxy's system principal may call. The Star installs it, runs the hook and answers by the call's continuation, and the `build` call waits on that answer as a tab call does** (Larry, 2026-11-26). One operation and one result handler, and the row comes only from the source a Star's pull already trusts. The Star awaits the hook inside itself, so it answers without holding a reply across a hop (ADR-003) | The Galaxy nudging, and the Star pulling its row as today and reporting upward: rows would arrive only by pull, but it takes a second operation on the Galaxy and a report the Star must remember it owes. Dropping the push: D30 turned it down |
| **D43. The Star supplies the platform's class when it loads the hook's facet, and the row carries only the app's code** (Larry, 2026-11-26). The Worker Loader takes a map of modules, so the Star passes its own few-line class as the main module and the row's bundle as a second. Every Star then runs the class that is deployed, and DI7's claim that no code the hook runs escapes the folder's hash holds as written, with no exception in the bundle step for the class's imports | Baking the class into each version's bundle, as the validator bakes `ParserValidator`: the class would freeze per version, so a change to the platform's side would reach only versions built after it, and an install of an older row could break with nothing to say why |
| **D44. `@lumenize/resources/client` exports `NewOntologyVersionContext`, the hook takes it with `import type`, and the box's advisory type check covers `src/ontology/**/*.ts`** (Larry, 2026-11-26, approving the name with it). An `import type` is erased before the bundler resolves anything, so the bundle step's refusal of outside imports still holds, and the hook takes its type as a page takes its own. The check walks only `.vue` files today, so a mistake in the hook showed only as a throw at install; checked, it reaches the build report with its line | An ambient global the box writes beside `LumenizeOntology`: a second generated global to teach, unlike how a page gets its types. Leaving the hook untyped and unchecked: a mistake shows only as a throw at install, after the landing |
| **D45. The hook runs in a facet, and the Star deletes the facet before each run and when the run settles, so its database holds nothing between runs** (Larry, 2026-11-27, after Stage 2 found D33's premise false). The app's module shares a realm with the platform's class, so its code can reach the facet's database during a run, and the delete leaves nothing there for a later run, a wipe or a teardown to miss (C21). A facet runs on the Star's machine by construction (C22). Deleting a running facet also stops it, which is how a newer row replaces a run in flight (DI2) | A plain entrypoint from the same Dynamic Worker: no database at all, and it measured the same as the facet (C3), but Cloudflare says only that one usually runs on the loader's machine (C22). Keeping the facet with no delete: a database per Star per version that the app can fill and nothing removes |
| **D46. Stage 2's findings that guarded against our code or an app's failing are resolved by recording the failure where someone who can fix it reads it** (Larry's instruction of 2026-11-26, as for D41). A bundle the box swapped lands as written, and ADR-024 records the exposure (DI7). An install answer that arrives after its round moved on is logged as a `buildNow` landing's is, at `error` for a throw or a refusal, which raises a Workers Issue (DI17). An answer that never arrives is ended by an alarm job that tells the turn so (DI17) | Hashing the bundle at `#land`: the box could swap the bundler before it hashes too, and the code gains nothing the hook lacks. Holding a turn until its answer arrives: a hold no eviction survives (`durable-objects.md`) |
| **D47. The platform's `_platform.d.ts` moves into `src/ontology/`, so the version is the tree id of that folder as it stands, with no file outside it** (Larry, 2026-12-02). The org-tree build made the version the tree id over `src/ontology.d.ts` and `src/_platform.d.ts` (C14), a pair this file had not seen. In the folder, one walk lists every file the version covers | Leaving it at `src/_platform.d.ts`: the version would be the folder's files plus one file outside the folder, and the walk and the box's `files` would each add it by hand |
| **D48. The Galaxy commits `_platform.d.ts` each time it writes a changed copy** (Larry, 2026-12-02). The Workspace's history then holds every file a version covers, so `git rev-parse <commit>:src/ontology` prints the version a build at that commit named. The Galaxy writes the file only when a deploy changed the platform's declarations, so a commit is rare. No person's name is on it, as none is on the scaffold's. `writeSource` adds only its own path, so the file never rides in an edit commit | Leaving it untracked, as today (C23): each row still carries the text it compiled with, but a version is then the tree id of a folder no commit holds. Committing at every build: a commit per build for a file that changes once per deploy |
| **D49. Nothing revokes the object a run was handed, since deleting the facet stops the run's code** (Larry, 2026-12-02, from Stage 2's second pass). After an overrun or a replacement the delete leaves no code running to call back (C21, D45). A call the hook forgot to await has answered before `run` returns, so its write is done before the version records (D50). A throw or an overrun records nothing, and its writes stay (D35). A late call from a replaced run lands during the new run, whose `ensureNode` resolves `created: false` for it | Revoking the object when the run settles, as D35 said until this decision: a second guard on what the delete already stops, and no criterion could fail with the delete in place |
| **D50. `run` returns only once none of the hook's calls is in flight, and the Star logs the calls it waited for at `warn`** (Larry, 2026-12-03, after a check of C27 against Cloudflare's docs). Workers RPC keeps the order of calls on one stub and promises none between two, so a call the hook forgot to await could reach the Star after `run()`'s return, and the version would record without its node (C27). Waiting makes the order irrelevant, since a call answers only once the Star has run it. A call among them that rejects discards nothing, since the hook did not let it throw (D40) | Leaving the order to Workers RPC: a forgotten `await` breaks Goal 1 until the call lands. Rejecting the run when a call it waited for rejects: D40 already logs the refusal, and a discarded version would keep the Star off every later version making that call |
| **D51. A read of an id nothing holds reads `undefined` until the host answers, and `null` after, and its subscription stays alive, so the create that makes the id is pushed** (Larry, 2026-12-04, at the hand-off). The store makes up no entry for an id or a profile, and the host keeps the subscription's row. A `null` that arrives while a write of this page's is pending there is ignored, and the write's answer settles the entry. A deleted resource is not absent: its subscribe answers the tombstone | Keeping the host's refusal of an absent id: the entry stays `undefined`, so a page cannot tell not-found from loading, and a create made after the read never reaches it. Keeping the `{}` the store made up before: an entry that exists reads as a loaded resource with no value, and the tree's walk had to skip it |

## Open questions

None.

## Phases

Each phase leaves the suites green, and a doc changes in the phase that changes what it teaches.

### Before the first phase

- **The Client outcome build has landed** (§ *Relationships*), and these phases were read against it on 2026-12-02, its close-out's last commits included. Those commits built `reparentNode`'s repeat (C28).
- **Every phase ends the same way:**
  - `npm run type-check` passes, and so does `npm test` in each package the phase touched. In `apps/nebula` that is `npm test`, never a bare vitest run.
  - A phase that edits `website/docs/nebula/` or `apps/nebula/platform/` runs `node scripts/gen-platform.mjs` in `apps/nebula`, commits the embed with the edit, and runs `npm run test:doc`. A phase that edits `container/app/` regenerates the scaffold's embed with `gen-scaffold.mjs` the same way.
  - A test written in the vitest lane says in its header why it needed no running system, or which choice of the model it scripts (`live.md`).
  - No task-file handle ships in source: the grep in `workflow.md` § *Referring to things across files* prints none over the changed files.
  - Each prose file edited passes `node scripts/check-prose.mjs`, and each file edited passes the byte count for NUL and NBSP.
  - The phase is committed by pathspec.
- **The grep criteria read one set of trees.** `apps/nebula/harness/.artifacts/` is left out, since it holds past runs' captures.

  ```sh
  # Source, tests, scenarios, docs and standing guidance: an array, so zsh splits it
  SRC=(apps/nebula/src apps/nebula/container apps/nebula/platform apps/nebula/test \
    apps/nebula/harness/scenarios apps/nebula/harness/lib packages/*/src \
    packages/*/test website/docs docs/adr docs/vision .claude/rules)
  ```

### Phase 1: a call made as a node's system principal carries its claims

**Goal:** the Galaxy reaches its Stars by dominion, so a landing can call `.dev` (D30, B5).

- **`buildOutgoingCallContext` in `packages/mesh/src/lmz-api.ts` extends the chain for a context of kind `'system'`, as it does for a person's.** The callee's `originAuth` holds the claims `asSystemPrincipal` built, and `callChain` gains the caller. A context of kind `'agent'` still starts a fresh chain, as does `newChain: true`, which `lmz.broadcast` sets by default. The comment above the branch, and the JSDoc of `CONTEXT_KIND` and `asSystemPrincipal`, say which kind's claims leave the node.
- **`security.md`, ADR-025 and `docs/vision/auth.md` still say every such call starts a fresh chain when this phase ends.** Phase 7 amends them, since Phases 4 and 6 add call sites to the same bullet (§ *Constraints*).

**Success criteria (capable of failing):**

- In `packages/mesh/test/claims-forms.test.ts`, a call made inside `asSystemPrincipal` on a node named `acme.crm` reaches a scoped callee named `acme.crm.dev` with `originAuth.claims.sub` `system:acme.crm`, `aud` `acme.crm` and `scopeAdmin` true, and with `callChain` ending in the caller. The callee's `requireDominionHere` passes.
- The same call to a callee named `acme.crm2` is refused at passage.
- A call made inside `asAgentPrincipal` still reaches its callee with no claims, and so does an `lmz.broadcast` made inside `asSystemPrincipal`.
- `claims-forms.test.ts`'s test *keeps the claims inside the block: a call made there carries none, and the block before it resumes* asserts the old behaviour, so its first half is inverted: the callee's `originAuth` holds the claims the block built, and `callChain` ends in `acme.crm`. Its `subAfter` half stays, and the mutation comment above it is rewritten to name what now reds it.
- The suites of `packages/resources` and `apps/nebula` pass unchanged, since our code's calls under `asSystemPrincipal` today go out through `lmz.broadcast`.

**Mutation notes:** start a fresh chain for every kind, and the `acme.crm.dev` criterion and the inverted test fail. Drop the kind check, and the agent criterion fails. Let `lmz.broadcast` inherit, and the broadcast criterion fails.

### Phase 2: a page reads the tree as the hook does

**Goal:** a page's `client.orgTree` gains `checkPermission`, so it holds the two reads the hook gets (D39). Every tree call the hook is handed already works when it runs again (C28).

- **`client.orgTree` in `packages/resources/src/client-resources.ts` gains `checkPermission(nodeId, tier, sub)`, returning a Promise, beside the `getState()` the org-tree build added (C24).**
  - `checkPermission` awaits `getState()`, so it waits for the tree as `getState()` does, and asks the host the same way for a Client with no ontology version.
  - It resolves `resolvePermission(buildOrgTreeView(nodes), sub, nodeId, tier)` over the nodes `getState()` resolved, the function the server's `OrgTree.checkPermission` calls. It rejects with `NodeNotFoundError` for a node the tree lacks, as the server's does, and `sub` is required.
  - A write through what `getState()` resolves leaves the client's tree as it was, with a store bound and with none. With a store, the write throws already (C24). With none, the values are the Client's own, so this phase copies them if a write reaches them.
- **Docs:** `api-reference.md` § `client.orgTree` gives `checkPermission` beside `getState()`. It says `checkPermission` reads grants alone and answers from the page's copy of the tree, and that a page deciding what to offer its viewer reads `tierAt` (DI4). Its line that everything else in the namespace changes the tree names `checkPermission` as a read too, and `for-docs.test.ts` changes with any block checked against it.

**Success criteria (capable of failing):**

- An `it.each` over a tree with grants at the root and at a child compares a page's `checkPermission` with the server's for each `sub`, node and tier, a tier reached only through an ancestor included, and requires the same answer. A node the tree lacks rejects on both sides. Its header says it needs no running system, since both sides call one pure function over the same state.
- Writing to a node's `value` in the object `getState()` resolved, once with a store bound and once with none, leaves what a second `getState()` resolves as it was.
- A fresh client with no listener and no query calls `checkPermission` at once, and resolves the server's answer for a node that exists.
- A scope admin holding no grant at a node gets `false` from `checkPermission` and `'admin'` from `tierAt`, as the docs say.
- The `galaxy-builds-its-tree` scenario gains a limb: the owner's page on the Galaxy asks `checkPermission` for the agent's `write` at `chat`, and it resolves true.

**Mutation notes:** have the page's `checkPermission` read only the grants on the node, and the ancestor rows fail. Resolve the values the Client holds with no copy, and the write criterion with no store changes the tree. Answer from an empty tree when none is held, and the fresh-client criterion rejects with `NodeNotFoundError`.

### Phase 3: an app's ontology is a folder, and its version is the folder's tree id

**Goal:** an app's `src/ontology/` holds its types, its `index.ts` and the platform's declarations, a build carries them all, and any change to the folder is a new version (DI1, DI7, D2, D5, D44, D47, D48, B1, B3).

- **The scaffold's `container/app/src/ontology.d.ts` moves to `src/ontology/types.d.ts`,** beside a new `src/ontology/index.ts` holding only `export type * from './types';`. `scaffold-seed-drift.test.ts` passes on the regenerated embed.
- **`@lumenize/resources/client` exports `NewOntologyVersionContext`,** typed from `NebulaClient`'s own members as DI4's block shows.
- **`runJob`'s ontology step in `container/compiler/job.ts`:**
  - reads `src/ontology/types.d.ts` and hands its text to `compileOntologyVersion`, as today;
  - runs after `vite build`, and bundles `src/ontology/index.ts` alone into one ES module in a process it spawns with a fixed config and no app config file. A resolve hook refuses any import resolving outside `src/ontology/`, a package's included, with a message naming the import and its file. An `import type` is erased before resolution, so it passes (D44). `runJob` is synchronous (`spawnSync`) and a resolve hook needs an asynchronous build, which the spawned process runs;
  - returns the folder's files and that bundle with the build's ontology output.
- **`runJob` step 2 also checks every `src/ontology/**/*.ts`,** as it checks a `.vue` file: advisory, and reported under the file's real path and line.
- **`OntologyVersionRow` gains `indexBundle?: string`, and its `files` holds every file of the folder, keyed by its path within the folder.** `compileOntologyVersion` still takes the types as text (C7).
- **The Galaxy's chat seed keeps no `indexBundle`.** Its `ontology.d.ts` takes the name `types.d.ts` with the app's, so `scripts/gen-validator-seeds.ts` regenerates `CHAT_ONTOLOGY_SEED_ROW` and the chat's version in `chat-version.ts`, and its `--check` passes.
- **The version is git's tree id for the folder, from `ontologyVersionOf`, which `#readOntology` and `#land` already call.** It takes a path within the folder as a file's name, and builds a subtree for each folder in it, as git does. Today it refuses a name holding a `/`, and `packages/resources/test/ontology-version.test.ts` asserts that refusal for `src/ontology.d.ts`. That case is inverted: a name holding a `/` builds its subtree. `ONTOLOGY_PATH` names the folder. One walk of the folder lists its files, and both `#readOntology` and the box's `files` use it, so a README or a dotfile is in both or in neither. `#land` still refuses a row whose files' tree id is not the version the build asked for (C10).
- **`PLATFORM_TYPES_PATH` becomes `src/ontology/_platform.d.ts` (D47).** `#readOntology` writes it before the walk, when it differs from the deploy's `PLATFORM_TYPES_DTS`, as today. It then adds and commits that one path with no person's name on the commit, as the scaffold's commit carries none (D48). A build that finds the file unchanged commits nothing. `assertModelPath` refuses the new path to the model, and its message names `src/ontology/types.d.ts` for the app's types.
- **`apps/nebula/test/test-apps/fake-build.ts` builds the new row:** it reads `files` from the Workspace folder, emits an `indexBundle` and the version `#land` accepts, and gains a `BuildFaults` field carrying the hook's bundle, which Phase 5's and Phase 6's lane cases land.
- **ADR-024 changes with the version.** Its definition becomes the folder, which holds the app's types, the platform's declarations and the code that sets a version up. Its *Alternatives considered* entry on one version over types and code together records the cost D5 accepted (§ *Beyond this task*). Its Negative bullet on `vite.config.ts` covers the hook's bundle, which `#land` does not hash (DI7).
- **Every name of the old path follows,** in the list § *Current state* gives: source, guidance, docs, tests and scenarios. The guidance changes only the path here, and Phase 7 adds what it says about the hook.

**Success criteria (capable of failing):**

- `grep -rn 'ontology\.d\.ts' "${SRC[@]}"` prints nothing.
- In `apps/nebula/test/offline/run-job.test.ts`:
  - a folder whose `index.ts` imports `../nodes` fails the ontology step with a message naming `../nodes` and `src/ontology/index.ts`;
  - a folder whose `index.ts` makes a value import from `vue` fails the step with a message naming `vue` and the file;
  - an `index.ts` holding `import type { NewOntologyVersionContext } from '@lumenize/resources/client'` builds, and its bundle imports nothing from that package;
  - an `index.ts` that re-exports a value from a sibling `lists.ts` in the folder builds, and its bundle exports `onNewOntologyVersion`;
  - an `index.ts` holding `export * from './types'` fails the step with a message naming `./types`, since `types.d.ts` has no module to bundle, and the guidance says to write `export type *`;
  - the row carries every file of the folder under `files`, `_platform.d.ts` among them.
- The type check runs against a tree where `@lumenize/resources/client` resolves, `container/app` as `codegen-gate.ts` checks: an `index.ts` calling `orgTree.ensurNode` yields TS2339 naming `ensurNode`, `src/ontology/index.ts` and its line, and the same file calling `ensureNode` yields no finding.
- The tree-id function answers, for a folder pinned in the test that holds `foo.ts` beside `foo/bar.ts`, the id `git rev-parse HEAD:src/ontology` printed for the same files in a scratch repository, recorded in the test beside the command that made it. A change to `index.ts` alone, or to `types.d.ts` alone, changes the id, and the same files listed in any order give the same id.
- `dev-studio.test.ts`'s check that `#land` refuses a row compiled from other files passes on the folder (C10). A Galaxy test lands a folder holding a `README.md` beside its TypeScript, and `#land` accepts it.
- In a Galaxy test, after a build, the tree id of `src/ontology` at the Workspace's `HEAD` is the version the build named. The test reads it as the `ontology` entry of the Workspace git's `lsTree({ dir: WS_ROOT, ref: 'HEAD', path: 'src' })`. A second build with nothing changed adds no commit. A build after the test overwrites `_platform.d.ts` in the Workspace, as `dev-studio.test.ts` already does, adds one commit holding only that path.
- `build-box` and `dev-star-follows-the-build` pass under local `wrangler dev` with Docker, since the box's image changed (`containers.md`).

**Mutation notes:** hash `types.d.ts` alone, and the index-only criterion fails. Refuse only relative escapes, and the `vue` criterion fails. Resolve without the hook's refusal, and the `../nodes` criterion fails too. Refuse every relative import, and the sibling `lists.ts` criterion fails. Walk only `.vue` files, and the `ensurNode` criterion fails. Sort entries by name without git's trailing `/` on a directory, and the `foo.ts`/`foo/` fixture fails. List the folder twice, once skipping dotfiles and READMEs, and the `README.md` landing is refused. Write `_platform.d.ts` without committing it, or leave it outside the folder, and the `HEAD` criterion fails. Commit at every build, and the build with nothing changed adds a commit.

### Phase 4: one object hands the hook a page's operations, and the Galaxy's start calls it

**Goal:** what DI4 says the hook is handed exists, runs each call as the host's system principal, and is what the Galaxy's own start calls in-process (D31, D33, D34, D37, D38, D39, D40).

- **`Resources.newOntologyVersionContext(version)` in `packages/resources/src/resources.ts` returns the object, an `RpcTarget` that implements `NewOntologyVersionContext` through getters, `get orgTree()`, `get resources()` and `get rootNodeId()`, since Workers RPC reaches a prototype's methods and getters and no instance field:
  - every member below runs inside `lmz.asSystemPrincipal`;
  - `orgTree` has every member of `NebulaClient['orgTree']` but `open`, each calling the door's `orgTree` member of the same name;
  - `orgTree` and `resources` are each an `RpcTarget` of their own, since a class instance that is not one cannot cross the facet;
  - `resources.read` and `resources.query` pass the plane's gate at `version`, and reject with the plane's `OntologyStaleError` while it refuses `version`, `checking` included, with no retry. Until migrations exist that is every run, so what they answer once admitted is built with migrations, as `transaction`'s commit mapping is;
  - `resources.transaction` rejects with the plane's `OntologyStaleError` whenever the gate refuses `version`;
  - at a version the gate admits, which today only the Galaxy's in-process object reaches, `read`, `query` and `transaction` each reject with an `Error` saying they wait for migrations. The Galaxy calls none of them;
  - `rootNodeId` is `ROOT_NODE_ID`.
- **The object keeps what an install's answer lists (D34, D40).**
  - A node `ensureNode` resolves unlike what the call asked for is logged at `warn` with the node's id, the host and the version. The line also names who created the node: the `sub` and each `act` subject of the claims its first snapshot records. `Snapshots` gains a public read of the first snapshot's `recordedClaims`, by the query its private `#firstSnapshotOf` runs. That method's `StoredRow` keeps only a `writer` key, and every public reader answers the latest snapshot's claims, which after a rename are the renamer's.
  - A call that rejects is logged at `error` with the call's name, the host, the version and the error, then rejects as it did. An `ensureNode` rejected for a node an admin deleted is one of these.
  - The object keeps both lists for DI17's answer.
- **The Galaxy's `#buildTree`, its grant restore before a post, and `#restoreOwnNode` call the object at the Galaxy's installed version.** `#buildTree` becomes async, `onStart` awaits it, and each step awaits its call; in-process the object's members settle with no I/O, so `onStart`'s block lasts as long as it does today. The creates of `chat`, `messages` and `rounds` are each caught by themselves, as today. A create that rejects for its own deleted node still undeletes it. The grant restore keeps the check `#writeAgentGrantBack` makes today: it asks `checkPermission(CHAT_NODE_ID, 'write', NEBULA_SUB)` and writes the grant only when that answers false.
  - **Each of these keeps the Galaxy's own `asSystemPrincipal` block around its calls and its log line.** A call context survives an `await` on workerd (C25), so the 'restored' line still records the Galaxy's system principal, which `galaxy-builds-its-tree`'s limbs on that line assert. Without the outer block the line would record no claims at `onStart`, and the poster's in a commit.
  - **The restore before a post finishes before the post's turn starts.** `#onChatCommitted` starts the restore once per commit and hands its promise to `runTriggeredTurn`, which sets `#turnInFlight` before its first `await`, as today, and then awaits the restore. The check that no turn is in flight and the latch then stay in one synchronous step.

**Success criteria (capable of failing):**

- In `packages/resources/test`, a host's object:
  - resolves `ensureNode` with `created: true`, then `created: false`, then after an admin's rename `created: false` with the renamed node. The last writes one `warn` line naming the node, the version and the host's system principal as the node's creator, asserted through the debug sink (`testing.md`);
  - rejects an `ensureNode` under a slug a sibling holds with `SlugTakenError`, and writes one `error` line naming `ensureNode` and the version;
  - at a version not installed, rejects `read`, `query` and `transaction` with `OntologyStaleError`, and does so for a call whose context carries no claims, so the gate saw the system principal's;
  - answers `checkPermission` as the server's `OrgTree` does;
  - at the host's installed version, rejects `read`, `query` and `transaction` saying they wait for migrations;
  - is reached through an RPC stub in the test as the facet reaches it: the stub is the `context` Phase 5 hands `run()`, and the test awaits `orgTree`, `resources` and `rootNodeId` on it.

  Its header says the object's own wiring needs no running system, and that Phase 5's scenario runs it across the facet.
- `grep -n 'requests\.orgTree' apps/nebula/src/galaxy.ts` prints nothing.
- The `galaxy-builds-its-tree` scenario gains a limb: the owner raises the agent to `admin` at `chat`, and after a post the agent still holds `admin`. Today's restore passes it already, since it checks first, and the limb keeps it passing through the move. Its existing revoke limb still finds `write` written back, and its limbs that read the 'restored' line still find `system:${galaxy}` on it.

**Mutation notes:** call a tree member outside `asSystemPrincipal`, and the create is refused. Read the latest snapshot's claims for the `warn` line, and it names the admin who renamed the node. Drop the Galaxy's outer block around the restore, and the 'restored' limbs find no `system:` claims. Leave `read` outside the wrapper, and the claim-free call is refused at the gate's passage check instead of answering stale. Drop the check before the restore, and the raise limb finds `write`. Make `rootNodeId` an instance field, and the stub reads `undefined`.

### Phase 5: a Star runs an app's hook before it records a new version

**Goal:** a Star that receives an app's new row runs its `onNewOntologyVersion` in a facet, and records the row only once the hook finishes (DI2, DI3, DI4, D26, D35, D40, D43, D45, D49, D50, B2, B4).

- **`#install(row)`, for a row carrying `indexBundle`:**
  - keeps the row in memory as `#newOntologyVersion`, never in storage, and hands the run to `ctx.waitUntil`, never to `blockConcurrencyWhile` (D26);
  - keeps the run itself in `#newOntologyVersion`: the row, the object and a random run id drawn when the run starts;
  - loads the Dynamic Worker through `env.LOADER` from `host.js`, the plane's few-line `OntologyHookHost` class held as `HOOK_HOST_SOURCE`, and `app.js`, the row's `indexBundle` (D43). Its bundle id is `${instanceName}/${version}/hook/${runId}` (DI4). Its config sets `limits: { cpuMs: HOOK_CPU_MS }`, 1,000 ms;
  - deletes the facet with `ctx.facets.delete`, then gets it, under one facet name for every version, `ontology-hook`, so each run starts with an empty database and the delete clears whatever an earlier run left, one an eviction cut off included (D45);
  - calls `OntologyHookHost.run(context)` with the object `newOntologyVersionContext(version)` returns. Inside the facet, `run` awaits the context's `resources`, `orgTree` and `rootNodeId` and passes them as a plain object to the app's `onNewOntologyVersion` when `app.js` exports one as a function. It returns at once otherwise;
  - has `run` wrap that object's `resources` and `orgTree`, so `run` counts each call the hook makes until the call settles, and the hook still gets the call's own Promise. When the hook returns, `run` waits until no call is in flight and resolves with the name of each call it waited for (D50). A call a callback makes when another call answers counts too. The wait counts toward `HOOK_BOUND_MS`, and a throw from the hook rejects at once;
  - races the run against `HOOK_BOUND_MS`, 10 seconds, the bound `ASK_BOUND_MS` already puts on an ask;
  - when the run settles, and only if `#newOntologyVersion` still holds this run, deletes the facet (DI3, D45, D49);
  - on success, and under the same check, records the row with the run's lists in one synchronous write and advances `#generation`. It then tells each page on the old version to reload, and each Client it answered `checking` during the run that the version is ready;
  - on success and under the same check, logs at `warn` the calls `run` says it waited for, naming the Star and the version (D50);
  - on a throw or an overrun, under the same check, drops `#newOntologyVersion` and logs the error at `error` with the Star and the version;
  - when another run has replaced it, does none of these, and logs at `warn` that the run was replaced, naming both versions.
- **A row for the version in `#newOntologyVersion` starts no second run.** It awaits the run already going, and `#settle` answers a call pinned to that version `checking` without asking the source again, whenever `#install` started or joined a run, a source that answers at once included.
- **A row for a different version replaces the run in flight (DI2).** It deletes the old run's facet, which stops it. It then puts its own run in `#newOntologyVersion` and starts it. The old run records nothing, and an install call waiting on it rejects with `OntologyStaleError` naming the new version.
- **A server-side invite-status flip answered stale by an install runs once more.** The flip `#flipInviteStatuses` makes after an invite's email went out derives its op from the current row, so the second attempt validates under the new version, and the row reads `sent`. A flip a wipe answers stale finds no row the second time, and writes nothing, as today.
- **`#install` writes one `debug` line per run it starts, `nebula.Resources.hook` with the Star and the version,** which a criterion counts.
- **A Client told the version is ready sends again the subscribes and ops it settled as `checking` for that version.** `#notifyStale`'s notice is the channel, naming the recorded version, and `ClientResources` takes a notice naming its own version as that cue.
- **An install advancing `#generation` makes a paused transaction answer stale, so `WipedMidTransactionError` is renamed `StaleMidTransactionError` and logged at `warn`**, since it no longer means a wipe and its outcome is expected.
- **A row with no `indexBundle`, as the Galaxy's own chat ontology is, installs as today.**
- **Calls at the installed version keep running between the hook's calls (D26).**

**Success criteria (capable of failing):**

- The `app-creates-its-nodes` scenario, new in `apps/nebula/harness/scenarios/` with `needsContainer = true`, drives `.dev` as its owner through `writeSource` and `buildNow`:
  - it writes an app whose hook creates `lists` under a fixed id, builds it, loads a page, and finds `lists` in `store.resources._OrgNode`;
  - it renames `lists` from the page, changes only a comment in `index.ts`, builds, and finds the page on the new version with `lists` still renamed. The Worker's log holds one `nebula.Resources.hook` line naming the new version, and the `warn` line for `lists` resolving unlike what the hook asked;
  - it gives another node under the root the slug `archive`, builds a version whose hook creates `archive` with `Promise.allSettled`, and finds the page on that version and one `error` line naming `ensureNode` in the Worker's log (`live-scenarios.md` § *Reading the Worker's logs*);
  - it builds a version whose hook creates a node and then throws, and finds the node in the tree, the throw at `error` in the Worker's log, and the page told stale naming the old version once its retries and its reload are spent. The `nebula.Resources.hook` lines count the runs it caused, and they number at most the page's gated calls × 5 × 2. A call is sent once and retried `CHECKING_RETRY_LIMIT` (4) times. A call joining a run in flight starts none, and the reload guard allows one second page load. The scenario's comment carries the derivation;
  - it wipes `.dev` with `resetDevData`, makes one page op, and finds `lists` back under `LISTS_NODE_ID` and a first install in the Worker's log (DI10).
- A vitest test in `apps/nebula/test/test-apps/baseline/` runs one hook source both ways: through the facet in a Star, and in-process on the object in the test's host. Its header says the scenario cannot run one hook in-process as well. Both ways:
  - leave the same tree and refuse the same create with the same message, and only the facet's error carries `remote: true` (D33);
  - answer the hook's `read`, `query` and `transaction` stale at once;
  - through the facet, a hook's `fetch` throws *not permitted to access the internet*, and its calls to `invite` and `resetDevData` fail as absent members.
- A hook that writes a row to `ctx.storage` through a computed dynamic import of `host.js` finds that row gone on the next run (D45).
- A hook whose module-level variable counts its runs sees a count of one in each run: in two Stars of one app, in a rerun after it threw once, and in the first install after a `.dev` wipe (DI4).
- A hook that spins in a synchronous loop ends as a throw within `HOOK_CPU_MS` plus a margin, logged at `error`, and a read at the installed version is answered during the run. If the spin holds the Star, the build notes record it against D26.
- With a hook that awaits about 2 s: a read at the installed version answers with data during the run, a read at the new version answers `checking`, and the `nebula.Resources.source` `ask` line counts one ask for the version.
- A `ctx.abort()` mid-run, then an op at the new version, runs the hook again: its first `ensureNode` resolves `created: false`, and the version records.
- A page at the new version, open while a hook sleeps about 5 s, ends with its data and no manual reload.
- A row for `9b47d2…` arrives while `3f2a9c…`'s hook runs, and `9b47d2…`'s hook awaits about 2 s, so `3f2a9c…`'s run settles while `9b47d2…`'s still runs. `9b47d2…` ends installed, its facet ran to the end, and one `nebula.Resources.hook` line names it. `3f2a9c…`'s settle writes the `warn` line naming both versions and no `error` line.
- A hook that starts `getState()`, sends an `ensureNode` when it answers, and returns without awaiting either finds that node in the tree when the version records. One `warn` line names both calls (C27, D50).
- A transaction paused at validation while a run records its row writes nothing, and is answered stale (C15), held at `parseBatch` as `plane-wipe.test.ts` holds a wipe's. An invite whose status flip is paused across an install ends with its `_InviteStatus` row reading `sent`.
- A hook that never resolves is discarded after `HOOK_BOUND_MS`, and an `ensureNode` it schedules for two seconds past the bound never lands.
- A row for the version in flight, arriving during its run, starts no second run, counted by `nebula.Resources.hook`.

**Mutation notes:** record the row before the run settles, and the throwing limb finds the page on the new version. Skip advancing `#generation`, and the paused transaction commits. Drop the in-flight check, and the second row starts a second run. Skip the delete when an overrun settles, and the late `ensureNode` lands. Let `run` return when the hook does, and the node made when `getState` answers is missing when the version records. Let it wait only for the calls in flight when the hook returned, and the `warn` line names `getState` alone. Skip the delete before each run, and the stored row survives. Drop the run id from the bundle id, and the rerun counts two. Drop `limits`, and the spinning hook outlasts the CPU bound. Skip the flip's second attempt, and the row stays `pending`. Wrap the run in `blockConcurrencyWhile`, and the read at the installed version waits for the run. Let `#settle` ask again for a version in flight, and the ask line counts two. Persist `#newOntologyVersion`, and the version after the abort never records. Skip the notice to `checking` Clients, and the sleeping hook's page stays stale. Settle without checking the run is still current, and `3f2a9c…`'s settle deletes `9b47d2…`'s facet, so neither version installs.

### Phase 6: a landing hands `.dev` its row, and the turn reads what the install did

**Goal:** `.dev` installs at the landing, not at the next page's call, and the turn that built hears how it went (DI17, D28, D41, D42).

- **The door gains `installOntologyVersion(row): Promise<InstallOntologyVersionAnswer>`,** on `ResourcesRequests`, with the answer type DI17 shows.
  - `OntologySource` gains `installer(): string | undefined`, the system principal allowed to hand a row, called as `bundleId` is, since `instanceName` is not stamped yet when `onStart` builds the source on a first construction. The Star's source answers `system:${galaxyId}`, and the Galaxy's chat source answers `undefined`.
  - The operation admits a call only when `installer()` answers a value and the caller's `originAuth.claims.sub` equals it. Anything else, a call with no claims included, is refused with `PermissionDeniedError` before the row is read.
  - It installs through `#install` and awaits the run. It resolves `'installed'` with the lists the object kept, or `'already-installed'` with the lists stored with the row.
  - A run that threw or outlasted its bound rejects the call with `OntologyHookError`, a typed Error the plane gains, carrying the version and the hook's error as its `cause` (ADR-026). A run another version replaced rejects with `OntologyStaleError` naming that version (DI2).
- **`#land` returns whether it stored a new row, and sends nothing.** Each landing sends the install itself, inside `lmz.asSystemPrincipal`, by `lmz.call` to the Star `${galaxyId}.dev` with the continuation `onInstallAnswer`, and neither waits for it (D41):
  - `buildNow` keeps its one option, `preview`, and sends with no place once `#land` returns;
  - the `build` loop tool reaches a new Galaxy entry with no `@mesh()`, listed for `build` in `LOOP_TOOL_ENTRIES` in place of `buildNow`. It builds and lands as `buildNow` does. `LoopToolDeps.build` then resolves the report, and a function that sends the install for a place only when `#land` stored a new row;
  - the `build` case in `codegen-loop.ts` records the report on the call. When the entry handed it the send, the case calls it with the round's place as it stands after that write and ends the invocation `'waiting'`. A build that stored no row, such as one that changed only `src/App.vue`, goes on to the next round in the same invocation, as today;
  - an eviction between the report's write and the send leaves no answer coming and no alarm job. The wake then finds the call answered by its report and goes on to the next round, and `.dev` installs at its next page call.
- **The send schedules an `svc.alarms` job, `INSTALL_ANSWER_BOUND_S` seconds out, named for the call.** The bound is 60 seconds, the hook's 10 s bound with room for a cold Star and the hop. When it fires it writes on the call that no answer arrived from `.dev`, and continues the turn, as `TAB_STAYED_SILENT` ends a tab's call.
- **`Galaxy.onInstallAnswer`, with no `@mesh()`, cancels that job, writes the answer on the call its place names, beside the report, and continues the turn, as `onTabAnswer` does.** It writes inside `asAgentPrincipal`, since from the first phase on its fire-back carries the Galaxy's system claims. An answer whose round moved on after the alarm or a wake is logged as a `buildNow` landing's is, with the version. It logs at `error` for an `OntologyHookError` or a refusal, and at `warn` for an `OntologyStaleError`.

**Success criteria (capable of failing):**

- The `app-creates-its-nodes` scenario finds, right after each `buildNow` and before any page call, the node the new version's hook creates in `.dev`'s tree. It reads the tree through the harness's `treeOf`, the host's own `orgTree.getState()`, which no gate pins to a version. A page's `client.orgTree.getState()` would not do: it opens the tree's query, pinned to the page's version, and that query alone installs it. The Star's installed line is logged before that read, and no `nebula.Resources.source` ask line names the version.
- In the dev-studio lane, which scripts the model's calls behind the real commit path. Its header says the lane scripts builds whose hooks throw, meet a taken slug or rename a node, which the real model cannot be made to write.
  - A turn whose `build` lands a new row ends `'waiting'`, the answer lands on that round's call beside the report, and the turn continues.
  - A turn whose `build` changes only `src/App.vue` stores no row, goes on to its next round without `'waiting'`, and schedules no alarm job.
  - A hook that throws reaches the call as an `OntologyHookError` naming the version, and an answer whose `refused` lists a create that met a taken slug reaches it in `refused`. The next round is a fix round in both.
  - An install another version replaced reaches the call as an `OntologyStaleError` naming that version, and the next round is not a fix round.
  - A `ctx.abort()` of the Galaxy after the report's write and before the send leaves the turn going on to its next round on the wake.
  - A node `ensureNode` resolves unlike what the hook asked for reaches the call in `differs`.
  - A row already in flight when the landing's call arrives answers with that run's lists.
  - An answer held until after the report is written lands beside it, and an answer that arrives first in the test's ordering still finds the report, since the send follows the write.
  - A `ctx.abort()` of the Galaxy between the landing and the answer leaves the model reading the answer once.
  - A dropped answer is ended by the alarm job, whose message the model reads, and a later answer for that round is logged at `error`.
  - An install call the Star refuses reaches the call as an error.
- `apps/nebula/test/test-apps/dev-studio/galaxy-resource-surface.test.ts` pins that the new `build` entry and `onInstallAnswer` have no `@mesh()`, and that `buildNow` takes no place. A direct `buildNow` call carrying a place writes nothing on any round. Its frozen list of the door's `requests` gains `installOntologyVersion`, on the Galaxy's door too, and the same test has a Client's call to it refused.
- The round write `onInstallAnswer` makes carries the agent principal's claims.
- In `packages/resources/test`, `installOntologyVersion` refuses a call under a person's claims holding dominion over the Star, one under `system:acme`, which holds dominion but is not the installer, and one carrying no claims, each with `InstallerRequiredError`, and installs under `system:acme.crm`. A host whose source names no installer refuses `system:acme.crm` and a claim-free call alike.
- `installOntologyVersion` as a Star's first event, before anything stamped its name, installs.

**Mutation notes:** check dominion in place of `installer`, and the person's call installs. Admit any `system:` prefix, and `system:acme` installs. Compare `undefined` with `undefined`, and the installer-less host admits the claim-free call. Skip the `'waiting'`, and the lane's answer never reaches a round. Go `'waiting'` after every build, and the turn that changed only `src/App.vue` never continues. Answer a replaced run as an `OntologyHookError`, and the replaced install makes a fix round. Send before recording the report, and the held-answer case conflicts. Drop the alarm job, and the dropped-answer turn never continues. Drop the `asAgentPrincipal` wrapper, and the round write carries the Galaxy's claims. Thread the place through `buildNow`, and the surface pin fails. Leave the send out of the landings, and the scenario finds no node until a page calls. Compute `installer` in the source's literal, and the first-event case throws.

### Phase 7: the guidance says where an app's nodes come from, and standing guidance says what was built

**Goal:** the model writes the hook and its ids where DI9 puts them, and every rule, ADR and vision doc describes the code as built (DI9, § *Constraints*).

- **DI9's homes are edited as it says:** `platform/AGENTS.md`, the `define-ontology`, `define-the-cast` and `wire-a-view` skills, `ontology.md`, `api-reference.md` and `coding-your-ui.md`. `src/nodes.ts` goes from all of them: its ids move to `src/ontology/index.ts`, and imports name `./ontology`. `ontology.md`'s blocks on the hook are `@check-example`, checked against Phase 5's both-ways test, which runs the hook source through the facet and in-process.
- **The `cast-from-a-tab` and `persona-tabs` scenarios** stop creating the app's named nodes from a tab, and read them as the hook made them. Each seeds `src/ontology/index.ts` through `writeSource`, beside the types it seeds today, with a fixed hook that creates `deals` under an id it exports, as Phase 5's scenario does. `cast-from-a-tab`'s `PERSONAS_MD` loses its step that creates `deals`, and `persona-tabs`' tab code loses its `ensureNode` for it. Whether a model-written hook creates the node is recorded without gating, as the model-driven runs below are. `cast-from-a-tab`'s limb 3, which asserts `deals` is a new node after the wipe, is inverted: `deals` is back under the same id. The cast creates DI10 refuses, made before any versioned call, are recorded there without gating on them.
- **Standing guidance is edited here, since Phases 4 and 6 added the call sites it lists:**
  - `security.md`, in the places § *Constraints* names: its `lmz.asSystemPrincipal` bullet, whose grep proof prints the new call sites, its node-started-chain bullet, its `runInTab` bullet, and a line on `installOntologyVersion`'s installer refusal naming the test that holds it;
  - `mesh.md` § *Nebula reaches its resources the way an app does*, which names `installOntologyVersion` as the Galaxy's one call on the plane that no page makes, and why (D42);
  - ADR-023's list of where a user-developer's code runs, and its matching sentence in `mesh.md`, which gain the hook;
  - ADR-025 § *A system principal holds dominion over its node's scope and no grant*, and `workflow.md`'s index line for ADR-025 where its sentence no longer holds;
  - `docs/vision/auth.md` § *How the claims travel* and § *`activeScope`*;
  - the JSDoc of `ResourcesResults` and of each host's `resourcesResults`, which say what a forged `onOntologyPulled` could load, and now a pulled row also runs the app's hook;
  - `tasks/nebula-pre-alpha-fast-follow.md` § *Item 4*, as § *Relationships* says, with a publish promoting the hook's bundle as the box wrote it (DI7), and the backlog's Reset-data/Revert row, whose trigger becomes a change to `types.d.ts`.

**Success criteria (capable of failing):**

- `grep -rnE "nodes\.ts|from '\./nodes'" "${SRC[@]}"` prints nothing.
- `security.md`'s grep proof, run as written, prints the hook's wrapper in `resources.ts` and the landing's call in `galaxy.ts`. Each site it prints does only what the bullet's MUST allows, which the phase checks by reading each.
- `npm run test:doc` passes with `ontology.md`'s new blocks checked.
- `cast-from-a-tab` and `persona-tabs` pass, and `cast-from-a-tab`'s inverted limb finds `deals` under its fixed id.
- `studio-guidance-loop`, `first-app-built` and `shared-lists-turn` run on the new guidance, and their limb outcomes are recorded as a dated line in fast-follow § *Item 20*, as `studio-guidance.md` asks of a guidance change. A model-driven run also records, without gating, whether every node id a page queries exists in `.dev`'s tree.

**Mutation notes:** leave one `from './nodes'` in a skill, and the grep prints it. Send the landing's call outside `asSystemPrincipal`, and the proof prints no landing call. Leave `cast-from-a-tab`'s limb 3 as it was, and it reds once the hook creates `deals`.

### Phase 8: the sweep, and the deployed pass

**Goal:** no scenario in the registry broke, and what shows only deployed works deployed (`live.md`).

- **The local sweep, `drive.ts all`, runs the Docker scenarios too,** since Phase 3 changed the box's image and the path every app's scenario reads. A stopped or failed sweep resumes with `--rerun`, and a scenario that fails and then passes with nothing changed is reported as a flake.
- **The deployed pass:** `bash apps/nebula/scripts/deploy-test.sh`, stopping unless it prints `Test worker live and matches HEAD`, then with `HARNESS_TARGET_URL` every scenario the build wrote or touched: those it wrote, and each one `git diff --name-only` over the build's commits lists under `apps/nebula/harness/scenarios/`. Phase 3's path move alone touches every scenario that reads the ontology, `tree-change-moves-lists` among them. The Worker Loader behind the facet, the box's image, and the landing's call across a hop each show their deployed behaviour only there.
- **The pass ends by reading `test-nebula`'s Workers Issues since it began,** with `node scripts/issues.mjs --worker test-nebula --since <the pass's start>`.

**Success criteria (capable of failing):**

- The sweep records a pass for every scenario on the final tree.
- Each deployed scenario passes, and the Issues read shows nothing beyond the standing issues its header lists. Any new issue is recorded as a finding in the build notes.

**Mutation notes:** this phase adds no assertion of its own. It runs the scenarios the earlier phases wrote, deployed.

## Non-goals

- **An app's `onStart`** waits for a use (D32), and § *Beyond this task* sketches it.
- **Reading, writing and querying records at the new version** wait for migrations, which fast-follow Item 4 owns (D31).
- **Running the hook in a tenant Star** comes with publish, which Item 4 also owns (C12).

## Build notes

### Hand-off

Every phase is committed, and so are the verifier panel's fixes (`b0b827f`). Each phase's notes below keep what it changed from this file. This section holds what is still open, ordered by dependency and then by risk.

**Decided at the hand-off:**

- **A hook stuck in a loop may hold its Star for about 3.3 s, and `HOOK_CPU_MS` stays at 1,000 ms** (Larry, 2026-12-03). D26's row now says so.
- **A query whose first read was refused is read again for the next caller** (Larry, 2026-12-03). `ClientResources` keeps the refusal on the query. A subscribe or a tree read made after it gets a `ready` of its own, and the query is read again unless a read is under way. A handle handed out before keeps its rejection. So `getState()` and `checkPermission()` no longer reject for a page's life after one refused read. The backlog row is gone.
  - Mutations, each caught: hand back the refused `ready`, and the second `getState` rejects with the first read's `TimeoutError`. Start no read, and it never settles. Record no refusal, and it rejects as before. Keep the refusal once a later read resolves, and the tree is read four times, not twice. Answer the tree's first handle, and `getState` rejects. The slow-hook test's `getState` rejects with the stale error under the first.
- **The hook's refusals are logged at `warn`, and any other rejection at `error`** (Larry, 2026-12-04). `Calls.run` tells them apart by name: a named Error class is a refusal, and one of the runtime's own, a plain `Error` or a `TypeError`, is a bug of ours. The refusal keeps the message `call refused`, and the bug is logged as `call failed`. D40's row says so, and so do the ontology doc and the scenario's limb 3.
  - A real hook's `read`, `query` or `transaction` meets the stale gate first, since the version is not yet recorded while the hook runs. So it logs at `warn`, and the plain migrations `Error` is reached only at a version already installed.
  - Mutations: log every rejection at `error`, and the slug test reds. Log every one at `warn`, or drop the name check, and the migrations test reds. Drop `instanceof Error`, and nothing reds, since no path throws a value that is not an Error. It stays so that such a throw lands at `error`.
- **The installer check refuses with `InstallerRequiredError`** (Larry, 2026-12-04). It was a `PermissionDeniedError` for `admin` at the root, which told an app admin holding that tier to ask for it. The new class names no tier or node, so `INSTALLER_REQUIRED_MESSAGE` is gone: the tests and the baseline app's double tell the refusal apart by name.
  - Mutation, caught: throw a plain `Error` carrying the same message, and `install-ontology-version.test.ts` reds on the name.
- **`OntologyHookError` moved from `@lumenize/resources/client` to a new `/errors` subpath** (Larry, 2026-12-04). `/errors` serves `errors.ts`, which imports only types, so Studio's agent loop loads in Node through it, as the container's build job does through `/ontology-version`. `/frontend` re-exports all of `/client`, so a generated app no longer imports an error its pages never meet. `TransactionRefusedError` stays in `/client`, since pages read it.
  - Checked by loading `codegen-loop.ts` and `/errors` in Node under the harness's tsconfig. The same load of the root barrel fails on `cloudflare:`.
- **`docs/vision/auth.md` keeps both clauses the verifier panel cut** (Larry, 2026-12-04): a system principal holds dominion *as an admin of that Galaxy does*, and the prefix `agent:` names an agent principal and `system:` a node's own. With both back, the file went over the 80,000-character budget for a vision doc. The tee-up said no budget needed the cut, measured on a copy outside `docs/vision/`, which that budget does not cover. The build's own sentence on the system principal's call was shortened to make room: its claims now *ride every call made under them*, and the Galaxy reaches its Star by dominion *to install a build it just landed*. The file is back within budget.
- **The website documents `asSystemPrincipal`, `asAgentPrincipal` and `actFor` later, in two places** (Larry, 2026-12-04). The panel found them undocumented, and the two sentences in the Mesh docs that this build made false are fixed. Agent chat becomes a capability a user-developer's app includes before `mesh-1-alpha.md` begins, so the docs saying what an app's agent does, and under whose claims, come with it. `tasks/backlog.md` § *Other Nebula backlog* holds its row. The methods themselves are Mesh API, documented once in the Mesh 1.0 rewrite from a row in `mesh-1-alpha.md` § *Docs ideas*.
- **A read of an id nothing holds reads `undefined`, then `null`, and the create that makes it is pushed** (Larry, 2026-12-04). D51 has the decision, and § *After the close-out: a read of an id nothing holds* has the build. The first recommendation rested on a false premise: it said the subscription to an absent id stayed open, when the host refused it and kept no row. The second made the host keep the row.

**Open decisions:** none remain.

**Fixed at the hand-off:** a scenario's driver now renews the token it was handed. `refreshAccessToken` answers with the session it used, and `connectDriver` keeps that refresh cookie in the driver's jar, so the Client refreshes as a page does. The handed token's 900 s failed `dev-star-follows-the-build` in Phase 5's sweep and `shared-lists-turn` in Phase 7's. `client-outcome`'s ended-session limb now hands the token alone, and a new limb beside it shows the renewal. Both passed, and the mutation that plants no cookie reds the new limb alone, on `LoginRequiredError: Token refresh failed: 401`.

**Also fixed at the hand-off:** the sweep now removes the `workerd-nebula-…` proxy containers its stop leaves exited. Phase 5 found 1,062 of them; the helper's first run removed the 21 left since, and `live.md` says so.

**Moved to the backlog at the close-out:** the flake in `query-holds-its-result.test.ts` (§ *Phase 1*), to § *Testing & Quality*, and the commit race between `#readOntology` and a direct `writeSource` (§ *Verifier panel*), to § *Other Nebula backlog*.

### Phase 1

**For Larry:** nothing to decide now, and nothing the file decided changed. A flake that predates the build, below, goes to the hand-off.

**Retro:**

- **The new tests passed on first write, and the mutations confirmed all but one of them on the first try.** The refusal into `acme.crm2` stayed green when every kind started a fresh chain. A chain a node starts with no claims acts from that node's scope as a plain member (`requirePassage`'s JSDoc), so the refusal reads the same words whether the claims ride or not. That test checks what the carried claims reach, not that they are carried, and its comment now says so and names the mutation that reds it.
- **The first draft read the caller's answers through `rawRpcStub`, which reaches only `@rawRpc()` methods,** and `answerFor` is `@mesh()`. It also had the callee return nothing, so a success could not be told from no answer yet. The test now reads answers through the namespace's stub, as `hosted-clients.test.ts` does, and the callee returns `'kept'`.
- **No call site of ours changes behaviour.** Every block our code runs under `asSystemPrincipal` writes in-process or pushes through `lmz.broadcast`: the Galaxy's tree, its restore and the agent's grant in `galaxy.ts`, and the root and the invite flip in `resources.ts`. None makes an `lmz.call`.
- **`apps/nebula/test/test-apps/baseline/query-holds-its-result.test.ts` flakes, before this phase as after it.** Run alone, it failed a different test on most runs, a timing window or a `waitFor` each time. With Phase 1's line swapped back to HEAD's through `scripts/mutate.mjs`, it failed one run in three. The first full `npm test` in `apps/nebula` ran beside `npm run type-check` and timed out in a dozen files, each of which passed alone. A second full run failed only this file and one test of `subscribe-is-bounded.test.ts`, which passed alone twice. The flake predates this build and is not this phase's to fix; it is a finding for the hand-off.

**Sweep:** the scenarios that run one of our system-principal blocks or read a call chain, `drive.ts galaxy-builds-its-tree node-invite-roundtrip agent-invites node-chain-passage gateway-stamps-the-chain downward-dominion`, all passed locally. The phase changes only what a call made in such a block carries, and our blocks make no such call, so a full sweep would retest code this phase did not reach. Phase 8 runs the full one.

**Mutations run**, each from `packages/mesh` with `scripts/mutate.mjs` over `claims-forms.test.ts`:

- `kindOf(currentContext) !== undefined` in place of `=== 'agent'`: the inverted test and the `acme.crm.dev` test red. The `acme.crm2` test stays green, for the reason above.
- The kind check dropped: *a call made inside starts a fresh chain with no claims*, the agent principal's test, reds.
- `lmz.broadcast` defaulting `newChain` to `false`: the broadcast test reds.
- The system principal's `aud` and `authScope` set to the node's Universe: the `acme.crm2` test reds, with the claims test and the two first-construction tests.

### Phase 2

**For Larry:** nothing to decide, and nothing the file decided changed.

**Retro:**

- **A write did reach the Client's own values with no store bound.** `#treeNodes()` builds a fresh outer object around each held snapshot's own `value` and `meta`, so `getState()` now resolves a `structuredClone` of it there. With a store bound it resolves the store's object, whose write throws `read-only`, as C24 said.
- **The tests sit in `tree-in-the-store.test.ts`, beside `tierAt`'s**, since they need its Star and page helpers. The table's subs are plain strings: `at-root`, `at-child` and `nobody`. `org-tree.test.ts` already grants one that way, and every row is then known before the run.
- **The fresh client is built by hand, not through `createInvitedClient`**, which waits for the connection. Its `checkPermission` is called before it connects.
- **Two lines the reads made false were reworded:** `api-reference.md`'s "Every method requires the caller to hold a permission" and its "Each method resolves when the tree changed", and `coding-your-ui.md`'s "Each method requires the caller to hold a specific permission". Each now names the methods that change the tree.
- **`galaxy-builds-its-tree` gained a limb at the revoke as well as at the start.** The page's answer turns `false` once the revoke's push arrives, which a `checkPermission` that read the tree once could not do.

**Sweep:** `galaxy-builds-its-tree` passed locally. So did each scenario that reads a page's tree through `getState()`:

- `resubscribe-when-lost` and `client-outcome`;
- `persona-host` and `scope-teardown`;
- `collaborator-reaches-no-tenant-star`.

**Close-out:** nothing in the backlog or a sibling file named this.

**Mutations run**, from `apps/nebula` with `scripts/mutate.mjs` over `tree-in-the-store.test.ts`:

- The page's `checkPermission` reads a view with no parents: the rows reached through an ancestor red, with the ancestor test and the fresh-client test.
- `getState()` resolves the held values with no copy: the write test reds.
- `getState()` stops awaiting the tree's `ready`: the fresh-client test reds, with the write test.
- `checkPermission` returns true for a caller whose token carries `scopeAdmin`: the admin test reds, with most of the table.
- `checkPermission` builds its view once and keeps it, run under `galaxy-builds-its-tree`: limb 4 times out waiting for the page to answer that the agent holds no `write` at `chat`.

### Phase 3

**For Larry:** a few things the phase changed from what the file said, for the hand-off.

- **The job bundles `index.ts` in its own process, through esbuild's async API, and `runJob` is now `async`.** The phase said a spawned process would run the bundle, because `runJob` was synchronous and a resolve hook needs an async build. Making `runJob` async removed that reason. The bundle is `bundleOntologyIndex` in `container/compiler/ontology-bundle.ts`: a plugin serves the walked files in its own namespace and refuses every import that leaves the folder. `main.ts` awaits the job, and `run-job.test.ts` awaits each run.
- **tsc answers `ensurNode` with TS2551, not the criterion's TS2339.** A name one letter from a real member gets *"Did you mean 'ensureNode'?"*, which is TS2551. The test asserts TS2551 on line 3, column 21, and its comment says why.
- **The Galaxy gained `workspaceGit()`, a `protected` probe beside `workspaceFs()`.** The `HEAD` criterion reads the Workspace's git, and only a test subclass calls it.

**Retro:**

- **Tests that hashed the types alone named a version no build lands.** The scaffold's folder now holds `index.ts`, so the version is the tree id of three files. `scaffoldVersionWith(types, platform?)` in `fake-build.ts` hashes the scaffold's folder with `types.d.ts` replaced, and `codegen-loop.test.ts` and `dev-studio.test.ts` use it.
- **The criterion's grep could not see the old path spelt as a regex.** `no-ontology-still-boots.test.ts` matched the guidance with `/ontology\.d\.ts/`, and `grep 'ontology\.d\.ts'` reads the backslash as an escape. The full suite found it. A second grep for `ontology\\?\.d` found no other.
- **The scaffold's `index.ts` first carried a JSDoc.** That broke the criterion that it hold only the export line, and put platform prose in the seed, which `studio-guidance.md` forbids. It now holds the one line.
- **`#readOntology` compares the working tree's `_platform.d.ts` with this deploy's, not `HEAD`'s.** An overwrite left uncommitted, whose `HEAD` copy is already right, therefore makes a commit with an unchanged tree. Nothing reads that commit, and the `HEAD` test plants an earlier deploy's declarations by committing them.
- **The box's image bundles `job.cjs` with `--external:esbuild`.** esbuild's API finds its native binary beside its own package, so the job requires it at run time from `/build/node_modules`. The compiler's manifest pins `esbuild ^0.24.0`, after `ts-runtime-parser-validator`'s, while the repo's own is 0.27.3. The offline tests run 0.27.3, and `build-box` is what runs the box's copy.

**Sweep:** the phase changed the build box, so the sweep ran the scenarios that build in it. All passed in 23.1 minutes, with no flake:

- `build-box` and `dev-star-follows-the-build`;
- `star-serves-current-ontology` and `persona-tabs`;
- `tree-change-moves-lists` and `cast-from-a-tab`;
- `query-by-filter` and `shared-lists-turn`.

**Mutations run**, each with `scripts/mutate.mjs` from the package under test:

- From `packages/resources`, over `ontology-version.test.ts`:
  - hash `types.d.ts` alone: the change test, the literals and the refusal test red;
  - sort a folder's entry without git's trailing `/`: the `foo.ts` beside `foo/bar.ts` literal reds;
  - a comparator that returns 0: both order tests red;
  - the walk skips dotfiles and READMEs: the `readOntologyFolder` test reds;
  - a `..` segment allowed: the refusal test reds.
- From `apps/nebula`, over `run-job.test.ts`:
  - only relative paths refused, so packages resolve: the `vue` test reds;
  - no refusal at all: the `../nodes` and `vue` tests red;
  - every relative import refused: the sibling `lists.ts`, the `files` and the `./types` tests red;
  - step 2 walks only `.vue` files: the `ensurNode` test and its control red, since `checked` lacks the file;
  - `files` holds only the types and the platform's file: the `files` test reds;
  - the gate deleted: the gate test reds.
- From `apps/nebula`, over `dev-studio.test.ts`:
  - `#readOntology` hashes without the README: the README test reds, its build not refreshed;
  - `_platform.d.ts` written and not committed: the `HEAD` test reds, the tree id differing from the version;
  - a commit at every build: the `HEAD` test reds, the second build moving `HEAD`;
  - `assertModelPath` compares the raw path: the refusal test reds on `./src/ontology/_platform.d.ts`.

### Phase 4

**For Larry:** a few things the phase changed from what the file said, for the hand-off.

- **The trigger awaits the grant restore, not `runTriggeredTurn`.** The phase said `#onChatCommitted` hands the restore's promise to `runTriggeredTurn`, which awaits it after setting the latch. But the trigger reads the waiting posts before it calls `runTriggeredTurn`, and that read runs as the agent. It would run before the grant landed, so the agent's read would be refused and the post left waiting. `#onChatCommitted` now hands each commit's posts to `#takeUpPosts`, which awaits the restore first. It then reads the waiting posts, checks the latch and starts the turn, with no `await` between.
- **A start that finds one of the chat's own nodes deleted now logs an `error` line.** The object logs every call it refuses, as the phase asked, and `ensureNode` is refused for a deleted node before the Galaxy undeletes it. Before, a deleted node logged nothing unless its undelete failed. Someone deleting the Galaxy's own node is worth a Workers Issue, so I left it.

**Retro:**

- **TypeScript refuses `implements NewOntologyVersionContext['orgTree']`** (TS2500: a class implements only a name). The file names the two halves with type aliases, `TreeApi` and `ResourcesApi`.
- **The first draft of the test changed a node only by renaming it.** The check compares the slug, the label and the parents, so a mutation dropping either of the other two survived. The test now changes one node each way, and each comparison's mutation reds.
- **The object's test passed on first write.** Every mutation but one red its own test, and the survivor is the one the mutation notes predicted.

**Close-out:**

- `npm run audit:act-readers` was failing at `HEAD`: its `ALLOWED` list named `wireClaims` in `galaxy.ts`, which `174da78` deleted. The entry is gone, and `creatorsOf` is listed as a `record` reader.
- **`galaxy-builds-its-tree`'s limb 2 now waits for Resend's first report before it counts sends.** That check predates this build. It counted Resend's reports 3 s after both grants landed, and on 2026-12-03 Resend's webhook reached the email-test Worker 37 s after the send, so the limb failed twice with one send reported later. It waits up to 2 minutes for the first report, then settles 3 s for a second send's.

**Retro, continued:**

- **Limb 5's check that the agent's read was not refused could not fail.** It watched for a `nebula.Resources.doRead` error line, and the agent reads the thread through `doQuery`, whose refusal `#thread` logs as a warn of its own. The mutation that reads the waiting posts before the restore passed the scenario. Limb 5 now waits for the trigger's line for its post, which the trigger logs only for a post the agent read as waiting, and that mutation reds it.

**Sweep:** `drive.ts all --fast` passed every scenario in 27.4 minutes, with `redeploy-strands-no-client` parked as before and no flake. The phase changed the Galaxy's start and its trigger, not the box, so the container scenarios wait for Phase 8's sweep. After the two harness edits above, `galaxy-builds-its-tree` ran again and passed every limb.

**Mutations run**, each with `scripts/mutate.mjs`:

- From `packages/resources`, over `new-ontology-version-context.test.ts`:
  - the tree's calls run outside the system principal: the first test reds, its first create refused;
  - the warn line reads the latest snapshot's claims: the first test reds, naming the admin;
  - the slug, the label or the parent left out of the comparison: the first test reds, one node logging nothing for each;
  - `rootNodeId` an instance field: the first test reds, the stub reading `undefined`;
  - a refusal not logged: the second test reds;
  - `checkPermission` answering for the caller, or with no guard on an empty `sub`: the third test reds;
  - the stale answer given only while the host is `checking`: the fourth test reds;
  - an admitted call let through to the plane: the fifth test reds, `read` resolving `null`;
  - `read`, `query` and `transaction` run outside the system principal: no test reds, since the gate reads no claims, as the fourth test's comment says.
- From the repo root, over `galaxy-builds-its-tree`:
  - the start's tree built outside the system principal: limb 1 reds;
  - the post's restore run outside it: limb 5 reds, its restore line naming no system principal;
  - the restore made without checking the agent's grant first: limb 6 reds, the post lowering the agent's admin;
  - the waiting posts read before the restore: limb 5 reds, the trigger never logging the post.

### Phase 5

**For Larry:** a few things the phase decided that the file left open, or changed from what it said, for the hand-off.

- **A wipe stops a run in flight, and so does a row for the version already installed.** The phase named only a row for another version. A run's nodes would otherwise record over the wipe's rebuilt tables, and a row naming the installed version has nothing to install.
- **`#install` returns the run it started or joined,** so Phase 6's landing call can wait on it.
- **A run past `HOOK_BOUND_MS` rejects with `createTimeoutError`**, the Client's `TimeoutError`, which carries `retryable`.
- **The D45 test reaches the facet's storage through `DurableObject.prototype`, not through the dynamic import.** The criterion said a hook reaches `ctx.storage` through a computed dynamic import of `host.js`. That import hands the hook the class, not the instance, so it reaches no `ctx`. App code reaches it by defining a `ctx` setter on `DurableObject.prototype` before the facet builds its object. The test does that, and keeps the import as the criterion asked.
- **Local workerd does not enforce `limits.cpuMs`.** The spinning hook ran on past the run's bound and the file's, holding workerd at full CPU. The test is `it.skip` with "Needs a deploy to Cloudflare", and § *Verifier panel* has the deployed measurement.
- **A hook slower than a page's `checking` retries makes a page at the new version reload once.** The retries span about 2 s. When they run out, the refusal names the installed version, which is not the page's own, so the page reloads. The reloaded page's guard holds, so its call settles on that refusal. The criterion's "no manual reload" holds, since the page reloads itself.
- **That page's tree query then stays rejected, though its data arrives.** The query's `ready` rejects with the stale error. The run's notice then sends the query again, and the store fills. But `ready` stays rejected, and `getState()` keeps rejecting with it. § *Hand-off* records the fix.
- **The both-ways test is in `packages/resources/test/ontology-hook.test.ts`, not the baseline lane.** Running the hook in-process needs the plane's object, which a Star keeps private. The plane's own test host reaches it through `runInDurableObject`. The checks only the facet can make are a test of their own beside it.
- **A scenario whose Studio driver is handed one access token fails once it outlasts the token.** `dev-star-follows-the-build` mints that token from the owner's cookie and passes it as `session`, so the driver has nothing to refresh with. On a slow host the run passes 900 s and fails on a 401, as this phase's sweep found. § *Hand-off* records the fix.
- **The module counter's cases are split by lane.** Two Stars and the rerun after a throw are in `packages/resources`. The first install after a `.dev` wipe needs a Star and its Galaxy, so it is in `apps/nebula/test/test-apps/baseline/app-hook.test.ts`, beside the invite flip held across an install.

**Retro:**

- **A read of an absent id in the page's store answers `{}`, not `undefined`.** The store hands back an empty entry and subscribes to the id. So limb 3's check that the hook's `archive` was never made read `{}` and failed. The scenario's `nodeIn` reads only ids the tree holds, and every read of a node by id goes through it.
- **A first install logs `prior` as `''`**, since `installedVersion()` answers `''` when nothing is installed. Limb 5 asserts that.
- **The install record broke a test helper the phase never ran.** The baseline lane's `inspectOntologyKv` listed every `ontology:` key but `_index` as a row, so `ontology:_install` read as a version, and a few tests in `plane-wipe` and `star-ontology-lifecycle` failed. It now skips every key whose name after the prefix starts with `_`. Only the package's full suite found it.
- **Limb 4's bound is tight.** Its first run counted exactly ten runs for the throwing version, the 1 × 5 × 2 its comment derives.

**Close-out:**

- No reference to `WipedMidTransactionError` or its log line survives outside this file's phase text, across `src`, `test`, `harness` and `website`.

**Sweep:** `drive.ts all --fast` passed every scenario in 32.8 minutes, with `redeploy-strands-no-client` parked and no flake. Near its end a stray `drive.ts --list` of mine ran `message-roundtrip` beside it, and both passed. The container scenarios that build an app then ran in a Docker VM at about 560% CPU, where `docker ps` hung, each taking about three times its Phase 3 time:

- `build-box`, `tree-change-moves-lists`, `star-serves-current-ontology`, `galaxy-builds-its-tree` and `app-creates-its-nodes` passed.
- `dev-star-follows-the-build` passed limbs 1 to 9, and failed in limb 10 on a 401 from the token refresh. Its Studio driver holds one access token, minted from a cookie the driver does not keep, so a run past the token's 900 s cannot refresh. This run took 950 s, where Phase 3's took 334 s.

I restarted Docker Desktop, removed the 1,062 exited `workerd-nebula-*` proxy containers the sweeps had left, and ran `drive.ts all --rerun`. It passed `message-roundtrip`, `studio-chat-reload`, `turnstile-canary`, `first-app-built` and `grant-needs-a-new-subscribe`. `node-invite-roundtrip` and `dev-star-follows-the-build` failed before their first build ran, each on computerd's health probe timing out at 30 s, with the host's load average near 16. I stopped the rerun there, which cut `query-by-filter` off mid-run and left the rest unstarted. No failure reached code this phase changed: one is the driver's token, and the other never started the box. Every container scenario runs again on Phase 6's tree.

**Mutations run**, each with `scripts/mutate.mjs`:

- From `packages/resources`, over `ontology-hook.test.ts`:
  - the facet left in place before each run, or the run kept in storage: the abort test reds;
  - the run wrapped in `blockConcurrencyWhile`, or `#settle` asking again for a version in flight: the test of a hook that awaits reds;
  - no notice to the Clients answered `checking`: the slow-hook page test reds;
  - a settle that skips its check that the run is current: the replace test reds;
  - `run` returning when the hook does, or waiting only for the calls in flight at that moment: the in-flight-calls test reds;
  - `#generation` left alone at a record: the paused-transaction test reds;
  - the facet left in place when an overrun settles: the never-resolves test reds;
  - no in-flight check: the no-second-run test reds;
  - the row recorded before the run settles: the counter test reds, in two Stars and in the rerun;
  - `run` counting its own Promise for each call, or the stale gate letting a call through: the both-ways test reds;
  - `globalOutbound` left open: the no-internet test reds.
- From `apps/nebula`, over `app-hook.test.ts`:
  - the run id dropped from the bundle id: the `.dev`-wipe counter test reds, counting two;
  - the flip's second attempt skipped: the invite-flip test reds, its row `pending`.
- From the repo root, over `app-creates-its-nodes`, one limb each:
  - the hook skipped for a row carrying `indexBundle`: limb 1 reds, the tree never holding `lists`;
  - the warn for a node unlike what the hook asked dropped: limb 2 reds;
  - the refusal logged at `warn` rather than `error`: limb 3 reds;
  - a refused call failing the run: limb 3 reds, and limb 4 with it;
  - the row recorded before the run settles: limb 4 reds, the first load never told to reload, and limb 5 with it;
  - the wipe keeping the install record: limb 5 reds, the install after the wipe naming a prior version.


### Phase 6

**For Larry:** a few things the phase decided that the file left open, or changed from what it said, for the hand-off.

- **`.dev`'s answer rides the `build` call's `result`, as `install`, beside the report.** The model reads both in one tool result. When the answer names something the source can fix, a fix round's note follows it.
- **The send no longer ends the run `'waiting'` itself; the loop's next read does.** The criterion said the case "ends the invocation `'waiting'`". The mutation that skipped that return survived: the loop reads the rounds again, finds the install out and ends the run `waiting` anyway. Two mechanisms decided one thing, so the return is gone. The read now decides for the run that sent the install and for a woken run alike. A run whose answer lands before that read reads it at once.
- **Which installs are out is asked before the rounds are read, never after.** The first cut asked during the rebuild, after the read. An answer landing between the two left the call read as answered by its report alone, so the model never read what the install did. The window is the read after the send, where the run that sent the install awaits the round store while the answer's fire-back runs. A woken run is safe either way: it records its next model call as cut off and reads the rounds again, which finds the answer. `installsOut` now takes the answer jobs before each read.
- **A latch in memory decides whether an answer that landed during a run continues the turn.** `#waitingOn` is the call the run ended waiting on, and `#answeredCall` the call a handler answered while a run was live. The run's `finally` continues the turn only when they match. An answer the run read itself continues nothing, since a second run would send a tab call still out a second time. An eviction loses both, and the wake reads the answer from the round, so this is coordination state whose loss is safe, as the latch is.
- **The installer refusal is `PermissionDeniedError('admin', ROOT_NODE_ID, INSTALLER_REQUIRED_MESSAGE)`.** The criterion named the class, and the class takes a tier and a node. The installer check is neither, and `admin` at the root is the nearest. § *Hand-off* records the change to `InstallerRequiredError`.
- **`@lumenize/resources/client` now exports `OntologyHookError` and `isOntologyHookError`.** The loop reads the predicate, and its module must load in Node for the harness. No Client reads it: a page whose op meets a hook that threw is told `OntologyStaleError`. § *Hand-off* records the move to `/errors`.
- **An answer whose round moved on is logged at `error`, or at `warn` for an `OntologyStaleError`, whatever it answered.** The criterion's dropped-answer case asks for a later answer at `error`, and that answer is a success.
- **Both build entries log `build asked for` under `nebula.Galaxy.build`,** a namespace `first-app-built` already reads for `job report`. It was `nebula.Galaxy.buildNow`, and no reader of that name is left.
- **The lane tests are in the baseline lane, not dev-studio.** dev-studio runs a turn with no commit after it (`runLoopForTest`), so nothing would continue a run that ended waiting. The baseline lane scripts the model behind the real commit path, as `tab-call.test.ts` does. dev-studio's `buildForTurn` and the baseline's `runOverStoreForTest` hand back no install, each saying why.
- **The round write carries the agent's claims through the round store, with no `asAgentPrincipal` in `onInstallAnswer`.** `roundStore` writes through `writeAsAgent`, so a wrapper there would change nothing. Dropping `writeAsAgent`'s own wrapper reds test 1's check that the round's latest write names `NEBULA_SUB`.
- **"A row already in flight answers with that run's lists" is held in `packages/resources/test/install-ontology-version.test.ts`,** since only the plane's own test host can land a row mid-run.
- **"`buildNow` takes no place" is held by behaviour in `install-answer.test.ts`:** a direct `buildNow` handed a place writes nothing on any round. The criterion put it in `galaxy-resource-surface.test.ts`, which reads decorators and cannot see a parameter list.
- **The first-event case holds after a reset, not a first construction.** Creating a Galaxy constructs `.dev` and resets it, so the install is `.dev`'s first event since, with no name stamped. Test 1 asserts no `.dev` `onStart` between the reset and the send, and one after.
- **A few existing tests changed to keep their premise.** `version-rule.test.ts`'s helper has `.dev` refuse the landing's install once (`StarTest.refuseInstallForTest`), so the Star still pulls the row when an op pins it. `tab-call.test.ts`'s run-count test lands the scaffold's row before its turn, so its build sends nothing. `scope-isolation.test.ts` and `resources-door.test.ts` list the new door member.

**Retro:**

- **Two creates of one slug, awaited in turn, fail the hook instead of being refused.** The second `ensureNode` throws `SlugTakenError` out of the hook, and the run fails as a hook error. Two test hooks did that; `Promise.allSettled` keeps the refusal inside the run, where `refused` lists it.
- **The vitest-plugin lane drops a write made in the same task as `ctx.abort()`.** The reset-before-send fixture lost the build report until it deferred the abort by `setTimeout(…, 0)`. That one change made the report persist, so the abort, not the write, dropped it. `durable-objects.md` calls this unmeasured for the lane.
- **The full suite found a few tests whose premise the landing's install changed,** none of which the phase's own runs touched: the version rule's pull, the tab call's run count and the two door inventories.
- **The sweep found one more: `dev-star-follows-the-build` limb 6.** The limb has a page on a new version subscribe while `.dev` still holds the old one, and gates on the Star refusing the list at least once. `.dev` now installs at the landing, so the install had ended before the page's first subscribe, and the Star refused nothing. The limb now builds an `onNewOntologyVersion` that holds its install until the page adds a node, which it does after sending its subscribes. A page op that arrives while a hook runs is answered `checking`, so the gap is the one a slow hook opens for a real page. The hold is gated on a second node the limb adds before the build, which a wipe drops, so limb 7's installs are not held. Limb 8 drops the hook again.
- **A fixed five-second hold showed Phase 5's slow-hook reload live.** The page's list and rows were refused five times each over 1.6 s, the page gave up and called `onShouldRefreshUI` once, and the writer's transaction ended `OntologyStaleError`. Once the install recorded, the Star's notice brought the list and rows back, admitted. This is the behaviour Phase 5's notes record for a hook slower than a page's retries.
- **A background suite's wrapper exited 0 while `npm test` exited 1.** Read the summary line, never the wrapper's code.
- **The loop's new import of `isOntologyHookError` from the `@lumenize/resources` barrel broke every `/live` scenario, and no type check or suite saw it.** The harness imports `codegen-loop.ts` in Node, and the barrel reaches `cloudflare:workers`. The limb mutation's first run reported CAUGHT on that load failure. The loop then imported from `@lumenize/resources/client`, and every scenario module loaded in Node. It now imports from `/errors` (§ *Hand-off*).
- **Both mutations that survived the first batch guarded a race the lane never arranged.** One was code to delete, the other code a test now arranges a case for.
- **The first test of the mid-read race raced the wrong run.** It held a woken run's read, and a woken run reads the rounds again before its first model call, so the race healed itself and both mutations of it survived. Holding the build, then the read after the send, arranges it on the run that cannot heal.
- **The harness type check cannot see a hook written as a string in a scenario.** Limb 6's first holding hook read `node.slug`, where `getState()` holds each node's slug at `node.value.slug`. The box held the build back on that finding, so the page stayed on the old version, and the limb failed later on a `QueryError` with nothing naming the build. The limb now asserts that its build lands, as limb 8 does. A `tsc` run over the hook's text in a scratch folder, with `@lumenize/resources/client` mapped to the package, reports the old read as TS2339 and the fixed one as clean.
- **A flake in `packages/resources`: `org-tree.test.ts`'s `a write at N and a deleteNode of N` failed once in the full suite, the write landing as `done`.** It passed on a rerun of the whole suite with nothing changed, and seven times alone. Phase 7 found the cause and fixed it.

**Close-out:**

- No reader of `nebula.Galaxy.buildNow`, `#installOut` or the loop's `awaitingInstall` dependency remains in `src`, `test`, `harness` or `website`.

**Sweep:** `drive.ts all` on this tree: 83 of 84 passed in 52.6 min, with the two redeploy scenarios parked. `dev-star-follows-the-build` failed limb 6, as above. `drive.ts all --rerun` ran it alone twice more: with the fixed five-second hold it failed limbs 6 and 7 on the reload, and with the build held back on the hook's type finding it failed limb 6. The third rerun, with the hold the page ends, passed all 19 properties.

**Mutations run**, each with `scripts/mutate.mjs`:

- From `packages/resources`, over `install-ontology-version.test.ts`:
  - dominion checked in place of the installer, or any `system:` prefix admitted: the refusal test reds;
  - an absent installer compared with absent claims: the installer-less host's test reds;
  - a joined run answered with the stored record's lists: the in-flight test reds;
  - a thrown run resolved, or a replaced run answered as `OntologyHookError`: the thrown and replaced tests red.
- From `apps/nebula`, over `install-answer.test.ts`:
  - the installer made optional: the Galaxy-door refusal reds;
  - a thrown run resolved, a replaced run answered as `OntologyHookError`, or `differs` emptied: the hook-error, stale and differs tests red;
  - the Star's installer computed in its source's literal: test 1 reds, `.dev`'s first event throwing;
  - no install read as out: test 1 reds; every install read as out: the reset-before-send test reds;
  - the outstanding installs asked after the read, in the Galaxy or in the loop: the mid-read test reds. It first held a woken run's read, and both survived, since a woken run reads the rounds again; it now holds the read after the run's own send;
  - an answer continuing the turn whether or not the run ended waiting on its call: the tab-call test reds, the tab asked twice;
  - waiting after every build: the page-only build's test reds;
  - the send naming the round's version before the report's write: the held-answer test reds;
  - no fix round for a refused create, or for a hook error: the taken-slug and hook-error tests red;
  - the round written without `writeAsAgent`'s wrapper: test 1 reds;
  - no answer job: the dropped-answer test reds;
  - the Error branch of the answer's mapping dropped: the refusal test reds;
  - a place threaded through `buildNow`: the direct-`buildNow` test reds;
  - a stale answer logged at `error`: the stale test reds.
- From `apps/nebula`, over `galaxy-resource-surface.test.ts`: `buildForTurn` or `onInstallAnswer` decorated with `@mesh()`: the surface test reds.
- From the repo root, over `app-creates-its-nodes`: the send left out of `buildNow`'s landing: every landing limb reds, each never seeing the Star's install line at the landing, and the page limbs pass.
- The send's own `'waiting'` return survived, as above, and is deleted.
- From the repo root, over `dev-star-follows-the-build` limb 6: no hold, as the sweep ran it: the refusal property reds, the list refused 0×; a fixed five-second hold: the no-reload property reds, `onShouldRefreshUI` called once.

### Phase 7

**For Larry:** a few things the phase decided that the file left open, or changed from what it said, for the hand-off.

- **`ontology.md`'s hook block is checked against a fixture folder, not against `ontology-hook.test.ts` itself.** The block's `export type * from './types'` needs a real module beside it, which a test file cannot hold. So `packages/resources/test/fixtures/deals-ontology/` is laid out as an app's `src/ontology/`, with the block as its `index.ts` and a `Deal` in `types.d.ts`. A new test in `ontology-hook.test.ts` runs that hook through the facet and in-process, beside the both-ways test, and checks each made both nodes. The facet's module is the hook's own `toString()` after its two constants.
- **The `build` entry and `onInstallAnswer` sit under `security.md`'s bullet on a turn's source writes and builds, not under its `runInTab` bullet.** The criterion put them in the `runInTab` bullet, which is about code a turn hands to a tab. The build bullet already says each source tool calls `requireChatFloor` itself, and `buildForTurn` is reached that way.
- **No sentence in `mesh.md` matches ADR-023's list of where a user-developer's code runs,** though the criterion names one. A grep of the rules for that list (`runs in the browser`, `build variables`, `no bindings`, `user-developer writes`) found it only in ADR-023. ADR-023 gained the hook, and `security.md` § *Trust-boundary crossings* gained a bullet on the hook's crossing, which § *Constraints* asked for (DI4).
- **`workflow.md`'s index line for ADR-025 is unchanged.** It says a system principal holds dominion over its scope and no grant, which still holds; it says nothing of a fresh chain.
- **ADR-024's definition, Alternatives entry and Negative bullet were already changed by Phase 3.** Phase 7 deleted its *Today's code differs* line that no Star runs `onNewOntologyVersion`, which Phase 5 made false.
- **`api-reference.md`'s `checkPermission()` landed in Phase 2**, so this phase changed nothing there.
- **The scaffold held no `src/nodes.ts` to delete.** The only hits for the grep were the embed's copies of the old guidance, which regenerating it removed.
- **The criterion's record of whether a page's node ids exist in `.dev`'s tree is a new observation in `harness/lib/turn-calls.ts`.** No scenario recorded it, and the stack's logs cannot show it: a query naming a missing node is refused in `#compile`, before the `read checked` line. `checkedTurnCallsOf` already logged whether a turn wrote a `*_NODE_ID` constant. Handed a reader of `.dev`'s tree, it now also logs whether each such id is a node there, and names any that is not. The three model-driven scenarios that build hand it one that reads as the owner. `studio-guidance-loop` does not: it boots without the build box, so no build lands, no hook runs, and its first reading named an absent id on every run by construction. The observation reads the ids the turn wrote, not the ids a page queried at run time, which no harness hook sees.
- **Two of the turns that wrote an ontology folder this phase ended `loop-detected` at round 9, before any build.** `shared-lists-turn`'s turn wrote a hook calling `ensureNode` for a lists node, as the new guidance teaches. It then wrote `types.d.ts` and `index.ts` again with the same contents, and `codegen-loop.ts` stopped it on the repeated call. The wishlist turn in `studio-guidance-loop`'s second run stopped the same way. Neither run says whether the guidance prompts the rewrite, or the model repeats itself after the folder's two files. Fast-follow Item 20 has the dated lines; it wants more runs before a wording change.
- **`shared-lists-turn`'s limbs (a) and (g) had read the ontology's hook as page code since Phase 3.** Phase 3 let `src/ontology/index.ts` into the sources those limbs search, so a hook's `ensureNode` passed (a), "the page creates a node when it creates a list", with no page code. This phase's rerun passed (a) exactly that way. Both limbs now read the page's code alone.
- **`drive.ts` now fails a run on a rejection nothing awaited, and cleans up.** Phase 6's second rerun of `dev-star-follows-the-build` ended on a `QueryError` no limb awaited. Node exited before the runner's `finally`, so the `wrangler dev` stack stayed up under no parent, with no capture kept. The next rerun's sweep killed its `workerd`, and its `wrangler` started another. The handler keeps the capture, runs the cleanup and exits 1, as a thrown failure does. It sits outside this task's scope, and was small and local enough to do now.
- **A sweep's summary now names the line under a scenario's own `FAILED after` header.** It took the first `Error:` line in the output, and the first run's `shared-lists-turn` was summarized as `Error: write EPIPE`, from Studio's vite dropping a socket early in the run. The failure was a `LoginRequiredError` 401, fourteen minutes later. The old pattern stays as the fallback, for a boot that fails before any header.

**Retro:**

- **A hook written as a string in a scenario is type-checked by nobody until the box holds its build back.** Phase 6's limb 6 hit it. Phase 7's two seeded hooks were checked by the same scratch `tsc` before any run, and both were clean.
- **The `nodes.ts` grep printed the stale embed before regeneration, and nothing after it.** Its first run was the proof it can print.
- **Two resources tests timed their tree call off a fixed wait against a held validator, and both failed once in the phase's suite run.** `ontology-hook.test.ts`'s paused-transaction case slept 400 ms against a 1.5 s hold, and a slow record missed the hold. `org-tree.test.ts`'s `settle()` did the same, and a `deleteNode` landed after the commit, so the write answered `done`. Each now waits for the held version's `facet cold load` line, which the validator logs at the transaction's first call on it, and holds for 4 s. The paused-transaction case came from Phase 5, and `settle()` from the org-tree build, which this phase's load exposed.
- **A new observation read the same in every run of one scenario, and that was the sign it could not vary there.** `studio-guidance-loop` named an absent node id on both runs; it builds nothing, so the id could never be present. Asking where a reading could come out the other way found it, before anyone read the false as a finding.
- **A limb's file filter rots when a file moves into a folder the filter did not name.** Phase 3 renamed `src/ontology.d.ts` in `shared-lists-turn`'s filter and let the new `index.ts` through as page code. Only reading why (a) passed on a turn that wrote no page code showed it.
- **`settle()`'s JSDoc said a transaction's checks run before its validator, and they run after it.** The existence and permission checks are in the commit's `transactionSync`, Steps 6 to 8 of `Snapshots.transaction`, and only the pre-check's reads come first. The JSDoc now says the validator pauses the transaction before its commit re-reads and checks each resource.

**Close-out:**

- `security.md`'s landing sentence under § *A guard's floor changing by design decision* says the Galaxy then tells `.dev` to install the row, which runs the hook in `.dev` alone.
- `durable-objects.md`'s unmeasured line on the vitest-plugin lane's abort is measured, from Phase 6's fixture.
- Fast-follow Item 4 says `.dev` is handed each landed row, that a publish promotes the hook's bundle, that a tenant Star moving to a new version runs its hook, and points at § *Beyond this task* for the migrations sketch. Its *Open* entry names the folder's tree id. These pointers name `nebula-app-creates-its-nodes.md` by its live path, which the archive move changes.
- The backlog's Reset-data/Revert row now triggers on `src/ontology/types.d.ts`, not the folder's tree id.

**Sweep:** a phase of guidance, docs and harness lines, so the named scenarios ran rather than the registry. The first run passed five of the six it named. `shared-lists-turn` failed with `LoginRequiredError` at 900 s, the handed-token limit Phase 5 names. After the tree-reader edit, `cast-from-a-tab`, `first-app-built`, `shared-lists-turn` and `studio-guidance-loop` all passed. The later edits to `shared-lists-turn` and `studio-guidance-loop` changed only what a reported limb reads, and the next is Phase 8's full sweep.

**Mutations run:**

- `no-archive` and `no-deals`, each deleting one `ensureNode` from the fixture's `index.ts`: CAUGHT by the new test that runs the `ontology.md` hook through the facet and in-process.
- `landing-outside`, calling `.dev`'s install outside `asSystemPrincipal`: `security.md`'s proof grep for the landing call printed nothing, so the instrument can fail.
- `no-generation`, dropping the plane's generation bump on a facet load: CAUGHT by the paused-transaction test after its wait became the cold-load line.
- `keep-deleted`, leaving the tree's view in place after a `deleteNode`: CAUGHT by the write-at-N test after its `settle()` became the cold-load line.
- `no-key-read`, skipping `ensureNode`'s read of its id by key: CAUGHT by the create-of-X test, at its second half.
- `no-exists-check`, dropping the transaction's `already exists` refusal: CAUGHT by the create-of-X test, at its race half, so its `ensureNode` lands inside the hold.
- `stray-rejection`, a rejection `invite-roundtrip` never awaits: `drive.ts` exits 1, prints the rejection, keeps the capture and leaves no stack. `no-handler`, the same with the handler unhooked, also exits 1, but keeps no capture and left `wrangler dev` and its `workerd` running.
- The node-id observation, which gates nothing: the rerun printed `false` with the absent id named in `shared-lists-turn`, and `false` for every turn that wrote no constant.
- `shared-lists-turn` (a) reading the page alone, replayed on the files the rerun's turn wrote: the ontology folder's two files and `src/tree.ts`. The old filter finds `ensureNode` and passes, and the new one finds none and fails.
- The sweep summary's picker, replayed on the first run's kept `shared-lists-turn.log`: the old pattern gives `Error: write EPIPE`, the new one `LoginRequiredError: Token refresh failed: 401`. On a rejection header it gives the rejection, and on a `[harness] fatal:` line with no header it falls back as before.
- `cast-from-a-tab` limb 3, by reasoning only: the old `notEqual` reds, since the hook makes `deals` again under its own id.

### Verifier panel

One verifier read each phase against its criteria. Phases 1, 2, 4 and 7 conformed; Phases 3, 5 and 6 did not, each on one major. Each major and most minors are fixed, and what was not fixed is recorded below.

**For Larry:**

- **A spinning hook holds the Star until `limits.cpuMs` kills it, measured deployed, which D26 did not expect.** Phase 5's criterion asked for this to be recorded against D26 if it held. `experiments/facet-callback` gained a spin arm: a facet whose method is `for (;;) {}`, handed to `ctx.waitUntil` and raced against a 10 s `setTimeout`, as the Star runs a hook. At `cpuMs` 1000 the object answered nothing for 3.2 to 3.7 s over eight reps, at 200 for 2.3 to 2.5 s, and with no limit for 34 to 35 s. The timer never fired, the object was never reset, and the error is `Error: Worker exceeded CPU time limit.` with no `remote`. So a hook that spins holds every other call on the Star for about `HOOK_CPU_MS` plus 2.2 s, and only the CPU limit ends it (`experiments/facet-callback/RESULTS.md` § *A facet that spins*). `ontology-hook.test.ts`'s spin test stays `it.skip`, since local workerd enforces no `cpuMs`, and its comment now points at the measurement. Whether to accept a hold of about 3.3 s or lower `HOOK_CPU_MS` is teed up at the hand-off.
- **`docs/vision/auth.md` gained the hook's run** beside the landing's call: the Star runs the hook as `system:acme.crm.dev`, which creates the nodes the app's code names. Two clauses elsewhere in the file were cut to keep it within its budget, and § *Hand-off* records their return.
- **The SECURE-BY-DEFAULT test in `dev-studio/codegen-loop.test.ts` stated the model Phase 6 replaced.** Its comment said nothing is pushed to a Star, and its last assertion held only because the probe drops the install. The comment now says a landing sends `.dev` its row, which `baseline/install-answer.test.ts` drives, and the test asserts only that no tool but `build` lands. Its last assertion is gone.
- **A pull's answer naming the installed version no longer stops a run going for another version.** `#onOntologyPulled` returns on it, as its JSDoc already said, since such an answer answers an ask a later push overtook. A Galaxy that goes back to the installed version pushes it, and the push still replaces the run.
- **The panel was wrong on one point.** It said the hook's `checkPermission` meets a `NodeNotFoundError` for an empty node id. The tree's own check refuses an empty id with the page's `InvalidArgumentError` and message, so the refusal I added to the context object was dead, and I deleted it.
- **The Client-refusal test for `installOntologyVersion` on the Galaxy's door is in `baseline/install-answer.test.ts`, not `dev-studio/galaxy-resource-surface.test.ts`** as Phase 6's criterion said. The surface test points there.

**Recorded, not fixed:**

- **`#readOntology`'s commit of the platform file and a direct `writeSource`'s commit share no lock.** If the first build after a deploy runs while a direct write is in flight, either commit can take the path the other staged. It needs an awaited git op between add and commit on both sides, and nothing exercises it. A failed add or commit there now refuses the landing instead of landing a page with no ontology version. `tasks/backlog.md` § *Other Nebula backlog* holds it.
- **An answer whose round moved on for any reason but an earlier answer leaves its turn waiting.** The `install:` job then also finds the round moved on and returns. No writer was found that changes the round in that window.
- **`app-creates-its-nodes`'s `landed()` asserts no ask line names the version without a settle.** The wait for the installed line before the page-free tree read is what tells the cases apart.
- **A failed `#record` at the end of a hook run is logged now,** `install record failed`, which no test reaches. A push's caller is then answered `OntologyHookError`, though the hook did not fail.
- **`cast-from-a-tab` limb 3 tells the hook from a tab only while no grant is on `deals`.** A page sees a node's last writer, never its first, so the limb checks that writer is a `system:` principal when `deals` holds no grant. Once the turn builds the cast again, the grant's snapshot hides the creator, and the limb logs the writer it saw. It has not run since the edit; Phase 8's sweep runs it.
- **A page's tree query that meets a refused first read stays rejected,** a slow hook's stale answer among the refusals. § *Hand-off* records the fix.

**Mutations run:**

- `no-pull-install`, a pull's answer installing nothing: CAUGHT by the LAZY-PULL test in `dev-studio.test.ts`, once its test timeout outlasted its 15 s wait.
- `write-lands`, `write_file` building after its write: CAUGHT by the SECURE-BY-DEFAULT test.
- `bare-not-relative`, a bare `..` read as leaving the folder: CAUGHT by the new `run-job.test.ts` case.
- `no-act-walk` and `actor-first`, dropping or reversing the walk over `act` in `creatorsOf`: each CAUGHT by the new impersonated-creator test.
- `no-dedupe`, listing a differing node once per call: CAUGHT by the new install test.
- `no-empty-node`, the refusal I added, survived, which is how I found it dead.
- `pull-replaces`, a pull's answer for the installed version replacing the run: CAUGHT by the new late-pull test, answered `OntologyStaleError` naming the installed version.
- `answer-always-continues`, continuing on any answer written during a live run: CAUGHT by `starts no second run…`, not by `reads the answer once…`, whose note claimed it. That test's run has ended before its answer lands. `answer-ignores-run` survived it too, and `no-installs-out` reds it, so its note now names that.
- `stray-rejection`, run again on the reworked handler: `drive.ts` exits 1, keeps the capture and leaves no stack. The handler now prints the host-sleep line and gives a deployed capture its 10 s settle, which no run can arrange.

### Phase 8

The closing suites ran after the hand-off's last decision. Mesh passed 1,151 tests and skipped 4. Resources passed 407 and skipped 1. `apps/nebula` passed 1,535 and skipped 2. The local sweep then passed all 84 scenarios, with 2 parked, in 46.9 min, and named no flake.

`deploy-test.sh` deployed `a77ea5b` and printed `Test worker live and matches HEAD`. The pass began at 2026-12-04T11:58:59Z. It ran the build's 11 scenarios two at a time, and 10 passed in 29.8 min.

- **`app-creates-its-nodes` limb 5 failed deployed, on a wait in the scenario.** The limb waited for an `installed` line naming v5, then asserted that the installs logged after the wipe were one first install. The landing's install of v5, before the wipe, already satisfied that wait, so deployed the limb read the log before the page load's install arrived and found none. The wait now asks for an `installed` line naming v5 logged after the wipe. The assertion is unchanged, so the limb's mutation, the wipe keeping the install record, still reds it. The scenario then passed locally and deployed, every limb green. Deployed, the new wait printed no long-wait notice, so the line arrived within 30 s of a read that had come too early. This is a fix to the scenario, not a flake, since the rerun ran on a changed scenario.
- **The Workers Issues read found two new issues, and neither is a finding.** `onNewOntologyVersion failed` (×11) and `.dev answered a landing's install` (×1) both carry limb 4's deliberate throw, `limb four throws after its first call`. DI3 logs a hook's throw at `error`, and a `buildNow` landing's handler logs an `OntologyHookError` answer at `error`, so each raises an Issue by design. The rest are recurring: the header's standing issues on `test-nebula`, and `teardown failed` on a `Durable Object reset because its code was updated`, seen since 2026-10-14.

### After the close-out: a read of an id nothing holds

The retro found that a store read of an id the store was never sent answered `{}`, and subscribed to the id. D51 replaced that behaviour.

- **The host.** `Subscriptions.subscribeResource` answers `{ snapshot: null }` for an id nothing holds, and keeps the row. It no longer refuses such an id as not found. The fan-out checks `read` for each row at each push, so a row for an absent id grants nothing. A subscriber who cannot read the node a create names is told that node, as a subscribe to an existing resource is told it.
- **The Client.** `ClientResources.handleResourceUpdate` hands a `null` answer to the engine's new `notifyAbsent`. That calls the store adapter's new `applyAbsent` only while no write of this page's is pending at the id.
- **The store.** The get trap vivifies a type's map, and never an id's entry or a profile's. When a list lets go of a row a component still reads, the row's own subscribe now replaces the entry with its answer. Only a `PermissionDeniedError` keeps the entry as it was.
- **The docs.** coding-your-ui § *Loading and first paint* gains a `not-found` state, and its `@check-example` test copy matches. The API reference says what a subscribe to an absent id answers, and `createAndSubscribe` no longer claims a plain subscribe needs an existing resource. The platform embed is regenerated.
- **The tests.** star-subscribe's refusal test now asserts the `null` answer and the kept row. nebula-client-subscribe's test of an absent id, which asserted the refusal, now asserts the `null` and the create pushed after it. star-fanout adds a create pushed to a subscriber answered `null`. The frontend project gains factory and engine tests, and the new container-free `/live` scenario `absent-read-is-null` drives a limb for each behaviour. app-creates-its-nodes' `nodeIn` reads the tree directly, since a read outside a scope makes no entry.
- **Mutations, each caught by the test or limb named:**
  - Vivify an id's entry in the get trap: the factory test, and limb 1.
  - Vivify a profile's entry: the factory's profile test, and limb 4.
  - Make `applyAbsent` write nothing: the factory test, and limb 1.
  - Drop the Client's hand-off of a `null` answer: limb 1 alone, since the frontend tests drive a mock client.
  - Let `notifyAbsent` write over a pending write: the engine test, and limb 3.
  - Refuse an absent id at the host again: star-subscribe's and nebula-client-subscribe's tests.
  - Answer `null` and keep no row: the star-fanout, star-subscribe and nebula-client-subscribe tests, and limb 2.
  - Drop the entry on every let-go refusal, or keep it on every one: the factory's two let-go tests.
- **The suites.** Resources passed 407 tests and skipped 1. `apps/nebula` passed 1,540 and skipped 2, and failed the nebula-client-subscribe test above, which asserted the refusal. That file then passed alone, and the repo type-checks.

### After D51: a component's getter subscribes when it re-runs

- **The defect.** The session building `nebula-resource-calls-name-their-mesh-node` asked whether dropping the `{}` widened a pre-alpha item, a `computed()` missing its subscription, which `tasks/nebula-pre-alpha.md` § *Shipped* now lists under 2026-12-04. It did. Vue re-runs a computed during the render's dirty check, with no scope and no instance active, so the read of a new id there subscribed nothing. The `{}` write had made Vue run the computed again inside the render, which rescued an id the store never held. Without the write, a computed that switched to any id subscribed nothing. A `watch` getter missed the same way, before D51 and after it.
- **The fix.** A read with no scope is held by every scope that owns the Vue subscriber running it. `scopesOwning` walks up the subscriber's `subs`: Vue links an effect to the scope it was made in, and a computed to the effects and computeds that read it. The walk stops at the nearest scope on each path, since Vapor nests a `v-if` branch's scope in its component's. The store finds the running subscriber through `setActiveSub`, which Vue's runtime-core imports and Vue's types leave out.
- **Why a walk, and not the scope a subscriber last read in.** The first fix remembered that scope, and the sweep failed `studio-overlays-by-url` and `signup-to-first-app`. Studio's `myProfile` computed reads no store path on its first run, since the client is not there yet, so no scope was remembered for it, and the profile it read later was never subscribed. The profile editor opened empty and the chat header showed no name. A computed two panes show had a second hole: it was held only by the scope it last read in, so hiding that pane released an id the other pane still showed.
- **Why not `activeSub`.** Vue's runtime-vapor imports `activeSub`, and the jsdom tests passed with it. Node's import of Vue's CommonJS build reads it once, as `undefined`, so in the harness the fix did nothing. A probe under tsx showed it, and limb 5 below reds on it.
- **What the walk no longer checks.** It first skipped a stopped scope, and no mutation could red that. Stopping a scope stops its effects, and Vue's `ReactiveEffect.stop` unlinks the effect from what it read and from its scope, so the walk never reaches a stopped one. The check went.
- **What it closes.** The pre-alpha item is fixed for a computed and for a watch getter, whether the id is absent or held. Larry closed it on 2026-12-04, and `tasks/nebula-pre-alpha.md` § *Shipped* lists it. coding-your-ui already said that a read in a `computed` or a `watch` subscribes, and the fix makes it true.
- **The tests.** `q-computed-switch.test.ts` mounts real Vue components in jsdom, since the defect lies in when Vue runs the getter. It covers these:
  - a computed switching to an absent id and to a held one, and a watch getter;
  - the release at a pane's unmount while its page stays;
  - a computed two panes show, with either pane hidden and with the page re-rendering one pane in the switch's tick;
  - a read in a nested scope released when that scope stops;
  - Studio's `myProfile` shape, and a computed that outlives its component.

  `absent-read-is-null` gains limb 5: a computed under an effect switches to an id nobody created, and hears the host's `null` and then the create.
- **An in-DOM template must close each custom tag.** jsdom parses `<todo-pane />` as an open tag, so a second pane nested inside the first, and the two-pane test failed until each tag was closed.
- **Mutations, each caught by the test or limb named:**
  - Walk nothing: every switch test, the `myProfile` test, and limb 5.
  - Keep climbing past the nearest scope: the nested-scope test.
  - Keep only the first owner the walk finds: the two-pane test with the right pane hidden.
  - Ask the component instance before the walk: the two-pane test whose page re-renders the left pane.
  - Put the old `{}` rescue back in place of the walk: the held-id test.
  - Find the subscriber through `activeSub`: limb 5.
- **The suites.** `apps/nebula` passed 1,551 tests and skipped 2. Resources passed 407 and skipped 1. A local sweep of the walk's tree passed 85 of 85 in 60 minutes, with the redeploy scenarios parked and no flake, `studio-overlays-by-url` and `signup-to-first-app` among them.

## Phase Retro

1. **What did we learn?**
   - **A facet that spins holds its Star until `limits.cpuMs` kills it,** about `HOOK_CPU_MS` plus 2.2 s, measured deployed. Local workerd enforces no `cpuMs`, so only a deploy shows it (`experiments/facet-callback/RESULTS.md`).
   - **The vitest-plugin lane drops a write made in the same task as `ctx.abort()`, as a deployed object does.** Deferring the abort by `setTimeout(…, 0)` kept it, and `durable-objects.md` now says so.
   - **A real hook's `read`, `query` and `transaction` meet the stale gate first,** since the Star records the version only after the hook settles. So the plain migrations `Error` is reached only at a version already installed, and the hook's calls log at `warn`.
   - **A store read of an absent id answered `{}`, not `undefined`,** and subscribed to the id. D51 replaced it: the read is `undefined` until the host answers, and `null` after.
   - **Code the harness loads in Node cannot import the root barrel of `@lumenize/resources`,** which reaches `cloudflare:workers`. `/errors` joins `/ontology-version`, `/platform-types` and `/query` as a subpath that loads there.
   - **`check-prose.mjs` picks a file's budgets from its path.** A copy of `docs/vision/auth.md` measured outside `docs/vision/` passed a budget the real file failed.
2. **What did we struggle with?**
   - **Scenario drivers handed one access token failed past its 900 s,** twice, on hosts slowed by sweep load. The driver now keeps the refresh cookie the token came from.
   - **Docker under a long sweep.** The sweeps had left 1,062 exited proxy containers, and computerd's health probe timed out at a load average near 16. The sweep now removes the exited ones.
   - **The install's answer racing a run's read of its rounds.** The first test raced a woken run, which heals itself by reading the rounds again, so both mutations survived. A run's own `'waiting'` return duplicated what the loop's next read decides, so it went.
   - **A hook written as a string in a scenario is type-checked by nobody** until the box holds its build back. The limb then fails later, on an error that names no build.
3. **Did any tests fail unexpectedly?**
   - **`query-holds-its-result.test.ts` flakes, and predates the build.** `tasks/backlog.md` § *Testing & Quality* holds it.
   - **Two resources tests timed a tree call off a fixed wait against a held validator.** Each now waits for the held version's `facet cold load` line.
   - **`inspectOntologyKv` read the new `ontology:_install` key as a version,** which only the package's full suite found.
   - **`dev-star-follows-the-build` limb 6 lost its premise,** since `.dev` now installs at the landing, before the page's first subscribe. A hook that holds its install until the page adds a node restores the gap.
   - **`galaxy-builds-its-tree` limb 2 counted Resend's reports too early,** once the webhook arrived 37 s after the send.
   - **The loop's import of `isOntologyHookError` from the root barrel broke every `/live` scenario,** and no type check or suite saw it. A scenario mutation then reported CAUGHT on the load failure.
   - **`app-creates-its-nodes` limb 5 failed deployed only,** since its wait for the post-wipe install was satisfied by the install logged before the wipe. Locally the line had always arrived by then. The wait now names the wipe, and the scenario passed in both venues.
   - **The closing suites, the local sweep and the rest of the deployed pass were green,** with no flake. § *Phase 8* has the totals and the Workers Issues read.
4. **Impact on follow-on work?**
   - **Agent chat as a capability an app includes** builds on `newOntologyVersionContext`, since an app's chat nodes can come from its own hook. Its backlog row is new.
   - **`nebula-accounts-and-apps-have-names.md`** has the Universe's `onStart` create its nodes through the same object (D33). **`nebula-resource-calls-name-their-mesh-node.md`** edits files this build added.
   - **A publish installing into tenant Stars, and other `.dev` bookkeeping by a direct call,** are open now that a system principal's claims ride a call (`tasks/backlog.md`, the Galaxy's direct-call row).
   - **The hook's `read`, `query` and `transaction` wait for migrations,** which fast-follow Item 4 and § *Beyond this task* sketch.
   - **A page can read an id before anyone creates it** (D51), and hears the create. Studio's guidance can now teach a not-found state, which coding-your-ui shows.
   - **The model twice ended `loop-detected` after writing the ontology folder's files twice.** Fast-follow Item 20 records it, and wants more runs before a wording change.
5. **Process changes?** Each is marked made or declined:
   - **Declined: a scenario that seeds code as a string type-checks it before the run** (Larry, 2026-12-04). The proposal was a helper in `harness/lib` running `tsc` over the text, and a SHOULD in `live-scenarios.md` naming it. The build box already type-checks every build and reports each finding. The failure was loud on its first run, and its cost was an error that named no build. `app-creates-its-nodes` and `dev-star-follows-the-build` now assert that the build landed with no findings and print them when it did not, so the error names the build. A second checker in Node would carry its own module map, which could drift from the box's.
   - **Made: the `test` script of `apps/nebula` loads the harness in Node** (Larry, 2026-12-04). `drive.ts --list` loads every scenario and what each imports, `src` included, prints how many loaded, and exits without booting a stack. It runs after `check-worker-graph.mjs` and takes 1.8 s. Pointing the loop's `isOntologyHookError` import back at the root barrel fails it with Node's `ERR_UNSUPPORTED_ESM_URL_SCHEME` for `cloudflare:`, a mutation `mutate.mjs` reported CAUGHT. The harness's type check cannot see this failure, since the types resolve and only the load fails.
   - **Made: `scripts/mutate.mjs` takes an `expect` on each entry** (Larry, 2026-12-04). `run` reports CAUGHT only when the command's output shows it, and exits 2 with no verdict on any other failure, so a load failure no longer reads as a catch. `testing.md` asks for it on each entry. The retro first proposed running the command unmutated before each mutation, which doubles a scenario's cost and cannot see a red in the wrong limb.
   - **Made: `prose-voice.md`'s gate command says a file's genre comes from its path,** so a copy measured elsewhere is held to another budget. It now says so, and names the gate's `--regression` mode, which compares a file with HEAD's copy where it lives.
