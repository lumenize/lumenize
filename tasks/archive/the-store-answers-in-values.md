# The store answers in values, so a page needs only `v-if`

**Status:** Pass 1, written 2026-12-07 on Larry's ask of the same day, from his read of the retro in [nebula-accounts-and-apps-have-names.md](nebula-accounts-and-apps-have-names.md). His pen round is in, as D1 to D5. Stage 1 of `/review-task` ran on 2026-12-07, and he answered what it left, as D11 to D18. He declared Pass 1 done the same day. Pass 2 was written the same day, and it raised Q11 to Q15. Q11 is answered as D21, and Q13 to Q15 as D24 to D26. DI19 was added on 2026-12-08 from his answer recorded as D22. It raised Q16, answered the same day as D23. This file is built after [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md), which its form and its refused write rest on (Larry, 2026-12-07). On 2026-12-09 this file was checked against what that build changed. Phase 5 and Phase 8 were brought into line with it, and D20 was amended. Stage 2 of `/review-task` ran on 2026-12-09, after those edits. Its panel raised 24 findings, and none was refuted. The fixes are in the phases: Phase 8's hook names the kind of end and runs after the key concludes, `writeError` has a clearing site, and the engine builds a store write's Error. `lmz` is reserved in code, the dependency audit reads `.vue`, Phase 9's Studio limb targets a header that exists, and several limbs gained a witness. It raised Q17, answered the same day as D27: DI7's gate also fails a scenario on a platform toast it did not declare.

**Gate:** deploy, before the first invite (D9). It builds after [our-own-pages-are-pure-vapor.md](our-own-pages-are-pure-vapor.md).

## Conventions

Items carry IDs, numbered in the order they were raised and never reused. D3 is the third decision made, wherever its row sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent.
- `C` is a claim the design rests on that someone can check.
- `Q` is an open question.
- `D` is a decision.

## Objective

**Everything a page reads from the store or the Client is a value the page tests with `v-if`: `undefined` while it loads, the result once it arrives, and a `readError` when the mesh node refused it.**

**What has no place of its own on the page still shows: a skeleton while a value loads, and a toast for a failure.**

| What a page reads | Today | After |
|---|---|---|
| One resource, `store.resources.Deal[id]` | `undefined`, then the entry, or an entry holding `error`, or `null` for an id nothing holds | the same, with `error` renamed `readError` |
| A query's result | a handle with a `ready` Promise, an `onChange` callback and `resourceIds` that reads `[]` before the answer | one reactive object in the store: its `ids` is `undefined` and then the ids, and its `readError` is set when the mesh node refused (DI1) |
| `client.resources.permissionAt('deals')` | `null` before the tree arrives, and `null` for a person who holds nothing | DI3's answer: `undefined` before the tree arrives, `null` for nothing |
| A throw in an app's own code while it renders | a blank where the component was | a toast that stays until the person clears it |
| A `v-model` write the mesh node refused | the value goes back, and nothing says why | a toast, and a `writeError` on the entry that the page can colour its area by |

## Context

**Larry asked for this on 2026-12-07, after the waiting bugs of one build.** He wants UI code to test values with `v-if`, which the model that writes generated apps is trained on. A Promise or a callback makes every app write code to copy its answer into a ref, catch its rejection and let go of it. This file calls that capture code.

**Two of those bugs had one cause.** A value that means "not loaded yet" also meant "empty", so a reader took one for the other:

- Studio's About form opened before its entry arrived. It showed blank fields, and Save wrote them over the stored name.
- The account page said "No apps yet" before its list arrived.

Each fix guarded one reader. The archived file's § *Phase Retro* has the bugs.

**A resource's entry already works the way he wants.** `coding-your-ui.md` § *Loading and first paint* teaches `v-if` on it, and its skeleton pattern. The rest of what a page reads does not follow the entry:

- **B1. A query is a handle, not a value.** `QuerySubscription` in `packages/resources/src/client-resources.ts` hands back `ready`, `onChange`, `resourceIds` and a dispose. The Deals example in `coding-your-ui.md` copies the ids into a `shallowRef` of its own, catches the rejection by hand, and disposes in `onBeforeUnmount`. Studio's `openChatThread` and `openServedBuilds` in `App.vue` copy the ids the same way. They run from the page's boot, let go in their own close functions, and swallow the rejection.
- **B2. A query's ids read `[]` before the answer.** So a list shows as empty while it loads, in every app that lists something.
- **B3. `permissionAt` answers `null` for two states.** Its JSDoc says so: a person who holds nothing, and a tree this tab does not hold yet.
- **B4. Nothing shows a throw while a component renders.** Vue logs it and renders an empty comment in the component's place. Neither of Studio's entries nor the seed's `main.ts` sets `app.config.errorHandler`. The harness records a page's console errors, and only a few scenarios read them.
- **B6. A refused `v-model` write shows nothing.** The store rolls the value back and tells the type's handler. It then calls a `flash` hook, whose body in `create-nebula-client.ts` is empty. `api-reference.md` § *Default flashes* designs a red outline on the fields, and defers it because Vue has no map from a store path to its elements.
- **B5. The taught form is not the one we ended up with.** `coding-your-ui.md` § *Forms: explicit save* keeps a draft under `store.ui`, seeded in `onMounted`, and mounts the form by `v-if` on a loaded value. It has no Cancel. Its Save names no version, so it lands over a change someone made while the form was open. Studio's About form gained `aboutFormOpens` for the first and `conflictingVersion` for the second, after the fact.

The sections that follow say what each becomes.

## Goals

1. **A list never shows "empty" while it loads.** Today B2 makes every list do so.
2. **A generated app writes no capture code for a query.** Today the taught example has a `.then` with a rejection handler, an `onChange` and an `onBeforeUnmount` (B1).
3. **A new reader of a store value cannot mistake "not loaded" for "nothing".** Today each reader has to know which value means wait (B2, B3).
4. **A throw in an app's own code shows on the page, and reds a scenario.** Today it is a blank and a console line (B4).
5. **A form with Cancel or Later has one taught shape that needs no guard added later** (B5).
6. **A write the mesh node refused says so on the page, with no line of the app's own.** Today the value goes back and nothing says why (B6).

## Relationships

- **Built after:** [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md), built and archived on 2026-12-09. It makes a write name a moment, puts `latestMoment` on a refusal, and has a refused write catch the tab up before a handler runs. Phase 6 here reads `latestMoment`, and Phase 8 adds to the ends that file changes.
- **After [our-own-pages-are-pure-vapor.md](our-own-pages-are-pure-vapor.md).** That build changed both of Studio's entries to `createVaporApp` and compiles every component, in the files this one edits. So C2 is checked here on Studio's pages, which are Vapor by then.
- **Before [a-tab-subscribes-in-batches.md](../a-tab-subscribes-in-batches.md),** which replaces `catchUp`, the subscribe by id and `subscribeQuery` on the host with one batch `subscribe`. This file builds `store.query` on `QuerySubscription`, and D4 keeps `client.resources.subscribeQuery` public. That file keeps both (its DI6).
- **Before [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md).** Both edit the seed's `main.ts`, the platform's `AGENTS.md` and the taught examples. This one goes first, so that build converts examples that are already final. That file owes criteria in return. The seed's handler still adds its toast under `createVaporApp`. DI19's `Modal`, which each app compiles as it compiles its own components, still closes on Escape there. The toast list is Vapor in every app (Phase 7), so an app seeded between the two builds ships both runtimes.
- **`tasks/roadmap-pre-alpha.md`, row RM52, § *Denied access in generated apps*,** specifies `error` on an entry and on the handle. This build renames both (DI12, DI13). It rewrites what that item points at: `api-reference.md` § *Show the refusal, and offer to ask*, and the rule in the platform's `AGENTS.md` that a page shows a refusal it catches.
- **`tasks/roadmap-pre-alpha.md` § *What remains*** carries this as row RM317, gated `deploy`, between RM53 and RM54, the rows for the two Vapor files.
- **`tasks/roadmap-pre-alpha-fast-follow.md` § *RM20: Data-bound generation*** takes a dated findings line if the new guidance moves a limb of `first-app-built`, as `studio-guidance.md` requires.
- **`tasks/roadmap-backlog.md`, row RM217, records that the conflict-revert flash is documented and not built, and row RM249 holds a deferred probe of flash classes.** This build removes RM217 and that part of RM249 (D14).

## Current state

Each line says what the code does today, then what this build does to it.

- **A resource's entry, `StoreEntry` in `packages/resources/src/frontend/types.ts`, holds `value`, `meta` and `error`.** Adapted: `error` is renamed `readError`, and it gains `writeError`. It is the model the rest follows.
- **A read of an entry inside a component subscribes, and the component's unmount lets go** (`create-nebula-client.ts`, `trackRead`). Carried over, and a query joins it (DI2).
- **`QuerySubscription.resourceIds` is `string[]`, `[]` before the answer, and its refusal is `error`.** Adapted (DI13). `store.query` is built on it.
- **`permissionAt` answers a permission or `null`.** Adapted (DI3). `grep -rn permissionAt packages/resources/src apps website/docs` lists every reader: the docs, the platform's `AGENTS.md`, tests, and one caller in Studio.
- **Studio's modals, the About form and the account page's list are already in this file's shape,** as of commit 76d1a72. The About form is DI5's model.

What 76d1a72 left in Studio for this build:

- the profile form in `App.vue` still fills its fields through a `watch` on `profileOpen` and the profile, the one copy-in form not yet in DI5's shape;
- `openChatThread` and `openServedBuilds` (B1);
- `aboutPermission` in `App.vue` adds `?? null` over `permissionAt` (DI3).

`87f1128` then had Studio's modals open through `showAsModal`, so that Escape closes them. DI19's `Modal` replaces it.

Everything else in § *Design intent* is missing.

## Design intent

### What a page reads

- **DI1. A query's result is a value in the store.** A component reads it by its descriptor and gets one reactive object. It is spelled `store.query(descriptor)`. Use it wherever the result goes on the page, and the handle only when nothing goes on the page or the result needs handling before it does.
  ```html
  <div v-if="deals.readError" class="alert alert-warning">{{ deals.readError.message }}</div>
  <div v-else-if="!deals.ids" class="skeleton h-24"></div>
  <p v-else-if="deals.ids.length === 0">No open deals.</p>
  <ul v-else>
    <li v-for="id in deals.ids" :key="id">{{ store.resources.Deal[id].value.title }}</li>
  </ul>
  ```
  - **`ids` is `undefined` until the whole result is held,** then an array, empty for no results. The object is reactive, so a template or a `computed` that reads `ids` runs again when the result changes.
  - **`readError` holds the `PermissionDeniedError`** when the mesh node refused the query, or the person later lost `read`. `ids` is `undefined` whenever `readError` is set. A later grant does not bring the result back while the query is held. The person reloads, or the page mounts the list again once the store has let the query go.
  - **The `readError` branch shows the refusal and offers to ask for access,** as `api-reference.md` § *Show the refusal, and offer to ask* teaches. That section is rewritten to this object. The ask stays the page's own markup, as it is today: the page names who can grant access, found by climbing the tree from the refused node, and how the ask travels is the app's. § *Beyond this task* has the button that could do this for every app.
  - **The store keys the object by the query's canonical hash,** which `subscribeQuery` already computes. So a descriptor written out in a template is the same query on every render.
  - **`query` becomes a reserved name on the store,** beside `resources` and `at`. `api-reference.md` § *Reserved state paths* says so.
  - **Studio's two queries move to it.** `openServedBuilds` becomes a read. `openChatThread` does work when the first answer arrives, which becomes a `watch` on `ids`.
- **DI2. Reading the query is what subscribes, and the component's unmount lets go,** as for an entry. A page writes no dispose.
  - **C1.** `trackRead` can count a query by a string key the way it counts an entry. Checked by reading: it keys by string, and the hash is stable. Not yet true: its `HeldHandle` type requires a `snapshot` Promise, and a query's handle has `ready`. The reactive object is also new code, since `trackRead` holds a subscription and produces no value.
  - **A descriptor that changes lets go of the old query, where Vue tells the store the reader stopped reading it** (C6). Where it does not, the old query is held until the reader's scope ends (D26). A list with a filter box then holds each query it has shown until it unmounts.
  - **C6.** Vue tells the store when a `computed` or a template stops reading a key. Unchecked, and nothing found in Vue does it. Phase 1 measures it for each kind of reader. A reader it fails for holds its old query until its scope ends (D26).
- **DI3. `permissionAt` answers `undefined` until this tab holds the tree,** which includes the time before the first token. `null` then means the person holds nothing at the node, or the tree has no such node.
  ```html
  <div v-if="permission === undefined" class="skeleton h-8"></div>
  <button v-else-if="permission === 'admin'" class="btn">Settings</button>
  ```
  Studio's `aboutPermission` drops its `?? null`, and `mayWriteAbout` and `aboutFormOpens` take `undefined`.
- **DI12. A refused read is `readError`, on an entry and on a query's object.** `StoreEntry.error` is renamed, so an entry holds `readError` and `writeError` side by side, and both can be set at once. The rename covers the store, its tests, the docs and Studio.
- **DI13. The handle agrees with the store.** `QuerySubscription.resourceIds` reads `undefined` before the answer, and its `error` is renamed `readError`. A reader then learns one meaning for each, whichever of the two it holds. Its readers change with it: Studio's `App.vue`, the query examples in `coding-your-ui.md` and `api-reference.md`, and tests.
  - **C3.** A generated app built before this lands fails its next build's type check where its `<script setup>` reads `.error`. Unchecked. A read of `.error` in a template gets no type finding, since the build's check types `<script setup>` only. DI17's toast is what covers that read.
- **DI4. Every loading value shows a skeleton, in our pages and in the taught examples.** The `undefined` branch of each `v-if` chain renders daisyUI's `skeleton`. `coding-your-ui.md` § *Loading and first paint* gains the query and the permission beside the entry. Its entry patterns gain a `readError` branch ahead of the skeleton, since a refused entry has no `value` and today shows as loading for good.
- **DI9. A page's own `computed` needs nothing new.** Vue's `computed` takes a function, so it can branch: `computed(() => deals.ids?.map((id) => store.resources.Deal[id]))` is `undefined` while the list loads. Once everything the store hands out is a value, a `computed` over it is a value too.

### What goes wrong

- **DI6. The store holds a list of toasts, and a component of ours shows them** (Larry, 2026-12-07, from a Svelte component of his). `store.lmz.toasts` is an array, empty when nothing is wrong. Anything on the page can add to it with a plain `push`. Each entry is an object:
  ```ts
  store.lmz.toasts.push({ message: 'Could not save the deal.', color: 'error' });
  // color: 'info' | 'success' | 'warning' | 'error', daisyUI's own word for an alert's kind
  // timeoutMs: left out, the toast stays until the person clears it
  // reload: true, the toast shows a button that reloads the page (DI18)
  ```
  - **One component renders the list,** in daisyUI's `toast` container, each entry as a daisyUI `alert`. It removes a toast when the person clears it, or when its `timeoutMs` runs out.
  - **It maps each `color` to its whole class name,** `alert-error` and so on, since Tailwind finds only class names written out in full.
  - **The component and one install function are a new package, `@lumenize/ui`** (D11, D18). It is private and `UNLICENSED`, as `@lumenize/resources` is, and it depends on `vue` and on `@lumenize/resources` for the store. The seed's `main.ts` calls the function in one line. It sets DI10's handler, and it mounts the list in a container of its own beside `#app`. So a generated app gets both with no line of its own, and a throw in `App.vue`'s own render still shows.
  - **`@lumenize/ui` is the home for any component of ours that Studio and a generated app both use.** It starts with the toast list, its install function and DI19's `Modal`. It gains a component when our pages and a generated app both need the same one. Studio imports it from the workspace, and a generated app from the copy in its build image.
  - **The build image copies it in.** The container's `Dockerfile` copies each `@lumenize` package a generated app imports, and the root `.dockerignore` lets each through, so both gain a line for `packages/ui`.
  - **Nothing that imports the Client or the store loads `@lumenize/ui`.** The dependency runs one way, from `ui` to `resources`. The store's factory draws nothing today: every use of `document` or `window` in `create-nebula-client.ts` sits behind a `typeof` check, and it imports no DOM renderer. That stays so.
  - **A fix to the component arrives in every app at its next build,** since the package is copied into the build image. The line in `main.ts` does not: a scaffold file is written once, so an app seeded before this lands has neither the toasts nor the handler.
  - **C4.** Tailwind finds the class names the component writes. Unchecked. The seed's `style.css` names no source beyond its own tree, and the package sits under `node_modules`, so it probably needs an `@source` line for `@lumenize/ui`. Studio's does too, since `packages/ui` is outside Studio's own tree.
