---
title: Coding your UI
description: How to build a Nebula front end with Vue 3 SFCs and TypeScript — store reads and writes, auto-subscribe, conflict resolution, recursive components.
---

# Coding your UI

A Nebula front end is Vue 3 Single-File Components (SFCs) written in TypeScript, styled with DaisyUI, rendering resources whose shape you defined in your ontology (a TypeScript `.d.ts`-style file). The framework handles subscribes, transactions, and conflicts.

This page is the narrative reference Nebula Studio's hosted LLM consults when generating UI code in dialog with a user-developer — naming, defaults, and example shape are tuned for that LLM-as-reader audience. For exact signatures see [API reference](./api-reference.md). For the resource data model (addressing, versions, transactions, conflict resolution) see [Resources](./resources.md). This page is "how to wire it together"; those pages are the contract.

## Resources at a glance

**Resources are the heart of this system. They are both simple and powerful. You use them when developing your app on the Nebula platform. Your users indirectly use them when they interact with your app because they are the only place you have to store user data.**

Resources also handle [**access control**](./access-control.md). Every resource is attached at create time (movable later) to a node in your app's **org/permission tree**. Each node carries a per-user permissions table. A permission grant on a node flows down to every descendant.

Each resource is a JavaScript object (not just JSON, but rather rich types like Map, Date, cycles, etc.) addressed by a `(resourceType, resourceId)` pair, with its shape declared in your ontology. From your UI's perspective:

- `store.resources.<resourceType>[<resourceId>].value` — the resource's current value.
- `store.resources.<resourceType>[<resourceId>].meta` — server-managed metadata (the version, `validFrom`, change metadata, etc.).

The full resource model — addressing, optimistic concurrency, the per-type handler, transaction outcomes — is documented in [Resources](./resources.md), but other than shown in the examples in this document, you will rarely have to deal with them directly.

## Building your UI on top of Resources

Resources reside in the cloud. The UI in your user's web browser must access and manipulate them. This occurs in three layers:

1. **`NebulaClient`** — the WebSocket connection between your browser and the back end as well as authentication flows.
2. **The store** — a Vue-reactive Proxy that your `v-*` directives bind to. Reads under `store.resources.*` auto-subscribe to the resources they touch; writes flow through optimistic apply + debounced server submission. The whole reactive UI surface lives here.
3. **Vue 3** — `.vue` files with `<script setup lang="ts">`, `<template>`, and optional `<style scoped>`. Studio compiles each one as a Vue Vapor component, with no virtual DOM, every time it builds the app. A few Vue features have no Vapor form: [Vue Vapor](./vapor.md) lists them and what to write instead.