- **DI15. The component removes a toast by identity, never by index.** A timer and the clear button can both remove entries, and an index goes stale as soon as an earlier toast leaves. The component removes the entry it rendered, and an entry needs no id field. The store does not hand back the same object for a toast once an earlier one leaves: `wrapperCache` in `create-nebula-client.ts` keys a wrapper by its path, and the path holds the array's index. So the component compares the objects beneath the wrappers. A check the phases carry: with three toasts, the first leaves and then the second is cleared, and the third stays.
- **DI11. A refused store write adds a toast and marks its entry.** The entry holds the refusal as `writeError` until its next write lands, so a page colours whatever area it chooses: `:class="{ 'bg-error/10': deal.writeError }"`. The page picks the area, so the store needs no map to elements.
  - **The toast is added through the hook that `flash` is today,** whose body in `create-nebula-client.ts` has the store. `conflict-outcome.ts` calls it with a type, an id and a class name only. It calls it at a commit and at a lost conflict, which add nothing here, and not at a timeout, a stale ontology or a parked conflict. So the hook is renamed and widened: it takes the Error, and the engine calls it for a store write only, at every end D12 names.
  - **The flash design goes whole** (D14). That is `api-reference.md` § *Default flashes*, `resources.md` § *Custom flash visuals*, the `flashClass` and `flashDuration` options and the `lumenize-commit-success` and `lumenize-conflict-revert` class names. A write that landed shows nothing, as today.
  - **A write the page awaits adds neither.** `client.resources.transaction()` rejects to its caller (ADR-026), so DI5's Save shows its own message, and a toast would say it twice.
  - **Every end of a write that did not commit adds both, but a lost conflict** (D12). A lost conflict adds neither: the field shows the other person's value, and nothing is wrong. Each of these adds a toast and a `writeError`:
    - a refused permission, and a failed validation;
    - retries that ran out, and a deleted resource;
    - a timeout, a send that failed, and a catch-up that brought back no copy of the refused resource;
    - a stale ontology, whose toast carries `reload: true`;
    - a Client that stopped after its catch-ups kept failing (DI10 of a-tab-is-caught-up-to-one-moment), whose toast also carries `reload: true`, once for the page. The store adds it when `store.lmz.connection.stoppedWith` holds an `OutOfSyncError`, the value that file's D16 puts there;
    - a conflict parked for a person, whose toast says a change is waiting (DI18).
  - **`writeError` is the Error the write ended with** (D20). A template tests it the same way whichever Error it holds.
    - **An op the mesh node refused holds a `TransactionRefusedError` with this entry's fate alone.** It is the class an awaited write already rejects with, so a refused write is one Error either way. Its `resources` holds the one resolution, with its `kind` and fields, such as `nodeId` and `permission` for a refused permission.
    - **An end that failed the whole transaction holds that transaction's own Error.** Such an end has no fate for one op, and no `kind` names it. A timeout holds a `TimeoutError`, and a stale ontology an `OntologyStaleError`. A send that failed holds the Error it failed with, and a Client that stopped holds the Error it stopped with.
  - **The `message` of a `TransactionRefusedError` becomes a sentence a page can show.** Today it reads `Transaction refused: <id> <kind>`. The toast shows the same sentence. It names the kind of refusal and no id, which is what lets DI14 skip a repeat.
  - **The toast for an end that failed the whole transaction is a sentence of the platform's own,** one for each kind of end. That Error's `message` is not the platform's to word, and it can name an id: a catch-up that brought no copy says which resource.
- **DI10. An Error that Vue hands the app's handler adds a toast that must be cleared.** DI6's install function sets `app.config.errorHandler`. Studio's `main.ts` calls it, and so does the seed's. Vue calls it for a throw in a render, in `setup`, in a watcher and in an event handler.
  ```ts
  store.lmz.toasts.push({ message: 'Something on this page broke.', color: 'error', reload: true });
  console.error('[lumenize] uncaught', err);
  ```
  - **The handler logs the Error too.** Once a handler is set, Vue logs nothing itself (`handleError` in `runtime-core` returns after calling it). The console line is what DI7 reads.
  - **The seed's `main.ts` imports `nebula.ts` for the store.** Today it does not, and `nebula.ts` says why: the seed boots with no client, so the image can check vite without the factory. The phase that adds the import keeps that check passing.
  - **Studio's page builds its store the same way** (Larry, 2026-12-07: every app gets a store). Today `App.vue` calls `createNebulaClient` in `connect()`, after it mounts. That call moves to a module Studio's `main.ts` imports, as the seed's `nebula.ts` is. It runs only on a scope's host, as `connect()` checks today. So a throw before Studio connects still shows.
  - **The sign-in pages are left out** (D19). `auth/main.ts` installs nothing.
  - **The toast offers a reload** (DI18). After a throw the page may be half-drawn, and a reload is the way forward.
  - **C2.** A Vapor app calls `app.config.errorHandler` for a throw in a component's render. True by reading Vue's source as this repo pinned it on 2026-12-07, where a Vapor render goes through `callWithErrorHandling`. Not exercised, and the pin will have moved to the release current when this build starts. This build's first check exercises it under `createVaporApp`: one throw at first render, and one in an update.
- **DI14. The platform's own toasts do not repeat.** Both of its sources can add the same toast many times before the person clears the first, and these toasts stay until cleared, so the stack would cover the page:
  - DI10's handler runs once for each throwing component. A component in a `v-for` over 50 rows adds 50 at once, and again on each re-render.
  - DI11's refused write repeats while a person keeps typing in a field they may not edit. `debounce.ts` sends after a quiet second, and at least every three seconds.

  So both add nothing when a toast with the same `message` and `color` is already in the list. For that to work, a message of the platform's names the kind of failure and never a row, an id or a typed value: "You cannot edit this deal.", not "You cannot edit deal 42." The list stays a plain array, and an app's own `push` is not checked. The component also shows "Clear all" once the list holds more than a few. A check the phases carry: a component in a list throws on every row, and the page shows one toast.
- **DI17. A refused read that nothing on the page shows adds a toast** (D15). A page the model writes can leave out the `readError` branch, and it then shows a skeleton for good. So when a read is refused, and nothing has read that object's `readError` by the next tick, the store adds a toast. A page that shows the refusal in place has read it, and gets no toast. This holds for an entry and for a query's object, and DI14 covers a repeat.
  - **Its toast is a sentence of the platform's own,** such as "You cannot see part of this page." It is not `readError.message`, since a `PermissionDeniedError` names its node by id, and DI14 needs a message that names none.
  - **C5.** The store's proxy can tell that `readError` was read on one entry or one query's object. Unchecked.
- **DI18. A toast can carry an action beyond its close, and reload is the first** (D17). `reload: true` is plain data, and the component draws the button and reloads the page. A later action gets a named field of its own when all of these hold:
  - **The platform raised the toast,** from one of its own sources, so every app meets it with no line of its own.
  - **The action needs nothing from the app.** A reload is the same in every app, so the toast stays plain data and the component does the work.
  - **Without it the person is stuck.**

  The `human-in-the-loop` verdict parks a conflict for a person to settle, and it does not pass. Which form opens, and on which resource, is the app's. It would need a callback or a form on the toast. Its entry can hold the parked conflict as a value instead, beside `writeError`, and the page mounts its form by `v-if` on that value. The toast then only says a change is waiting. This build does not add that value.
- **DI7. A scenario fails on a page error it did not declare.** The harness fails a scenario at its end on a `pageerror`, or on a console line that starts `[lumenize] uncaught`, from any page the scenario opened. Today `instrumentedPage` in `harness/lib/browser.ts` listens on its one page, and some scenarios never call it. So the launcher listens on every browser context, and `drive.ts` runs the check. A scenario lists the ones it expects:
  ```ts
  expectedPageErrors: [/scope-deleted/],
  ```
  - **It does not gate on every console error.** A browser logs a line for each 401 and 404, and most captures hold some.
  - **It also fails on a platform toast the scenario did not declare** (D27). Each of the platform's own sources logs a line that starts `[lumenize] toast` when it adds a toast, with the toast's `message`. That is DI10's handler, DI11's hook, DI17's refused read and the stop's toast. A toast that DI14 skips as a repeat logs nothing. The same listeners hear the line, so a toast on a page the scenario closed early still counts. An app's own `push` logs nothing and is not checked. A scenario lists the toasts it causes on purpose:
    ```ts
    expectedToasts: [/You cannot edit/],
    ```
  - **The gate is what finds a toast added in error on Studio's pages.** One case it is there for: a `readError` branch nested under a value that loads later, such as `v-if="permission !== undefined"`, is not read by the next tick, so DI17 toasts although the page shows the refusal. DI4 teaches the `readError` branch first, and the gate names a Studio page that breaks that.
  - **Its phase starts with a sweep that only records,** to size what existing scenarios already log.
- **DI8. A function a template reads returns `null` for input it cannot use, and does not throw** (D16). A `computed` that throws removes its whole component: `new URL` on an address with a space blanked Signup's form. `null` keeps `undefined` to one meaning, not here yet, wherever a template looks. `scopeHost` in `view-state.ts` is the model. It returns `undefined` today for an address no host can spell, and changes to `null`. Its callers read it as `appHost ?? 'Not a valid address'`, which holds for either. The platform's guidance says the rule once, in `apps/nebula/platform/AGENTS.md`.

### A form with Cancel or Later

- **DI5. A form with Cancel or Later copies in and commits one transaction** (Larry, 2026-12-07). Later is a Cancel on a form the page opened unasked, as Studio does to ask for an app's name. `coding-your-ui.md` § *Forms: explicit save* is rewritten to this shape, and Studio's About form is its model:
  - its parent mounts it by `v-if` on a loaded entry, which it takes as a required prop;
  - it copies the fields into its own refs in `setup`;
  - Save sends one transaction across every field, naming the version the form copied from (DI7 of [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md)), so the store refuses a Save over someone else's change by its ordinary conflict path;
  - Cancel or Later unmounts it and writes nothing.

  A form with neither button keeps binding `v-model` to the store. Studio's profile form moves to this shape. DI16 says what its Save does when someone else saved first.

- **DI16. The docs teach one way to meet a write conflict for each kind of input** (Larry, 2026-12-07). Both go in `coding-your-ui.md`, a few lines each, and point at `resources.md` § *Per-resource behavior* for the rest:
  - **A field bound with `v-model`.** A short field, such as a title, takes the server's value, so it shows the other person's edit. A prose field is `@longform`, which merges both edits. The page writes nothing for either. § *Concurrent edits and long-form text* is rewritten to say so.
  - **A form with Cancel or Later.** Its Save names the version the form copied from. When someone else saved first, the form says so and keeps what was typed. A second Save replaces their change, and Cancel keeps it. Studio's About form does this today.
  - **The form's second Save names the refusal's `latestMoment`** (DI7 of [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md)). Studio's form reads the newer version today with a helper of its own, `conflictingVersion`, which looks inside `TransactionRefusedError.resources` for a snapshot. The taught form reads the one field, and Studio's helper goes.
  - **A handler's own merge and `human-in-the-loop` stay in `resources.md`,** as the cases an app meets later. They are not taught as a default.

### A modal a person closes

- **DI19. `@lumenize/ui` holds `Modal`, the component for every overlay a person closes, and Escape closes it** (Larry, 2026-12-08). Chromium sends Escape only to a `<dialog>` opened by `showModal()`. One opened by its `open` attribute, or by daisyUI's `modal-open` class, ignores the key. That is the form a model writes unprompted. Studio's modals were in that form until `87f1128` gave them `showAsModal`, a helper in Studio's `src/modal.ts`. The component is that helper with the markup around it:
  ```html
  <Modal v-if="aboutOpen" @close="closeAbout">
    <div class="modal-box">…</div>
  </Modal>
  ```
  - **It renders daisyUI's `<dialog class="modal">` around its slot, and opens it with `showModal()` once it is in the page.** Its parent mounts it by `v-if` on what the URL says, so it takes no `open` prop. It is called `Modal` (D23).
  - **It emits `close` when the person closes it,** by Escape or by a button inside a `<form method="dialog">`. Its parent answers by taking the overlay's parameter out of the URL (ADR-017). Studio's parent calls `navigate`. A generated app has no `navigate`, so its parent makes the move the platform's `AGENTS.md` asks of an overlay.
  - **A page that takes a `Modal` away fires no `close`,** so the parent's handler runs only when the person closed it. Chromium 145 showed this in the probe that [our-own-pages-are-pure-vapor.md](our-own-pages-are-pure-vapor.md) § *Build notes* records.
  - **It is written `<script setup>` with no `vapor`, as every component of Studio's is.** Each app's build then compiles it as it compiles its own components. Studio's `features.vapor` compiles it as Vapor. A generated app compiles it for the virtual DOM until [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md) turns `features.vapor` on there too. `Modal`'s source does not change when that lands. A component inside the app's own tree has to match the app, or it brings `vaporInteropPlugin` and both runtimes. The toast list is the other case: DI6 mounts it as an app of its own, so it is written `<script setup vapor>`.
  - **C7.** An app's `vue()` plugin compiles a `.vue` file it imports from `@lumenize/ui` as it compiles its own. Unchecked. Studio reads the package's source from the workspace, and a generated app reads it from `/node_modules`.
  - **A wait that no person closes keeps its `open` attribute** and does not use the component, as Studio's `HostWait` does.
  - **The conflict modal `resources.md` teaches stays as it is.** It already opens with `showModal()`, and it settles a `human-in-the-loop` verdict, which DI16 leaves in `resources.md`.

## Constraints

- **ADR-026** binds a Client's methods to resolve or reject. A value in the store is not a method's answer, so DI1 breaks nothing there. `subscribeQuery` stays a method and keeps to it.
- **`studio-guidance.md`:** a doc edit is a platform-layer change, so the embed is regenerated, and the docs ship as they are. A scaffold file is written once for each app, so a change to the seed does not arrive in an app that already exists.
- **`documentation.md`:** each new example is checked against a test under `apps/nebula/test/test-apps/baseline/`.
- **`mesh.md` § *Nebula reaches its resources the way an app does*:** Studio reads its chat and its served builds through the same `store.query` a generated app uses.
- **`ui-theming.md`:** a skeleton is daisyUI's own class. `audit:classes` is Studio's script and checks it in Studio's own files. It reads no generated app and no taught example.

## Beyond this task

- ⚠️ Design consideration: **a held query the page no longer shows could be dropped by when it was last read** (D26). That waits for the client-side cache, RM221 in `tasks/roadmap-backlog.md`: with it, a dropped query comes back by a catch-up from the cache, which is quick.
- **`client.scopes.expand` is a paged one-time read, and Studio's account page turns it into a list by hand.** This file leaves it a method. ⚠️ Design consideration: if a second page lists scopes, that read belongs in the store as a value too.
- **A query's roster handle** (`SubscriberListSubscription`) stays a handle. ⚠️ Design consideration: presence shown on a page is the same case as DI1.
- **Accessibility of the toasts** is deferred past this task (Larry, 2026-12-07).
- **The sign-in pages, served from the platform host, have no store** (D19). ⚠️ Design consideration: when one of them first reads from a store, it gets the install line too.
- **Later fields on a toast** (Larry, 2026-12-07). Each action is put to DI18's test when its time comes:
  - **Ask for access.** DI17's toast for a refused read is where it fits. Every page holds the tree, so the climb to who can grant is the same in every app, and it passes the test. It could later open a modal to write the ask.
  - **Start a chat about it.** For someone in Studio or on a `.dev` Star, the chat is with a coach in Studio's chat. For a tenant's person it is with the founder, in the chat every app will have by default, which is not designed yet. It fits the failures nobody expected, such as DI10's. It passes the test once that chat exists.
  - **A link to more information.** A field of its own beside `timeoutMs`, which opens in a new tab. It is plain data and not an action, so it needs no test.
- **Escape closes DI19's `Modal` while a form in it saves.** Chromium honors a prevented `cancel` for one Escape only, so a `Modal` cannot hold itself open. A Save the mesh node then refuses has no form left to show its message in, and an awaited write adds no toast (DI11). Studio's About form has this gap today. ⚠️ Design consideration: a form whose refusal arrives after it unmounted could add a toast.
- **A generated app has no `navigate`.** Each app writes its own move of the URL, as the platform's `AGENTS.md` asks. ⚠️ Design consideration: `ui-routing.md` expects a generated app to be the first to take Vue Router, and `Modal`'s `close` would then call the router.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | An error with no place on the page is a toast in `store.lmz.toasts`, which stays until cleared. A refused write also marks its entry (was Q3). | A fixed banner: too heavy for a refused write, which would then need a second convention. An error boundary around each view: covers only what the app remembers to wrap. A class the framework puts on the bound elements: Vue has no map from a path to them. |
| D2 | The list is `store.lmz.toasts`: daisyUI's name for the container, and the word the model knows. | `notices`: a word of ours. `alerts`: in a template an `alert` is already a box in the page's own flow. |
| D3 | A refused read is `readError` and a refused write is `writeError`, on a query's object as on an entry. | Keeping `error` for a read: it needed explaining beside `writeError`. One `error` with a kind: an entry can hold both at once. |
| D4 | `store.query(descriptor)` is added, and `client.resources.subscribeQuery` stays public beneath it (was Q1). A single resource already splits this way, between `store.resources` and the Client's own methods. | Replacing `subscribeQuery`: code that runs top to bottom wants a Promise to await, and the handle has uses of its own. |
| D5 | `permissionAt` answers as DI3 says (was Q2). | A `store.lmz.tree.loaded` flag beside an unchanged answer: each reader has to remember to check it first. |
| D6 | The platform's two sources of toasts skip one already in the list, and an app's own `push` is not checked (Larry, 2026-12-07). | A `store.lmz.toast()` function that skips a repeat for every caller: it replaces the plain `push` DI6 chose. |
| D7 | The handle's `resourceIds` and `readError` agree with the store's object (Claude, at Stage 1). | Leaving the handle at `[]` and `error`: a reader of both would learn two meanings for "not loaded", which Goal 3 removes. |
| D8 | A query's `ids` is `undefined` before the answer. | A `ready` Promise: it is always truthy in a `v-if`, and a template does not unwrap one. A boolean beside `resourceIds`: each reader has to remember to test it, and one that forgets still sees `[]`. |
| D9 | This stays one task file, gated `deploy` before the first invite (Claude, at Stage 1). Its phases run reads first, then failures, with DI7 in a phase of its own. | A second file for the toasts and `writeError`: both halves edit the same store files, docs and seed, and close on one regenerated embed, so a split would buy only an order. Fast-follow: the renames break code a generated app holds, which is cheapest before anyone outside has one. |
| D10 | A page's own `computed` is Vue's. | A `computed` of ours that catches a throw: DI10 and DI8 cover the throw, and Vue's own is the one the model is trained on. |
| D11 | The toast component and its install function live outside the store's factory, in code the build image copies in, called by one line in the seed's `main.ts` (Larry, 2026-12-07; was Q4). D18 names the package. | The store's factory mounts the list itself: it would be the first thing the factory draws, and it needs a DOM renderer in a module the Client's Node use loads. The seed's `App.vue`: the model overwrites it. The docs tell the model to place it: a line of the app's own. |
| D12 | Every end of a store write that did not commit adds a toast and a `writeError`, but a lost conflict, and `writeError` is an Error (Larry, 2026-12-07; was Q5). | A toast for a lost conflict too: several people typing in one field would stack toasts that stay until cleared, for something that is not a failure. Permission and validation only: a write lost to retries or a delete would again show nothing. The resolution object as `writeError`: a template would treat it unlike `readError`. |
| D13 | The docs teach one conflict pattern for a `v-model` field and one for a form, and the refusal's Error names the newer version in a field of its own (Larry, 2026-12-07; was Q9). | Leaving the patterns in `resources.md` alone: nothing there says which goes with which kind of input, and the taught form has no conflict handling. Teaching `human-in-the-loop` beside them: a third way where two cover what a page starts with. A helper in the docs like Studio's: capture code of the kind Goal 2 removes. |
| D14 | The reserved flash design is deleted whole, and its hook renamed (Larry, 2026-12-07; was Q6). | Keeping the green half reserved: a doc section and an option for one class that still does nothing. Keeping both beside `writeError`: the model would read a second way to show a refused write, and that one does nothing. |
| D15 | A refused read adds a toast when nothing on the page has read its `readError` (Larry, 2026-12-07; was Q7). | Always a toast: a page that shows the refusal in place would say it twice. No toast, with the docs carrying the branch: a forgotten branch stays a skeleton for good, and nothing says so. |
| D16 | A function a template reads answers `null` for input it cannot use (Larry, 2026-12-07; was Q8). | `undefined`, as `scopeHost` does today: a `computed` built on it would hand a template an `undefined` that does not mean wait, beside ones that do. Teaching only "do not throw": the model would pick either value, and pages would mix them. |
| D17 | A toast takes `reload: true`, and DI18's test decides each later action (Larry, 2026-12-07; was Q10). | No action, with a message that says to reload: the person has to know to use the browser's. A general `action: { label, run }`: a function held in the store, for cases nobody has yet. A field named for its cause, such as `humanInTheLoop: { callback, form }`: a callback is the capture code this file removes, and each new cause would need a field. |
| D18 | That code is a new package, `@lumenize/ui`, private and `UNLICENSED` (Larry, 2026-12-07). | `@lumenize/resources/ui`: the next shared component may touch no resource, and the name would then need explaining. It would also put a DOM renderer in a package that has none. `@lumenize/lumenize/ui`: no such package exists, and its name repeats the scope. |
| D19 | The sign-in pages, which `auth/main.ts` mounts, get neither the handler nor the toasts (Larry, 2026-12-07, at Pass 2). They hold no code of an app's, and read nothing from a store. A throw that blanks one still reds a scenario, since every component of ours has an element some test asserts visible. | A store on those pages: a page with no session cannot make a client, which would send the login page to log in. A handler there that only logs: the visibility checks already catch the blank, and the install function would gain a second shape. |
| D20 | For an op the mesh node refused, `writeError` is a `TransactionRefusedError` holding its entry's fate alone, with a message a page can show (Larry, 2026-12-07; was Q12). An end that failed the whole transaction holds that transaction's own Error, since it has no fate for one op (Larry, 2026-12-09). | A new class such as `WriteRefusedError`: a second name for one refusal. The typed Error for each kind: a template has no one class to test, and some kinds have no class. A `TransactionRefusedError` around a timeout or a stop: it would hold no resolution, or one with a `kind` no mesh node returns. |
| D21 | The form's second Save names the refusal's `latestMoment`, which is D13's field. D1 of [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md) decides the switch that adds it, and that file builds it (Larry, 2026-12-07; was Q11). | `newerVersions`, a map from a resource's id to the version someone else saved: a form that saves several resources holds a map, and the wire keeps versions beside moments. |
| D22 | `@lumenize/ui` gains a component that opens with `showModal()` and emits `close`, for every overlay a person closes, on our pages and in a generated app (Larry, 2026-12-08). | Docs alone, teaching `showModal()` and `@close`: the model writes the form Escape cannot close unprompted, and a line of guidance is one it can skip. A backlog row after this build: it would build Phase 7's plumbing for the package a second time. Exporting Studio's `showAsModal` as it is: each page would still write the `ref`, the class and the `@close` itself. |
| D23 | DI19's component is `Modal`, daisyUI's word for the box, as D2 took its word for the toasts, and this file calls an overlay a person closes a modal (Larry, 2026-12-08; was Q16). | `Dialog`: it names the element the component renders, and reads in a template much like that `<dialog>`. |
| D24 | Studio's profile form sends only the fields the person changed, and the last Save wins on a field two tabs both changed. No version check is planned (Larry, 2026-12-08; was Q13). `patchMyProfile` is already a merge patch that keeps a field left out, so this needs no change to Mesh. The Profile becomes a resource some day, and this is good enough until then. | Sending every field, as today: a stale form in a second tab overwrites a nickname the person changed in the first. A patch that names the Profile's `eTag`: a Mesh change with a refusal path, for a conflict only one person can cause against themselves. |
| D25 | `@lumenize/ui` exports a factory, `createLumenizeUi({ store })`, which returns the Vue plugin an app passes to `.use` (Larry, 2026-12-08; was Q14). It is the shape `createRouter` and `createPinia` have, which the model knows. | A plugin object, `lumenizeUi`, with the store in `.use`'s options: those options are loosely typed, so a forgotten store fails only at run time. `installLumenize`: no Vue plugin is named for the action. |
| D26 | A reader that Vue cannot report on holds its old query until its scope ends, as an entry is held today, and a reader Vue does report on lets go (Larry, 2026-12-08; was Q15). The cost is memory and a live subscription for each filter a list has shown. Dropping a query by when it was last read waits for the client-side cache, since a dropped query then comes back by a quick catch-up. | A timer that releases a key not read for a while: a `computed` that has not run again still shows its query, so the timer can drop what the page shows. Teaching pages to read a changing descriptor only in a `watchEffect`: a rule the model must remember, against D1. |
| D27 | A scenario fails on a platform toast it did not declare, as it does on a page error. The toast stays an overlay in daisyUI's `toast` container (Larry, 2026-12-09; was Q17). | No gate: a toast the platform adds in error on Studio's pages fails no scenario unless it covers a button. A strip in the page's flow that never covers the work: a click still lands, so a toast added in error is quieter than an overlay. It also needs each app's root layout to make room, which a model can overwrite, and on a page that scrolls it scrolls out of view. |

## Open questions

Q1 to Q12 were answered, and § *Decisions* has the answers. Writing the phases raised Q13 to Q15. Each is answered, as D24 to D26. D22 raised Q16, which is answered as D23. Stage 2 raised Q17, which is answered as D27. None is open.


## Phases

Each phase leaves `npm test` green and `npm run type-check` passing. A criterion that is a command was run on 2026-12-07 and says what it printed then. A criterion that needs the build's own work, such as a `/live` limb, arrives unverified. The local sweep is `drive.ts all`. It runs in full at Phase 2, Phase 7 and Phase 11. Phase 8 and Phase 9 run `drive.ts all --rerun --fast`, since every page loads the client code they change. The deployed pass runs at Phase 12. Every other phase runs the scenarios it wrote or touched, named in one `drive.ts` call.

Most limbs live in two new scenarios. Each is written in the first phase that needs it:

- **`store-answers-in-values` needs no container.** It signs in an owner and invites a member by real email, as `client-outcome` does. The member holds `read` at one node and nothing at another. It reads through a store over the scenario's own `NebulaClient`, and opens Studio in a browser where a limb needs a page.
- **`toasts-in-an-app` declares `needsContainer`.** For each limb it writes an `App.vue` and builds it, as `dev-star-follows-the-build` does. It then opens the `.dev` Star's page as the owner, or as a persona who holds `read` only, as `persona-tabs` opens one.

### Phase 1: the mechanisms the build rests on are measured first

**C2 is measured before anything is built on it.** A `chromium` test mounts components compiled as Vapor with `createVaporApp`, sets `app.config.errorHandler`, and records each call. One component throws in its first render. Another renders, then throws when a `ref` it reads changes. A second Vapor app, mounted in a container beside the first, is what DI6's container of its own relies on. The test says it runs in this lane because it measures Vue's runtime, and no page of ours throws on purpose. It sits beside the store's getter cases that [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md) runs under Vapor, so a run of that project after a Vue bump measures C2 again. The `chromium` project is not in `apps/nebula`'s `test` script.

**Then DI2's release is measured.** Today a read inside a scope is held until the scope ends. `q-computed-switch.test.ts` switches a `computed` from one id to another, and both ids are released only when the pane unmounts. DI2 asks more of a query: a descriptor that changes lets go of the old query while the component lives. No Vue 3.6 API is known to tell the store that a subscriber stopped reading a key, and `onEffectCleanup` does not run for a `computed`. A second test in the same project, under `createVaporApp`, looks for a mechanism that works for a `computed`, a `watchEffect` and a template read. It reads through `trackRead`'s own code, with an entry's key standing in for a query's hash.

- **Success criteria (capable of failing):**
  - The handler is called once for each throw, with the thrown Error.
  - With the handler set, the page records no `pageerror` across both throws, so no Error escapes past it.
  - The second app's element is still visible after each throw.
  - A control mounts the same components with no handler. The console then shows Vue's own line, which starts `[Vue warn]: Unhandled error during execution of`, so the throws are real.
  - If either throw does not reach the handler, the build stops here and the finding goes to Larry. DI10 rests on C2, so no later phase starts.
  - For each of the `computed`, the `watchEffect` and the template read, the old key is released after its input changes, while the component still renders. A key that any of them still reads is kept.
  - A reader with no mechanism that passes holds its old query until its scope ends (D26), and Phase 3 builds that for it.
- **Mutation note:** removing the line that sets the handler reds the first criterion. Leaving the `ref` unchanged reds the update limb, since nothing throws. A release on every re-run, whatever the run read, reds the criterion that keeps a key still read.

### Phase 2: a refused read is `readError`, and the handle waits with `undefined`

**DI12 and DI13 land with every reader.** Each store entry and read handle renames its `error` to `readError`, since D3 asks that of a refused read wherever it is held:

- `StoreEntry` in `frontend/types.ts`;
- `ResourceStoreEntry`, `ResourceSubscription` and `QuerySubscription` in `client-resources.ts`, with the internal records that feed them.

`QuerySubscription.resourceIds` becomes `string[] | undefined`. It reads `undefined` before the answer, and whenever `readError` is set. Studio's `about-form.ts` reads `readError`, and so do the docs, the platform's `AGENTS.md` and the tests. So does `aboutDisplay` in `apps/nebula/src/about-display.ts`, which reads the entry through a cast the type check cannot see. Its JSDoc and its test's fixtures move with it. Phase 3 and Phase 9 amend the `AGENTS.md` line on showing a refusal again, so this phase only renames in it.