Studio auto-populates the bootstrap (a `nebula.ts` that calls `createNebulaClient()`, top-level-awaits the factory's `ready` promise, and exports `{ client, store, ready }`, plus a Vue entrypoint and an `index.html` shell). Because the bootstrap awaits `ready`, the app mounts only after the first connection completes — see [Current user](#current-user-clientclaims) for what that guarantees. Your `.vue` components import `{ store, client } from './nebula'` and define the UI. The full `createNebulaClient` config is at [API reference § createNebulaClient](./api-reference.md#createnebulaclient).

## `store` vs `client` — what goes where

`store` holds everything reactive — synced resources, your own UI state, and connection status mirrored from the client (`store.lmz.connection.*`). `client` is the underlying connection: method calls (`client.resources.transaction`, `client.resources.subscribe`, `client.dispose`, etc.) and non-reactive identity like `client.claims`. The prefix on every path expression in this doc is load-bearing — `store.X` is something to bind to, `client.X` is something to call or look up.

## Reading and writing through the store

Read and write the store inline in templates using stock [Vue 3](https://vuejs.org/) syntax. Auto-subscribe on read and debounced server submission on write are invisible. No Nebula-specific directives or modifiers.

```html @skip-check
<!-- The `?.` guards against the snapshot not having arrived yet. Auto-subscribes on first read. -->
<h2>{{ store.resources.todo[id]?.value?.title ?? 'Loading…' }}</h2>

<!-- :class object syntax (shorthand for v-bind:class) toggles a class on a reactive value. -->
<li :class="{ 'line-through': store.resources.todo[id]?.value?.status === 'done' }">
  <!-- v-model: each keystroke optimistically updates the store and queues a debounced
       transaction. The v-if guard is required — see "v-model requires a real writable path" below. -->
  <template v-if="store.resources.todo[id]?.value">
    <input v-model="store.resources.todo[id].value.title" />
  </template>
</li>

<span v-if="store.resources.todo[id]?.value?.status === 'done'" class="badge badge-success">Done</span>
<span v-else class="badge">Open</span>
```

The same paths work from TypeScript — inside a `computed`, a method, or an event handler. `store.resources` is typed from your ontology, so `value` already has its type and a cast only gets in the way. One difference from the interface you wrote: a field typed as another ontology type is a reference, and reads as the related resource's id, a `string` (`string[]` for a list of them). `Stored<Todo>`, from `@lumenize/resources/frontend`, names that stored form when a variable or parameter needs it.

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
const title = store.resources.todo[id]?.value?.title;          // reactive read
store.resources.todo[id].value.title = 'New title';            // optimistic write + debounced transaction
const todo = store.resources.todo[id]?.value;                  // typed from the ontology already: never cast it
```

For multi-resource atomic batches, explicit conflict-resolution handlers, programmatic subscriptions, and other operations that don't fit "read or write a single field," use the underlying `client` directly — the canonical case is [Forms: explicit save](#forms-explicit-save) below.

### `v-model` requires a real writable path

Optional chaining (`?.`) isn't allowed in a `v-model` expression. Guard the input with `v-if` so it only mounts after the resource value is synchronized into the store:

```html @skip-check
<template v-if="store.resources.todo[id]?.value">
  <input v-model="store.resources.todo[id].value.title" />
</template>
<span v-else>Loading…</span>
```

## Write timing

By default `v-model` listens on `input` (fires every keystroke). The optimistic local update is immediate; the network transaction is **debounced** by the synced-state middleware so per-keystroke `v-model` doesn't pile up server traffic. The middleware coalesces transaction submissions per `(resourceType, resourceId)`:

- **Quiet window**: wait this long after the last write to a resource before submitting (default 1000 ms).
- **Max wait**: submit at least every N ms regardless of continued typing (default 3000 ms).
- **Flush on lifecycle**: a pending write flushes immediately on input blur (a `focusout` on the bound input) and on `client.dispose()`. While the page catches up with its host, after a reconnect or a write refused as stale, no write is sent: a flush waits for the batch, up to a few seconds, and then leaves. Component unmount does *not* itself force a flush — but the quiet/max-wait timers above run at the client level (per `(resourceType, resourceId)`, not per component), so a buffered write still submits on schedule after the component is gone; nothing is lost.
- **Serial per resource**: at most one transaction in flight per resource; subsequent writes buffer and submit using the in-flight transaction's resulting version.

A typical 10-character edit produces ~1 transaction, not 10.

**Write timing and conflict handling have type-derived defaults** — booleans and enums commit immediately, long-form text gets a longer maximum wait plus an auto-registered text-merge resolver, short text uses the 1000/3000 ms windows above. The full table and how to override it (`@debounce`, `@longform`) is the canonical reference in [Ontology § Annotations](./ontology.md#annotations). For runtime overrides (rare — A/B testing, dynamic config), `client.resources.transactionDebounce(rt, opts)` is available; see [API reference § resources.transactionDebounce](./api-reference.md#resourcestransactiondebounce).

### `v-model.lazy` — commit on blur

```html @skip-check
<!-- Listen on `change` instead of `input`: text input fires on blur, select on
     commit. Use when "I'm done editing this field" matches better than
     "live update on every keystroke." Same v-if guard as any v-model binding
     (see "Loading and first paint"): value must exist before binding. -->
<template v-if="store.resources.todo[id]?.value">
  <input v-model.lazy="store.resources.todo[id].value.title" />
</template>
```

### IME and composition input

`v-model` follows Vue's stock composition handling, and you write nothing special to get it right. While an input-method editor is composing a character — CJK input, dead-key/accent sequences, some mobile autocomplete — Vue suppresses the per-keystroke `input` updates and stages a single optimistic write only when composition ends (`compositionend`, when `event.isComposing` clears). So composing にほんご produces **one** optimistic write at the end, not one per intermediate keystroke, and the debounce above coalesces from there. Flush-on-blur still applies: if a composing field loses focus, its committed value flushes. (This is the real-browser behavior our IME probe pins — jsdom doesn't model composition, so it's only observable in the browser.)

## Concurrent edits and long-form text

A field bound to the store with `v-model` writes as the person types, so two people can edit it at once. The page writes nothing to meet that:

- **A short field, such as a title, takes the server's value.** That is the default, `'use-server'`, and the field then shows the other person's edit.
- **A prose field is `@longform`,** which merges both edits, so a description, a comment or a document body keeps what each person typed. The annotation registers the merge, with no handler to write.

A form with a Cancel button meets a conflict at its Save instead, as [Forms: explicit save](#forms-explicit-save) shows. [Resources § Per-resource behavior](./resources.md#per-resource-behavior--the-ontransactionresourceresolution-handler) has a handler of your own, for merge logic of your own.

Text-merge preserves *non-overlapping* concurrent edits cleanly; when two users
edit the same span at once it can still garble. Conflict-free collaborative
editing (Google-Docs-style) needs a CRDT, which is out of scope for now.

## Loading and first paint

A resource's entry is `undefined` until the host answers its first read (typically tens of ms; longer on cold connect). Once the host answers, the entry holds the resource, or `null` when nothing holds the id, as `read` resolves `null` for it. A later create of that id replaces the `null`. An entry the person cannot read holds the refusal as `readError` and no `value`, so a page that tests only `value` shows it as loading for good. The `readError` branch goes first, ahead of the skeleton. The store adds no toast for a refused read, so the page is the only place a person learns of it. Four patterns:

**1. Inline placeholder via `??`** — simplest; works for any one-way text binding.

```html @skip-check
<span>{{ store.resources.todo['task-42']?.value?.title ?? 'Loading…' }}</span>
```

**2. Skeleton loader** — `v-if` on `value` swaps branches atomically once the snapshot arrives, after a branch for the refusal.

```html @skip-check
<div v-if="store.resources.todo['task-42']?.readError" class="alert alert-warning">
  {{ store.resources.todo['task-42'].readError.message }}
</div>
<div v-else-if="store.resources.todo['task-42']?.value" class="card">
  <h2>{{ store.resources.todo['task-42'].value.title }}</h2>
</div>
<div v-else class="card skeleton"></div>
```

**3. Multi-state status via `computed`** — distinguishes loading from not-found and deleted (connection state is shown separately — see the reconnect banner below). A deleted resource is **not** falsy: tombstones arrive as a real snapshot with `meta.deleted: true` and the last value still present, so the `meta.deleted` check must run *before* any `value` truthiness test. Patterns 1 and 2 cover neither: they show a not-found id as loading for good, and render a tombstone as if it were alive. (`meta.deleted` is `undefined` only for never-loaded resources.)

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
import { computed } from 'vue';

const todoStatus = computed(() => {
  const snap = store.resources.todo['task-42'];
  // No 'connecting' state here: the app mounts only after `await ready` (so it's
  // connected by first render). First-connect "Connecting…" lives in the static
  // pre-mount shell; a later drop shows the reconnect banner (below) over the
  // painted data while this stays 'ready'. A logged-out visitor never reaches
  // this — `ready` rejects and the bootstrap redirects before mount.
  if (snap === null)       return 'not-found';
  if (snap?.readError)     return 'refused';
  if (snap?.meta?.deleted) return 'deleted';
  if (!snap?.value)        return 'loading';
  return 'ready';
});
```

```html @skip-check
<div v-if="todoStatus === 'refused'" class="alert alert-warning">You cannot see this todo.</div>
<div v-else-if="todoStatus === 'not-found'" class="alert alert-info">No such todo.</div>
<div v-else-if="todoStatus === 'deleted'" class="alert alert-warning">This todo was deleted.</div>
<div v-else-if="todoStatus === 'loading'" class="card skeleton"></div>
<div v-else class="card">
  <h2>{{ store.resources.todo['task-42'].value.title }}</h2>
</div>
```

**4. A list and a permission load the same way.** A query's `ids` is `undefined` until its answer, then an array, empty when nothing matches. `permissionAt` answers `undefined` until the page holds the tree, and `null` where the person holds nothing. Each chain tests the refusal first, then `undefined`, which shows the skeleton:

```html @skip-check
<div v-if="todos.readError" class="alert alert-warning">{{ todos.readError.message }}</div>
<div v-else-if="!todos.ids" class="skeleton h-24"></div>
<p v-else-if="todos.ids.length === 0">Nothing to do.</p>
<ul v-else>
  <li v-for="id in todos.ids" :key="id">{{ store.resources.todo[id]?.value?.title }}</li>
</ul>

<div v-if="client.resources.permissionAt(LIST_NODE_ID) === undefined" class="skeleton h-8 w-32"></div>
<button v-else-if="['write', 'admin'].includes(client.resources.permissionAt(LIST_NODE_ID)!)" class="btn">Add a todo</button>
```

Here `todos` is `store.queryCurrent({ typeName: 'todo', nodeId: LIST_NODE_ID })`, as [Data several people share](#data-several-people-share-query-it) shows.

## Connection state

The factory mirrors `NebulaClient`'s connection state onto the store under `store.lmz.connection.*`. UI binds declaratively; no event listeners. Initial seeds (`'disconnected'` / `false` / `undefined` / `0`) mean first-paint reads never need `?.` guards.

| Path | Type | Description |
| --- | --- | --- |
| `store.lmz.connection.state` | `'connecting'` / `'connected'` / `'reconnecting'` / `'disconnected'` | Current state. |
| `store.lmz.connection.connected` | `boolean` | `true` iff `state === 'connected'`. |
| `store.lmz.connection.lastConnectedAt` | `number \| undefined` | `Date.now()` from the most recent `'connected'` transition. |
| `store.lmz.connection.batchesCutOff` | `number` | How many batches in a row a dropped connection cut off, the most at any one mesh node the page talks to. It reads `0` again once a batch lands or the Client stops. From `3` the platform adds a toast ([Toasts](#toasts)), so a page need not show one. |
| `store.lmz.connection.stoppedWith` | `Error \| undefined` | The Error the Client stopped with, absent while it runs: `LoginRequiredError`, `HostDeletedError`, or `OutOfSyncError` when batches keep failing. For an `OutOfSyncError` the platform adds a toast with a reload button, so a page need not show one. |

```html @skip-check
<!-- Banner while reconnecting (was connected, socket dropped). The promise is
     real: while not connected the framework suspends submission and holds writes
     (the optimistic store already shows them), flushing on reconnect (idempotent),
     so nothing rolls back from a blip. Held writes live in memory only — a page
     reload while offline drops anything unsent. (A terminal auth failure instead
     fires onLoginRequired → redirect; it does not show this banner.) -->
<div v-if="store.lmz.connection.state === 'reconnecting'" class="alert alert-warning">
  Reconnecting — your changes are queued.
</div>

<!-- Disable a button while not connected. -->
<button :disabled="!store.lmz.connection.connected" class="btn btn-primary" @click="save">Save</button>
```

For richer status UI (color-coded badges, "last connected X minutes ago" tooltips), use `:class` object syntax against `store.lmz.connection.state` and format `store.lmz.connection.lastConnectedAt` with `new Date(...)`.

## Toasts

A page shows a message that has no place of its own, such as a save that failed, as a toast. `store.lmz.toasts` is the list, empty when nothing is wrong, and a page adds to it with a plain `push`:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
store.lmz.toasts.push({ message: 'Could not save the deal.', color: 'error' });
store.lmz.toasts.push({ message: 'Saved.', color: 'success', timeoutMs: 3000 });
```

- **`color`** is daisyUI's word for an alert's kind: `'info'`, `'success'`, `'warning'` or `'error'`.
- **`timeoutMs`** takes the toast away after that long. Left out, the toast stays until the person clears it.
- **`reload: true`** adds a button that reloads the page.

**A write the page did not await adds a toast of its own when it is not saved.** A `v-model` field or an assignment under `store.resources` is such a write. The toast says why, such as *"You do not have permission to make this change."*, and the entry's `writeError` holds the Error until a later write of it commits:

```html @skip-check
<input v-model="store.resources.todo['task-42'].value.title" class="input" />
<p v-if="store.resources.todo['task-42']?.writeError" class="text-error text-sm">Not saved.</p>
```

- **A lost conflict adds neither.** The field shows the other person's value, which is what the store now holds.
- **An awaited `client.resources.transaction(...)` adds neither.** It rejects to its caller, which decides what to show.
- **A stop of the Client sets `writeError` and adds no toast for the write.** The stop says so once for the page: the platform adds a toast with a reload button for an `OutOfSyncError`.
- **A refused read adds no toast.** The page shows it, as [Loading and first paint](#loading-and-first-paint) says.
- **A page adds no toast of its own for such a write.** The same message and color is not added twice while one shows.

**A connection that keeps dropping adds one toast**, from the third batch in a row it cut off: *"Your connection keeps dropping. Recent changes are not saved yet."* The page's writes wait while a batch runs, so they are sent only once one lands, and the toast goes then. A stop refuses them, and the toast goes then too. A page adds no toast of its own for it.

`src/main.ts` installs `createLumenizeUi({ store })` from `@lumenize/ui`, which shows the list in daisyUI's `toast` container. It also turns an error the page throws into a toast that offers a reload, and logs the error with `console.error`. Keep that line. The build adds the classes the list writes to the app's CSS.

## Modal

An overlay a person closes is a `Modal` from `@lumenize/ui`. The component opens daisyUI's `<dialog class="modal">` with `showModal()`, so Escape closes it. A `<dialog>` opened by its `open` attribute, or by the `modal-open` class, ignores Escape.

- **Mount it by `v-if` on what the URL says.** It takes no `open` prop. A shared link then opens it, and Back closes it.
- **Answer `@close` by taking the parameter out of the URL.** The Modal emits `close` when the person closes it, by Escape or by a button inside a `<form method="dialog">`. A page that takes the Modal away itself fires no `close`.
- **Name it by its heading.** `aria-labelledby` holds the heading's `id`, and a screen reader then says which window opened.

```vue @check-example('apps/nebula/test/chromium/modal/DealDetail.vue')
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';

// The open deal rides the URL, so a shared link opens it and Back closes it.
const readDeal = () => new URLSearchParams(location.search).get('deal');
const dealId = ref(readDeal());
const onBack = () => { dealId.value = readDeal(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

/** Escape or Close: take the parameter out of the URL, which takes the Modal away. */
function closeDeal() {
  const url = new URL(location.href);
  url.searchParams.delete('deal');
  history.pushState(null, '', url);
  dealId.value = null;
}
</script>

<template>
  <Modal v-if="dealId" aria-labelledby="deal-title" @close="closeDeal">
    <div class="modal-box">
      <h3 id="deal-title" class="text-lg font-bold">Deal {{ dealId }}</h3>
      <form method="dialog" class="modal-action">
        <button class="btn">Close</button>
      </form>
    </div>
  </Modal>
</template>
```

## Screen sizes

Build each page for a phone's width first, and widen it with Tailwind's breakpoints. A class with no prefix applies at every width, and `sm:`, `md:` and `lg:` apply from 640, 768 and 1024 pixels up:

```html @skip-check
<main class="p-4 md:p-8">
  <div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
    <article v-for="[id, deal] in deals" :key="id" class="card bg-base-100 min-w-0">…</article>
  </div>
</main>
```

- **Nothing is wider than the screen.** A table goes inside `<div class="overflow-x-auto">`, a long word or address gets `break-words`, and a child of a flex row or a grid gets `min-w-0` so it can shrink.
- **A row of controls wraps or stacks.** Write `flex flex-wrap gap-2`, or `flex-col sm:flex-row`, where a phone has no room for them side by side.
- **A control is large enough for a finger.** daisyUI's default `btn` and `input` are. Keep `btn-xs` for a wide screen.

Studio's preview has a size control, so the user-developer sees each tab at desktop, tablet or phone width. A tab's page sees that width as its viewport. `run_in_tab` reads it, and finds what is too wide for it:

```typescript @skip-check
return {
  width: window.innerWidth,
  tooWide: [...document.querySelectorAll('body *')]
    .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
    .map((el) => el.tagName.toLowerCase() + '.' + el.className),
};
```

When someone says a page looks wrong on a phone, run that first. A `width` above 500 means the preview is not at phone size, so ask them to switch it.

## Print, or save as a PDF

The browser's own print saves a page as a PDF. `window.print()` opens its dialog, and the person chooses "Save as PDF" there.

```typescript @check-example('apps/nebula/test/chromium/paper/Album.vue')
// In the preview's <script setup>
import { onBeforeUnmount, ref } from 'vue';
import { loadFileImages, type MissingFileImagesError } from '@lumenize/ui';

/** The pictures that did not come, for the page to name beside a "Print without them" button. */
const missing = ref<string[]>([]);

/** True while the pictures load, which can take many seconds, for the button to say so. */
const loading = ref(false);
let closed = false;
onBeforeUnmount(() => { closed = true; });

async function print() {
  if (loading.value) return;
  loading.value = true;
  missing.value = await loadFileImages().then(() => [], (error: MissingFileImagesError) => error.missing.map(({ name }) => name));
  loading.value = false;
  if (!closed && missing.value.length === 0) openPrintDialog();
}

function openPrintDialog() {
  const pageTitle = document.title;
  addEventListener('afterprint', () => { document.title = pageTitle; }, { once: true });
  document.title = album.title; // the browser offers this as the file's name
  window.print();
}
```

- **Design the printed page as a page of its own,** with its own title, columns and spacing. It is not the screen with parts taken away.
- **Print the preview itself,** so the person gets what they saw. Put `print:hidden` on everything else: the header, the list, the picks, the buttons and the chat. Take the preview's own frame off with `print:border-0 print:p-0 print:shadow-none`, since a page break cuts a frame open.
- **An open `Modal` prints by itself, and in full,** over as many pages as it needs. Nothing behind it prints, another `Modal` included, so only what is inside it needs a `print:hidden`, such as its buttons. To print what is behind instead, put `print:hidden` on the `Modal`.
- **Await `loadFileImages()` before you print.** A `FileImage` fetches its picture only near the viewport, so a long page otherwise prints without most of them. It resolves once every `FileImage` on the page shows. When one cannot be shown it rejects, and the Error's `missing` holds the `_File` of each, so the page can name them and still offer to print.
- **Let what prints run on.** Paper shows only the part of a scrolling box that is in view, so give such a box `print:h-auto print:max-h-none print:overflow-visible`. A `Modal` does this for its own `modal-box`.
- **Turn off the page's wide layout, and keep the preview's.** Breakpoints read the paper's width, so a `md:grid-cols-…` comes back on landscape paper. Put `print:block` on each grid that holds the preview. Leave the grids inside the preview alone, and give them no breakpoint wider than `sm:`, since portrait paper is narrower than `md:` at the margins the print dialog starts with. Photos side by side there are then side by side on paper.
- **Show each photo whole.** A fixed height with `object-cover` crops it, and an upright photo loses most of its height. Give each photo in the preview `mx-auto max-h-80 object-contain`, with no `h-…` or `w-…` of its own. The height that [Files](./files.md) asks for is for a page whose photos load as the person scrolls.
- **Keep together what belongs together.** Put `break-after-avoid` on each heading, and `break-inside-avoid` on each step, each picture and each label with its value.
- **Name the file.** Set `document.title` to the entry's title before `window.print()`, and put it back on `afterprint`. The browser offers it as the file's name.

## Fonts, and what a page may load

Every page answers with a `Content-Security-Policy` the platform sets. The app's `index.html` cannot change it.

- **Script, styles, pictures and fonts load from the page's own host.** Whatever is in the app's source is served there.
- **Google Fonts is allowed by name:** a stylesheet from `fonts.googleapis.com`, and the font files from `fonts.gstatic.com`.
- **Every other host is refused**, for a script, a stylesheet, a picture, a frame or a `fetch`. Inline `<script>` and `<style>` blocks and `style="…"` attributes are refused too, so write classes. A bound `:style` still works, since Vue sets it from script: use it for a value only known at run time, such as a width in percent.

The build loads Tailwind and daisyUI ahead of `src/style.css`, so that file holds only the app's own theme, typefaces and CSS.

A web font is loaded once in `index.html` and named once in `src/style.css`, so it is part of the theme and no element carries it:

```html @skip-check
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;700&display=swap" />
```

```css @skip-check
@theme {
  --font-display: "Playfair Display", ui-serif, Georgia, serif;
}
h1, h2, h3 { font-family: var(--font-display); }
```

`font-display` is then a class too, for the one other place that wants the typeface. To set the body's typeface, set `--font-sans` the same way.

A refused load is an error in the page's `log`, with the message `blocked by the Content-Security-Policy`. Its `data` names the `directive` and the `blocked` address. When an app needs a script, a style or a font from a host that is not allowed, say so in your reply: the user-developer asks Lumenize for it, and no code in the app can add it. A `fetch` to an outside API is not such a case. It waits for apps to have server code of their own, which is not built yet, so no app can call one today.

## Current user (`client.claims`)

The decoded JWT payload is on `client.claims` — `sub` (subject, the user's stable ID — a bare UUID minted by Mesh's auth layer), `aud` (the scope of this page's host, which is what the token can act from), `access` (the membership the token rests on — `{ authScope, scopeAdmin? }`), and any other claims your auth provider mints. The object is frozen; it is replaced wholesale on each token refresh (the values you key on — `sub`, `aud` — don't change within a session).

`client.claims` is `null` until the client's first token refresh completes, and `client` is not reactive — a `v-if` gated on it never re-evaluates. Studio-generated apps never see that window: the bootstrap top-level-awaits the factory's `ready` promise before the app mounts, so claims are populated before any component renders. A page with no session never mounts its app at all. That contract is pinned at [API reference § client.claims](./api-reference.md#clientclaims); the examples below rely on it. Outside a Studio bootstrap (admin tools, scripts), guard with `client.claims?.`.

```html @skip-check
<!-- Per-user keying — bind to this user's own list, looked up by their JWT sub. -->
<h2 v-if="store.resources.todoList[client.claims.sub]?.value">Your list</h2>
```

The same `client.claims.sub` keying works in script too.

### Gating admin-only UI

"Admin" has **two** independent sources, and admin-only UI checks both:

- **App admin** — a user holding `admin` on the relevant org-tree node. It is `admin`, directly or cascaded, on one area's node, such as `deals`. A grant on the root node would cover every area and every chat, so an app rarely makes one ([Access control](./access-control.md#what-everyone-shares-gets-a-node-too)). The grants live on the nodes at `store.resources._OrgNode`, so the UI tracks them as they change.
- **Scope admin** — an admin of this page's scope, which the token carries. They have effective admin over the scope and everything beneath it, but — being a scope property, not a node grant — they appear in no node's `grants` (see [the note in Resources](./access-control.md)). So you can't discover them from the tree.

[`client.resources.permissionAt`](./api-reference.md#resourcespermissionat) answers the permission the person on the page holds at a node, `'admin'`, `'write'`, `'read'` or `null`, counting both. It answers `undefined` until the page holds the tree, so a page that shows a refusal for `null` waits on `undefined`. It runs in the page with no call, so a template can ask it for every node it draws:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
import { computed } from 'vue';
import { ROOT_NODE_ID } from '@lumenize/resources/frontend';
import { client } from './nebula';

const isAppAdmin = computed(() => client.resources.permissionAt(ROOT_NODE_ID) === 'admin');
```

```html @skip-check
<button v-if="isAppAdmin" class="btn">Admin settings</button>
```

`isAppAdmin` is a **UI gate, not an authorization boundary.** It reads the tree the page holds and `client.claims`, both in the browser, so it only decides what *renders* — it is not a security check. Every privileged operation behind it is re-authorized server-side (`requirePermission` / the org-tree cascade on each transaction; passage and dominion, read from the page's host, on each mesh call). Never let a generated app treat a passing `isAppAdmin` as sufficient to expose an action whose server endpoint lacks its own permission check.

`client.claims` is the client-side counterpart of `originAuth.claims` server-side. See [mesh: the Client](/docs/mesh/lumenize-client#client-identity-clientclaims) for the surface and [Nebula auth flows](./auth-flows.md) for how the JWT is issued.

## Reading another mesh node: `store.at`

A page reads its own mesh node through `store.resources`. Above a workspace's Star sit its app's mesh node and its account's, and a page reads their platform types through `store.at`, which takes the tier: `'galaxy'` for the app, `'universe'` for the account. Every tree holds one `_About` at the id `ABOUT_ID`, with the name, picture and description its admins gave it, and anyone at all may read it. § *Whose name goes at the top* reads two of them.

- **Reading the entry subscribes to it,** as a read under `store.resources` does, so a rename arrives on an open page.
- **The entry reads `undefined` until it arrives, and its `name` is absent until an admin writes one.** Show the app's slug in the meantime.
- **Another mesh node's view holds the platform's types alone,** the ones whose names start with `_`. The app's own types live at the page's own mesh node, under `store.resources`.

[API reference § `store.at`](./api-reference.md#storeat) has the rest.

### Whose name goes at the top

An app its maker sells to customers gives each customer a workspace, and the people there came to that customer. A couple who hired Rosebud Weddings should read "Rosebud Weddings" at the top, whatever the app is called. So the page shows the workspace's name, and the app's where the workspace has none:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
import { ABOUT_ID } from '@lumenize/resources/frontend';

const about = computed(() => store.resources._About[ABOUT_ID]?.value);
const appName = computed(() => store.at('galaxy')._About[ABOUT_ID]?.value?.name);
// Nothing until the workspace's entry arrives, so the app's name never shows first where a customer's belongs.
const title = computed(() => about.value && (about.value.name || appName.value));
```

An app for one household or one team has no customer to name, so it shows `appName` alone.

## Subscription lifecycle

Auto-subscribe is already at work in the examples above — any `store.resources.*` read inside a component (`setup()`, `computed`, template, `watch`) subscribes that resource, with no manual `subscribe` call. This section is about the rest of the lifecycle: how live subscriptions are coalesced, and how they're released when components go away.

Subscriptions are reference-counted across the whole app. Reading the same resource from several places — multiple fields in one component, or several mounted components showing it at once — shares one subscription; the count tracks how many live references it has.

When a component unmounts, its reference drops. The subscription starts releasing only when the count reaches zero (the last component using the resource has gone away), and even then waits a **2-second grace period** (configurable via `createNebulaClient({ unsubscribeGraceMs: ... })`). If a new read appears within that window — tab-switch back, modal close-then-reopen, `<KeepAlive>` swap, click-to-edit toggle — the pending release cancels and the subscription stays live with no re-subscribe round-trip.

```html @skip-check
<!-- Click-to-edit. Toggling between the <h2> and <input> unmounts one and
     mounts the other — the subscription to store.resources.todo[id] survives
     the toggle because both reads happen well within the 2 s grace window. -->
<template v-if="store.resources.todo[id]?.value">
  <h2 v-if="!store.ui.editingTitle" @click="store.ui.editingTitle = true">
    {{ store.resources.todo[id].value.title }}
  </h2>
  <input v-else v-model="store.resources.todo[id].value.title"
         @blur="store.ui.editingTitle = false" />
</template>
```

For non-component cases (warming a cache before navigation, scripting, headless tests), call `client.resources.subscribe(rt, rid)` directly. The returned handle is `Disposable` — use `using` for auto-release on scope exit, or call `client.resources.unsubscribe(rt, rid)` manually if subscribe and unsubscribe happen in different places. See [API reference § resources.subscribe](./api-reference.md#resourcessubscribe).

**A handle a component takes in its setup goes away with the component.** That covers `client.resources.subscribe`, `createAndSubscribe`, `subscribeCurrent` and its siblings, and `client.subscribeCurrentSubscribers`, called synchronously in `<script setup>`: the handle is disposed when the component unmounts, with no `onBeforeUnmount`. Two calls stay yours to dispose: one made outside any component, and one made after an `await` in setup, where Vue has no active scope, as with its own `watch`.

Two parts of the lifecycle need no UI code: after a dropped connection reconnects, live subscriptions catch up by themselves; and when a new version of the app lands, a page Studio frames reloads once on any build, at the URL it was on (`onShouldRefreshUI`), a page in a tab of its own reloads once on a change of types alone, and a page already on the new version catches up.

## Plain Vue state

Anything **not** under `store.resources.*` is plain Vue reactive state. Two common patterns:

- **Instance-local** — Vue's [`ref` / `reactive`](https://vuejs.org/api/reactivity-core.html) inside `<script setup>`.
- **Shared across components or persists across remount** — put it on the store under a non-reserved prefix, typically `store.ui.*` (transient UI state like which panel is open) or `store.app.*` (app-wide state like the current view). The factory pre-seeds `store.ui` and `store.app` as empty objects, so first-level use (`store.ui.editingTitle = true`, `v-if="!store.ui.editingTitle"`) works with no setup.

Deeper state needs initialization before being used as a `v-model` target. The two kinds initialize differently:

- **`store.resources.*`** — create the resource on the server, typically via `client.resources.transaction({ ... op: 'create' ... })`. See [Atomic append](#atomic-append--adding-to-a-collection) for the pattern.
- **Plain Vue state** — initialize the intermediate objects locally; the factory does NOT auto-vivify under non-reserved prefixes. `v-model="store.ui.filters.tag"` requires `store.ui.filters` to already exist. Initialize it in `nebula.ts` at module load or in `onMounted`. A form's fields are refs of its own component instead ([Forms: explicit save](#forms-explicit-save)).


## Lists with `v-for`

For lists of resources, use a **container resource** whose value holds an array of IDs. Reading `store.resources.<rt>[<rid>]` for each ID inside the loop auto-subscribes that resource individually.

```typescript @skip-check
// Ontology (.d.ts-style file)
interface TodoList {
  items: string[];        // IDs of Todo resources, in display order
}

interface Todo {
  title: string;
  description: string;
  status: 'open' | 'done';
}
```

```html @skip-check
<!-- Subscribes to the container; each iteration subscribes to its todo.
     Removing an ID unmounts the <li>, decrements the refcount, and
     unsubscribes after the 2 s grace period. -->
<ul>
  <li v-for="todoId in store.resources.todoList[client.claims.sub]?.value?.items ?? []" :key="todoId">
    {{ store.resources.todo[todoId]?.value?.title ?? '...' }}
    <span v-if="store.resources.todo[todoId]?.value?.status === 'done'">✓</span>
  </li>
</ul>
```

A count like "open todos" is a **client-side computed**, derived from the subscribed todos — not a stored field. It recomputes automatically on any change (a local edit, a server fanout, or a committed transaction all mutate the reactive store), so it always matches what's on screen:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
import { computed } from 'vue';

const openCount = computed(() =>
  (store.resources.todoList[client.claims.sub]?.value?.items ?? [])
    .filter(id => store.resources.todo[id]?.value?.status === 'open').length
);
```

(Storing such an aggregate on the resource — for cross-view display without loading the items, or for time-series analytics over history — needs a server-enforced derived-field invariant, a future ontology capability. Until then, keep aggregates client-computed.)

The container is keyed per user — `('todoList', client.claims.sub)` — so each user has their own list, looked up by their JWT subject. Subscribing to a resource that doesn't exist yet is a server-side error, so the app creates the list on first visit: read, then create if absent. This runs in `nebula.ts` after `await ready` (claims are populated, and module evaluation finishes before any component renders):

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// nebula.ts (after `await ready`)
import { TODOS_NODE_ID } from './ontology';
const sub = client.claims.sub;

// Create the list under a node the user can write to. The app's hook made this
// one, and each person was granted `write` there when they were invited. They all
// read what it holds: a list only its owner may read goes on a node of its own
// (Access control § Every box in that tree is a node).
if (await client.resources.read('todoList', sub) === null) {
  try {
    await client.resources.transaction({
      [sub]: { op: 'create', typeName: 'todoList', nodeId: TODOS_NODE_ID,
               value: { items: [] } },
    });
    // Resolved, so the create landed. Two tabs of one person racing the first
    // create both resolve (the second create is a repeat of the first).
  } catch (err) {
    // Refused, or no answer in time. A create someone else won ("already exists")
    // rejects too, so re-read to disambiguate — the list now exists (someone won the
    // race, proceed) or it genuinely doesn't (a real failure to surface).
    if (await client.resources.read('todoList', sub) === null) {
      throw new Error('Could not create your list — check your connection and reload.', { cause: err });
    }
  }
}
```

(A node the user can write to is the only prerequisite. Whoever administers the Star may write at every node and holds no grant. Everyone else is granted the node, by an invite or by `setPermission` — see [Mutating the org/permission tree](#mutating-the-orgpermission-tree); who to ask is resolved client-side from the tree (see the [worked example](#worked-example-rendering-the-built-in-tree)).)

By contrast, a field whose elements are **inline objects** — composition *within* this one resource, e.g. a todo's `checklist: { text, done }[]` — iterates the same way but without auto-subscribing per item; the fields are right there in the value. The distinction is by type: a field typed as **another ontology type** (e.g. `assignees: User[]`) is a *relationship*, stored by id and read like `items` above — one auto-subscribe per id — never an embedded object; nesting is for inline composition only (see [Resources](./resources.md)).

This works for up to a few hundred items. A longer list is read by a query, as [Data several people share](#data-several-people-share-query-it) shows.

### Atomic append — adding to a collection

Creating a new resource and adding its ID to a container happens in **one transaction**, so neither orphan-todo nor dangling-reference state ever exists. For the "two users added at the same time" race, register a handler on the list type that returns `'use-this'` with a **set-union of `items`** — so neither client's just-added id is dropped (a plain `'use-server'` would orphan the loser's new todo) — see [Resources § per-resource handler](./resources.md#per-resource-behavior--the-ontransactionresourceresolution-handler).

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
async function addTodo(title: string) {
  const newId = crypto.randomUUID();
  const listSnap = store.resources.todoList[client.claims.sub];
  const list = listSnap?.value;
  if (!list) return;   // snapshot not arrived yet — see "Loading and first paint"

  // Both ops in one call → atomic. Either both commit or neither does.
  // ifUnchangedSince for the update auto-derives from store.resources.todoList[...]?.meta?.validFrom;
  // a missing baseline (resource never subscribed) rejects with InvalidArgumentError
  // before anything is sent — the snapshot guard above prevents that. The new todo
  // attaches under the same tree node as the list (meta.nodeId, not value — nodeId is
  // server-managed metadata). It resolves once both ops landed and rejects otherwise,
  // so a failure reaches the caller's catch.
  await client.resources.transaction({
    [newId]:             { op: 'create', typeName: 'todo', nodeId: listSnap.meta.nodeId,
                           value: { title, description: '', status: 'open' } },
    [client.claims.sub]: { op: 'update',    typeName: 'todoList',
                           value: { ...list, items: [...list.items, newId] } },
  });
}
```


## Data several people share: query it

A container keyed by the user's own `sub` is that user's alone: nobody else's page knows its id. For data a team shares, such as the Deals every salesperson works, read a **query** instead. A query finds resources by what they hold, so one person's page finds what another person made.

```typescript @skip-check
// src/ontology/types.d.ts
export interface Deal {
  title: string;
  /**
   * @title Stage
   * @index
   */
  stage: 'lead' | 'open' | 'won';
  amount?: number;
}
```

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// In a component's <script setup>
import { computed } from 'vue';
import { store } from './nebula';
// The ids of the app's own nodes, which its onNewOntologyVersion hook creates
import { DEALS_NODE_ID } from './ontology';

// One value: `ids` is undefined until the answer, and `readError` holds a refusal
const openDeals = store.queryCurrent({ typeName: 'Deal', nodeId: DEALS_NODE_ID, filter: { 'value.stage': 'open' } });
const amountOf = (id: string) => store.resources.Deal[id].value.amount ?? 0;
const largestFirst = computed(() => openDeals.ids && [...openDeals.ids].sort((a, b) => amountOf(b) - amountOf(a)));
```

```html @skip-check
<div v-if="openDeals.readError" role="alert" class="alert alert-warning">{{ openDeals.readError.message }}</div>
<ul v-else-if="largestFirst"><li v-for="id in largestFirst" :key="id">{{ store.resources.Deal[id].value.title }}</li></ul>
<div v-else class="skeleton h-24"></div>
```

- **Reading the query is what subscribes, and the component's unmount lets go.** The page writes no dispose. A descriptor that changes, such as a filter read from a `ref` inside a `computed`, lets go of the old query while the component lives. The same descriptor read anywhere on the page, its filter's keys in any order, is the same object.
- **`ids` is `undefined` until the whole result has arrived,** and `[]` when nothing matches. The page shows a skeleton while it waits, and an empty list only for `[]`.
- **The query delivers each Deal's value too.** Reading `store.resources.Deal[id]` in the loop finds it already held, so a list of any length opens one subscription, unlike a container's ids.
- **Query at the node the list's resources are created under.** Deals are created at the `deals` node, so the query reads there. `DEALS_NODE_ID` is a constant `src/ontology/index.ts` exports, and the app's `onNewOntologyVersion` hook creates the node under it before the page's version answers, so the page can query as soon as it loads ([Ontology § The app's nodes](./ontology.md#app-nodes)). A node made for one record, such as a list's own node, is that record's `meta.nodeId`.
- **Everyone who reads the `deals` node gets every open Deal, and anyone else is refused.** `openDeals.readError` then holds a `PermissionDeniedError` naming `deals`, `ids` stays `undefined`, and the page shows the refusal in the list's place. [API reference § Show the refusal, and offer to ask](./api-reference.md#show-the-refusal-and-offer-to-ask) adds the offer to ask for access. A page whose viewers read different parts of a list queries at the node each viewer's grant is on ([Access control § Drawing the tree](./access-control.md#drawing-the-tree-a-node-for-each-audience) has the rule).
- **Sort, count and total in the page.** The page holds every open Deal's value, so it orders them largest first itself, and a total or a count is a `reduce` over `openDeals.ids`.
- **A filter names a field as the page reads it, `'value.stage'`,** and a bare `stage` is a type error at build.
- **A filter needs an `@index` on a field it looks up by,** or `allowScan: true` for a type that will only ever hold a few resources. [`subscribeCurrent`](./api-reference.md#resourcessubscribecurrent) has the operators and the rule, and [Ontology § Indexes](./ontology.md#indexes) how to declare one.
- **Create a shared resource under a node the team can read,** not under a node only its author holds.

## Search a list by keyword

A page that searches all of an entry's text loads the whole list and searches it itself. Join and lower-case each entry's text once, in a `computed` of its own, and search that. Reading `store.resources` again on every letter takes about ten times as long.

```vue @check-example('apps/nebula/test/chromium/search/SearchEntries.vue')
<!-- SearchEntries.vue — searches all of an entry's text as the person types -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { store } from './nebula';
import { ENTRIES_NODE_ID } from './ontology';

const entries = store.queryCurrent({ typeName: 'Entry', nodeId: ENTRIES_NODE_ID });
// The word rides the URL, so a shared link opens the same list and Back returns to it.
const readWord = () => new URLSearchParams(location.search).get('q') ?? '';
const query = ref(readWord());
const onBack = () => { query.value = readWord(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));
watch(query, (word) => {
  const url = new URL(location.href);
  if (word) url.searchParams.set('q', word);
  else url.searchParams.delete('q');
  history.replaceState(null, '', url);
});
const texts = computed(() => (entries.ids ?? []).map((id) => {
  const { title, ingredients, steps, note } = store.resources.Entry[id].value;
  return { id, text: [title, ...ingredients, ...steps, note].join('\n').toLowerCase() };
}));
const matches = computed(() => {
  const word = query.value.trim().toLowerCase();
  return texts.value.filter(({ text }) => text.includes(word)).map(({ id }) => id);
});
const shown = computed(() => matches.value.slice(0, 50));
</script>

<template>
  <input v-model="query" type="search" aria-label="Search the entries" class="input w-full" />
  <div v-if="entries.readError" role="alert" class="alert alert-warning">{{ entries.readError.message }}</div>
  <p v-else-if="!entries.ids">Loading entries…</p>
  <template v-else>
    <p>{{ matches.length }} found</p>
    <ul><li v-for="id in shown" :key="id">{{ store.resources.Entry[id].value.title }}</li></ul>
  </template>
</template>
```

- **Show the first 50 matches and how many there are,** never all of them.
- **Say that the entries are loading until `ids` arrives.** That can take several seconds on a phone, and "0 found" would be wrong until then.

## Deleted resources: list them, and restore one

A delete leaves a tombstone, and an undelete brings the resource back. `store.queryDeleted` lists a node's deleted resources, each as its tombstone, so a page can offer a Restore button beside each one:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// In a component's <script setup>
// The deleted todos, each as its tombstone, which holds the value it was deleted with
const deleted = store.queryDeleted({ typeName: 'todo', nodeId: TODOS_NODE_ID });
// An undelete names the tombstone's moment, which auto-derives from the store
const restore = (id: string) => client.resources.transaction({ [id]: { op: 'undelete', typeName: 'todo' } });
```

```html @skip-check
<ul>
  <li v-for="id in deleted.ids ?? []" :key="id">
    {{ store.resources.todo[id].value.title }}
    <button class="btn btn-ghost btn-xs" @click="restore(id)">Restore</button>
  </li>
</ul>
```

- **An undelete with no `value` writes the value the todo was deleted with.** Pass a `value` to restore it changed. The host checks either against the ontology, so a value today's `todo` type refuses fails as `validation-failed`.
- **The restored todo leaves `deleted.ids` and enters a `store.queryCurrent` of the same node in one change,** so no render shows it in both lists or in neither.
- **Someone may restore it first, or restore it and delete it again.** The undelete then names a moment before that change, and the host refuses it. Restored first, the todo is a conflict, which its type's handler settles as any conflict. Deleted again, its fate is `'deleted'`, and the store holds the newer tombstone. An undelete of a todo that is not deleted is refused with `InvalidArgumentError`.
- **No other op writes a deleted resource.** An `update`, `move` or `delete` of one answers `deleted`, whatever moment it names.
- **A tree node comes back through `client.orgTree.undeleteNode`,** never an undelete, which the host refuses for `_OrgNode` ([The "Deleted" branch](#the-deleted-branch-deletedbranchvue)).

## Conditionals with `v-if`

Stock Vue. The one Nebula-relevant note: subscriptions inside an unmounted branch don't initiate. A `v-if="false"` branch's resource paths are NOT subscribed.

```html @skip-check
<!-- While `expanded` is false, the todo resource is NOT subscribed. -->
<div v-if="expanded">
  {{ store.resources.todo[id]?.value?.description }}
</div>
```

## Forms: explicit save

A form with a Cancel button copies the resource in when it opens, and its Save commits every field in one transaction. Cancel closes it and writes nothing. A field bound straight to the store with `v-model` is the other way to edit, and it needs no Save at all ([Concurrent edits](#concurrent-edits-and-long-form-text)).

The parent mounts the form with `v-if` once the resource has arrived, and passes the entry in. It never mounts the form over an entry that is still `undefined`, since the fields would copy nothing:

```vue @check-example('apps/nebula/test/chromium/forms/TodoEditor.vue')
<!-- TodoEditor.vue — mounts the form only once the todo has arrived -->
<script setup lang="ts">
import { ref } from 'vue';
import { store } from './nebula';
import TodoForm from './TodoForm.vue';

defineProps<{ id: string }>();
const editing = ref(false);
</script>

<template>
  <div v-if="store.resources.todo[id]?.readError" role="alert" class="alert alert-warning">
    {{ store.resources.todo[id].readError.message }}
  </div>
  <div v-else-if="!store.resources.todo[id]?.value" class="skeleton h-24"></div>
  <TodoForm v-else-if="editing" :id="id" :todo="store.resources.todo[id]" @close="editing = false" />
  <button v-else class="btn" @click="editing = true">Edit</button>
</template>
```

The form copies each field into a `ref` of its own, once, in `<script setup>`. The person's typing stays in those refs, so an edit someone else saves while the form is open leaves the fields alone:

```vue @check-example('apps/nebula/test/chromium/forms/TodoForm.vue')
<!-- TodoForm.vue — copies the todo in, and Save commits every field in one transaction -->
<script setup lang="ts">
import { ref } from 'vue';
import { isTransactionRefusedError } from '@lumenize/resources/frontend';
import { client } from './nebula';

const props = defineProps<{
  id: string;
  todo: { value: { title: string; description?: string; status?: 'open' | 'done' }; meta: { validFrom: string } };
}>();
const emit = defineEmits<{ close: [] }>();

// Copied once, as the form opens. An edit someone else saves meanwhile leaves these fields alone.
const title = ref(props.todo.value.title);
const description = ref(props.todo.value.description ?? '');
const status = ref(props.todo.value.status ?? 'open');
// The version the fields were copied from, which Save names.
let copiedFrom = props.todo.meta.validFrom;
const error = ref<string>();

async function save() {
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update', typeName: 'todo', ifUnchangedSince: copiedFrom,
        value: { title: title.value, description: description.value, status: status.value },
      },
    });
    emit('close');
  } catch (err) {
    if (isTransactionRefusedError(err) && err.latestMoment) {
      // Someone else saved first. Keep what was typed, and name their version, so the next Save replaces it.
      copiedFrom = err.latestMoment;
      error.value = 'Someone else saved this while you were editing. Save again to replace it, or Cancel to keep theirs.';
    } else {
      error.value = (err as Error).message;
    }
  }
}
</script>

<template>
  <form @submit.prevent="save">
    <input v-model="title" class="input" data-testid="todo-title" />
    <textarea v-model="description" class="textarea"></textarea>
    <select v-model="status" class="select">
      <option value="open">Open</option>
      <option value="done">Done</option>
    </select>
    <p v-if="error" role="alert" class="text-error" data-testid="todo-error">{{ error }}</p>
    <button type="submit" class="btn btn-primary" data-testid="todo-save">Save</button>
    <button type="button" class="btn btn-ghost" data-testid="todo-cancel" @click="emit('close')">Cancel</button>
  </form>
</template>
```

- **Save names the version the fields were copied from,** `meta.validFrom`, as `ifUnchangedSince`. So when someone else saved the todo after the form opened, the host refuses the Save instead of writing over their change.
- **The refusal carries `latestMoment`,** the moment the host refused at. The form keeps what was typed, says that someone else saved, and names `latestMoment` from then on. The next Save replaces their change, and Cancel keeps it. [API reference § Explicit version override](./api-reference.md#explicit-version-override) has the rule.
- **A deletion made since the form opened is refused with `latestMoment` too,** and the refusal's `resources[id].kind` is then `'deleted'`. The next Save answers `deleted` again, whatever moment it names, since only an undelete writes a deleted resource. So a form whose resource others can delete reads the kind, says the todo was deleted, and offers the Restore of [Deleted resources](#deleted-resources-list-them-and-restore-one).
- **Any other refusal carries no `latestMoment`,** a validation or permission refusal among them. The form shows its message.
- **Mount the form by `v-if`, never by toggling `display`,** so each opening runs `<script setup>` again and copies the newest value.

## Recursive components

Each recursive instance auto-subscribes to its own resource (the foreign-key pattern from [Lists](#lists-with-v-for) applied at every level). Unmounting decrements the refcount; grace period applies as usual.

```vue @skip-check
<!-- TreeNode.vue -->
<script setup lang="ts">
import { store } from './nebula';

defineProps<{ nodeId: string }>();
</script>

<template>
  <span>{{ store.resources.treeNode[nodeId]?.value?.label ?? '...' }}</span>
  <ul v-if="(store.resources.treeNode[nodeId]?.value?.childIds?.length ?? 0) > 0">
    <!-- `childIds` is an array of node IDs (foreign-key pattern from "Lists"
         above). Each recursive <TreeNode> auto-subscribes to its own resource
         via store.resources.treeNode[childId]. -->
    <li
      v-for="childId in store.resources.treeNode[nodeId].value.childIds"
      :key="childId"
    >
      <TreeNode :node-id="childId" />
    </li>
  </ul>
</template>
```

Mount the recursive component from any parent at a known root id: `<TreeNode :node-id="rootId" />`.


## Mutating the org/permission tree

The tree itself is mutable through `client.orgTree.*` methods. Each method that changes it requires the caller to hold a specific permission on the target node — `admin` for permission grants, `write` for structural changes (create, reparent, delete, rename, relabel; edge ops check the parent). The one hybrid is `addEdge`, which also requires `admin` on the *child*: adding a parent edge widens who has access to the child's subtree, so the child side demands the permission `setPermission` demands, `admin`. Failures reject the returned Promise.

A grant you write is keyed by a person's `sub`, a bare UUID, or by `anyone`. A grant you read back from the tree can also be keyed by what holds it, as `agent:lumenize` is, so a view asks `isPersonSub` before it treats a key as a person: a roster of who something is shared with keeps only the people (see [Access control § Permissions table and resolution](./access-control.md#permissions-table-and-resolution)).

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// Grant a permission. `sub` is a JWT subject claim — a bare UUID (the current
// user's is client.claims.sub; other users' subs come from wherever your app
// stores its member list). `level` is 'read' (view), 'write' (edit +
// structural changes), or 'admin' (write + manage permissions).
// Caller must hold `admin` on `nodeId`.
await client.orgTree.setPermission(nodeId, bobsSub, 'read');

// Revoke. Idempotent — no-op if `sub` has no grant on this node.
await client.orgTree.revokePermission(nodeId, bobsSub);

// Create a child node — YOU supply the id (a UUID), so you have it immediately
// (no round-trip) and a retry with the same id is idempotent. Caller must hold
// `write` on `parentNodeId`.
const listShoppingId = crypto.randomUUID();
await client.orgTree.ensureNode(listShoppingId, userAliceNodeId, 'list-shopping', 'Shopping');

// Co-ownership sharing — the two-party share-accept flow from Resources §
// Access control. Step 1, owner offers (runs as Alice): grant Bob admin on
// the list.
await client.orgTree.setPermission(listShoppingId, bobsSub, 'admin');

// Step 2, recipient accepts (runs as Bob): the edge makes the list a child
// of both user-alice AND user-bob, so Bob's admin on user-bob now cascades
// to it. addEdge requires `write` on the new parent + `admin` on the child.
await client.orgTree.addEdge(userBobNodeId, listShoppingId);

// Step 3 (runs as Bob): drop the step 1 grant. His admin on user-bob reaches
// the list through the edge, and a grant left behind would outlive it.
await client.orgTree.revokePermission(listShoppingId, bobsSub);

// "Remove from my account" = delete only this user's edge to the list.
// The list lives on under its other parents.
await client.orgTree.removeEdge(userBobNodeId, listShoppingId);
```

The full surface (`reparentNode`, `deleteNode`, `undeleteNode`, `renameNode`, `relabelNode`) is at [API reference § client.orgTree](./api-reference.md#clientorgtree). For the conceptual model (cascading permissions, the two sharing approaches, when to use which), see [Resources § Access control](./access-control.md).

## Worked example: rendering the built-in tree

**Every Nebula app receives the same built-in org/permission tree** — the structure that resources are attached to for permissions and tenancy. Every connected client holds the full tree at `store.resources._OrgNode` — structure *and* the full permissions table (opaque-ID-keyed; see [Resources § Access control](./access-control.md) for what that exposes and why). Visibility is intentionally not restricted — the sub-second-RTT permission UX wants every client to know the full shape locally, to grey out inaccessible nodes and resolve who to ask for access. Most apps will surface it somewhere in their UI; rendering it as a tree view is the most common form (others: a flat list of accessible nodes, a breadcrumb selector for the current scope, a permission-grant dialog).

The example pulls together: reading the built-in org tree from the store, walking it in a `computed`, recursive Vue components, per-instance state, a context menu built from the person's permission at each node, and `provide` / `inject` to broadcast a derived signal down the tree. It includes multi-parent rendering (the tree allows a node to have more than one parent — see [Resources § Access control](./access-control.md) for why and the tradeoffs), virtual "Deleted" and "Orphaned" branches, and search with match highlighting + auto-expand of ancestors of matches.

### The tree shape

`store.resources._OrgNode` holds an entry for each node of the tree, keyed by the node's UUID, like any list of resources. An entry's `value` is `{ slug, label, parents, grants }`: `parents` is the ids of the node's parents, so adjacency lives on the child, and `grants` holds a `{ permission, profileId }` for each `sub` granted something here (see [`_OrgNode`](./api-reference.md#orgnode)). For O(1) parent/child lookups while walking, build an `OrgTreeView` with `buildOrgTreeView(store.resources._OrgNode)` (exported from `@lumenize/resources/frontend`); the `tree.ts` helpers below use it.

The page holds the tree as one live query from the moment it connects, so a change is a patch to the one node it wrote: the other entries keep their identity, and a `computed` over one node does not re-run for another's change. Every member of the app holds the same tree, the person who made the change included. `client.orgTree.*` has no optimistic local write, so the host's answer is what updates your own store. A tree change and the lists it moves arrive together, so a template never sees a list under a node without its rows.

`store.resources._OrgNode` is **read-only**: a write there throws `InvalidArgumentError` in the page. Change the tree through [`client.orgTree`](./api-reference.md#clientorgtree). A page writes any type whose name starts with `_` only as that type allows ([API reference § The platform's types](./api-reference.md#platform-types)).

**Multi-parent rendering**: a node with parents `[A, B]` renders once under each. The derivation walks every parent edge; each rendered position is its own `OrgTreeNode` instance with independent per-instance state automatically.

**A deleted node is not in the tree.** `deleteNode` takes a node out of the tree, and `undeleteNode` brings it back. While a page holds `store.queryDeleted` of the tree, each deleted node's tombstone sits in `store.resources._OrgNode` beside the live nodes, with `meta.deleted: true`, as a deleted resource of any type does in its type's slice. So walk the tree through `buildOrgTreeView`, which leaves tombstones out, and check `meta.deleted` when walking any slice directly. A node whose every parent is gone has no path to the root, and the tree still holds it: those are the orphans.

**Virtual branches**: "Orphaned" is derived from the tree, under the id `__orphaned__` in the derived `TreeNodeData` tree. Real tree nodes have a UUID `nodeId`, so the derived `TreeNodeData.id` is a hyphenated hex UUID for every real node; the underscore-prefixed virtual id can't collide with a UUID. "Deleted" is a branch of its own, below: it starts closed, lists the deleted nodes only while it is open, and offers each one's undelete.

### Derivation helpers (`tree.ts`)

```typescript @skip-check
// tree.ts — shape + derivation helpers used by App.vue and OrgTreeNode.vue.
import { ROOT_NODE_ID, buildOrgTreeView, type OrgNodes } from '@lumenize/resources/frontend';

export interface TreeNodeData {
  id: string;                                       // the node's id for real nodes; '__orphaned__' for the virtual branch
  label: string;
  labelRuns?: { text: string; match: boolean }[];   // populated when query is non-empty
  children: TreeNodeData[];
}

// Walks from ROOT_NODE_ID, rendering a node under each of its parents. Collects
// the nodes not reachable from the root into __orphaned__. When `query` is
// non-empty, splits each label into labelRuns = [{text, match: boolean}, ...]
// so the template can render match highlighting safely without v-html.
export function deriveTreeWithVirtuals(
  nodes: OrgNodes,
  query: string,
): TreeNodeData {
  // Build the adjacency view once (childrenByParent / parentsByChild, from each
  // node's `parents`), then walk from ROOT_NODE_ID: view.childrenByParent.get(id)
  // for each node's children, nodes[id].value for its { slug, label }.
  const view = buildOrgTreeView(nodes);
  return { /* root TreeNodeData */ } as TreeNodeData;
}

// For each node whose labelRuns contains a match, adds every ancestor id to
// `ids` (App.vue provides the result as the auto-expand set).
export function walkAndCollectAncestorsOfMatches(
  tree: TreeNodeData, ancestors: string[], ids: Set<string>,
): void { /* ... */ }
```

### Component (`OrgTreeNode.vue`)

```vue @skip-check
<!-- OrgTreeNode.vue — recursive tree row + child list. -->
<script setup lang="ts">
import { computed, ref, inject, watch, type Ref } from 'vue';
import { client } from './nebula';
import type { TreeNodeData } from './tree';

const props = defineProps<{ node: TreeNodeData }>();

// What the person on this page may do at this node, worked out here with no call,
// and only for a node that is drawn. `write` renames, relabels, adds a child or
// deletes; `admin` also grants, invites and moves the node.
const permission = computed(() => client.resources.permissionAt(props.node.id));
const menu = computed(() => [
  ...(permission.value === 'admin' || permission.value === 'write' ? ['Rename', 'Add a child', 'Delete'] : []),
  ...(permission.value === 'admin' ? ['Share', 'Move'] : []),
  ...(permission.value === 'read' ? ['Request write'] : []),
  ...(permission.value === null ? ['Request read'] : []),
]);

// Per-instance state: each OrgTreeNode instance has its own isOpen.
const isOpen = ref(false);
const toggleOpen = () => { isOpen.value = !isOpen.value; };

// App.vue provides a reactive set of ids to auto-expand on search match.
// When our id appears in the set, flip isOpen to true.
const expansionsForQuery = inject<Ref<Set<string>>>('expansionsForQuery');
watch(
  () => expansionsForQuery?.value,
  (set) => { if (set?.has(props.node.id)) isOpen.value = true; },
  { immediate: true },
);
</script>

<template>
  <li>
    <button v-show="node.children.length" @click="toggleOpen">
      {{ isOpen ? '▼' : '▶' }}
    </button>

    <!-- Plain label when not searching; highlighted runs when query is active. -->
    <span v-if="!node.labelRuns">{{ node.label }}</span>
    <span v-else>
      <span v-for="(run, i) in node.labelRuns" :key="i"
            :class="{ 'bg-warning': run.match }">{{ run.text }}</span>
    </span>

    <!-- No "…" where the menu would be empty, as on the virtual branch. -->
    <details v-if="menu.length" class="dropdown">
      <summary class="btn btn-ghost btn-xs">…</summary>
      <ul class="menu dropdown-content"><li v-for="action in menu" :key="action"><a>{{ action }}</a></li></ul>
    </details>

    <ul v-if="isOpen">
      <OrgTreeNode v-for="child in node.children" :key="child.id" :node="child" />
    </ul>
  </li>
</template>
```

### The "Deleted" branch (`DeletedBranch.vue`)

The branch starts closed, and lists the deleted nodes through a component it mounts only while it is open. That component's read of `store.queryDeleted` holds the list, and its unmount lets go, so no page pays for deleted nodes until someone looks.

```vue @skip-check
<!-- DeletedBranch.vue — a branch that mounts its list only while it is open. -->
<script setup lang="ts">
import { ref } from 'vue';
import DeletedNodes from './DeletedNodes.vue';

const isOpen = ref(false);
</script>

<template>
  <li>
    <button @click="isOpen = !isOpen">{{ isOpen ? '▼' : '▶' }}</button> Deleted
    <DeletedNodes v-if="isOpen" />
  </li>
</template>
```

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
// DeletedNodes.vue's <script setup>
// The tree's deleted nodes, wherever they sat, each as its tombstone. A delete enters the
// list and an undelete leaves it, with the tree change that caused it.
const deleted = store.queryDeleted({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID });
```

```html @skip-check
<!-- DeletedNodes.vue's template. Each tombstone is in the store at its id, with the value it deleted. -->
<ul>
  <li v-for="id in deleted.ids ?? []" :key="id">
    {{ store.resources._OrgNode[id]?.value?.label }}
    <button class="btn btn-ghost btn-xs" @click="client.orgTree.undeleteNode(id)">Undelete</button>
  </li>
</ul>
```

`undeleteNode` asks `write` at the node as it would stand once back, which a grant kept on its tombstone gives. It is refused where bringing the node back would close a loop or put two nodes of one slug under a parent, and the message says which.

### Root component (`App.vue`)

```vue @skip-check
<!-- App.vue — search input + tree derivation + provide auto-expand set. -->
<script setup lang="ts">
import { computed, provide, onMounted } from 'vue';
import { buildOrgTreeView } from '@lumenize/resources/frontend';
import { store } from './nebula';
import OrgTreeNode from './OrgTreeNode.vue';
import DeletedBranch from './DeletedBranch.vue';
import { deriveTreeWithVirtuals, walkAndCollectAncestorsOfMatches,
  type TreeNodeData } from './tree';

onMounted(() => { if (!store.ui.search) store.ui.search = { query: '' }; });

// The page holds the tree's nodes at store.resources._OrgNode from the moment it
// connects — read them reactively here. Re-runs when a node changes or the query does.
const tree = computed<TreeNodeData | null>(() => {
  const nodes = store.resources._OrgNode;
  if (!nodes || Object.keys(nodes).length === 0) return null;
  return deriveTreeWithVirtuals(nodes, (store.ui.search?.query ?? '').toLowerCase());
});

// Pure derivation (returns a Set, doesn't mutate component state) — every
// OrgTreeNode instance rendered at the same id (multi-parent positions) sees
// the same set independently.
const expansionsForQuery = computed<Set<string>>(() => {
  const t = tree.value;
  const q = store.ui.search?.query;
  if (!q || !t) return new Set();
  const ids = new Set<string>();
  walkAndCollectAncestorsOfMatches(t, [], ids);
  return ids;
});
provide('expansionsForQuery', expansionsForQuery);
</script>

<template>
  <input v-if="store.ui.search" v-model="store.ui.search.query" placeholder="Search…" />
  <ul v-if="tree"><OrgTreeNode :node="tree" /><DeletedBranch /></ul>
</template>
```