- **Success criteria (capable of failing):**
  - `grep -nE "readonly error\?|^\s*error\?: Error" packages/resources/src/client-resources.ts packages/resources/src/frontend/types.ts` prints nothing. On 2026-12-07 it prints six fields, five in `client-resources.ts` and one in `types.ts`.
  - `grep -nE "\.error\b|error\?:" apps/nebula-studio-ui/src/*.ts apps/nebula-studio-ui/src/*.vue` prints only `UniverseView.vue`'s field, which holds a form's message. On 2026-12-07 it also prints three lines of `about-form.ts`, which read the entry through casts the type check cannot see.
  - `grep -nE "\?\.error\b|error\?: unknown" apps/nebula/src/about-display.ts` prints nothing. On 2026-12-07 it prints line 25, the cast.
  - ``grep -nE '\.error\b|`error`|resourceIds' website/docs/nebula/*.md apps/nebula/platform/AGENTS.md``, read by eye, shows no `error` taught on an entry or a handle. On 2026-12-07 it prints 20 lines in six files, `AGENTS.md`'s rule on showing a refusal among them.
  - `store-answers-in-values`: a handle read before its answer has `resourceIds` `undefined` and no `readError`. After `ready` it holds an array.
  - The member's query at the node they cannot read rejects `ready`. The handle then holds a `PermissionDeniedError` naming the node in `readError`, and `resourceIds` is `undefined`.
  - The owner removes the member's `read` at a node the member's live query reads. The handle's `readError` is then set, and `resourceIds` is `undefined` again.
  - **C3.** A `toasts-in-an-app` limb writes an `App.vue` whose `<script setup>` reads `.error` on an entry typed by the app's ontology. The Galaxy holds its build back from `.dev` with a type finding that names `src/App.vue`, the line and `Property 'error' does not exist`.
  - A second limb reads `.error` in the template instead. The build note records what it shows: no type finding, since the check types only `<script setup>`. Phase 9 adds what DI17 shows for it.
  - The full local sweep passes, since many scenarios read `resourceIds`.
- **Mutation note:** starting `resourceIds` at `[]` reds the before-answer limb. Keeping the old array on a lost `read` reds the revoke limb. Keeping `error` on `StoreEntry` as an optional alias reds C3's limb, since the finding then lacks `Property 'error' does not exist`.

### Phase 3: a query's result is a value in the store

**`store.query(descriptor)` lands as DI1 and DI2 say.** It hands back one reactive object for each canonical hash, holding `ids` and `readError`. A read inside a scope holds the query through `trackRead`, and the scope's end lets it go. A descriptor that changes lets go of the old query, by the mechanism Phase 1 found. A reader with none holds it until its scope ends (D26). `HeldHandle` stops requiring a `snapshot` Promise, so a query is held by its hash as an entry is held by its key (C1).

- **The object leaves the store once nothing holds it** and the grace period has passed. A later read then starts at `ids: undefined` and subscribes again. So a person granted `read` after a refusal sees the result once the view remounts, or the page reloads.
- **`query` joins `resources` and `at` as the store's own name** in each place that lists them. The proxy's `set` trap throws `InvalidArgumentError` on an assignment to it. The `initialState` filter skips it. `NebulaStore` gains a typed `readonly query`, so a wrong descriptor fails the type check.
- **`lmz` joins them in the code too.** The docs already reserve it, but today the `set` trap and the `initialState` filter in `create-nebula-client.ts` treat only `resources` and `at` apart. So `initialState: { lmz: … }` or `store.lmz = …` replaces the whole seed, and from Phase 7 that takes `toasts: []` with it. An assignment to `store.lmz` then throws `InvalidArgumentError`, and the filter skips `initialState.lmz`. A write beneath it, such as a `push` onto `store.lmz.toasts`, lands as today.

The docs move with it:

- `coding-your-ui.md` § *Data several people share: query it* reads `store.query`.
- `api-reference.md` gains `store.query` beside `subscribeQuery`.
- Each section that lists the store's own top-level names names them with no count. They are `resources`, `at`, `query` and `lmz`, and every other top-level name is the app's. The sections are `api-reference.md` § *Reserved state paths* and the row for it in that file's feature table, and `resources.md` § *Reserved state-path prefixes*.
- `api-reference.md` § *Show the refusal, and offer to ask* is rewritten to the object.
- The `AGENTS.md` line on showing a refusal names `store.query` and `readError`. Phase 9 amends it again.

Each new code block has an `@check-example` against `for-docs.test.ts`.

- **Success criteria (capable of failing):**
  - The taught query example writes no capture code (Goal 2): `sed -n '/^## Data several people share/,/^## Conditionals/p' website/docs/nebula/coding-your-ui.md | grep -nE "\.then|\.catch|onChange|onBeforeUnmount|Symbol\.dispose"` prints nothing. On 2026-12-07 it prints four lines: an import of `onBeforeUnmount`, the `onChange`, the `.then` and the dispose.
  - **C1, on the running system.** `store-answers-in-values` reads one descriptor through its store inside two `effectScope`s, each through a `watchEffect`, as a component's render reads it. A second client of the owner reads the query's roster with `subscribeQuerySubscribers`. The roster holds the first client while either scope lives, and still holds it after one scope stops. It drops the client once both scopes have stopped and the grace period has passed.
  - **A changed descriptor lets go, for each reader Phase 1 found a mechanism for.** For a reader with none, the limb asserts the opposite: the old query's roster keeps the client until the scope ends, and drops it then (D26). A `computed` reads `store.query` with a filter taken from a `ref`. When the `ref` changes, the old query's roster drops the client while the scope still lives, and the new query's roster holds it.
  - `ids` is `undefined` until the answer, then the ids. A `computed` over `ids` runs again when the owner creates a matching resource.
  - The member's `store.query` at the node they cannot read holds a `PermissionDeniedError` in `readError`, and `ids` is `undefined`.
  - **A refused query recovers on a new read.** The owner then grants the member `read` there. The member's scope stops, and the grace period passes. A new scope reads the same descriptor, and `ids` arrives.
  - Two descriptors built separately, with their filter's keys in a different order, return the same object.
  - An assignment to `store.query` throws `InvalidArgumentError`, as one to `store.at` does, and so does one to `store.lmz`. It is checked in the `frontend` project beside `store-views.test.ts`'s case for `store.at`, and the test says why it needs no running system: the proxy's `set` trap alone decides it. A store seeded with `initialState.query` still hands back its own `query`, and one seeded with `initialState.lmz` still holds its own `connection`.
  - `grep -n "Two top-level prefixes" website/docs/nebula/*.md` prints nothing. On 2026-12-07 it prints a line in each of `resources.md` and `api-reference.md`.
- **Mutation note:** letting go when the first scope stops reds the "still holds" limb. Removing the release on a changed descriptor reds that limb. Keeping the object once nothing holds it reds the recovery limb. Keying the object by the descriptor's `JSON.stringify` reds the key-order limb.

### Phase 4: `permissionAt` waits with `undefined`

**DI3 lands.** `permissionAt` answers `undefined` until this tab holds the tree, including before the first token. It answers `null` at a node where the person holds nothing, and at an id the tree does not hold. Studio's `aboutPermission` drops its `?? null`. `mayWriteAbout`, `asksForName` and `aboutFormOpens` read `undefined` as wait. `api-reference.md` § *`resources.permissionAt`*, `access-control.md`, the platform's `AGENTS.md` and `coding-your-ui.md` § *Gating admin-only UI* say so.

- **Success criteria (capable of failing):**
  - `grep -n "?? null" apps/nebula-studio-ui/src/App.vue` prints no line that reads `permissionAt`. On 2026-12-09 it prints line 400, which does.
  - **Before the token.** `store-answers-in-values` builds a client with no token. Asked at the member's node and at an id no tree holds, it answers `undefined` both times.
  - **After the token, before the tree.** A client that `connectDriver` builds holds its token from the start. Asked in the same tick it is built, before any frame can arrive, it answers `undefined` at both ids.
  - Once the tree has arrived, the owner gets `'admin'` at the root and the member gets `'read'` at their node. The member gets `null` at the node where they hold nothing, and anyone gets `null` at an id the tree does not hold.
  - `pages-ask-for-names` passes. It delivers a page's tree after its `_About`, which is the case `undefined` now covers.
- **Mutation note:** answering `null` while there is no token reds the first limb. Answering `null` once a token is held but no tree reds the second, which is the partial fix the first cannot see. Answering `undefined` for an id the tree does not hold reds the third.

### Phase 5: every loading value shows a skeleton, and Studio's queries are values

**DI4 lands on our pages and in the taught examples, and Studio's two queries move to `store.query`.** `openServedBuilds` becomes a read in the template. `openChatThread`'s work on the first answer becomes a `watch` on `ids`. Both functions go with their close functions, and the swallowed rejection of B1 goes with them. Every `v-if` chain in Studio over an entry, a query's object or `permissionAt` renders daisyUI's `skeleton` in its `undefined` branch. The build notes list each chain, found by reading every template that reads the store. `coding-your-ui.md` § *Loading and first paint* gains the query and the permission beside the entry, and a `readError` branch ahead of each skeleton. Step 3 of the platform's `wire-a-view` skill teaches the same chain: the `readError` branch first, then the skeleton.

- **Success criteria (capable of failing):**
  - `grep -n "function openChatThread\|function openServedBuilds" apps/nebula-studio-ui/src/App.vue` prints nothing. On 2026-12-09 it prints lines 111 and 144.
  - `grep -n "readError" apps/nebula/platform/skills/wire-a-view/SKILL.md` prints step 3's line. On 2026-12-07 it prints nothing.
  - **Goal 1, on the running system.** `store-answers-in-values` opens Studio on a workspace whose chat holds posts. With `holdFrames` it holds the first frame that answers the chat query, and every frame after it on that socket, so their order is kept. A timer releases them after a few seconds, since no second answer is being ordered here. While it holds, the chat shows a `skeleton` and not its empty state. After the release the posts show.
  - **`holdFrames` gains a stall mode for this.** Today `holdFrames` in `harness/lib/browser.ts` holds only the frames its `hold` predicate matches, and lets every other frame through. Its only timer starts when the socket opens. In the new mode, the first matching frame starts the hold. From then on it holds every frame in that direction, and a timer started at that frame releases them in order. It records `heldMs` from that frame.
  - The limb asserts that the hold held a frame, was released by its timer, and held for at least the time it set, as `live-scenarios.md` asks of a hold a timer releases.
  - `npm run audit:classes -w apps/nebula-studio-ui` passes.
  - `four-party-chat`, `rounds-as-they-land` and `build-reaches-every-studio` pass. They open Studio's chat and its served builds.
- **Mutation note:** making the chat's empty-state branch test `!ids?.length` reds the hold limb, since a held list then shows as empty.

### Phase 6: a form with Cancel or Later copies in and meets a conflict

**DI5 and DI16 land.** The taught example in § *Forms: explicit save* is an inline form with no overlay, since `Modal` arrives in Phase 7, and Phase 7's section on `Modal` shows the same form inside one. Studio's `AboutForm.vue` reads the refusal's `latestMoment` (D21), which [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md) added, and `conflictingVersion` leaves `about-form.ts`. Studio's profile form becomes a component of its own. Its parent mounts it by `v-if` on the loaded profile, it copies the fields in `setup`, and its Cancel writes nothing. Its Save stays a merge patch with no version, and sends only the fields the person changed (D24). It compares each field with the value `setup` copied, and leaves an unchanged one out of the patch, which `patchMyProfile` then keeps. `coding-your-ui.md` § *Forms: explicit save* is rewritten to DI5's shape, with the About form's handling of a conflict. § *Concurrent edits and long-form text* says what a `v-model` field does, as DI16 says. The `wire-a-view` skill's step 1, and its line describing § *Forms: explicit save*, teach DI5's shape in place of a draft under `store.ui`.

- **Success criteria (capable of failing):**
  - `grep -rn "conflictingVersion" apps/nebula-studio-ui/src` prints nothing. On 2026-12-07 it prints three lines.
  - `grep -n "store\.ui" apps/nebula/platform/skills/wire-a-view/SKILL.md` prints nothing. On 2026-12-07 it prints step 1's line.
  - A `store-answers-in-values` limb opens the About form in two of the owner's tabs, and the first saves a name. The second then saves, shows the message that someone else saved first, and keeps what was typed. Its second Save replaces the first tab's name, as read back from the store.
  - A limb opens the profile form, presses Cancel, and the profile is unchanged.
  - A limb opens the profile form by URL before the profile has arrived. The fields fill with the stored values.
  - A limb opens the profile form in two tabs of one person. The first saves a new nickname, and the second then saves a new full name. The profile holds both (D24).
  - Each code block of the rewritten sections has an `@check-example`.
  - `grep -n "<dialog\|showModal" website/docs/nebula/coding-your-ui.md` prints nothing. On 2026-12-09 it prints nothing, and it stays so: the taught form is inline here, and Phase 7 shows it inside `Modal`.
- **Mutation note:** keeping the moment the form first named reds the second-Save limb, since the store refuses it again. Mounting the profile form before the profile arrives reds the by-URL limb. Sending every field from the profile form reds the two-tab limb, since the second tab's old nickname overwrites the first's.

### Phase 7: every page with a store has the toasts and the handler, and every overlay a person closes is a `Modal`

**`@lumenize/ui` lands with the toast list and its install function (DI6, DI15, DI18). Studio's `main.ts` and the seed's both call it (DI10). DI19's `Modal` lands in it too, and Studio's modals move to it.**

- **The package.** It is a workspace under `packages/ui`, private and `UNLICENSED`, and depends on `vue` and `@lumenize/resources`. The package exports `createLumenizeUi({ store })`, which returns a Vue plugin (D25). The seed's line reads `createVaporApp(App).use(createLumenizeUi({ store })).mount('#app')`, once generated-apps-are-pure-vapor has moved the seed to `createVaporApp`. A call that leaves out `store` fails the type check.
  - D25's guard is checked in Studio: `createLumenizeUi({})` written in Studio's `main.ts` reds `npm run type-check`. The build reads `sfc-check` to learn whether a generated app's build types its `main.ts`. If it does not, the build note says that D25's guard holds in Studio only.
  - Its `tsconfig.json` is what puts it in the type check at all: `scripts/type-check.sh` skips a package with none, and says nothing.
  - It takes `vue-tsc` and `typescript` as devDependencies, since the script uses `vue-tsc` only for a package that declares it.
  - Studio's `package.json` gains `"@lumenize/ui": "*"`, and `package-lock.json` lands in the same commit.
- **The toast list is written `<script setup vapor>`, and the plugin mounts it with `createVaporApp` in a container of its own.** Studio's page is a pure Vapor app, and an ordinary component would put the virtual-DOM renderer back in its bundle, which `check-vapor-dist.mjs` refuses. Its map from `color` to class is written as literal class names. Studio's `audit:classes` and `apps/nebula`'s `audit:vapor` read `packages/ui/src` as well as Studio's source. Today each reads only `apps/nebula-studio-ui/src`.
- **`store.lmz.toasts` takes a plain `push`.** The store's seed gains `toasts: []` beside `connection` and `profiles`. A write under `lmz` already lands as any write does, since the `set` trap treats only the store's own names apart. So the push needs no new path. `api-reference.md` § *Reserved state paths* says such writes are dropped, and that sentence is corrected: an app writes under `lmz` only by a `push` onto `store.lmz.toasts`, and profiles stay read-only through the store.
  - **Every platform source adds its toast through one internal function of the store's,** which DI14's repeat check and D27's line both live in. It skips a toast whose `message` and `color` are already in the list. Otherwise it pushes the toast and logs `[lumenize] toast <message>` with `console.warn`. It sits in `@lumenize/resources`, beside the store, since DI10's handler in `@lumenize/ui` and Phase 8's hook both call it, and the dependency runs from `ui` to `resources`. A limb that causes a toast on purpose declares it in `expectedToasts` once Phase 11 lands.
  - Each place that lists what `lmz` holds names `toasts` beside `connection` and `profiles`. They are the feature table of `api-reference.md`, both of its sentences on `store.lmz.*` in § *Reserved state paths*, the `store` row of its table for `createNebulaClient`, and `resources.md` § *Reserved state-path prefixes*.
- **Studio's store is made where `main.ts` can hand it to the plugin** (DI10). A module that `main.ts` imports calls `createNebulaClient` on a scope's host, and `App.vue` reads the client from it. `onHostDeleted` is read only when the client is made. So the module passes a closure that calls the handler `App.vue` sets in `onMounted`. Until then the closure calls `leaveTo(platformUrl('/'))`.
- **The seed's `main.ts` imports `nebula.ts`.** The header of `nebula.ts` is rewritten, since the seed's page now has a client. `gen-scaffold.mjs` regenerates `scaffold-seed.ts`.
- **Both stylesheets name the package's source for Tailwind (C4),** since Tailwind scans only its Vite root. Studio's `style.css` gains `@source "../../../packages/ui/src";`. The seed's gains `@source "../../node_modules/@lumenize/ui/src";`, since the image keeps its packages at `/node_modules`, above `/workspace`, and has no link to them under it. The seed's also gains `@source not "../dist";`, so a build does not scan the last build's bundle (corrected in the build, § *Build notes*).
- **The image copies the package in.** The container's `Dockerfile` gains a COPY pair for `packages/ui`, and the root `.dockerignore` gains a `!` pair.
- **The dependency audit names the package.** `scripts/audit-dep-direction.mjs` keeps a rule per importing package, such as `{ from: 'packages/resources', forbidden: ['apps/'] }`. `packages/ui` joins the forbidden list of `packages/mesh` and of `packages/resources`, and gains a rule of its own forbidding `apps/`. `mesh.md` § *Package dependency direction* names `@lumenize/ui`.
  - **The audit reads `.vue` files too.** Today its `sourceFiles` collects only names matching `/\.(m?[jt]s|tsx)$/`, and `packages/ui`'s code is mostly `.vue`. It takes each `<script>` and `<script setup>` block through `parse` from `vue/compiler-sfc`, which the tree already holds, and scans it with the same visitor. It prints how many `.vue` files it read.
- **The guidance says how a page adds a toast.** The platform's `AGENTS.md` says the line in `main.ts` and the `@source` line in `style.css` stay. `coding-your-ui.md` gains a short section on toasts, checked against `for-docs.test.ts`.
- **DI19's `Modal`.** The package exports it beside the plugin (D23), written `<script setup>` with no `vapor`.
  - Studio's Profile, transcript, About and Create an app take it in place of their `<dialog>`, and `src/modal.ts` goes.
  - The platform's `AGENTS.md` line on the URL says an overlay a person closes is a `Modal`. Its line on imports names `@lumenize/ui`.
  - `coding-your-ui.md` gains a short section on `Modal` beside the one on toasts, checked against `for-docs.test.ts`.

- **Success criteria (capable of failing):**
  - `grep -n "packages/ui" apps/nebula/container/Dockerfile .dockerignore` prints a COPY pair and a `!` pair. On 2026-12-07 it prints nothing.
  - `npm run type-check` checks `packages/ui` with `vue-tsc`: a type error put in the component reds it.
  - `npm run audit:dep-direction` passes. A relative import from `packages/resources/src` into `packages/ui/src` reds it. So does an import of `@lumenize/ui` from `packages/mesh/src`, and an import of Studio's source written in the `<script setup>` of `Modal.vue`.
  - **C4.** Studio's built CSS holds `alert-success` and the list's placement class, such as `toast-end`. Only the toast list writes them: on 2026-12-07 no file under Studio's `src` or the seed's does. The CSS of a build-box build of the seed holds them too.
  - `check-vapor-dist.mjs` exits zero on Studio's `dist` with the toast list and `Modal` in it.
  - `grep -n "toasts" website/docs/nebula/api-reference.md website/docs/nebula/resources.md` prints a line in each place that lists what `lmz` holds. On 2026-12-09 it prints nothing.
  - `grep -rn 'showAsModal' apps/nebula-studio-ui/src` prints nothing. On 2026-12-08 it prints eight lines.
  - `grep -n '<dialog' apps/nebula-studio-ui/src/*.vue` prints only `HostWait.vue`'s line. On 2026-12-08 it prints five lines.
  - `escape-closes-dialogs` passes, so Escape still closes each of Studio's modals and takes its parameter out of the URL.
  - **C7, on the running system.** A `toasts-in-an-app` limb builds an `App.vue` that shows a `Modal` while the URL holds a parameter, and takes the parameter out on `close`. The limb presses Escape. The `Modal` is gone, and the URL has lost its parameter.
  - `npm run audit:classes -w apps/nebula-studio-ui` and `npm run audit:vapor -w apps/nebula` pass. A class daisyUI does not define, written in the toast list, reds the first. Mounting the list with `createApp` in place of `createVaporApp` reds the second.
  - **DI10 and DI14, on the running system.** A `toasts-in-an-app` limb builds an `App.vue` that renders a list of 50 rows, each through a component that throws. The page shows exactly one toast, colored `error` and with a reload button. Its console holds `[lumenize] uncaught`, and exactly one `[lumenize] toast` line. After a store change re-renders the list, there is still one toast.
  - A limb whose `App.vue` throws in its own template still shows the toast.
  - **DI18.** Pressing the reload button loads the page again, counted by a mark the limb keeps in `sessionStorage`.
  - **DI15.** A limb's `App.vue` adds three toasts, the first with a short `timeoutMs`. After the first leaves, the limb clears the second, and the third is still shown.
  - **Studio installs before it renders or connects.** `store-answers-in-values` opens Studio with an init script, through `page.addInitScript`, that records these moments in order. One is when a `MutationObserver` first sees the toast list's container. One is when it first sees a child of `#app`. One is when the page constructs its first Gateway `WebSocket`. The container comes before both of the others. The `#app` moment is what reds an install in `onMounted`: the Client opens its socket only after a token refresh, so the container would still beat the socket.
  - **D19.** A limb in `signup-to-first-app` asserts that the login page holds no toast list.
  - `build-box` passes. It builds the seed, whose `main.ts` now imports `nebula.ts`.
  - The full local sweep passes, since every page's boot changed and so did the image.
- **Mutation note:** dropping the repeat check from the handler reds the one-toast limb. Removing a toast by its index reds the DI15 limb. Mounting the list as a child of the page's own app reds the own-template limb, since the throw then takes the list with it. Removing either `@source` line reds C4 for its build. Installing the plugin in `App.vue`'s `onMounted`, or in a watch on `connected`, reds the install-order limb. Opening `Modal`'s `<dialog>` by its `open` attribute reds every limb of `escape-closes-dialogs` and the app's Escape limb. Writing `Modal` as `<script setup vapor>` reds the app's limb, since the app then mounts a Vapor component in a virtual-DOM tree.

### Phase 8: a refused write says so, on the page and on its entry

**DI11 lands with D12 and D14.** Every end of a store write that did not commit adds a toast and sets the entry's `writeError`, except a lost conflict. The entry holds it until its next write lands. `writeError` is the Error D20 names. A `TransactionRefusedError`'s `message` is a sentence a page can show, and names no row or typed value. A write the page awaits through `transaction()` adds neither. DI14's repeat check covers the toast.

- **The `flash` hook is replaced, not only renamed.** Today it receives `(rt, rid, cssClass)` and nothing else, so its body cannot build a `writeError` or tell a store write from an awaited `transaction()`. It runs through three layers, and each one changes. Line numbers here are as of 2026-12-09.
  - `conflict-outcome.ts`'s config takes a hook named for what it does, such as `onWriteRefused(rt, rid, error, end)`. `end` names the kind of end, one of `'timeout' | 'send-failed' | 'no-copy' | 'unrecognized' | 'stale' | 'parked' | 'refused'`. The engine knows which end it is in. The factory cannot learn it from the Error's name alone. The catch-up that brought no copy holds a plain `Error` today (line 313). So does `endRefused`'s unrecognized result (line 441). A failed send holds whatever its transport threw. So the factory picks DI11's sentence by `end`, and tells a stop's Error by its name (below).
  - The engine calls the hook after the end has concluded the key, and inside a `try` that logs a throw. `handleBatch` is called with `void`, so a hook that threw before `conclude` would leave the key in flight and an awaited sibling unsettled.
  - `NebulaStoreAdapter` in `client-resources.ts` takes the same signature, and the forwarding line at 848 passes the Error through.
  - Its body in `create-nebula-client.ts`, a no-op today at line 1122, adds the toast and sets `writeError`.
- **The engine calls the hook only for a store write, and only where D12 says.** A store write is one whose `ctx` is `undefined`, which is how `debounce.ts` sends it. Today `flash` runs on commit, in `endUseServer`, and in neither `endWithSignal`, `endStale` nor `endHumanInTheLoop`. So the call moves:
  - **Off the commit path** at line 256, and **out of `endUseServer`**, the lost conflict D12 excludes.
  - **Into `endWithSignal`**: a timeout, a send that failed, and a catch-up that failed or brought back no copy. Its toast is the platform's own sentence for the kind of end (DI11).
  - **Into `endStale`.** Its toast carries `reload: true`, since a reload is what brings the page onto the newer ontology.
  - **Into `endHumanInTheLoop`.** Its toast says a change is waiting, as DI18 describes.
  - **Into `endRefused`'s branch for a result it does not recognize,** which today only sets a transaction-wide Error.
  - `endMergeSunk` and `endSiblingRefused` end only an awaited transaction, since a store write is a batch of one key. They keep the call, and the `ctx` check exempts them.
  - **An edit folded into an awaited transaction is reported to that caller only.** `explicitBatch` in `debounce.ts` folds a pending debounced edit into the transaction's batch, so the edit ends under the transaction's `ctx`. The `ctx` check then gives it no toast and no `writeError`, and the transaction's rejection names it.
  - `endDeleted`, `endRetriesExhausted` and `endRefused`'s branches for a refused permission and a failed validation keep the call. `endDeleted` arrived with the catch-up, which decides that a resource was deleted by the copy it brings back.
- **The engine builds the `TransactionRefusedError` a store write's entry holds.** Today only `settleTopLevel` builds one, and only when there is a `ctx`. For a store write, the end builds it with `{ [rid]: resolution }`. Its `retryable` follows `settleTopLevel`'s rule, and it carries the `latestMoment` that `latestMomentOf` found, as an awaited refusal does.
- **The `message` sentence is per kind, and the constructor picks one.** An awaited refusal can hold several kinds, such as `permission-denied` beside `sibling-refused`. Its message is the sentence for the first op whose kind is not `sibling-refused`. A `frontend` test covers a single kind and a mixed one.
- **`writeError` clears when a write to the entry commits,** by any path, a store write or an awaited `transaction()`. The adapter's `applyCommit` deletes it. A lost conflict commits no write of this person's, so it leaves `writeError` as it was.
- **A `writeError` can hold a server copy,** since the resolution of a retries-exhausted or parked end carries a `Snapshot`, and a deleted end a tombstone. If the person then loses `read`, `applyError` drops `value` and `meta` but leaves `writeError`. This is accepted: the person read that copy before, and the page drops it on reload (`calibration.md` §1).
- **A Client that stopped out of sync adds one toast for the page (DI11).** The factory adds it when `store.lmz.connection.stoppedWith` comes to hold an `OutOfSyncError`, the value D16 of [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md) puts there. It carries `reload: true`. A `LoginRequiredError` or a `HostDeletedError` in that value adds no toast here, since each already takes the person to a page of its own.
  - **Each store write the Client was keeping ends in `endWithSignal`, with the Error the Client stopped with.** A write the hold kept is sent at the stop, and the Client refuses it at once. A write already sent rejects with the stop's Error. A refused write waiting on its catch-up gets the stop's Error as the catch-up's failure. A write made after the stop is refused at once too.
  - **Each sets its entry's `writeError` and adds no toast of its own,** so the page shows one toast however many writes were waiting. The hook tells a stop's Error by its name, as `mesh.md` § *Errors across mesh calls* asks: `OutOfSyncError`, `LoginRequiredError` or `HostDeletedError`. Its name is known when the write ends, whether or not `stoppedWith` has been written by then.
  - **A stop the page asked for is treated the same way.** `MeshClient.disconnect()` rejects every waiting `callAsync` with an `AbortError`. `logout()` calls it directly, without settling writes as `dispose()` does, and a persona's tab stays on screen after its `logout()`. So the hook treats an `AbortError` as it treats the stop family: it sets `writeError` and adds no toast.
  - **C8.** A Client ends a write with one of those Errors, or with an `AbortError`, only when it stops. Unchecked. The build reads each path in `MeshClient` and `ClientResources` that rejects with one. The verifier panel read them and found it holds.
- **The flash design goes whole:**
  - `api-reference.md` § *Default flashes* and `resources.md` § *Custom flash visuals*;
  - the `flashClass` and `flashDuration` options;
  - the `lumenize-commit-success` and `lumenize-conflict-revert` class names, and the `FLASH_*` constants.
- **The docs stop asking a page to show the stop.** [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md) added a row for `store.lmz.connection.stoppedWith` to `coding-your-ui.md`, which says a page that shows it asks the person to load the page again. It also added a row for `OutOfSyncError` to `api-reference.md`'s table of Errors. Both now say that the platform adds a toast with a reload button for an `OutOfSyncError`, so a page need not show one.

- **Success criteria (capable of failing):**
  - `grep -rnE "flashClass|flashDuration|lumenize-commit-success|lumenize-conflict-revert|FLASH_" packages apps/nebula/src apps/nebula/test apps/nebula/platform apps/nebula-studio-ui/src website/docs --include='*.ts' --include='*.md' --include='*.vue' | grep -v platform-embed` prints nothing. On 2026-12-07 it prints lines in `conflict-outcome.ts`, `conflict-outcome.test.ts`, `api-reference.md` and `resources.md`.
  - **In the `frontend` project, one table covers every end.** The engine meets each with a scripted server, as `conflict-outcome.test.ts` does. Each row is one end, run once as a store write and once as an awaited `transaction()`, and names the pair it expects: a toast or none, a `writeError` or none. `endMergeSunk` and `endSiblingRefused` run as an awaited transaction only, since a store write cannot reach them. The rows are the commit, each `end*` function, and `endRefused`'s unrecognized result. `endWithSignal` has a row for each kind of end it meets. A stop's Error is one of them, and so is an `AbortError`. Each sets a `writeError` and adds no toast. Further rows cover an edit folded into an awaited batch, and a commit that clears an earlier `writeError`. The test says why it is there: no live path produces an unrecognized result or a parked conflict on demand, and the table needs every end side by side.
  - **On the running system, a stale ontology adds a toast with a reload button.** A `dev-star-follows-the-build` limb, after the build that makes the tenant page's ontology stale, has that page make a store write. The page shows one toast with a reload button, and the entry holds an `OntologyStaleError` as its `writeError`.
  - **On the running system, the stop adds one toast.** `catch-up-keeps-failing` gains a limb. Its Client is made by `createNebulaClient`, so it has a store. While a catch-up holds A's writes, A's store writes two Chats. The Client then stops with an `OutOfSyncError`. `A.store.lmz.toasts` holds one toast with `reload: true`, and each Chat's entry holds that Error as its `writeError`. A store write A makes after the stop sets its entry's `writeError`, and the toasts are unchanged.
  - **A stop with a `LoginRequiredError` adds no toast, on the running system.** A limb ends an impersonated child's session while a store write of the child's waits, as `impersonation-lifecycle` ends one. The child's refresh then throws `impersonation_ended`, and the Client stops with a `LoginRequiredError`. The entry holds that Error as its `writeError`, and the child's toasts are empty.
  - `grep -n "A page that shows it asks" website/docs/nebula/coding-your-ui.md` prints nothing. On 2026-12-09 it prints line 181.
  - **On the running system.** A `toasts-in-an-app` limb builds an `App.vue` that binds a field with `v-model` and colors the field's area by `writeError`. As the persona, the limb types into the field. The value goes back, one toast says the edit was refused, and the area carries the class.
  - The limb types on for longer than three seconds. It counts at least two refused writes in the socket's frames, and the page still holds one toast.
  - The owner then gives the persona `write` at that node. The persona's next edit lands, `writeError` is gone, and no new toast appears.
  - A `transaction()` the page awaits, which the host refuses, adds no toast and sets no `writeError`.
  - `drive.ts all --rerun --fast` passes, since every page loads the code this phase changes, and a toast that stays can cover a button a scenario clicks.
- **Mutation note:**
  - Leaving the call on the commit path reds the commit row.
  - Leaving it in `endUseServer` reds the lost-conflict row.
  - A hook that ignores `ctx` reds every awaited row, and the last live limb.
  - Dropping the repeat check reds the typing limb, which first proves two refusals arrived.
  - Letting each waiting write add its own toast reds the table's row for a stop's Error. The stop limb is not its witness, since DI14 would fold a toast with the stop's own sentence into the one already shown. Adding the toast for every Error in `stoppedWith` reds the `LoginRequiredError` limb.
  - A hook that throws before `conclude` reds a table row whose hook throws, since the key then stays in flight.

### Phase 9: a refused read that nothing shows adds a toast

**DI17 lands.** A read of an entry or of a query's object can be refused. If nothing has read that object's `readError` by the next tick, the store adds a toast. DI14's repeat check covers it. The platform's `AGENTS.md` line on showing a refusal says what the toast does, and that the branch is still the page's to write. This is the last phase to change that line.

- **Success criteria (capable of failing):**
  - **C5, on the running system.** A `toasts-in-an-app` limb builds an `App.vue` that reads, as the persona, an entry at a node they cannot read, and shows only a skeleton for it. One toast appears.
  - A second build's `App.vue` has a `readError` branch ahead of the skeleton, and shows the refusal there. No toast appears within a settle the limb names.
  - The same pair of limbs passes for a query's object.
  - Twenty entries refused at once on one page, at two or more nodes, add one toast. Its text holds no node id.
  - **Studio's headers count as showing a refusal.** `aboutDisplay` is called only by App.vue's `app` and `account` headers and by `UniverseView.vue`, which read the page's Galaxy's `_About` and the Universe's. In `store-answers-in-values` the owner takes `ANYONE: read` off one of those `about` nodes, which every tree is born with. The member holds no `read` at that tree's root. The limb first asserts that the member's read of that `_About` holds `readError`, so the fixture is checked before the code. The member then opens the Studio page whose header reads it. The header shows the slug, and the page holds no toast, since `aboutDisplay` reads `readError` (Phase 2).
  - `drive.ts all --rerun --fast` passes, since every page loads the code this phase changes.
- **Mutation note:** counting any read of the entry as a read of `readError` reds the first limb. Never counting one reds the second. An `aboutDisplay` that reads only `value` reds the Studio limb.

### Phase 10: a function a template reads answers `null`

**DI8 lands.** `scopeHost` returns `null` for an address no host can spell. The platform's `AGENTS.md` states the rule once. The build notes list each other exported function under `apps/nebula-studio-ui/src` that a template or a `computed` reads with what a person typed, and what each does with input it cannot use.

- **Success criteria (capable of failing):**
  - `scopeHost` is typed to return `string | null`. On 2026-12-07 it returns `string | undefined`, at line 142 of `view-state.ts`.
  - `signup-to-first-app`'s limbs 1 and 15 stay green. Each already types an address holding a space and reads `Not a valid address` where the host would be, so this phase adds no limb. The templates read `scopeHost` through `??`, which cannot tell `undefined` from `null`, so only the type criterion above can see this phase's change.
- **Mutation note:** making `scopeHost` call `new URL` before it checks the slugs reds limbs 1 and 15, since the form blanks. Typing it back to `string | undefined` reds the type criterion.

### Phase 11: a scenario fails on a page error it did not declare

**DI7 lands, starting with a sweep that only records.** The check collects each uncaught page error, and each console line that starts `[lumenize] uncaught`. A scenario lists the lines it expects in `expectedPageErrors`. It also collects each console line that starts `[lumenize] toast`, and a scenario lists the toasts it expects in `expectedToasts` (D27). The platform's sources write that line from Phase 7, Phase 8 and Phase 9 on, so this phase only reads it.

- **The check hears every page a scenario opens.** Today `instrumentedPage` listens on its one page. `dev-tab-frame` and `links-sign-in-once` never call it, and `persona-tabs` and `studio-overlays-by-url` open further pages with `newPage`. So the listeners move to the launcher. Every browser a scenario drives comes from `launchChromium` in `harness/lib/browser.ts`. The launcher wraps the browser's `newContext` and `newPage`, and hooks each context they make through `context.on('weberror')` and `context.on('console')`. A context hears every page in it, and a frame's errors arrive on its page.
- **`drive.ts` runs the check at the end of each scenario,** so no scenario calls it.
- **A declared line that never arrives fails the scenario too,** so a declaration cannot outlive its cause.

1. **Record.** The full local sweep runs with the check reporting and failing nothing. The build notes hold each line, by scenario.
2. **Settle each line.** A line from our own code is fixed. A line a scenario causes on purpose, such as Phase 7's throwing rows, is declared in that scenario's `expectedPageErrors`. A toast is settled the same way: one Studio adds in error is fixed in Studio, and one a limb causes on purpose, such as Phase 8's refused typing, goes in `expectedToasts`.
3. **Gate.** The check then fails a scenario at its end on any line it did not declare, and names the line.

- **Success criteria (capable of failing):**
  - `grep -rn "chromium\.launch(" apps/nebula/harness` prints one line, in `lib/browser.ts`. So every browser comes through the launcher.
  - `grep -rn "expectedPageErrors" apps/nebula/harness` prints the field's declaration and each scenario's list. On 2026-12-07 it prints nothing.
  - `grep -rn "expectedToasts" apps/nebula/harness` prints the field's declaration and each scenario's list. On 2026-12-09 it prints nothing.
  - **The check itself, in the `offline` project,** which `apps/nebula`'s `test` script runs. A capture holding an undeclared page error fails it, and the same capture with the error declared passes. A declared error missing from the capture fails it. A capture holding only a console line for a 404 passes. The same cases run for a `[lumenize] toast` line against `expectedToasts`.
  - **On the running system.** A `store-answers-in-values` limb opens a second page in its first context, and a page in a second context, and makes each throw once. Both throws are declared, and the scenario passes. Removing either declaration reds the scenario, and the failure names that line.
  - The full local sweep passes with the gate on.
- **Mutation note:** hooking only the page `instrumentedPage` returns leaves both of that limb's throws unheard, so their declarations never arrive and the limb reds. Dropping `toasts-in-an-app`'s declaration reds that scenario, by name. Dropping one of its `expectedToasts` entries reds it too, naming the toast. A DI17 that toasts a refusal the page shows reds the Studio header limb of Phase 9 under the gate.

### Phase 12: the deployed pass and the close-out

**The build ends with a deployed pass, since it changed the container image, and with the files this build changes outside its own code.**

- **Success criteria (capable of failing):**
  - `deploy-test.sh` ends with `Test worker live and matches HEAD`.
  - Every scenario this build wrote or touched, and every container scenario, passes deployed at `--concurrency=2`. A scenario that fails and then passes with nothing changed is reported as a flake.
  - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue.
  - `studio-guidance-loop`, `four-party-chat` and `first-app-built` pass. A limb whose outcome moved gets a dated findings line in `tasks/roadmap-pre-alpha-fast-follow.md` § *RM20: Data-bound generation*.
  - No source file this build changed carries a handle of this file: `grep -nE '\b(DI|[SDQCB])(1[0-9]|[1-9])\b|\bPhase[ -][0-9]+\b|\bChild [0-9]+\b'` over the changed files prints nothing that is one.
  - Each symbol this build exported is grepped outside `test/` and `harness/`. One with no caller there carries a keep-decision in its JSDoc, or goes.
  - `tasks/roadmap-pre-alpha.md` moves row RM317 to § *Shipped*, and its § *Denied access in generated apps* names `readError` and `store.query`.
  - `tasks/roadmap-backlog.md` loses row RM217, and row RM249 loses its probe of flash classes.
- **Mutation note:** the deployed pass is the only run on the built image and on Studio's built bundle. Its capacity to fail is the limbs of Phases 2 to 11, each with its own mutation.

## Build notes

### Phase 1

- **C2 holds on Vue `3.6.0-rc.18`.** Under `createVaporApp`, `app.config.errorHandler` heard a throw at first render and one in an update, each once and with the thrown Error. No Error reached the window, and a second Vapor app beside the first kept its content. With no handler, Vue's development build warned `Unhandled error during execution of` for each throw, and threw the update's Error out of its flush. `test/chromium/vue-error-handler.test.ts` holds it.
- **DI2's release has a mechanism for all three readers, so D26's fallback covers none of them.** No Vue API reports that a reader stopped reading a key. But Vue unlinks a subscriber from a ref its last run did not read. So `trackRead` now has each subscriber read a never-written ref per key, its mark, and a microtask after any subscriber's read sweeps the owning scopes. A key a scope held only through subscribers is let go once no subscriber in that scope links to its mark. A read with no subscriber running is held until its scope ends, as before. `test/chromium/store-read-release.test.ts` holds a `computed`, a `watchEffect` and a template read, each in a Vapor component, and a component whose template still reads the old key keeps it.
- **One reader still holds its old key until its scope ends:** a subscriber whose new run reads nothing of the store, since no read starts a sweep. D26 covers it.
- **Retro: a `computed`'s first run is not yet linked to its reader.** On that run `scopesOwning` finds no owner, so the read takes the fallback scope. The first cut counted that as a direct read, which never releases, and the `computed` limb went red while the other two passed. A read made with any subscriber running now counts as the subscriber's, whichever way its scope was found.
- **The mechanism lives in `trackRead`, so entries get it too.** A `computed` that switches ids now lets go of the old entry while its component lives. `q-computed-switch.test.ts` stays green, since it asserts only the release at unmount.
- **Mutations run**, each caught by its named assertion:
  - no handler set → the first-render limb;
  - `breakIt` left false → the update limb;
  - the sweep never releases → each reader's release limb;
  - the sweep releases whatever the mark says → the limb that keeps a key the template still reads.

### Phase 2

- **A handle holds no ids until its answer.** `QueryEntry` gained `answered`, set where the step that joins a query settles its `ready`. The handle's `resourceIds` copies the entry's ids only once `answered` is set and `readError` is not. A handle the host refused never sets `answered`, and a revoke sets `readError`, so both read `undefined`.
- **A query whose first read was refused as stale now sets `answered` when a later read joins it.** The first cut set it only where the join settles `ready`, and a stale refusal had already settled it. `ontology-hook.test.ts` caught it: its tree query never held the node the hook made.
- **Tests that expected `[]` from a refused or ended handle now expect `undefined`**, in `packages/resources` and in `apps/nebula`'s baseline. That is the change this phase makes.
- **A generated app that spreads or counts `resourceIds` without a guard now gets a type finding**, so its build is held back from `.dev`. `codegen-gate.test.ts`'s list view now writes `?? []`, as the docs teach. Neither `AGENTS.md` nor the platform's skills mention `resourceIds`, so nothing else the model reads teaches the old form.
- **A template read of `.error` builds clean and lands.** The `toasts-in-an-app` limb that reads `entry.error` in the template got no type finding, and its build landed on `.dev`. Phase 9 owns what the page shows for it.
- **The docs guard `resourceIds` with `?? []`** where they spread or reduce it after `ready`: `api-reference.md` § *Sort, count and total in the page*, its *Deleted* listing, and `coding-your-ui.md`'s query example. Phase 3 rewrites the query example to `store.query`.
- **Retro: the harness and the app's tests type-check `resourceIds` more strictly than the resources package.** A spread of `string[] | undefined` is TS2488 there, while the root project's settings let a `.length` through. The tests that read `resourceIds` after `ready` assert it with `!`. tsc reported the spreads a few files at a time, so the fix ran in a loop until tsc printed nothing.
- **Retro: a `!` inside a poll was the wrong fix.** `anyone-reads` limb 5 polls `list.resourceIds!.includes(…)` before the answer, which then threw on `undefined`. Every harness scenario now reads `(x.resourceIds ?? [])`, which reads as `[]` did before this phase. `dev-star-follows-the-build` writes an `App.vue` that counted `resourceIds` with no guard, and its build was held back by the type finding this phase adds; it now writes `?? []`.
- **The full sweep** ran on this phase's tree: 94 of 96 passed, the parked ones run only deployed, and each failure above was in a scenario. Phase 3's notes name no run, so their fixes and Phase 3 were first checked by Phase 7's full sweep.
- **Phases 2 and 3 are one commit.** Phase 3's docs and `for-docs.test.ts` edits sit in files Phase 2 changed, and they name `store.query`, so a commit of Phase 2 alone would not type-check.
- **Mutations run**, each caught by its named limb:
  - `resourceIds` handed back before the answer → `store-answers-in-values`'s before-the-answer limb;
  - `resourceIds` handed back once `readError` is set → its revoke limb, which then reads `[]`;
  - `#endQuery` sets no `readError` → its refused-query limb, and the revoke limb too;
  - `error` kept on `StoreEntry` as an optional alias → `toasts-in-an-app`'s script-setup limb, with no finding.
  - `answered` set only where the join settles `ready` → `ontology-hook.test.ts`'s slow-hook case.

### Phase 3

- **`store.query` is a `shallowReactive` object per canonical hash, handed back through `shallowReadonly`,** which Vue caches per object, so one descriptor is one object. A read holds the query through `trackRead` under the key `lmz.query:<hash>`, and the grace timer deletes the object with the handle. Its subscribe follows the handle: `onChange` and `ready` copy `resourceIds` and `readError` onto it.
- **`HeldHandle`'s `snapshot` is optional.** A query's handle has none, so `holdHandle` logs nothing for it: its refusal is on the value.
- **`StoreClient.resources` gains `subscribeQuery`,** and the mock client gains one that never answers. What the store does with an answer is driven on a real Client in `store-answers-in-values`.
- **`STORE_OWN_NAMES` holds `at`, `query` and `lmz`.** The `set` trap throws `InvalidArgumentError` for each, with what the name is for, and the `initialState` filter skips each. A write beneath `store.lmz` lands as before, which the frontend test checks.
- **Phase 1 found a mechanism for every reader the criterion names**, a `computed`, a `watchEffect` and a template, so no limb asserts D26's opposite case.
- **The docs teach `store.query` with no capture code.** `api-reference.md` gains § *`store.query`*, its § *Show the refusal, and offer to ask* reads `readError` on the value, and the reserved-names sections in it and `resources.md` list the four names with no count. The `AGENTS.md` line names `store.query` and `readError`, and the platform embed is regenerated.
- **The scenario's limbs passed on first write, and one mutation survived.** Keeping the value once nothing holds it passed, since the new subscription's answer overwrote the kept refusal. The recovery limb now asserts that a new read starts at `undefined`, as the design says, and the mutation reds it.
- **Close-out:** none yet.
- **Mutations run**, each caught by its named limb or test:
  - `query` dropped from `STORE_OWN_NAMES` → `store-views.test.ts`'s case for the store's own names;
  - `lmz` seeded from `initialState` → the same case, whose `connection` is then gone;
  - a query released when its first scope stops → `store-answers-in-values`' two-scope limb;
  - no release on a changed descriptor → its `computed` limb;
  - the value kept once nothing holds it → its recovery limb, at the new read's first value;
  - the value keyed by the descriptor's `JSON.stringify` → its key-order limb;
  - `ids` starting at `[]` → its `ids` limb, and two others.

### Phase 4

- **`permissionAt` answers `undefined` while the Client holds no claims or no tree.** A bare Client reads its tree from its own query entry, which is `undefined` until that query has read. The store's page reads `store.resources._OrgNode`, which is a type view and never `undefined`, so the factory gates its tree source on the tree query's `open()` having resolved.
- **The second limb asks two pages with a token and no tree.** One is a Client built with its token, as `connectDriver` builds one, asked in the tick it is built. The other is the store's page, asked as its socket opens, before any frame can answer on it. The first page alone left the factory's gate untested, and its mutation survived until the second was added.
- **A Client that never opens its tree now answers `undefined` everywhere,** where it answered `null`. The owner in the scenario opens its tree before it is asked. Two tests asserted the old answer, and now assert the new one. `client-resources.test.ts` asks a Client with no version. `factory-v3-additions.test.ts` also checks that the factory's source answers `undefined` before the tree's query has read.
- **`coding-your-ui.md`'s tree-node menu needs no change.** Its `Request read` entry tests `=== null`, so a node waits with no menu while the tree loads.
- **The Studio scenarios that open the `?about` form ran by name**, since the phase's one Studio line only drops a `?? null` that `mayWriteAbout` already read as wait: `pages-ask-for-names`, `signup-to-first-app`, `studio-shows-names`, `escape-closes-dialogs`, `account-and-app-names` and `studio-app-settings`.
- **Mutations run**, each caught by its named limb:
  - `null` with no token → `store-answers-in-values`' before-the-token limb;
  - `null` with a token and no tree → its token-and-no-tree limb, on the bare Client;
  - the factory's tree source not gated on the tree's `open()` → the same limb, on the store's page, and `factory-v3-additions.test.ts`;
  - `undefined` at an id the tree does not hold → its tree-held limb.

### Phase 5

- **For the human: the Studio limb lives in `studio-chat-reload`, not `store-answers-in-values`.** That scenario already logs a browser in by a real email, posts to the chat and reloads Studio, which is the order the limb needs. `store-answers-in-values` drives no browser, so the limb there would have added a vite boot and a second login. The stall starts at the first frame carrying one of its posts, on the reload's socket.
- **Studio's two queries are computeds over `store.query`,** read while the page shows a workspace. `messageIds` and `servedBuild` read their `ids`. A `watch` on the thread's `ids` sets the baseline at the first answer and clears a stream its durable message superseded. `openChatThread`, `openServedBuilds` and both close functions are gone, with their swallowed rejections. A logout leaves the page, so nothing needed the resets the close functions made.
- **The thread's placeholder is one named computed, `threadPlaceholder`.** The template keys on its value: `loading` shows a skeleton, `refused` the refusal, `empty` the hint to start. The order lives in the computed, where a mutation can flip it.
- **Every `v-if` chain in Studio over a store value, by template:**
  - `App.vue`, the thread's placeholder: a skeleton while `ids` is `undefined` (new), the refusal (new), then the hint.
  - `App.vue`, the menu's *About* entry over `permissionAt`: a skeleton row while it is `undefined` (new). No limb opens the menu while the tree loads.
  - `App.vue`, the `?about` overlay over its entry and `permissionAt`: it opens only once both have arrived (`aboutFormOpens`), so there is no branch to show while they load. The URL is its only opener, and a skeleton dialog would flash over the page.
  - `App.vue`, the app's picture, each party's picture and the person's own picture: each falls back to an initial or an icon, the same while loading as when there is none.
  - `UniverseView.vue`, the app list: already a skeleton while `apps` is `undefined`. It is a call's answer, not a store value.
  - `UniverseView.vue`, the account's and each app's picture and description: a fallback, as above.
  - `AboutForm.vue` and `ConsentModal.vue` read no store value in a `v-if`.
- **The refused branch has no limb.** A person who can open a workspace's Studio holds `read` at `chat`, so no scenario reaches it.
- **`holdFrames` takes a `stall` form,** `stallFrames` in `harness/lib/browser.ts`. It holds once per page, from the first matching frame, every frame after it on that socket, and records `heldMs` and `releasedBy: 'timer'`.
- **`coding-your-ui.md` § *Loading and first paint*** puts the `readError` branch first in patterns 2 and 3 and adds a pattern for a query and a permission. Pattern 3's `computed` is mirrored in `for-docs.test.ts`. `wire-a-view` step 3 teaches the same order, and says to test `ids === undefined` for loading.
- **Sweep:** the phase changed Studio's chat, so every scenario that boots Studio ran by name, with the three the criteria name: 28 of 28 passed. Phase 7's full sweep follows. Phases 5 and 6 are one commit, since Phase 6's docs landed in files Phase 5 had open.
- **Mutations run**, each caught by `studio-chat-reload`'s stall limb:
  - the empty hint testing `!ids?.length` ahead of the loading branch → it shows while the answer is held;
  - no skeleton while `ids` is `undefined` → the limb finds no skeleton.

### Phase 6

- **For the human: the limbs are not in `store-answers-in-values`, which drives no browser.** Each went where a browser already does the steps it needs:
  - The About form in two of the owner's tabs is limb 12 of `pages-ask-for-names`, beside limb 7, which saves it from two people's tabs.
  - The profile form's limbs are in `studio-overlays-by-url`. Its limb 4 opens `?profile` with the profile's frames stalled. Limb 7 is the Cancel, and limb 9 is the two tabs. The number 7 was free, since the `?manage` limb that held it was retired.
- **For the human: the section's example is checked by running it, not only by matching it.** The two components it shows, `TodoEditor.vue` and `TodoForm.vue`, live in `apps/nebula/test/chromium/forms/`. Each block is a `vue` `@check-example` that matches its file whole. `forms-explicit-save.test.ts` mounts them over a real Star, and a second Client saves the same todo meanwhile.
- **The About form reads `err.latestMoment`,** through `isTransactionRefusedError`, and names it on the next Save. `conflictingVersion` and its tests are gone. Limbs 7 and 12 of `pages-ask-for-names` cover what the tests did.
- **`ProfileForm.vue` holds the profile form.** `App.vue` mounts it by `v-if` once the URL asks and `myProfile` has arrived. It copies the fields once and compares each with that copy at Save. The patch carries only the fields that differ, and an unchanged form closes with nothing sent. The seed watcher and `profileDirty` are gone with their reason. `uploadAboutPicture` became `uploadPicture`, which both forms take.
- **§ *Concurrent edits and long-form text*** now says what a `v-model` field does, as DI16 says, and points at § *Forms: explicit save* for a form. Two sentences elsewhere in `coding-your-ui.md` described the old form's draft under `store.ui`, and now describe the form's own refs.
- **Retro notes:** the chromium project compiles every `.vue` as Vapor, so `createApp` over one fails at `mount`. Limb 12 first waited for the name limb 7 saved, so a mutation that broke limb 7 failed limb 12 on that wait. It now starts from whatever name is stored.
- **Mutations run**, each caught:
  - the About form keeping the version it was filled from after a refusal → `pages-ask-for-names` limb 12's second Save;
  - `App.vue` mounting the profile form before the profile arrives → limb 4's stall;
  - the profile form's Cancel saving → limb 7;
  - the profile form always sending the nickname → limb 9;
  - `TodoForm.vue` keeping the copied version after a refusal, dropping `ifUnchangedSince`, its Cancel saving, and `TodoEditor.vue` mounting the form before the todo arrives → `forms-explicit-save.test.ts`.

### Phase 7

- **For the human: the seed's `@source` line named a directory the build box does not have, and a second defect hid it.** The design said `/workspace/node_modules` links to `/node_modules`. It does not: Node finds `/node_modules` by walking up from `/workspace`. The line now reads `@source "../../node_modules/@lumenize/ui/src";`.
  - **What hid it:** Tailwind scanned the last build's `dist/`, whose bundle holds every class string the toast list writes. So from an app's second build on, the toast list's classes came from the bundle, and C4 passed with no `@source` line at all. Two builds in a row in the image showed it: the first held no `alert-success`, the second did.
  - **The fix:** the seed's `style.css` gains `@source not "../dist";`. Without it, a class an app stops writing stays in its CSS for good. A limb asserts that a class only an earlier build wrote is gone.
- **For the human: the build box's type check refuses `defineProps` in a component that imports nothing from `vue`.** `sfc-check` types a `<script setup>` block as a plain module, and the macros are declared by `vue`'s own types, which load only when the block imports `vue`. A row component written with only `defineProps` was held back with `Cannot find name 'defineProps'`. The scenario's row now imports `toRef`. A generated app's presentational component would hit the same refusal. This predates the build, and the close-out fixed it: the checked `.vue` module's declarations reference `vue`'s types, which declare the macros as globals. `codegen-gate.test.ts` checks a component that imports nothing from `vue`.
- **For the human: D25's guard holds in Studio only.** `sfc-check` types the `<script setup>` of each `.vue` and the ontology's `.ts` files, never `main.ts`, so a generated app's `createLumenizeUi({})` is not refused. Backlog row RM331 holds it.
- **The install-order limb is limb 10 of `studio-overlays-by-url`,** not in `store-answers-in-values`, which drives no browser.
- **The `Modal` example is checked by mounting it,** in the chromium project's `modal.test.ts`, which presses Escape and the Close button. `coding-your-ui.md`'s block matches `apps/nebula/test/chromium/modal/DealDetail.vue` whole. A template needs a DOM, which `for-docs.test.ts` does not have.
- **`@lumenize/ui`'s `index.ts` and Studio's `main.ts` mount a `<script setup vapor>` component with `createVaporApp`, under a TEMP `@ts-expect-error`**, as `auth/main.ts` already does: `vue-tsc` types every `.vue` as a virtual-DOM component.
- **Retro notes:**
  - An init script passed to `addInitScript` as a function failed silently: tsx wraps a named arrow inside it in `__name`, which the page does not define. It is a string now, as `waiting-posts-answered`'s is.
  - The first install-order check read both changes in one `MutationObserver` callback, which tested for the toast list first, so it could not see their order. It reads each record in order now.
  - C4 first fetched the page's stylesheet at `/assets/…`, which ignores the `<base>` the serve injects. It reads the sheets the page loaded now.
- **The full local sweep passed 95 of 96, and `build-reaches-every-studio` was a flake.** Its fifth build never ran, since local Docker reported `Container failed to start` for the box. The `--rerun` passed it with nothing changed.
- **Mutations run**, each caught:
  - `addPlatformToast` without its repeat check → the one-toast limb;
  - the toast list removing a toast by the index it had when its timer was set → DI15;
  - `Modal` opening its `<dialog>` by the `open` attribute → C7, and every limb of `escape-closes-dialogs`;
  - the toast list's container appended inside `#app`, with `Modal` written `<script setup vapor>` → the own-template limb and C7. The verifier panel found this run does not isolate the own-template limb: mounting into a container clears it, so every toast limb reds. A mutation mounting the list as a child of the page's own app was never run;
  - Studio's `main.ts` installing after `mount` → limb 10 of `studio-overlays-by-url`;
  - Studio's `main.ts` not installing → limb 17 of `signup-to-first-app`, and the login page installing → the same limb;
  - the seed without its `@source` line → C4; the seed without `@source not "../dist"` → the DI15 limb's CSS check;
  - Studio's `style.css` without its `@source` line → a Studio build with no `alert-success`, `toast-end` or `z-50`;
  - `createLumenizeUi({})` in Studio's `main.ts`, and a type error in `ToastList.vue` → `vue-tsc`;
  - `packages/resources` importing `packages/ui`, `packages/mesh` importing `@lumenize/ui`, and `Modal.vue` importing Studio's source → `audit:dep-direction`;
  - an undefined class in `ToastList.vue` → `audit:classes`; `createApp` in place of `createVaporApp` in `packages/ui` → `audit:vapor`.

### Phase 8

- **For the human: the stale-ontology limb runs on a `.dev` page, not a tenant page.** The criterion has a tenant page make a store write after a build. A tenant page cannot: its Star installs no version a build compiled, and an op that carries a version is answered stale there, a read of `_About` included. Its store therefore holds no entry to edit, and a store write to an entry with no value sends nothing. The limb in `dev-star-follows-the-build` opens a `.dev` page on the listing app's version, holds a `Deal` through limb 8's two builds, then edits its title. The entry holds an `OntologyStaleError`, and the store holds one toast with a reload.
- **For the human: a second refused store write kept the person's text, and this phase fixed it.** The engine handed the store a submission's `base` by reference when it rolled back. The store kept that object as the entry's value, so the next edit changed the base itself, and the next refusal rolled back to the edited text. `toasts-in-an-app`'s typing limb found it: Sally's field kept `first and more and again`. Every `rollbackTo` in `conflict-outcome.ts` now hands over a copy, as `applyResolvedValue` already did. This predates the phase.
- **For the human: a store over an impersonated child needs the child's stop wired by hand.** `createNebulaStore` over a child gets no `writeStoppedWith` call, since only `createNebulaClient` passes its `onStopped` on. The `impersonation-lifecycle` limb wraps the child's `onStopped` as the factory does. No app builds a store over a child today, so nothing else changed.
- **The `impersonation-lifecycle` limb's child lives 40 s, not `REMINT_TTL`.** A token born inside the 30 s refresh-ahead window re-mints on every connect. The first run reconnected about 5,600 times in ten minutes before it was stopped. The limb now waits until the token falls due, then connects.
- **Close-out notes:** `api-reference.md`'s status paragraph under `ConflictPending` still plans a DOM flash for `context.bindings`, deferred to v4. The phase's grep does not catch it, and it plans what DI11's toast and `writeError` replaced. It is left for the close-out to settle with the human.
- **Retro notes:**
  - The typing limb first counted refusals by the text `permission-denied`, which no frame carries: the host sends a `TransactionError` of type `permission`, and the Client names it. It counts frames naming `requiredTier` now, which only that error carries.
  - `call-before-conclude` was first REFUSED: the logged throw failed its assertion before the one the mutation aimed at. Reordering the test's assertions fixed it.
- **The sweep:** `drive.ts all --rerun --fast` passed 77 of 77 in 30.9 min, with `redeploy-strands-no-client` parked as it always is.
- **Mutations run**, each caught:
  - in `write-refused.test.ts`: the hook called on the commit path → the commit row; called in `endUseServer` → the lost-conflict row; a hook that ignores `ctx` → every awaited row; the stop's toast for each waiting write → the `OutOfSyncError` row; the out-of-sync toast for every stop → the stop test; a commit that keeps `writeError` → its test; a refusal not `retryable`, and one with no `latestMoment` → the fate test; the message from `fates[0]` → the mixed-refusal test; the hook not told of a stale, a parked, an unrecognized or a deleted end → each row; a failed catch-up reported as a failed send → its row; a rollback by reference → the second-refusal test;
  - in `conflict-outcome.test.ts`: the hook's `try` removed → the next write is not sent; the hook called before `conclude` → the same;
  - live: the stop's toast for each waiting write, and no out-of-sync toast → `catch-up-keeps-failing` limb 4; the out-of-sync toast for every stop, and the stop's toast for each waiting write → `impersonation-lifecycle` limb 10; no repeat check → the typing limb's one toast; a hook that ignores `ctx` → its awaited refusal; a commit that keeps `writeError` → the edit that lands; the hook not told of a stale end → `dev-star-follows-the-build`'s old-version page.

### Phase 9

- **For the human: Studio's served-builds query showed no refusal, and this phase made it read one.** The Studio limb's member holds no grant at the app's `messages` node, so the thread's query and the served builds' query are both refused. The thread shows its refusal; nothing read the builds' `readError`, so the page added a toast. Both read `messages`, so the thread's banner already shows that refusal, and `servedBuild` in `App.vue` now reads `readError` and names no build. Found by the limb, not by a criterion.
- **For the human: a refusal that is not a permission gets a sentence of its own.** DI17 names one toast, "You cannot see part of this page." A `readError` can also hold another Error, such as a type the host does not know, and that sentence would misstate it. Those get "Part of this page could not load." Both name no node.
- **The check waits a macrotask, not Vue's `nextTick`.** A refusal clears its key's mark, and a `setTimeout(…, 0)` then asks whether a render marked it. A macrotask follows Vue's flush however the Client's writes reached the scheduler, so the check cannot run ahead of the render. A key nothing reads when the check runs is not on the page, and adds no toast.
- **The `toasts-in-an-app` limb builds once, not once per page.** Its `App.vue` takes `?what=one|query|twenty` and `?mode=shown`. Only `mode=shown` evaluates the `readError` branch, so a skeleton page reads no `readError`, as a page without the branch does. That saves three container builds.
- **The Studio limb signs up an account of its own.** It takes `anyone`'s `read` off the account's `about` node, and a later scenario on the run's shared app reads that node. Its fixture guard is the member's `read` of the `_About`, which rejects with `PermissionDeniedError`, rather than a store entry. The header reads the account's `_About` through `store.at('universe')`, so the limb is the witness for the other-node path, which no unit test reaches.
- **Retro notes:** the Studio limb's first failure read as the header's own refusal noted too late. Moving the check to a macrotask changed nothing, which ruled timing out. Logging each key the store noted and marked showed the header's key marked, and two refused queries unread. The thread's was read later in the same render path; the builds' was never read.
- **The sweep** (`--rerun --fast`) passed every scenario but `persona-host`, whose `wrangler dev` exited before it was ready: wrangler could not authenticate its remote bindings' session. It passed on the rerun with nothing changed, so it is a flake by `live.md`'s rule, though the scenario never ran.
- **Close-out notes:** `AGENTS.md`'s line on showing a refusal and `coding-your-ui.md` § *Loading and first paint* say what the toast does, and that the branch is still the page's to write.
- **Mutations run**, each caught:
  - in `read-refused.test.ts`: any read of an entry counted as a read of `readError` → the skeleton test; an entry's read never marked → the shown test; a query's read never marked, and a query's refusal not noted → its pair; no check that the key is still read → the unread test; the same Error noted again → its test; one sentence for every refusal → the other-refusal test; the toast naming `error.message` → the twenty test; no cache of the query's view → the identity test.
  - in `store-answers-in-values`'s Studio limb: an `aboutDisplay` that reads only `value`; a `servedBuild` that reads no `readError`; a key on another node never marked. Each adds a toast to the member's page.
  - in `toasts-in-an-app`'s refused-read limb: any read of an entry counted as a read of `readError` → the skeleton page adds none; an entry's read never marked, and a query's → the shown page adds one; the toast list's repeat check removed → twenty refusals add more than one.

### Phase 10

- **The other exported functions under `apps/nebula-studio-ui/src` that a template or a `computed` reads with what a person typed**, and what each does with input it cannot use:
  - `slugFromName` in `slug-from-name.ts` turns a name into a slug as it is typed. It replaces anything but a letter or a digit, and never throws. A name with no letter or digit gives `''`, which the slug field shows and the server judges.
  - `canAccept` in `auth/home-logic.ts` reads the consent box and the nickname. It answers `false` for a blank nickname, and never throws.
  - `parseOverlay` and `parsePreviewTabs` in `view-state.ts` read the URL's query, which a person can type. An unknown parameter is ignored, and a tab that is no persona slug names no tab. Neither throws.
  - `scopeUrl` and `personaUrl` are read only with scopes and personas the server sent, never with typed text.
- **For the human: the mutation note's limbs could not fail, and this phase changed them.** Chromium spells a host holding a space as `northwind%20t.lumenize.localhost`, so `new URL` throws there only on a `%`. Limbs 1 and 15 typed a space, so a `scopeHost` that called `new URL` first passed both. Limb 1 also typed its bad address into an empty field, which already reads "Not a valid address", so a throw that left the field's text in place passed it too. Limb 1 now types a valid address, then `north%wind`; limb 15 types `inventory%counts`. Node's `URL` throws on a space, so `view-state.test.ts` was right all along.
- **Retro notes:** the change is a type and two `return` lines. Each caller reads `scopeHost` through `??`, so the templates needed no edit. The criterion says only the type can see the change; `view-state.test.ts` sees it too, once it expects `null`.
- **Close-out notes:** `AGENTS.md`'s rule on a template's functions is new, in § *Rules for the code you write*.
- **The sweep** (`--rerun --fast`) passed all 77 scenarios.
- **Mutations run**, each caught: `scopeHost` calling `new URL` before it checks the slugs → `signup-to-first-app`'s limb 1, and limb 15 with limb 1's bad address switched off; `scopeHost` answering `undefined` → `view-state.test.ts`'s `toBeNull`.


### Phase 11

- **For the human: the record step ran with the gate already on.** Each failure names every undeclared line at once, so the gated sweep recorded as much as a reporting one would, and its passes counted. That saved a full sweep of about 45 minutes. `HARNESS_PAGE_CHECK=record` still prints the findings and fails nothing, for a scenario someone wants to size by hand.
- **What the gated full sweep recorded**, by scenario:
  - `toasts-in-an-app`: a `[lumenize] uncaught` line for each of the fifty throwing rows, rendered twice; one for each App.vue that throws in its own template, twice; three "Something on this page broke." toasts; three "You cannot see part of this page." toasts, one per refused-read page; and one "You do not have permission to make this change." from the persona's typing. Each is caused on purpose and declared.
  - Every other scenario, Studio's pages in each included, logged no page error and added no platform toast. So no Studio fix was needed.
  - `studio-shows-names` timed out waiting for an invite letter that Resend had accepted, a failure of the mail, before any page check ran.
- **How the check hears every page:** `launchChromium` wraps the browser's `newContext`, and Playwright's `Browser.newPage` opens its page's context through `this.newContext`, so one wrapper covers both. Each context is heard through `weberror` and `console`, which carry its frames' lines too. The check is `pageCheck` in `harness/lib/page-check.ts`, a pure function `drive.ts` runs once a scenario's run returns.
- **Retro notes:** the scenario's own declarations are plain exports, as `needsContainer` is, so the registry carries them with no change.
- **Mutations run**, each caught:
  - in `page-check.test.ts`: an undeclared line let through; no check for a declaration that never arrived; toasts judged against `expectedPageErrors`;
  - in `store-answers-in-values`: the launcher hearing no context → both declared throws never arrive, the first named; dropping either declaration → that throw named as undeclared;
  - in `toasts-in-an-app`: dropping the rows' pattern → each row's line named as undeclared; dropping "You cannot see part of this page." → that toast named.
- **The sweep:** the full local sweep with the gate on passed 94 of 96, and `drive.ts all --rerun` passed the other two once `toasts-in-an-app` declared its lines. **`studio-shows-names` is a flake:** it failed waiting on a letter Resend had accepted, then passed with nothing changed.
- **Close-out notes:** `live-scenarios.md` § *What the harness constructs, and what each limb proves* says a scenario declares what its pages throw and toast on purpose.

### Phase 12

- **The local close-out checks:**
  - `npx vitest --run --project chromium --project ui-smoke` in `apps/nebula` passed 19 files, 53 tests.
  - The handle grep over every source file the build changed printed nothing. Fed a planted `D12` and `Phase 3`, it printed the line.
  - Of the symbols this build exported, only `LumenizeUiOptions` has no caller outside its own file. It types `createLumenizeUi`'s parameter, so it stays, with a keep-decision in its JSDoc.
- **Close-out notes:** `tasks/roadmap-pre-alpha.md` § *Denied access in generated apps* names `readError` and `store.query`. `tasks/roadmap-backlog.md` loses row RM217, and row RM249 its probe of flash classes. Row RM317 moves to § *Shipped* with the archive, so its link names the archived file.

- **The deployed pass:**
  - It stalled for over two hours on its first try. Each new app's certificate pack sat in `pending_validation` for its whole six-minute wait, and 21 scenarios in a row failed before any of their own code ran. Google Trust Services had stopped validating the test zone's packs after a week of sweeps, each ordering about one pack per scenario. A probe build ordering from Let's Encrypt validated at once.
  - Commit `56787d0` gives a deployment `vars.CERTIFICATE_AUTHORITY`. Production keeps `google`, and the test target's config swaps in `lets_encrypt`.
  - `deploy-test.sh` then ended with `Test worker live and matches HEAD`, and the 38 scenarios still owed passed at `--concurrency=2`, 38 of 38 in 69.4 min. With the 8 that passed on the first try, all 46 passed deployed, among them every container scenario, `studio-guidance-loop`, `four-party-chat` and `first-app-built`. No scenario failed and then passed, so there is no flake to report.
  - `node scripts/issues.mjs --worker test-nebula --since 2026-12-10T11:55:42Z` shows four issues, each one `scripts/issues.mjs` lists as standing. None is new.
  - The certificate volume is the subject of a new task file, `tasks/a-deployed-run-reuses-its-apps.md`.

### The verifier panel

Nine verifiers read the phases, with Phases 1 and 2 paired and Phases 4 and 10 paired. Phases 3, 4, 6, 8, 9 and 10 conformed. Phases 2, 5, 7 and 11 each failed on one major, all four now fixed:

- **Phase 2:** `api-reference.md` still declared `readonly error?: Error` on `ResourceSubscription`. Its criterion's grep cannot match that line. It is `readError` now, and seven JSDoc lines in `client-resources.ts` that named `error` say `readError`.
- **Phase 5:** pattern 4 in `coding-your-ui.md` showed "Add a todo" only for `write`, which hides it from an admin. It tests `write` or `admin` now.
- **Phase 7:** the toast list lost a removal when two toasts were deep-equal. The store skips a write whose value equals the one there, so a `splice` past twins kept the first object and dropped its twin, and the twin's timer then found nothing. `ToastList.vue` falls back to removing a toast by value. `toasts-in-an-app`'s DI15 limb pushes two equal toasts first, and asserts Second still shows once First is cleared.
- **Phase 11:** the offline 404 case passed an empty capture, so it could not fail. `page-check.test.ts` now drives `hearContext` with a stand-in context: a 401 and a 404 line keep nothing, and an uncaught line, a throw and a toast line are kept as they should be.

**Minors fixed:**
- The tree's latch never opened again after a refused first read, so `permissionAt` waited for good. The next read of the tree's source asks again.
- `HARNESS_PAGE_CHECK=record` is refused by a sweep, whose passes it would otherwise record.
- `readErrorShown` is pruned with a key's other state at the end of its grace period.
- Text the build made false: `resources.md`, `access-control.md` and `api-reference.md` taught `subscribeQuery`, form drafts in `store.ui` or a flash. `api-reference.md` § *`store.query`* now says a read outside a scope is never answered, and `coding-your-ui.md` says a deletion is refused with `latestMoment` too. AGENTS.md and `coding-your-ui.md` name the second refused-read toast. The stale comments are fixed in `signup-to-first-app.ts`, `view-state.ts`, `App.vue`, `for-docs.test.ts`, `type-check.sh` and the misplaced JSDoc in `store-answers-in-values.ts`. `ui-routing.md` says why the URL audit does not read `@lumenize/ui`.

**Left as found, each named here:**
- **RM330** is a new backlog row: `store.query` leaves a listener on a shared query entry, since a handle's `onChange` has no off.
- **Gaps in the limbs, all on branches the criteria did not name:** the menu's `menu-about-loading` skeleton, the thread's `refused` branch and pattern 3's `refused` line have no witness. C1 mounts with `effect()` where its criterion says `watchEffect`. `ProfileForm`'s `v-if` is missing from Phase 5's list. `screenForPath` is missing from Phase 10's.
- **Two mutation records are wrong:** Phase 7's own-template mutation (above), and Phase 8's "hook called before `conclude`", which cannot leave the key in flight while the hook's `try` stands. Phase 3's `store-views.test.ts` comment claims a mutation of the `initialState` filter that the get trap makes unobservable.
- **Divergences already in the notes for Larry:** Phase 5's held-frame limb lives in `studio-chat-reload`, and Phase 6's grep for `<dialog` prints the § *Modal* prose Phase 7 added. The Phase 9 header limb's guard reads a driver's refusal rather than the page's entry. And `.error` in a template has no witness of its own.
- **`heldMs >= STALL_MS`** compares `Date.now()` around a Node timer, which can read a millisecond short. It has not been seen, and `stallSocket` uses the same pattern.
- **The mutations run:** dropping the toast list's removal by value → `toasts-in-an-app` names a Twin that stayed; opening the tree only at the factory's start → `factory-v3-additions.test.ts`'s refused-first-read test; dropping the `vue` reference from `sfc-check`'s module declarations → `codegen-gate.test.ts`'s macro test; keeping every `error` console line, dropping the uncaught branch, or keeping a toast line whole → the matching `hearContext` test.

## Phase Retro

1. **What did we learn?**
   - The store skips a write whose value equals the one there. Any list it holds is therefore matched by value as well as by identity, which is how two deep-equal toasts lost a removal.
   - A latch opened once at a factory's start stays shut after a refused first read. The fix asks again at the next read of the source.
   - A component that imports nothing from `vue` finds `defineProps` only when the type check's module declarations reference `vue`'s types.
   - A certificate authority can stop validating a zone's packs with no error anywhere. A pack waits in `pending_validation`, which Cloudflare's own troubleshooting names as the usual sign of a limit.
2. **What did we struggle with?**
   - The deployed pass, for over two hours. Twenty-one reds at the same wait read at first as a slow Cloudflare, until a pack's status showed the authority had stopped.
   - Init scripts passed to `addInitScript` as functions fail silently under tsx, and a `MutationObserver` callback hides the order of what it batches. Each cost a limb its first version.
3. **Did any tests fail unexpectedly?**
   - The refused-first-read test first read the source while its first read was still being refused, so the second open started early. The test was restructured; the code was right.
   - `persona-host` failed once locally when `wrangler dev` could not authenticate its remote bindings, and passed on the rerun. It is a flake that never reached the scenario.
4. **Impact on follow-on work?**
   - Backlog rows RM330, a listener `store.query` leaves on a shared query entry, and RM331, a generated app's `main.ts` is never type-checked.
   - `tasks/a-deployed-run-reuses-its-apps.md`: Pass 1 is drafted and reviewed, and its Q4 waits on Larry.
5. **Process changes?**
   - `.claude/rules/live.md` now says a deployed run whose scenarios fail one after another at the certificate wait has met the authority's limit, and that a rerun into it orders more. Applied at this close-out.

## Non-goals

- **The sign-in pages** (D19).
- **An app seeded before this lands.** Its `main.ts` has no install line, and nothing adds one (DI6).
- **The accessibility of the toasts** (§ *Beyond this task*).
- **A value on an entry for a parked `human-in-the-loop` conflict** (DI18).
- **`client.scopes.expand` and the roster handle,** which stay as they are (§ *Beyond this task*).
- **A button on a toast that asks for access** (§ *Beyond this task*).
