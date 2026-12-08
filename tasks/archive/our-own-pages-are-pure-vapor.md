# Our own pages are a pure Vapor app

**Status:** Built 2026-12-07 and 2026-12-08, and archived 2026-12-08. Pass 1 was written 2026-12-06 on Larry's ask of the same day. Stage 1 ran that day and its findings are applied. Larry read Pass 1 that day, and the phases were written after. Stage 2 ran that day and its findings are applied. No question is open. It builds after [nebula-accounts-and-apps-have-names.md](nebula-accounts-and-apps-have-names.md) and before [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md). Claude's calls are D2, D3 and D5 to D11.

## Conventions

Items carry IDs, numbered in the order they were raised and never reused. D3 is the third decision made, wherever its row sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent.
- `C` is a claim the design rests on that someone can check.
- `Q` is an open question.
- `D` is a decision.

## Objective

**Every page we wrote ourselves runs as a pure Vapor app, before any generated app does.**

| Where | Today | After |
|---|---|---|
| `src/main.ts` and `src/auth/main.ts` | `createApp(…)` | `createVaporApp(…)` |
| A component | compiled as an ordinary component | the same text, compiled as Vapor by the build |
| An icon | `import { Trash2 } from 'lucide-vue-next'` | `import Trash2 from '~icons/lucide/trash-2'` |
| `npm run audit:vapor` | does not exist | refuses what the Vapor compiler lets through in silence |

## Context

**Larry asked for this on 2026-12-06: use Vapor on our own pages before making every user-developer's app use it.** His reasons were that our pages are where most of our UI code is, that the deterministic check will change once it has run over real code, and that other things will come out as learning.

**Our pages are one package, `apps/nebula-studio-ui/`, with two entries.** This file says *our pages* for all of them:

- **`index.html` mounts `App.vue`.** On an app's host it is Studio. On an account's host it shows the account's page, `UniverseView.vue`.
- **`auth-app.html` mounts `AuthApp.vue`.** It holds Home and the pages for login, signup, logout and the emailed link.

The package is about a dozen components, and `App.vue` is nearly half its lines.

**A pure Vapor app is one mounted with `createVaporApp`, with no `vaporInteropPlugin`, whose bundle holds no virtual-DOM runtime.** Vue 3.6 compiles a component in one of two modes. The ordinary mode builds a virtual DOM. Vapor compiles a template to code that touches the DOM directly. An app that mixes the modes ships both runtimes. The experiment measured 50.58 KB for a Vapor component in an ordinary app, against 25.31 KB ordinary and 14.66 KB pure Vapor ([experiments/vue-vapor-autosubscribe/RESULTS.md](../../experiments/vue-vapor-autosubscribe/RESULTS.md) § *Bundle size*).

**A generated app proves less than our pages can.** The seed page of a generated app is one component with one icon. Our pages are full of `computed()` and `watch` getters, `v-for` lists and `v-model` bindings. They also hold overlays the URL opens and a chat that streams. About half the `/live` scenarios drive them in a browser. Their source is fixed in git and no model writes it, so a scenario that reds after the switch reds again on the next run, and the diff is its cause.

What stands in the way today:

- **B1. `lucide-vue-next` renders nothing in a pure Vapor app.** Chromium shows a comment node where the `<svg>` belongs, with no console message. The experiment's § *Icons* measured that on version 1.0.0, which is the copy npm hoists to the root. `grep -rln lucide-vue-next apps/nebula-studio-ui/src` lists the files that import it.
- **B2. Both entries mount with `createApp`.**
- **B3. No check exists for what the Vapor compiler lets through.** `v-memo` compiles and is dropped, `@vue:mounted` compiles, and `getCurrentInstance()` compiles and returns `null`. Of the things DI4 refuses, our source holds two today: the `createApp` imports of B2 and the `lucide-vue-next` imports of B1.
- **B4. The repo pins `3.6.0-rc.10`.** On 2026-12-06 npm's `rc` tag is several release candidates ahead, and 3.6.0 has not shipped. This build moves to whatever is current when it starts.
- **B5. No scenario asserts that a given component drew anything.** A scenario that opens a page passes when one component on it renders a comment node, which is how B1 could ship green.

The design below runs in this order:

- **The Vue version:** DI1.
- **The check and its messages:** DI4 and DI8.
- **What makes the pages Vapor:** DI2, DI9 and DI3.
- **How we know it works:** DI5 and DI6.
- **What the next file takes:** DI7.

## Goals

1. **Our pages ship one runtime.** The move is whole or not made (DI3).
2. **Every component of ours is seen to draw, on both compile paths.** Today a scenario proves a page opened, and not that each component on it rendered (B5). Each component gets an element of its own that some scenario asserts visible, on the dev server and on the built bundle (DI5, DI6).
3. **The check has run over real code before a model meets it.** That run shows what it can: the check reds on real source of ours, it refuses nothing in our source once converted, and each silent difference this build meets becomes a refusal (DI4).
4. **A refusal teaches.** Each one says what to write instead and why, so the agent that reads it fixes the line and does not write it again (DI8). Today's nearest thing, a finding from `checkVueSfc`, says only what is wrong.
5. **What this build learns is written where the next file reads it.** Each surprise is a row, not a memory (DI7).

## Relationships

- **After [nebula-accounts-and-apps-have-names.md](nebula-accounts-and-apps-have-names.md)**, which is built and archived, and edited `App.vue`, `UniverseView.vue` and the avatar menu. This file converts those files as that build leaves them.
- **Before [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md).** That file's Pass 1 is revised from this build's notes, and its phases are written after. The two divide the work this way:
  - **This file owns** the Vue pin (DI1), the check's module with its list of refusals and its rule of reading parsed source (DI4), the message a refusal carries (DI8), and the check that reads a `dist/` for the virtual-DOM runtime (DI6).
  - **That file owns** failing a generated app's build on a refusal, delivering the refusal to Studio's model, and the scaffold's own files.
  - **If this build stops at DI3**, that file still builds, from the defect this file records. Its seed page is one component the experiment already measured, so the first invite does not wait on a Vue fix.
- **Before [the-store-answers-in-values.md](../the-store-answers-in-values.md)**, which builds between the two Vapor files. It edits `App.vue` and both entries as this build leaves them, so its pages are Vapor components from its first line.
- **[roadmap-pre-alpha.md](../roadmap-pre-alpha.md)** carries this as row RM53, gated `deploy`, ahead of the generated-app row, RM54.

## Current state

Built already:

- **`apps/nebula-studio-ui/`**, with `vue` pinned at `3.6.0-rc.10` and `@vitejs/plugin-vue` declared `^6.0.8`. The lockfile holds 6.0.8, and the image installs the scaffold with no lockfile, so it takes the newest 6.x. Its icons are `lucide-vue-next` and its type check is `vue-tsc`. Its `vite.config.ts` calls `vue()` with no options. *Adapted:* DI1, DI2 and DI9.
- **`@vitejs/plugin-vue` 6.0.8 has `features.vapor`**, which compiles every `<script setup>` component as Vapor with no word in the file. *Carried over:* DI2 turns it on.
- **Every component is `<script setup>`.** None has a plain `<script>`, a slot or a `<component :is>`, and none calls `h()`. None uses a built-in component such as `<Transition>` or `<Teleport>`. *Carried over unchanged:* the components' own text changes only at its icon imports.
- **The components do use things Vapor implements on code paths of its own.** Among them are a template ref (`transcriptEl`), `v-show`, a scroll after `nextTick` and `v-model` on inputs. There is also a native `<dialog>`, `<template v-for>`, `defineProps` with `defineEmits`, and key modifiers such as `@keydown.enter.exact.prevent`. *Carried over, at risk:* C1 to C3 cannot see whether each behaves the same, so Pass 2 names the scenario that exercises each one.
- **The store's auto-subscribe works inside a Vapor component**, checked with a mutation in the experiment above. A getter that switches ids subscribes the new id since commit `adb66fd`. *Carried over.*
- **The `/live` harness serves our pages through the vite dev server and drives them with Playwright** (`harness/lib/browser.ts`). *Carried over:* DI5 runs it, and a deployed pass beside it.
- **`npm run audit:classes` and `npm run audit:urls`** are narrow checks over this package. *Carried over:* both still pass. `audit:vapor` is a narrow check too, in `apps/nebula/package.json` (D3).
- **`checkVueSfc` runs under plain Node in the `offline` test project**, from `apps/nebula/container/compiler/`. *Carried over:* the check's module sits beside it and its fixtures run in the same project (D3).
- **The `frontend` and `ui-smoke` test projects** import this package's logic and drive its pages. *Carried over:* both pass unchanged.
- **The image vendors `packages/resources` as source and bakes the scaffold's `vue`** (`container/Dockerfile`). *Adapted:* DI1 moves both, so DI1 changes the image.
- **`apps/nebula/package.json` also lists `lucide-vue-next`**, and npm hoists it to the root. So an import of it from our pages resolves after this package drops its own entry. *Carried over:* the entry stays until the generated-app file removes it, and DI4 refuses the import meanwhile.

Missing:

- The newer Vue pin.
- The check, as a module and as an audit, with messages that teach.
- Two entries that mount with `createVaporApp`, and a build that compiles every component as Vapor.
- Icons that render.
- An element in each component that a scenario asserts visible, and a check that the bundle holds one runtime.

## Design intent

### The Vue version

**DI1. Every Vue pin moves to the newest release candidate first, in one commit, and that commit changes the image.** These move together:

- the root `package.json`, whose `vue` entry exists only for its `overrides` block;
- `apps/nebula`, `apps/nebula-studio-ui` and `packages/resources`;
- the scaffold, `apps/nebula/container/app/package.json`, and the image's compiler, `apps/nebula/container/compiler/package.json`;
- `@vitejs/plugin-vue`'s floor, in our package and in the scaffold, to the version the image resolves, so our pages and the image compile through one plugin version. That is the version current when this build starts, and its `vue` peer range is read then.

`packages/resources` is vendored into the image beside the scaffold's `vue`, so the pins cannot move apart (D8). `scaffold-seed.ts` is regenerated in the same commit. `experiments/vue-vapor-autosubscribe/` keeps its pin, since an experiment is not maintained (`workflow.md` § *Experiments*). This lists every pin that moves:

```sh
grep -rn '3\.6\.0-rc' --include=package.json --exclude-dir=node_modules --exclude-dir=experiments .
```

**A full run follows before anything else changes**, so a failure after it belongs to Vapor and not to the bump. A full run is `npm test`, the `chromium` and `ui-smoke` test projects, which `npm test` leaves out, and the local sweep, `drive.ts all`, with its container scenarios. The image's deployed pass is the one that closes the build (DI5). If 3.6.0 has shipped by then, the pins move to it, and each `overrides` block goes with its note, in the root and in the scaffold.

### The check and its messages

**DI4. The check is one module, it lands before the pages change, and our own source is the first thing it reads.** It lives beside the type check, in `apps/nebula/container/compiler/`, because the generated-app build is where it ends up (D3). It takes a source tree and returns refusals, each with a file, a line and the message DI8 describes. `npm run audit:vapor` runs it over `apps/nebula-studio-ui/src`. It reads the parsed source, so the same word in a comment or a string is not refused. It refuses these:

- a `.vue` file whose only script is a plain `<script>`;
- `v-memo` in a template;
- an `@vue:` event in a template, such as `@vue:mounted`;
- a call to `getCurrentInstance`;
- an import of `createApp` from `vue`;
- an import from `lucide-vue-next` (D7).

**Landing first gives the check a real red** (D5). Run over our pages as they are today, it refuses both `createApp` imports and every `lucide-vue-next` import. This build then fixes each of them from the message alone, which is the first reading DI8's messages get. Once the pages are converted it refuses nothing, which shows it has no false positive on a dozen real components.

**The list is measured on the pinned version, never remembered.** Vue publishes no reference for what Vapor leaves out: on 2026-12-06 vuejs.org has no Vapor page, and the only account is the changelog on the `minor` branch. The list above was measured on `rc.10`. Vapor has changed since: a later changelog entry adds `@vue:` lifecycle events on components. So once DI1 has moved the pin, each refusal above is measured again on that version, the way the experiment's § *What the Vapor compiler lets through* measured it. One that now works is dropped from the list, and its row in § *What the generated-app file takes* says so.

**The list grows from what this build meets.** Each thing that compiled, built green and behaved differently under Vapor becomes a refusal, with the component that showed it as its test. The list above is where the check starts and not what it has to end as.

- **C12.** Each refusal in the module is of a construct that, on the pinned version, compiles and then does nothing or the wrong thing. Its fixture shows that, in a browser, with the check turned off.
- **C6.** Each refusal reds on a fixture that holds the construct, and the check passes on our converted source.
- **C10.** The module imports only what both the image's `/build` and the local workspace resolve, as `sfc-check.ts` does.

**DI8. A refusal's message says what was found, what to write instead, and why.** Its reader is an agent in the middle of a turn: Studio's model for a generated app, and Claude Code for our own pages. A message that only forbids costs that reader a round of guessing, and teaches nothing for the next component. So each refusal carries these, in this order:

- **Where and what:** the file, the line, and the construct as written.
- **What to write instead:** the replacement, as code the agent can paste and adapt. This part carries the fix.
- **Why:** a few words that name the mode and the rule, such as "this app is pure Vapor, which has no Options API". They give the agent the terms to search its training for, and the message explains no mechanism (Larry, 2026-12-06).

For a component written with the Options API, the message reads:

```text
src/TaskList.vue:1  <script lang="ts">
  Write instead:  <script setup lang="ts">, with ref(), computed() and onMounted() from 'vue'.
  Why: this app is pure Vapor, which has no Options API.
```

- **Each refusal's test asserts that it has a *Write instead* and a one-line *Why*.** A refusal added with no replacement fails its own test. The test does not pin the *Why*'s words, which stay free to change once a real model has read them.
- **A refusal with no replacement says so.** `v-memo` has none: the message says to delete it, and its why is "this app is pure Vapor, which ignores `v-memo`".
- **Our own pages are the first reader.** The build notes record, for each refusal this build met, whether the message alone was enough to fix the line. A message that was not enough is reworded before the next file takes the module.
- **C8.** Each refusal's message holds a replacement and a why, checked by fixture here. Whether Studio's model fixes the line from the message is the generated-app file's to see, with the real model on a refused construct, as a reported limb and not a gate.

### What makes the pages Vapor

**DI2. The build compiles every component as Vapor, and no file says so.** `vite.config.ts` calls `vue({ features: { vapor: true } })`, and both `main.ts` files mount with `createVaporApp`.

- **C1.** With `features.vapor` on, a `<script setup>` component compiles as Vapor with no per-file word. Read in the plugin's `canForceVaporMode`; checked here on a built page.
- **C2.** `vue-tsc` passes with `"vueCompilerOptions": { "vapor": true }` in the package's `tsconfig.json`, and both `createVaporApp(…)` calls type-check with no cast. `vue-tsc` never reads `vite.config.ts`, so it needs the setting of its own.
- **C3.** The dev server, `npm run dev`, serves and hot-reloads a Vapor component. A generated app never runs a dev server, so only this file can find out.

**DI9. Our icons are compiled into Vapor components at build time.** `unplugin-icons` with `compiler: 'vue-vapor'` joins this package's `vite.config.ts`, with `@iconify-json/lucide` as its icon data (D4). Each import of `lucide-vue-next` becomes an import of `~icons/lucide/<name>`, and `lucide-vue-next` leaves this package.

- **C4.** `vue-tsc` resolves `~icons/lucide/trash-2` once `tsconfig.json` names the declaration `unplugin-icons` ships.
- **C5.** Each name we import, in kebab case, resolves under `~icons/lucide/`. `Home` and `Loader2` are the ones to check first, since Lucide renamed them `house` and `loader-circle`. A name that does not resolve fails the bundle.
- **C11.** `unplugin-icons` and `@iconify-json/lucide` each install once, at the root, and the plugin finds the icon data from every directory vite is started in: this package, the repo root, which the harness uses, and `apps/nebula`, which `ui-smoke` uses.

**DI3. The move is whole.** `vaporInteropPlugin` is never installed, because a page that mixes modes ships both runtimes and stops being evidence about a pure Vapor app (D2). If a component cannot be made to work under Vapor, the build stops with the repo in this state:

- **Kept:** the pin of DI1, and the check with its messages.
- **Reverted together:** `features.vapor`, both `createVaporApp` mounts and the icon swap, since `~icons` components render only in a Vapor app.
- **Written:** the defect, with a reproduction, as a row of § *What the generated-app file takes*.

Larry then decides whether our pages wait for a Vue fix. The generated-app file does not wait on that decision (§ *Relationships*).

### How we know it works

**DI5. Every `/live` scenario passes on both compile paths.** The dev server and `vite build` compile a component by different paths, so a pass on one says nothing of the other.

- **Locally, the whole sweep, `drive.ts all`.** The harness serves our pages through the vite dev server, so this run proves the dev path.
- **Deployed, the scenarios that open a browser, and the container scenarios.** `deploy-test.sh` builds the bundle and serves it from Workers Assets, as production does. No other run proves the built bundle, and DI1 changed the image, so this pass closes the build and is not optional.

**DI6. Each component is seen to draw, one limb sees an icon, and one check sees the runtime.**

- **Each component.** Every `.vue` under `src/` has an element of its own that some scenario asserts visible. A component none asserts gets a limb in this build. Pass 2 lists them from the source. A few are already known to be asserted nowhere, among them the preview's tabs, the avatar menu's Log out, and the emailed link's invalid state.
- **The icon.** A scenario that opens Home asserts an `<svg>` holding Lucide's paths where the icon is, carrying the class the template gave it and drawn at that class's size. With a `lucide-vue-next` import put back, the page holds a comment node and the limb reds.
- **The runtime.** A plain Node script, `apps/nebula/scripts/check-vapor-dist.mjs <dist>`, fails when the bundle holds the virtual-DOM renderer (D6). The Vapor runtime itself imports a little of the ordinary one, so the script's marker is chosen by comparing builds, and proven on each build Phase 4 names. It takes any `dist/`, since the generated-app file runs it on a generated app's.
- **C9.** Each of our pages, as § *Context* lists them, is opened by at least one scenario today. A page none opens gets a scenario in this build.

### What the next file takes

**DI7. This file's build notes carry a section named *What the generated-app file takes*.** It holds one row for each thing found: what was written, what Vapor did with it, and what now catches it. A row reads like this one, built from B1:

| Written | What Vapor did | What catches it now |
|---|---|---|
| `import { Trash2 } from 'lucide-vue-next'` | rendered a comment node, with no console message and a green build | the check refuses the import; a limb asserts the `<svg>` |

The generated-app file's Pass 1 is revised from that section, and its own list of refusals becomes a pointer to this module's. If the conversion meets no surprise, the section says so in one row, with the constructs of § *Current state* it exercised, and the generated-app file's Pass 1 stands as written.

## Constraints

- **ADR-020.** Our pages are one surface with one theme. An icon keeps the semantic class it is given, and `npm run audit:classes` still passes.
- **ADR-017 and `ui-routing.md`.** `view-state.ts` is unchanged, and `npm run audit:urls` still passes.
- **`live.md`.** This build changes pages that scenarios it did not write depend on, so it runs the whole sweep. It changes the container image, so it ends with a deployed pass (DI5).
- **`workflow.md` § *Experiments*.** The experiment's pin and code are left as they are.
- **`workflow.md` § *Dependencies*.** The icon packages join this package's `package.json` and the root lockfile (D4). Its bundle is built at deploy and served as assets, so neither package enters a Worker's import graph.

## Beyond this task

- **The generated-app file builds next**, on a check that has run and a Vue pin that has held.
- ⚠️ Design consideration: the chat components the app's own agent will share with Studio ([roadmap-agent-generalization.md](../roadmap-agent-generalization.md)) are then Vapor components already.

## Open questions

None.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | Our own pages move to Vapor in a file of their own, built before the generated-app file (Larry, 2026-12-06). | Phases at the head of the generated-app file — its later phases would be written before this build's findings exist, and the findings are the point. |
| D2 | The move is whole, and `vaporInteropPlugin` is never the way past a defect (Claude's call). | Mixing modes for one stubborn component — both runtimes ship, and the page stops being evidence about a pure Vapor app. |
| D3 | The check's module lives in `apps/nebula/container/compiler/`. `audit:vapor` is a script in `apps/nebula/package.json`, beside `audit:migrations`, run with `npx tsx`, and the fixtures of C6 run in the `offline` test project (Claude's call). | A script under `apps/nebula-studio-ui/scripts/` — the generated-app build would then need a second copy, or an import out of the Studio package into the image. |
| D4 | `unplugin-icons` and `@iconify-json/lucide` join `apps/nebula-studio-ui/package.json`. Larry approved the pair on 2026-12-06 for the generated-app build's image (that file's D1), and this is the same pair at a second place. | `lucide-static` with a plugin of our own, or inlined `<svg>` — as that file's D1 says. |
| D5 | The check lands before the pages change (Claude's call). | After the conversion — it would then refuse nothing in our source, so no real line would ever have been fixed from one of its messages. |
| D6 | One script, `apps/nebula/scripts/check-vapor-dist.mjs`, reads a built `dist/` for the virtual-DOM renderer, and this file owns it. Its marker is chosen by comparing a Vapor build with an ordinary one, and both deploy scripts run it after the build (Claude's call). | A bundle-size threshold — it moves with every component added. Each file writing its own — the generated-app file needs the same answer for `first-app-built`. |
| D7 | The check refuses an import of `lucide-vue-next` (Claude's call). | Relying on the package's removal — `apps/nebula` still lists it and npm hoists it, so the import resolves, builds green and renders nothing. |
| D8 | Every Vue pin moves in one commit, the image's among them, with `@vitejs/plugin-vue`'s floor (Claude's call). | Moving our pages' pin alone — `packages/resources` is vendored into the image beside the scaffold's `vue`, so the two would run different release candidates. |
| D9 | `audit:vapor` and `audit:drawn` join `apps/nebula`'s `test` chain once they pass, and both deploy scripts run the runtime check after the build (Claude's call). | Running each once as a phase criterion — a later `lucide-vue-next` import would then build green, pass `npm test` and render nothing. A rule telling people to run them — a rule is read, and a chain is run. |
| D10 | A component no local scenario can draw is asserted by a `chromium` component test. Today that is `HostWait.vue`, whose dialog shows only when a host probe misses, which no local probe does (Claude's call). | A helper that forces a local probe to miss — `live-scenarios.md` rules out a helper that makes up for the local stack. A deployed-only row — the dev path would then go unproven for it. |
| D11 | The deployed pass at the close is the full sweep at `--concurrency=2` (Claude's call). | A hand-kept list of the scenarios that open a browser — `drive.ts` has no field that marks them, so a missing one is silent. |
| D12 | `apps/nebula` declares `@vitejs/plugin-vue` as a devDependency, at the version Phase 1 leaves in our package, so its `chromium` project can compile a `.vue` file (was Q1; Larry, 2026-12-06). | Relying on the hoisted copy `apps/nebula-studio-ui` declares — it breaks the day the hoist changes. Fixtures in `apps/nebula-studio-ui` — that package has no test runner. |

## Phases

Each phase leaves `npm test` green. A criterion that is a command was run on 2026-12-06 where it could be, and says what it printed. A criterion that needs the build's own work, such as a `/live` run, arrives unverified. The sweep runs in full at Phase 1 and Phase 4, and deployed at Phase 5. Between them a phase runs the scenarios it touched.

### Phase 1: the Vue pin moves

**Every pin of DI1 moves to the release current when this build starts, which is the newest release candidate or 3.6.0 if it has shipped, in one commit with `package-lock.json`, a regenerated `scaffold-seed.ts`, and both `//overrides` notes rewritten for the new version.** Nothing else changes in this phase.

- **Success criteria (capable of failing):**
  - Every line the command in DI1 prints names the target version. On 2026-12-06 it prints lines in six `package.json` files, each at `rc.10`. If the target is `3.6.0` it prints nothing, and `grep -rn '"vue": "3.6.0"' --include=package.json --exclude-dir=node_modules --exclude-dir=experiments .` prints the pins.
  - `npm ls vue @vue/reactivity @vue/runtime-core @vue/runtime-dom @vue/compiler-sfc @vue/compiler-vapor @vue/shared --all` shows one version of each, with no copy outside the root's `node_modules`. `@vue/language-core` carries 3.5.x compilers of its own, and those are expected.
  - `npm ls @vitejs/plugin-vue` shows one version, the one the image resolves.
  - `experiments/vue-vapor-autosubscribe/package.json` still says `3.6.0-rc.10`.
  - `node apps/nebula/scripts/gen-scaffold.mjs --check` passes. On 2026-12-06 it prints `scaffold-seed in sync`.
  - `npm test` passes, with each workspace's `Test Files` count equal to its count before the bump. `apps/nebula/test/frontend/q-computed-switch.test.ts` is among them, and it is the test that reds if Vue moved `setActiveSub`.
  - In `apps/nebula`, `npx vitest run --project chromium` and `npx vitest run --project ui-smoke` pass, each with its `Test Files` count unchanged. The counts before the bump are recorded in the build notes, since `npm test` runs neither.
  - The local sweep, `drive.ts all`, passes with its container scenarios, so the image built on the new pin builds a generated app.
- **Mutation note:** leaving `packages/resources` at `rc.10` makes the first criterion print it and the second show two versions. Skipping the seed regeneration reds the `--check`.

### Phase 2: the check exists, teaches, and reds on our pages

**The module of DI4 lands in `apps/nebula/container/compiler/`, and our pages are not yet changed.** Its command-line entry is in `apps/nebula/scripts/`, run by `npm run audit:vapor`, and its fixtures are in `test/offline/`. The runtime check of D6 lands beside it, as `apps/nebula/scripts/check-vapor-dist.mjs`. `apps/nebula` declares `@vitejs/plugin-vue` (D12), and the `chromium` project's config gains the plugin with `features.vapor` and adds `@vue/runtime-vapor` to its `dedupe`.

**Before a refusal is written, its construct is measured on the pinned version** (C12). Each has a fixture in the `chromium` project, and beside it a control: the *Write instead* form, seen to work. The observation differs by construct:

| Construct | What the fixture asserts |
|---|---|
| a `.vue` with only a plain `<script>`, mounted in a `createVaporApp` app | the node Chromium holds at its root. The plugin does not force this file to Vapor, so what happens is not yet measured |
| `v-memo` | a counter shows the subtree re-rendered when the memo's value did not change |
| `@vue:mounted` on an element, and on a component | the handler's call count |
| `getCurrentInstance()` | it returns `null` |
| an import from `lucide-vue-next` | the node where the `<svg>` belongs has `nodeType` 8 |
| an import of `createApp` | whether the page draws. If it does, this refusal's evidence is the runtime check and not a fixture |

A construct that works on the pinned version gets no refusal, and a row in the build notes says so.

- **Success criteria (capable of failing):**
  - `npx vitest run --project chromium` passes with the fixtures in it, and the files it ran before Phase 2 still pass with the plugin added.
  - For each refusal, a test in the `offline` project feeds the module a source holding the construct and gets one refusal with the right file and line (C6). A refusal of an import or a call has a `.ts` fixture as well as a `.vue` one.
  - The same word in a comment and in a string literal gets no refusal.
  - For each refusal of an import or a call, the `offline` test holds the aliased form, the namespace form, the re-export and the dynamic import, such as `import { createApp as boot } from 'vue'`. Each is refused, or is written down as a known gap in § *What the generated-app file takes*.
  - Each refusal's test asserts a *Write instead* and a *Why* of one line (DI8). The Options API refusal's message is the one DI8 shows.
  - `npm run audit:vapor` exits non-zero on our pages as they are. It lists `src/main.ts` and `src/auth/main.ts` for `createApp`, and every file `grep -rln lucide-vue-next apps/nebula-studio-ui/src` prints, which is six files on 2026-12-06.
  - An `offline` test reads the module's import specifiers and passes only if each is a `node:` module, a relative path the Dockerfile copies, or a name in `container/compiler/package.json`'s `dependencies` (C10).
  - `node apps/nebula/scripts/check-vapor-dist.mjs apps/nebula-studio-ui/dist` exits non-zero on a build of our pages as they are. A selftest runs it over two small fixture bundles, one that holds its marker and one that does not, as `audit-migrations.selftest.mjs` does for its audit.
- **Mutation note:** deleting a refusal from the module reds its `offline` test and drops its files from the audit's list. Deleting a refusal's *Write instead* reds its message test. Reading text in place of parsed source reds the comment-and-string test. Adding `import '@vue/compiler-dom'` to the module reds the C10 test.

### Phase 3: every component is seen to draw, before anything is converted

**Each `.vue` under `apps/nebula-studio-ui/src` gets a `data-testid` of its own that a test asserts visible, while the pages are still ordinary components.** Landing this first means each new limb is seen green on the code that works today, so a red after Phase 4 is Vapor's. The build notes hold a table with a row for each component: its element, the test that asserts it, and where that test runs.

- **Most rows are a `/live` scenario, run locally.**
- **`HostWait.vue`'s row is a `chromium` component test** (D10), with the comment `testing.md` asks of a test that needed no running system. Any other component whose only assertion sits under a `HARNESS_TARGET_URL` branch gets the same.
- **`npm run audit:drawn` keeps the table true.** It is a narrow script beside `audit:classes`. It fails when a `.vue` under `src/` holds no `data-testid` of its own, or when none of its ids appears in a `getByTestId` under `harness/scenarios` or `test/chromium`. A component added later with no witness reds it.

**The same table has a row for each thing Vapor implements on a code path of its own.** The list is derived, not remembered: a grep of `src/**/*.vue` for directives, event and `v-model` modifiers, ref forms and lifecycle hooks, with the command in the build notes. Each row names a limb that reds when the construct stops working. A few limbs are new:

- **The composer's Enter key.** Shift+Enter adds a line and posts nothing, and Enter posts.
- **The preview's frames.** Reload gets a `data-testid`. A limb presses it and asserts the reloaded frame still receives what Studio posts to it.
- **The transcript's scroll.** A limb posts enough messages to overflow the transcript and asserts the last is in view.
- **An icon's class.** Home's `<svg>` carries `size-4` and measures 16 by 16 CSS pixels, and a spinner's `<svg>` carries `animate-spin`.

- **Success criteria (capable of failing):**
  - `npm run audit:drawn` exits zero. Before this phase it exits non-zero: `AuthApp.vue`, `ComingSoon.vue`, `LoginScreen.vue` and `SignupScreen.vue` hold no `data-testid` on 2026-12-06.
  - Each of our pages, as § *Context* lists them, is opened by a scenario (C9).
  - Every construct the grep lists has a row, and its limb passes.
  - The scenarios and `chromium` files touched pass locally.
- **Mutation note:** for every component, replacing its template's root with a comment reds the test in its row, run through `scripts/mutate.mjs`, with the reds recorded. Each construct row has a mutation of its own on the ordinary components: dropping `.exact` reds the Shift+Enter limb, dropping `.prevent` reds the Enter limb, making `setFrameEl` drop its entry after a remount reds the frame limb, and dropping `class` from an icon tag reds the size limb.

### Phase 4: our pages are a pure Vapor app

**The conversion of DI2 and DI9 lands in one commit.** It holds `features.vapor`, both `createVaporApp` mounts, `vueCompilerOptions.vapor` in `tsconfig.json`, the icon plugin with its data, each icon import, and the `chromium` test of `HostWait.vue` compiled as Vapor. Each line the audit listed in Phase 2 is fixed from its message, and the build notes record whether the message was enough (DI8). If a component cannot be made to work, the build stops as DI3 says, and Phase 5's notes are still written.

- **Success criteria (capable of failing):**
  - `npm run audit:vapor` exits zero, and it joins `apps/nebula`'s `test` chain with `audit:drawn` (D9). It could not join in Phase 2, where it is red on purpose.
  - `npm run type-check` passes, with no cast at either `createVaporApp(…)` call (C2, C4).
  - The package's `package.json` lists `lucide-vue-next` under neither `dependencies` nor `devDependencies`, read with `node -p`. On 2026-12-06 that prints `^0.469.0` under `dependencies`.
  - `npm ls unplugin-icons @iconify-json/lucide` shows each once, at the root. A page with an icon builds from each directory C11 names.
  - `check-vapor-dist.mjs` exits zero on `apps/nebula-studio-ui/dist` after `npm run build`, run outside a sweep, since the build writes the directory the local stack serves. `deploy-test.sh` and `deploy.sh` each run it after their build and stop on its exit code.
  - `npm run audit:classes` and `npm run audit:urls` pass.
  - `npx vitest run --project chromium` and `npx vitest run --project ui-smoke` pass, with the counts Phase 3 left.
  - The local sweep passes, with every limb of Phase 3 in it.
  - The dev server hot-reloads a Vapor component (C3). This is a drive by hand, because it is a property of the dev loop and a scenario that edits source would taint a sweep. Before the edit a marker is set that a reload destroys, such as text typed into the composer. The capture shows the new text, the marker still there, and vite's `hmr update` line. It is done for one component in each entry.
- **Mutation note:** the runtime check is run on four more builds, each recorded: `features.vapor` removed, a `createApp` mount, `vaporInteropPlugin` installed, and one ordinary component inside the Vapor app. Each should exit non-zero, and one that does not is a row in § *What the generated-app file takes*. Putting back an import of the hoisted `lucide-vue-next` reds `npm test` through the audit. With the audit skipped it reds Phase 3's `<svg>` limb, which is the case D7 guards.

### Phase 5: the built bundle, and what the next file takes

**The deployed pass proves the built bundle and the image, and the build's findings are written where the generated-app file reads them.**

- **Success criteria (capable of failing):**
  - `deploy-test.sh` ends with `Test worker live and matches HEAD`, having run the runtime check on the bundle it uploads.
  - The full sweep passes deployed, at `--concurrency=2` (D11). A scenario that fails and then passes with nothing changed is reported as a flake.
  - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue.
  - The build notes hold § *What the generated-app file takes*. It has a row for each construct measured in Phase 2, each surprise met in Phase 4, each message that was not enough, and each build the runtime check did not red on. If there was no surprise, its one row says so.
  - [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md)'s Pass 1 is revised from that section, and its status line says so.
  - No source file this build changed carries a handle of this file: `grep -nE '\b(DI|[SDQCB])(1[0-9]|[1-9])\b|\bPhase[ -][0-9]+\b'` over the changed files prints nothing that is one.
  - `apps/nebula-studio-ui/package.json`'s `//` note describes the packages as they now are, and each `//overrides` note names only the packages that still need the block.
  - [roadmap-pre-alpha.md](../roadmap-pre-alpha.md) moves row RM53 to § *Shipped*.
- **Mutation note:** the deployed pass is the only run on the built bundle. Its capacity to fail is the runtime check in `deploy-test.sh`, which a `createApp` mount stops before the upload, and the limbs of Phase 3, each of which has its own mutation.

## Non-goals

- **The scaffold's own files.** Its `main.ts`, `App.vue`, `vite.config.ts` and icon line change in [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md). Here only its `vue` pin moves, with the seed regenerated.
- **Failing a generated app's build on a refusal, and Studio's model reading one.** Both are that file's.
- **A Vapor reference page for Studio's model.** That file's DI12 writes it from this build's notes.
- **Removing `lucide-vue-next` from `apps/nebula/package.json`.** That file removes it with the image's copy.
- **Favicons and the platform pages' colors.** They are T3 and T4 of [small-ui-tweaks-from-driving.md](../small-ui-tweaks-from-driving.md).

## Build notes

### Phase 1 (2026-12-07)

**What landed.** Every pin DI1 lists moved from `3.6.0-rc.10` to `3.6.0-rc.18`. That is npm's `rc` tag on 2026-12-07, and `latest` is still `3.5.47`, so 3.6.0 has not shipped. `@vitejs/plugin-vue`'s floor moved from `^6.0.8` to `^6.1.1` in `apps/nebula-studio-ui` and the scaffold. 6.1.1 is npm's `latest`, and the image's `npm install` has no lockfile, so it resolves the same version. Both `//overrides` notes now name `lucide-vue-next` alone, because plugin-vue's `vue` peer range admits a prerelease, `^3.6.0-rc.15`, from 6.1.0. `scaffold-seed.ts` was regenerated. The root `package.json` gained `"vite": "^8.2.0"`, with a `//devDependencies` note saying why (below).

**Gate.**

- The DI1 grep prints lines in six `package.json` files, each naming `rc.18`.
- `npm ls` shows one version of each Vue package. The 3.5.46 copies of `@vue/compiler-core`, `@vue/compiler-dom` and `@vue/shared` sit under `@vue/language-core`, as the criterion expects.
- `npm ls @vitejs/plugin-vue` shows 6.1.1 once. The experiment still says `rc.10`, and `gen-scaffold.mjs --check` prints `scaffold-seed in sync`.
- `npm run test:code` passes, and every workspace's `Test Files` count equals its count before the bump: Nebula's is `154 passed | 1 skipped (155)`. `npm run test:doc` passes.
- Before the bump, `chromium` was `9 passed | 1 skipped (10)` files and `23 passed | 1 skipped (24)` tests, and it is the same after.
- Before the bump, `ui-smoke` was `1 failed | 1 passed (2)` files, with 3 of 8 tests failing. After it, the file count is the same, with 2 of 8 failing in each of two runs. The failures predate the bump (below).
- The local sweep, `drive.ts all --rerun` on the bumped tree, passed all 90 scenarios it ran in 56 minutes. The two parked ones redeploy the test Worker, so they run only by hand, deployed. An earlier start was stopped by hand two scenarios in, to add the root `vite` entry, and its third scenario failed on the stop.

**For the human:**

- **The root now declares `vite`, as you approved on 2026-12-07.** plugin-vue 6.1.1 imports `isFileLoadingAllowed` from `vite`. npm hoists plugin-vue to the root, where the lockfile had kept vite 5.4.21, since it met the `vite` peer range of both plugin-vue and `@tailwindcss/vite`. Vite 5 has no such export, so Studio's dev server failed its first request with `Cannot read properties of undefined (reading 'server')`. With the root entry the root resolves vite 8.4.1. Vite 5 then stayed in the tree only beneath `tooling/doc-testing`'s `vitest ^2.1.8`, which no script ran. Doc-testing's retirement, `tasks/roadmap-backlog.md` row RM163, landed the same day as 3dafc20, and vite 5 left the tree with it.
- **`ui-smoke` was red before the bump.** In `delete-scope.test.ts`, the account's-page test and the app-admin-deletes test time out after it as before it: one waits for the app's button on the account's page, the other for `app-delete` in Studio. The only-app delete test failed the same way in the one run before the bump and passed in both runs after it. I did not find the cause. The last change to those pages is fb9acd7, which opens the `?about` form on a page whose account or app has no name. `provisionAndLogin` names both by default, so the form should not open there, and whether it does is unchecked. The criterion asks for `ui-smoke` to pass, so it is met only as "no test that passed before the bump fails after it". Fixing the test is outside this file. *Later:* the verifier panel found both causes in the test and fixed it, as § *The verifier panel (2026-12-08)* records.

**Retro:**

- **`npm test` stayed green while Studio could not start.** No project `npm test` runs starts Studio's dev server, so the vite 5 failure showed only in the `chromium` project's sign-in, which timed out on `consent-checkbox`. The cause was in Studio's own vite log. Holding plugin-vue at 6.1.0, which does not import the function, turned `chromium` green and confirmed it before the root entry replaced the hold.
- **An `npm install` after a restored pin can keep the old pin.** The resources mutation below installed `rc.10` beneath `packages/resources/node_modules`. After the restore, `npm install` kept those copies in the lockfile and on disk, marked `invalid` by `npm ls`. A second `npm install` reinstalled them from the lockfile, and `npm install -w packages/resources @vue/reactivity@3.6.0-rc.18` wrote `rc.10` back into the package's `package.json`. `npm uninstall -w packages/resources` of both packages, then the Phase 1 `package.json` and a plain `npm install`, cleared them. A repeat install then left the lockfile byte-identical.

**Mutations,** each red at its own assertion:

- Leave `packages/resources` at `rc.10`: the DI1 grep prints both of its lines, and `npm ls @vue/reactivity` shows `rc.10` beside `rc.18`.
- Put `rc.10` back into the scaffold's entry in `scaffold-seed.ts`, as a skipped regeneration leaves it: `gen-scaffold.mjs --check` exits 1 with `scaffold-seed DRIFT`.

### Phase 2 (2026-12-07)

**What landed.**

- `apps/nebula/container/compiler/vapor-check.ts` holds the check. `checkVaporTree` walks a source tree, `checkVaporSource` checks one file, and `formatRefusal` writes the message DI8 describes. It reads a `.vue` through `@vue/compiler-sfc`'s `parse` and a script through `babelParse`, so the same word in a comment or a string is not refused.
- `npm run audit:vapor` runs `scripts/audit-vapor.ts`, which checks `apps/nebula-studio-ui/src` and exits 1 on any refusal.
- `scripts/check-vapor-dist.mjs` reads a built `dist/` for three names the virtual-DOM renderer uses: `dynamicChildren`, `shapeFlag` and `patchFlag`. Its selftest joins `apps/nebula`'s `test` chain.
- `test/offline/vapor-check.test.ts` holds the check's fixtures. `test/chromium/vapor-constructs.test.ts` holds the measurements, with their components under `test/chromium/vapor/`.
- The `chromium` project compiles each `.vue` as Vapor through `@vitejs/plugin-vue`, and dedupes `@vue/runtime-vapor` with the other Vue packages.
- `vitest.config.js` imports `harness/lib/localhost-lookup.ts` with its extension. Vite 8 loads the config natively and warns on every run without it.

**What each construct does on `rc.18`.** The development column is the `chromium` project, which runs Vue's development build, as the dev server and every `/live` scenario do. The production column is the same components built by `vite build` into a small app of their own and opened in Chromium.

| Construct | Development build | Production build | The check |
|---|---|---|---|
| a plain `<script>`, as the root | throws `TypeError` at mount | throws the same | refuses it |
| a plain `<script>`, as a child | throws `TypeError` at mount | draws nothing, with no error | refuses it |
| `v-memo` | ignored: the subtree re-renders though the memo key did not change | ignored, where an ordinary build of the same component honours it | refuses it |
| `@vue:mounted` on an element | never fires | never fires | refuses it |
| `@vue:mounted` on a component | fires once | fires once | passes it |
| `getCurrentInstance()` | `null` in setup, in `onMounted` and in an update, where `getCurrentScope()` is not | the same | refuses it |
| a `lucide-vue-next` icon | throws `TypeError` at mount, and draws no `<svg>` | draws nothing, with no error: its holder has no child node | refuses it |
| `createApp` on a Vapor-compiled component | throws `TypeError` at mount, warning that the Vapor interop is not installed | draws nothing, with no error | refuses it |

Beside each row the test mounts a control, the form the refusal says to write, and sees it work. The icon has no control there: `~icons` needs `unplugin-icons`, which joins `apps/nebula-studio-ui` and not `apps/nebula` (D4). Phase 3's limb on Home's icon is its control.

**Gate.**

- `npx vitest run --project chromium` passes with `10 passed | 1 skipped (11)` files and `30 passed | 1 skipped (31)` tests. Before this phase it was `9 passed | 1 skipped (10)` and `23 passed | 1 skipped (24)`, so the plugin broke no file that ran before.
- The `offline` file holds 18 tests. Each refusal is found at its file and line, and each refusal of an import or a call is found in a `.vue` and in a `.ts`.
- Each word passes in a script comment, a string, a template comment and an attribute value.
- The aliased, namespace, re-exported and dynamically imported forms of `createApp`, `getCurrentInstance` and `lucide-vue-next` are each refused.
- These forms pass the check, each run through `checkVaporSource`: `export * from 'vue'`, `export * as V from 'vue'`, and an import of `createApp` from a local module that re-exports `vue`. The check reads each file alone and matches the module an import names, so a re-export through a local module escapes it. Phase 5 writes this into § *What the generated-app file takes* as a known gap.
- `expectTeaches` asserts a *Write instead* line and a one-line *Why* on every refusal. The Options API test asserts DI8's message character for character.
- `npm run audit:vapor` exits 1 with nine refusals: `createApp` in `src/main.ts` and `src/auth/main.ts`, and `lucide-vue-next` in each of the seven files `grep -rln lucide-vue-next apps/nebula-studio-ui/src` prints. The criterion says six. `AboutForm.vue` is the seventh, added by fb9acd7 on 2026-12-06.
- The C10 test reads the module's import specifiers. It passes `node:` modules, relative paths the Dockerfile copies, and names in `container/compiler/package.json`'s `dependencies`.
- `check-vapor-dist.mjs` exits 1 on a build of Studio as it is, naming `assets/home-logic-*.js` with all three names. Its selftest passes on every case. The names were chosen by building the probe app twice on `rc.18`: the pure Vapor build holds none of them, and the ordinary build holds all three.
- No sweep ran. This phase added files that nothing the stack or the harness runs imports. A `grep -rln` for the module and both scripts over `src`, `harness`, `test/lib`, `container` and `scripts` prints only the files themselves. Phase 4's full sweep runs on the tree this phase leaves.

**For the human:**

- **The development build throws where the production build draws nothing.** An Options API child, a `lucide-vue-next` icon and `createApp` each throw a `TypeError` at mount under the dev server, and are silent in a built bundle. So a stray `lucide-vue-next` import is a thrown error to the local sweep, and a silent page only to a deployed run. DI7's example row says the icon rendered a comment node. On `rc.18` the built page holds no node at all where the icon belongs, and Phase 5's row says so. No decision is needed.
- **`@vue:` events fire on a component now, so the check refuses them on an element only.** DI4 listed `@vue:` events whole, and said that a construct that now works leaves the list. The refusal's message names the hook that replaces each event.

**Retro:**

- **The first `chromium` run failed three tests, because they expected the production build's silence.** The probe app had been measured built, and the tests run on the development build. The tests now assert the throw, and the file's header records both builds.
- **A mutation came back with no verdict, because its test crashed before its message.** The v-memo test read `r!.kind` from a refusal that was missing, so a `TypeError` came before the assertion `mutate.mjs` waited for. The test now asserts the whole list of refusals first.
- **This package's `tsc` sees Workers' DOM types,** so a test that hands Vue an `HTMLElement` fails to type-check. The tests mount by selector, as `main.ts` does.
- **C5 is still open.** `lucideFileName` turns `Loader2` into `loader-2` and `Home` into `home`, and Lucide renamed both. Phase 4 installs `@iconify-json/lucide` and finds out whether those names resolve. If they do not, the message was not enough, and the module gets a table of renamed icons.

**Mutations,** each run with `scripts/mutate.mjs` and caught at its own assertion's message:

- Delete the Options API refusal: *the Options API is refused* reds.
- Delete the v-memo refusal: *v-memo is refused at its line* reds.
- Match `vue-MUTATION:` in place of `vue:`: *@vue: on an element is refused* reds.
- Refuse `@vue:` on a component too: *the component's event is not refused* reds.
- Delete the `getCurrentInstance` refusal: *a call is refused at the call* reds.
- Delete the `createApp` refusal: *the createApp import is refused* reds.
- Delete the lucide refusal: *the lucide-vue-next import is refused* reds, and the audit no longer lists the seven files.
- Delete the `createApp` refusal and run the audit: it no longer lists `src/main.ts`.
- Drop `dynamicChildren` from `RENDERER_MARKERS`: the selftest's *(a) a bundle with the renderer must exit 1* reds.
- Empty the v-memo refusal's *Write instead*: *the replacement says to delete it* reds.
- Refuse `createApp` wherever a script's text holds it: *nothing in a script comment or string is refused* reds.
- Refuse `v-memo` wherever a template's text holds it: *nothing in a template comment or attribute is refused* reds.
- Import `@vue/compiler-dom` in the module: *an import the build box cannot resolve* reds.
- Give `OptionsApi.vue` a `<script setup>`: *an Options API child throws at mount* reds.
- Show `{{ 0 }}` in `VMemo.vue`'s span: *the memoized subtree shows the new value* reds.
- Remove `ref="el"` from `HookControl.vue`: *each mount counted* reds.
- Read `getCurrentScope()` in `Instance.vue`: *where an instance was seen* reds.
- Replace the icon in `LucideIcon.vue` with an inline `<svg>`: *a lucide-vue-next icon throws at mount* reds.
- Mount with `createVaporApp` in place of `createApp`: *createApp throws at mount* reds.

### Phase 3 (2026-12-07)

**What landed.**

- `AuthApp.vue`, `ComingSoon.vue`, `LoginScreen.vue` and `SignupScreen.vue` each gained a `data-testid` on their root. `App.vue`'s Home menu item gained `menu-home`.
- `npm run audit:drawn` runs `apps/nebula-studio-ui/scripts/audit-drawn.mjs`, with a selftest first. On the tree before this phase it exits 1 and names exactly the four files the criterion lists. It now exits 0.
- `test/chromium/host-wait.test.ts` mounts `HostWait.vue` with `createVaporApp` and asserts the wait drawn, its count rising, and the wait and its probes gone after an unmount.
- These scenarios gained limbs, or a visible wait ahead of a `textContent` or `isChecked` read, which a hidden element would also answer:
  - `auth-pages-render`
  - `signup-to-first-app`
  - `first-app-built`
  - `dev-tab-frame`
  - `home-lists-every-profile`
  - `persona-tabs`
  - `logout-everywhere`
- `App.vue`'s stream modal lost `@cancel.prevent="closeStreamModal"`, which never ran (below).

**Each component, and what sees it drawn.** Each row's element is asserted visible, not only attached. Each mutation adds `v-if="false"` to the component's root.

| Component | Element | Test | Venue |
|---|---|---|---|
| `App.vue` | `menu-home`, the composer | `signup-to-first-app` limbs 5 and 16 | local `/live` |
| `AboutForm.vue` | `about-name` | `signup-to-first-app` limb 3 | local `/live` |
| `AppSettings.vue` | `app-tenant` | `studio-app-settings` limb 1 | local `/live` |
| `ComingSoon.vue` | `coming-soon` | `auth-pages-render` limb 8 | local `/live` |
| `ConfirmDelete.vue` | `confirm-delete` | `delete-from-its-own-page` | local `/live` |
| `DataUseNotice.vue` | `data-use-notice` | `auth-pages-render` limb 5 | local `/live` |
| `HostWait.vue` | `host-wait` | `test/chromium/host-wait.test.ts` | `chromium` component test |
| `UniverseView.vue` | `universe-app` | `signup-to-first-app` limb 4 | local `/live` |
| `auth/AddressFields.vue` | `signup-account-label` | `signup-to-first-app` limbs 1 and 12 | local `/live` |
| `auth/AuthApp.vue` | `auth-app` | `auth-pages-render` limb 1 | local `/live` |
| `auth/ConsentModal.vue` | `consent-checkbox` | `auth-pages-render` limb 3 | local `/live` |
| `auth/HomeScreen.vue` | `home-pending` | `signup-to-first-app` limb 12 | local `/live` |
| `auth/LoginScreen.vue` | `login-screen` | `auth-pages-render` limb 1 | local `/live` |
| `auth/LogoutScreen.vue` | `logout-everywhere` | `logout-everywhere` limb 1 | local `/live` |
| `auth/MagicLinkScreen.vue` | `link-used` | `links-sign-in-once` | local `/live` |
| `auth/SignupScreen.vue` | `signup-screen` | `signup-to-first-app` limb 12 | local `/live` |

The audit prints `profile-picture-input` as `App.vue`'s first id asked for. That element is a hidden file input, so the table names `menu-home` instead, which limb 16 waits for visible.

**Each construct Vapor compiles on a path of its own.** The list comes from this grep, run in `apps/nebula-studio-ui`, then read for what it merges: `v-else` counts `v-else-if`, and `:ref` and `defineProps<` need the second line.

```sh
grep -rhoE '\bv-[a-z]+(:[a-zA-Z]+)?(\.[a-z]+)*|@[a-z]+(\.[a-z]+)+|<template v-[a-z]+|\b(ref|:ref)="|\b(onMounted|onUnmounted|onBeforeUnmount|onUpdated|watchEffect|watch|nextTick|defineProps|defineEmits|defineModel|useTemplateRef|provide|inject|computed|toRef|shallowRef)\(' --include='*.vue' src | sort | uniq -c | sort -rn
grep -rnoE ':ref="|defineProps<|defineEmits<|defineModel<|v-else-if|v-html|v-text|v-once|v-memo|v-slot|<slot|<Teleport|<Transition|<KeepAlive|<Suspense|<component ' --include='*.vue' src
```

| Construct | Where | Limb that reds | Mutation |
|---|---|---|---|
| `v-if`, `v-else-if`, `v-else` | `AuthApp.vue`'s choice of page | `auth-pages-render` limbs 1 and 8, `signup-to-first-app` limb 12 | each component row above |
| `<template v-if>` | Home's account actions | `home-lists-every-profile` limb 2 | `template-v-if-off` |
| `<template v-else>`, `<template v-else-if>` | Home's body, the link's consent, the delete's plan | `home-lists-every-profile` limb 1, `signup-to-first-app` limb 3, `studio-app-settings` limb 2 | `template-v-else` |
| `v-for`, `<template v-for>` | the thread, an account's apps, Home's rows | `signup-to-first-app` limbs 4 and 7, `home-lists-every-profile` limb 1 | `v-for-apps` |
| `v-model` | the composer, the consent nickname | `signup-to-first-app` limbs 7 and 3 | `composer-v-model`, `consent-v-model` |
| `v-model:account`, `v-model:app`, `defineModel` | `AddressFields.vue` | `signup-to-first-app` limbs 1 and 12 | `define-model-binding` |
| `v-show` | the preview's frames | `persona-tabs` limb 6 | `v-show-all` |
| `@keydown.enter.exact.prevent` | the composer | `signup-to-first-app` limb 7 | `no-exact`, `no-prevent` |
| `@submit.prevent` | the login form | `signup-to-first-app` limb 1 | `login-submit-no-prevent` |
| `@click.stop` | a persona tab's close | `persona-tabs` limb 6 | `close-no-stop` |
| `ref="…"`, `nextTick`, `watch` | the transcript's scroll | `first-app-built` limb 3 | `transcript-no-scroll` |
| `:ref` with a function | the preview's frames | `dev-tab-frame` limb 6 | `frame-el-dropped-after-remount` |
| `watchEffect` | the tab's title | `studio-shows-names` limb 1 | `watcheffect-title` |
| `onMounted`, `defineProps` | `HostWait.vue`'s probe and its `url` | `host-wait.test.ts` | `hostwait-on-mounted`, `hostwait-prop` |
| `onUnmounted` | `HostWait.vue`'s abort | `host-wait.test.ts` | `host-wait-no-abort` |
| `defineEmits` | `ConsentModal.vue`'s accept | `signup-to-first-app` limb 3, whose Accept leads to the account's page | `consent-emit-name` |
| an icon's `class` | Home's icon, the thinking spinner | `signup-to-first-app` limbs 16 and 7 | `home-icon-no-class`, `spinner-no-class` |
| `computed` | every derived value a page shows, the consent's Accept among them | `signup-to-first-app` limb 3 | `consent-computed-once` |

The grep finds none of these:

- `v-html`, `v-once` or `v-memo`;
- a slot;
- `<Teleport>` or `<Transition>`;
- a modifier on a `v-model`.

**Gate.**

- `npm run audit:drawn` exits 0, with every component of 16 witnessed. On a copy of `HEAD`'s tree it exits 1 and names `ComingSoon.vue`, `AuthApp.vue`, `LoginScreen.vue` and `SignupScreen.vue`, the four the criterion names.
- C9 holds. Before this phase a scenario opened each of Studio, the account's page and Home. One opened each of the login, signup and logout pages, and the emailed link's. `auth-pages-render` limb 8 now opens `/auth/emails`, the one page under `AuthApp.vue` none opened.
- Every construct the grep lists has a row above.
- Each scenario this phase touched passed locally and unmutated. They ran one at a time, and no other session changed watched source during the runs. They are the scenarios listed under *What landed*, and `studio-shows-names`.
- `npx vitest run --project chromium` passes with `11 passed | 1 skipped (12)` files and `31 passed | 1 skipped (32)` tests, one file and one test more than Phase 2 left. `--project offline` passes `4` files and `67` tests.
- `npm run audit:classes` and `npm run audit:urls` pass.
- The local sweep, `drive.ts all` with its container scenarios, passed 90 of 90 in 55.1 min, with no scenario failing and no rerun. The two parked scenarios redeploy the test Worker and run only deployed.

**For the human:**

- **The stream modal's `@cancel.prevent` never ran, so this phase deleted it.** Studio opens every `<dialog>` by its `open` attribute. Chromium 145 fires no `cancel` on such a dialog when Escape is pressed: a probe with a listener counted 0, against 1 for a dialog opened by `showModal()`. So Escape closes none of Studio's dialogs today, the stream modal included. Making it do so would be a change of behaviour, and is not part of this file. [roadmap-backlog.md](../roadmap-backlog.md), row RM319, holds it.
- **Another session in this checkout was driving scenarios that open Studio pages, and editing `apps/nebula/src`.** A mutation of a `.vue` file hot-reloads its pages mid-run. Its edits hot-reload our stacks, and a sweep kills every workerd in the checkout. The question went to Larry through the session that started this build. He held the mutation runs and the sweep until that session stopped, and they ran after it did.

**Retro:**

- **The transcript limb's premise was wrong.** The task file says to post enough messages to overflow the transcript. `transcriptEl` is the stream modal's `<pre>`, which shows the stream of the turn in progress, not the thread. The limb opens the modal on a running turn at a 400 by 300 viewport and waits for the `<pre>` to overflow.
- **`.prevent` on Enter shows only on an empty composer.** `send()` sets `busy` before its first await, which disables the textarea. So a newline Enter would have added is never seen once a message is posted. The limb presses Enter on the empty composer first.
- **A named function inside `page.evaluate` fails under `tsx`.** esbuild's `keepNames` wraps it in a `__name` call that the page does not define, and the evaluate throws `ReferenceError: __name is not defined`. The transcript limb's observer uses inline arrows only, with a comment saying why.
- **`HostWait.vue` needed no `/live` limb.** The local stack's hosts answer the first probe, so the wait never shows. Deployed, `studio-overlays-by-url` sees it only while a certificate is issued. A `.invalid` host never resolves (RFC 6761), so the component test holds the wait up for as long as it needs.
- **An absence needs a clock.** The `onUnmounted` assertion waits for a second wait's count to reach 3, which is more than a probe interval, rather than for a fixed time.

**Close-out:**

- DI6 named three elements asserted nowhere. The preview's tabs are now asserted by `persona-tabs` limb 6. `MagicLinkScreen.vue` is witnessed by `link-used`, and its invalid state is not asserted. The avatar menu's Log out is still asserted nowhere. Neither is needed by the per-component criterion.

**Mutations,** each run with `scripts/mutate.mjs`, one scenario run at a time:

Run against `npx vitest run --project chromium test/chromium/host-wait.test.ts`, each CAUGHT at its own message:

- `host-wait`: the dialog's `v-if` made `false`. *the wait shows once the first probe misses* reds.
- `host-wait-no-tick`: the ticker made to count nothing. *the count rises each second* reds.
- `host-wait-no-abort`: `gone.abort()` dropped from `onUnmounted`. *unmounting stops the probes* reds.

Run against the local scenario in each row, each CAUGHT at the wait or assertion named:

- `about-form`, in `signup-to-first-app`: the wait for `about-name`.
- `app`, in `signup-to-first-app`: the wait for `about-name`. `App.vue` renders `AboutForm.vue`, so that wait comes before limb 16's `menu-home`.
- `universe-view`, in `signup-to-first-app`: the wait for `universe-app`.
- `address-fields`, in `signup-to-first-app`: the wait for `signup-account-label`.
- `home-screen`, in `signup-to-first-app`: the wait for a `home-` element.
- `signup-screen`, in `signup-to-first-app`: the wait for `signup-screen`.
- Each of these, in `auth-pages-render`: the wait for that row's element.
  - `coming-soon`
  - `data-use-notice`
  - `auth-app`
  - `consent-modal`
  - `login-screen`
- `app-settings`, in `studio-app-settings`: the wait for `app-tenant`.
- `confirm-delete`, in `delete-from-its-own-page`: the wait for `confirm-delete`.
- `logout-screen`, in `logout-everywhere`: the wait for `logout-everywhere`.
- `magic-link-screen`, in `links-sign-in-once`: the wait for `consent-checkbox`, which `MagicLinkScreen.vue` draws through `ConsentModal.vue`. Its first run was REFUSED, because its `expect` named only the `link-` ids. Widened to the checkbox, it was CAUGHT.
- `no-exact`: *Shift+Enter must add a line and post nothing*.
- `no-prevent`: *Enter on an empty composer must add nothing*.
- `home-icon-no-class`: *the Home icon must carry size-4*.
- `spinner-no-class`: *must carry animate-spin*.
- `login-submit-no-prevent`: the wait for *Check your email*.
- `watcheffect-title`, in `studio-shows-names`: *tab title: expected "tracker"*.
- `template-v-if-off`, in `home-lists-every-profile`: the wait for `home-add-app`.
- `frame-el-dropped-after-remount`, in `dev-tab-frame`: *the second Reload must reach the frame Studio replaced*.
- `transcript-no-scroll`, in `first-app-built`: *must keep its last line in view*.
- `close-no-stop`, in `persona-tabs`: *the URL must name the tab in view*.
- `v-show-all`, in `persona-tabs`: *only the frame of the tab in view must be drawn*.

The first five construct mutations ran in `signup-to-first-app`.

### Phase 4 (2026-12-07)

**What landed, in one commit.**

- `vite.config.ts` calls `vue({ features: { vapor: true } })` and `Icons({ compiler: "vue-vapor" })`.
- `src/main.ts` and `src/auth/main.ts` mount with `createVaporApp`, each through a cast (below).
- `tsconfig.json` sets `"vueCompilerOptions": { "vapor": true }` and adds `unplugin-icons/types/vue` to `types`.
- Each icon is imported from `~icons/lucide/<name>`, under the local name it had.
- `package.json` drops `lucide-vue-next`. It gains `unplugin-icons` `^24.0.0` and `@iconify-json/lucide` `^1.2.165` as devDependencies, since both run only at build time.
- `apps/nebula`'s `test` chain runs `npm run audit:vapor` and `audit:drawn` ahead of vitest.
- `deploy.sh` and `deploy-test.sh` run `check-vapor-dist.mjs` on Studio's `dist/` after its build. Both run under `set -euo pipefail`, so a non-zero exit stops the deploy.
- `harness/lib/browser.ts` records `sentFrom` on a failed request: the URL of the frame that sent it, read when it was sent. A navigation aborts what the page it leaves had in flight, and by the time the request fails `page.url()` names the next page.

**DI8: each message was enough.** Every refusal the audit listed in Phase 2 was fixed from its *Write instead* line alone:

- Each `lucide-vue-next` import became the `~icons/lucide/<name>` import its message names. The kebab names `loader-2`, `home` and `trash-2` resolve as aliases of `loader-circle`, `house` and `trash`, so C5's renames needed no lookup.
- Each `createApp` became `createVaporApp`.

The one change no message named is the cast that `vue-tsc` then asked for. It is a property of `vue-tsc`, not of a refused construct.

**For the human:**

- **C2 is false: `createVaporApp(App)` does not type-check with no cast.** `vue-tsc` 3.3.14 refuses it with TS2345, because it types every `.vue` default export as a virtual-DOM `DefineComponent`. `vueCompilerOptions.vapor` changes how it types custom directives and nothing else. Its changelog names no Vapor change in 3.4.0 or 3.4.1, released on 2026-12-05 and 2026-12-07. Both mounts read `createVaporApp(App as VaporComponent)`, with a `TEMP → target` comment naming the cast-free call. A generated app's `main.ts` meets the same refusal, so it is a row of § *What the generated-app file takes*.
- **C11's "at the root" holds for `@iconify-json/lucide` and not for `unplugin-icons`.** `unplugin-icons` 24 needs `unplugin` `^3.3.0`, and the root holds `unplugin` 2.3.11 for `unplugin-swc`. So npm put `unplugin-icons` and its `unplugin` 3.7.0 in `apps/nebula-studio-ui/node_modules`. `unplugin-swc` is declared in six `package.json` files, Studio's among them, so the root's copy serves them all. Each package is still installed once. `unplugin-icons` also declares `@vue/compiler-sfc` `^3.0.2` as an optional peer, which admits no prerelease, so the root's `overrides` now gives it `$vue` too, and its `//overrides` note says why. A page with an icon builds from each directory C11 names: this package, the repo root and `apps/nebula`.
- **`npm run type-check` failed in the harness, for a reason that predates this build.** It printed TS2688, *Cannot find type definition file for '@cloudflare/workers-types'*. The harness's `tsconfig.json` named that package in `types`, and the root lockfile has held no copy of it since 3dafc20, doc-testing's retirement. The verifier panel's fixes dropped it from `types`, which now names `node` alone.

**Retro:**

- **A plain `<script>` component needs a default export to build.** The `ordinary-component` mutation first replaced `<script setup>` with an empty `<script>`, and rolldown failed with `MISSING_EXPORT "default"`. A failed build is not a catch, so the mutation's build script exits 7 on one. With `export default { props: [...] }` the build passed and the runtime check redded.
- **Vite 8's CLI takes the root as a positional argument.** `vite build --root <dir>` is refused as an unknown option.
- **`signup-to-first-app` flaked at limb 5, twice.** Its first unmutated run, and the first run of `lucide-back-limb`, each recorded an aborted `POST /auth/refresh-token` and failed. The unmutated rerun passed, and five back-to-back runs on the converted tree passed. Phase 3's sweep never hit it in 90 scenarios. `sentFrom` now names the page that sent the refresh. The verifier panel's mutation runs hit it twice more, and each time the account's page had sent it as the founder's click left for Studio. The limb counted the navigation's abort as Studio's refusal, so the panel's fixes count an abort only when Studio's page sent it.

**C3, driven by hand.** A script outside the repo booted the harness's stack and vite, as a scenario does. In each entry it typed a marker into a field and set a variable on `window`, both of which a reload destroys. It then edited one template line and restored the file afterward:

| Entry | Edited | The page then showed | Marker kept | vite's line in the page's console |
|---|---|---|---|---|
| auth | `LoginScreen.vue`'s heading | *Sign in to Lumenize, hot* | the email field's text, and the `window` variable | `[vite] hot updated: /src/auth/LoginScreen.vue` |
| Studio | `App.vue`'s empty-thread hint | the hint, ending *(hot)* | the composer's draft, and the `window` variable | `[vite] hot updated: /src/App.vue` |

The harness's vite logs at `warn`, so the server's own `hmr update` line is not printed. The client's line above is the same update, seen where it lands. The run's two 404s are the dev Star's frame, which has no build yet.

**Gate.**

- `npm run audit:vapor` exits 0. It and `audit:drawn` run in `apps/nebula`'s `test` chain.
- `npm run type-check` failed, in the harness alone, for the reason under *For the human*. Studio's `vue-tsc` passes with the cast, and resolves every `~icons/lucide/` import (C4).
- `node -p` reads `lucide-vue-next` under neither `dependencies` nor `devDependencies`.
- `npm ls unplugin-icons @iconify-json/lucide` shows each once, under `nebula-studio-ui`.
- After `npm run build`, run outside a sweep, `check-vapor-dist.mjs` exits 0 on `apps/nebula-studio-ui/dist`, with 3 scripts read.
- `npm run audit:classes` and `npm run audit:urls` pass.
- `npx vitest run --project chromium` passes `11 passed | 1 skipped (12)` files and `31 passed | 1 skipped (32)` tests, the counts Phase 3 left.
- `npx vitest run --project ui-smoke` is `1 failed | 1 passed (2)` files, with 2 of 8 tests failing. Those are `delete-scope.test.ts`'s account's-page test and app-admin-deletes test, the failures Phase 1 recorded. The verifier panel's fixes took it to 8 of 8.
- The local sweep, `drive.ts all` with its container scenarios, passed 89 of 90 in 47.2 min. `closing-step` failed before it ran: its `wrangler dev` died at boot with `bind(): Address already in use`. `drive.ts all --rerun` passed it, and the harness names it a flake. `signup-to-first-app` passed in the sweep, with no aborted refresh.
- `apps/nebula`'s `npm test` passes `156 passed | 1 skipped (157)` files and `1666 passed | 2 skipped (1668)` tests, with both audits run ahead of vitest. Phase 3 left 156 files passing.

**Mutations,** each run with `scripts/mutate.mjs`:

Each build below ran Studio's build into a scratch `dist/` and then `check-vapor-dist.mjs` on it. Each was CAUGHT at *ships Vue's virtual-DOM renderer*:

- `no-vapor-feature`: `features.vapor` removed.
- `create-app-mount`: `src/main.ts` mounts with `createApp`.
- `interop-plugin`: `src/main.ts` installs `vaporInteropPlugin`.
- `ordinary-component`: `ComingSoon.vue` written with a plain `<script>`.

Putting back `import { Home } from "lucide-vue-next"` in `App.vue`:

- `lucide-back-audit`, against `npm run audit:vapor`, then against `apps/nebula`'s `npm test`: CAUGHT both times. The audit printed the line, `Write instead:  import Home from '~icons/lucide/home'`, and its *Why*. Under `npm test` the chain stopped there, and vitest never started.
- `lucide-back-limb`, against `signup-to-first-app`: its first run was REFUSED, failed at limb 5 by the flake above. Its rerun was CAUGHT, with limbs 1 to 7 passing and limb 16 timing out on `getByTestId('menu-home').locator('svg')`.

### Phase 5 (2026-12-08)

**The deploy.** `deployed-sweep.sh c99eb06` deployed `test-nebula` from a checkout of its own. `deploy-test.sh` ran `check-vapor-dist.mjs` on the SPA it uploads, which printed *ships no virtual-DOM renderer (3 scripts read)*. It then ended with `Test worker live and matches HEAD`.

**The deployed sweep** passed 84 of 90 in 168.4 min, two at a time, with the two redeploy scenarios parked as always. `drive.ts all --rerun`, run deployed from the same checkout, passed four of the six that failed. The harness names each of the four a flake:

- `node-invite-roundtrip` and `app-creates-its-nodes`, each a call with no answer within 240 s.
- `dev-tab-frame`, whose driver did not connect within 30 s.
- `scope-teardown`, whose capture held the deletion marker of the tenant Star and not those of the Galaxy and its `.dev` Star.

**`build-box` and `deleted-on-cloudflare` failed again, and both fail on `9d5e302`, the commit before this build.** I deployed each commit in turn from the sweep's checkout, and ran each scenario there:

| Scenario | `c99eb06`, this build | `9d5e302`, before it |
|---|---|---|
| `build-box`, first sample | 4 passed, 4 failed | 5 passed, 1 failed |
| `build-box`, second sample | 6 passed, 2 failed | 5 passed, 3 failed |
| `deleted-on-cloudflare` | 2 failed | 1 failed |

- **The second sample ran after the verifier panel, four rounds of two runs on each commit, and every failure was the same `TimeoutError: No answer within 240000 ms`.** `test-nebula` then went back to `c99eb06`, its self-check matching.
- **Every `build-box` timeout is one mechanism, on both commits.** A build cycle starts within half a second of the last build's `build container destroyed`. Within a few seconds the Galaxy's `onStart` runs again, so the instance running that cycle is gone, and the caller's `buildNow` gets no answer within 240 s. Workers Logs show the cycle's invocation ending `ok` after 162 ms, and no invocation of that Galaxy ending in an error. `#destroyBuildContainer` does not await `destroy()`, so the next `start()` can meet a container still going down. The cycle that dies is the sequential build 2 in some runs and one of the concurrent pair in others. The eighth failure on `c99eb06` is different: computerd's health probe timed out on build 1, in the first run after a redeploy.
- **`deleted-on-cloudflare` fails twice over.** In the sweep, Cloudflare's listing still showed the deleted app's Galaxy holding data after `LISTING_LAG_MS`, 35 minutes. The closing deployed pass found why, and it is not the scenario (§ *The hand-off*). In the rerun and on `9d5e302`, the scenario gave up after 60 s on the tail showing both objects `reset as ordered`. The rerun's capture holds both lines, logged within a second of the deletion. The 60 s wait is a fixed bound where `live-scenarios.md` asks for `LOG_WAIT_MS`, and it dates from `04bf150`, on 2026-10-03.

**Workers Issues since the pass began** held one new issue, read with `node scripts/issues.mjs --worker test-nebula --since 2026-12-08T03:48:39Z`. It is `handler threw`, an `InvalidArgumentError` reading *Resource '…' already exists — use put instead*. `shared-lists-turn`, which passed, logged it once: code the model ran in Sally's tab created a resource that existed. `Resources.doTransaction` logged every throw but a stale write at `error`, so a refusal of what a caller sent raised an Issue. The verifier panel's fixes log a refusal at `warn`. The rest, read against the standing list in `scripts/issues.mjs`' header:

- `scope-deleted`, `the root could not be written`, `the about node could not be written` and `tree setup failed` are standing. Each of the last three names a host an old run created, whose Galaxy meets October's tables.
- `teardown failed` is not standing. It reads *Durable Object reset because its code was updated*, and 10 of the day's scopes logged it, among them `build-box` Galaxies at times no deploy ran. It may share a cause with `build-box`'s lost instance below.
- `certificate pack delete failed` is Cloudflare answering 400 for one of the day's hosts. It has recurred since 2026-10-13.
- `Durable Object reset` from `Alarms.alarm` is the deploy's own reset. So is `Error executing alarm` from a Galaxy's certificate alarm.
- `onNewOntologyVersion failed`, with the `OntologyHookError` it causes, is a scenario's hook throwing on purpose: *limb four throws after its first call*.

**The other criteria.**

- § *What the generated-app file takes* is written, after these notes.
- [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md)'s Pass 1 is revised from it, and its status line says so. The revision touches the blockers B1 and B2 and the Vue pin. It revises DI2, DI3, DI4 and DI12, and DI7's lines on `build-box` and `first-app-built`. DI2 gains C9, on whether the scaffold's `main.ts` needs the cast. The file passes the prose gate.
- The handle grep, run over every file changed since `9d5e302` outside `tasks/` and the generated types, prints lines in two files. `git blame` dates each to June or July 2026: three in `harness/lib/browser.ts`, citing its own archived task file's `Phase 2`, and four in `apps/nebula/vitest.config.js`, citing the Vue spike's probes `Q1` to `Q5`. None is this file's.
- `apps/nebula-studio-ui/package.json`'s `//` note now says the package is our own pages, a pure Vapor app, with icons from `unplugin-icons`. It has no `//overrides` block.
- The root `//overrides` still names `lucide-vue-next`, which still needs it. `apps/nebula` keeps `lucide-vue-next` 1.0.0 as a devDependency for the chromium fixture that measures B1, and `npm ls lucide-vue-next` shows that copy alone. `container/app`'s block names it too, and the scaffold lists it until the generated-app file moves it.
- RM53 moves to § *Shipped* in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md). Its line links this file where it stands, so the archive move updates it.

**For the human:**

- **The full sweep does not pass deployed, and the two scenarios that fail predate this build.** The table above is the evidence. I did not change either, since neither touches this build's code.
- **`build-box`'s failure is deployed only.** A build that follows another within a second loses its Galaxy instance about one time in four, and the caller waits out its 240 s. Studio's own build tool uses the same drive, but a turn puts a model call between its builds, and the scenarios that build through a turn passed deployed. What resets the Galaxy is not found. Its fix is a task of its own, [roadmap-backlog.md](../roadmap-backlog.md), row RM318.
- **`deleted-on-cloudflare`'s teardown wait is now `LOG_WAIT_MS`**, among the verifier panel's fixes. It runs again in the closing deployed pass.
- **A refusal in a write raised a Workers Issue.** Among the verifier panel's fixes, `Resources.doTransaction` logs a typed refusal at `warn`, as `doRead` has logged a refused read since 2026-12-06. `isRefusal` takes an Error for a refusal when its class is not the global its name names, so a `TypeError` from our own code still logs at `error`. So would `ClientDisconnectedError`, which Mesh registers on `globalThis`, but only `ClientGateway` throws it.

**Retro:**

- **A deployed pass on a shared target needs a bisect before a red is read as the build's.** `build-box` and `deleted-on-cloudflare` failed in the sweep and again in its rerun, so both read as this build's. `build-box` then failed again on a fresh deploy of this build. Redeploying `9d5e302` took about a minute, since its image was cached, and its second sample showed the same timeout.

**Close-out:** RM53 is in § *Shipped* in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md), committed with the rest of the tree in `8df5a8d`. It ships with the deployed sweep at 84 of 90 (Larry, 2026-12-08: *"now"*), since both scenarios that still fail fail as often on `9d5e302`. The generated-app file's Pass 1 now rests on this build's measurements, so its phases can be written. `test-nebula` runs `c99eb06` again, redeployed after the bisect with its self-check matching.

**Mutations:** none new. The deployed pass's capacity to fail is the runtime check in `deploy-test.sh`, whose four builds Phase 4 redded, and the limbs of Phase 3, each with its own mutation.

### The verifier panel (2026-12-08)

One verifier read each phase against its criteria, after the last phase was in. What it found, and what changed:

**Phase 1, `ui-smoke`:** the panel asked why `delete-scope.test.ts` stayed red. Both failures were in the test, not in Vapor. The file now passes 4 of 4, and the project 8 of 8:

- **An app's button on the account's page shows the app's name once its `_About` arrives.** Until then it shows the slug. That dates from 7780b18, on 2026-12-06. The tests waited for a button named exactly `one`, so they passed only when the wait ran before the name arrived. They now find the button by its `data-scope`.
- **A page whose app has no name opens `?about` in place of `?app`.** That dates from fb9acd7, the same day, and the `?about` form holds no `app-delete`. The app-admin test created app `two` with no name. It now names it in the create form, as a person does.

**Phase 2, the check and the bundle check:**

- **The check parsed every script as plain TypeScript or plain JavaScript.** A decorator in a `.ts` file, or JSX in a `.tsx` file, failed the parse, and the throw left the walk. It now hands `@babel/parser` the plugins compiler-sfc picks: `typescript` and `decorators-legacy` for TypeScript, and `jsx` for `.tsx` and `.jsx`. Plugins for `using` and import attributes went in and came out again. The `@babel/parser` 7.29 that compiler-sfc depends on reads both with no plugin, so their mutations survived, and the lines were deleted.
- **A file the check cannot parse is refused** at its line, with what to do, where it used to throw.
- **These calls escaped it:** `getCurrentInstance?.()`, and `const g = getCurrentInstance; g()`. Both are refused now.
- **A `<script>` tag written over several lines broke the message's three lines.** The tag now reads as one line.
- **`audit:vapor` counts the files the walk read.** The walk is `vaporSourceFiles`. The audit exits 2 when it read no file, since a walk that read nothing finds nothing to refuse, and prints the count when it passes.
- **`check-vapor-dist.mjs` and `audit-drawn.mjs` ran nothing when started through a symlink, and exited 0.** Each compared `import.meta.url` with `argv[1]` as written. A deploy would read that exit as a clean bundle. Each now compares real paths, and the selftest's case (d) runs the check through a symlink in a directory whose name holds a space.
- **The selftest imported its markers from the script it tests,** so a marker dropped there dropped its case too. It keeps its own list now.
- **`check-vapor-dist.mjs` told a Vue bump to rebuild the probe app,** which Phase 2 never committed. It now says to build Studio twice, once as it is and once with `features.vapor` off and `createApp` in both mounts.
- **Some forms still pass the check, and are kept as known gaps.** One is `import('vue').then((V) => V.getCurrentInstance())`. The other is `export * from 'vue'` in a local module that another file imports `createApp` from. `check-vapor-dist.mjs` reds the second, since a `createApp` mount brings in the renderer. It cannot see the first, which returns `null` at run time.

**Phase 3, what sees each component drawn:**

- **`audit:drawn` read only `getByTestId`.** `host-wait.test.ts` reads `[data-testid="host-wait"]` by selector, so the audit named a scenario as `HostWait.vue`'s witness. It reads selectors now, and looks in the chromium tests first. Its header also says that it cannot see a branch: an ask that runs only under `HARNESS_TARGET_URL` counts as one that runs locally.
- **A probe that missed after its page unmounted still showed the wait.** `waitUntilHostAnswers` now returns on an aborted signal before it calls `onWaiting`. `test/frontend/host-wait.test.ts` holds the case.
- **Several construct rows borrowed a component's root mutation.** Each now has a mutation of its own, named in the table.
- **`HostWait.vue`'s move to its host was never asserted, and its test could not fail on it.** The `hostwait-prop` mutation sent the probe to `/`, so the component left at once. The move took the test's frame away. `apps/nebula/vitest.config.js` sets `dangerouslyIgnoreUnhandledErrors`, a root-level option, so vitest reported the dead run as passed. A `vi.mock` of `view-state` takes no effect in the `chromium` project, since the module sits outside its root. The test now cancels each move with a Navigation API `navigate` listener, records it, and asserts none while the host does not answer.
- **`signup-to-first-app` limb 5 counted a navigation's abort as Studio's refusal.** It now counts an abort only when Studio's page sent it, and every 401 wherever it was sent. No mutation produces an abort from another page on demand, so the change has no mutation of its own. The unmutated scenario passed after it.
- **What the table does not cover.** The grep lists no plain `@event` or `:prop` binding, though `@click` and `:disabled` are the commonest constructs on every page. Every scenario that clicks a button drives them. And `HostWait.vue` was never seen drawn under the ordinary compiler, since its test was written in the `chromium` project, which compiles every `.vue` as Vapor.

**Phase 4:** the harness's `types` and C11's cause, both corrected in that phase's notes. C9 in [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md) said the scaffold's `main.ts` might need the cast. The build job's type check reads each `.vue` under `src/` and each `.ts` under `src/ontology/` (`job.ts`), so it never reads `main.ts`, and C9 now says so.

**Phase 5:** the Issues account, `doTransaction`'s log level and `deleted-on-cloudflare`'s wait, each corrected or fixed in that phase's notes.

**For the human:**

- **`dangerouslyIgnoreUnhandledErrors` hides a dead run in every project of `apps/nebula`.** Vitest allows the option only at the root. It dates from cde3a8f, 2026-05-02, with no comment saying why. Under `hostwait-prop`, vitest printed *Vitest caught 1 unhandled error* and exited 0. [roadmap-backlog.md](../roadmap-backlog.md), row RM104, already holds the flag, and this case is added there.

**Mutations,** each run with `scripts/mutate.mjs`:

Against `npx vitest run --project offline test/offline/vapor-check.test.ts`, each CAUGHT at its own message unless the line says otherwise:

- `no-jsx`: *JSX in a .tsx is read*.
- `no-decorators`: *a decorator in a .ts is read*.
- `no-using` and `no-import-attributes`: SURVIVED. The plugins they removed were deleted.
- `no-optional-call`: *an optional call is refused*.
- `no-alias`: *a call through a second name is refused*.
- `no-collapse`: its first run was REFUSED, because its `to` text occurred many times in the file. With a unique `to`, *the tag is one line in the message*.
- `unparsable-empty`: *the replacement says to fix the syntax*.
- `walk-keeps-dts`, `walk-into-dist` and `walk-absolute-name`: *the files the walk reads*.

The rest, each CAUGHT at its own message unless the line says otherwise:

- `dist-guard`, against `check-vapor-dist.selftest.mjs`: *(d) the check run through a symlink in a spaced path must still exit 1*.
- `drawn-selector`, against `audit-drawn.mjs`' selftest: *a [data-testid] selector is a witness*.
- `host-wait-aborted`, against `test/frontend/host-wait.test.ts`: *a miss after the page went shows no wait*.
- `transaction-refusal-at-error`, against `star-resources.test.ts`: *a refused transaction must log a warning and no error*.
- `refusal-never`, against `star-resources.test.ts`: *a refused read must log one warning and no error*.
- `refusal-always`, against `query-holds-its-result.test.ts`: REFUSED. Its `expect` named line 397, and the failure printed line 398, the assertion it was aimed at. That assertion says a send that throws logs at `error`.
- In `signup-to-first-app`:
  - `consent-v-model` and `consent-computed-once`: *Accept must enable once the box is ticked AND a nickname is present*.
  - `consent-emit-name`: the wait for the account's page.
  - `v-for-apps`: the wait for `universe-app`.
  - `composer-v-model`: the wait for `turn-thinking`. Its first two runs were REFUSED by the limb 5 abort, before the fix above.
  - `define-model-binding`: the wait for *Check your email*. The unbound field sends an empty account, and the claim answers 400. Its `expect` first named a later limb's message, so its first run was REFUSED. `define-model-name`, which renamed the model, crashed the component, and was replaced by this one.
- `template-v-else`, in `home-lists-every-profile`: the wait for `home-group`.
- Against `test/chromium/host-wait.test.ts`:
  - `hostwait-on-mounted` and `hostwait-prop`: *the wait shows once the first probe misses*. `hostwait-prop` survived twice before the `navigate` listener.
  - `hostwait-leaves-early`, a move inside `onWaiting`: *nothing leaves while the host does not answer*.
- Against `test/ui-smoke/delete-scope.test.ts`, each failing the app-admin test alone:
  - `delete-scope-no-name`, the create form's name left empty: the wait for `app-delete`.
  - `delete-scope-no-delete`, the confirm skipped: *the deleted app must leave the list*.

### The hand-off (2026-12-08)

**The mounts' cast became `@ts-expect-error`** (Larry, 2026-12-08). Each `main.ts` now reads `// @ts-expect-error TS2345: …` above `createVaporApp(App)`, under its `TEMP → target` comment. The cast would have stayed after `vue-tsc` learned to type a Vapor component. The directive does not: `vue-tsc` then fails it as unused, with TS2578. `vue-tsc` passes, and with the directive removed from `src/main.ts` it fails at that call with TS2345. The build passes `check-vapor-dist.mjs`.

**Escape now closes each dialog a person closes** (Larry, 2026-12-08: *"This sounds easy to fix"*). [roadmap-backlog.md](../roadmap-backlog.md), row RM319, held it, and its row is gone.

- **The dialogs are Profile, the transcript, About and Create an app.** Each is an overlay the URL opens. Each now has a template ref that `showAsModal` (`src/modal.ts`) opens with `showModal()` once it is in the page, and no `open` attribute. Its `close` event calls the closer its button already called, which goes through `navigate` (ADR-017).
- **A probe in Chromium 145 came first.** Removing an open modal dialog from the page fired no `close`, so the closer runs only when the person closed the dialog, and needs no guard. A prevented `cancel` held the dialog for one Escape, and the next closed it anyway, with or without a click between. So Escape closes a form while it saves, though its Cancel or Later is disabled then. The save still lands, but a refusal it answers has no form left to show it in.
- **`HostWait` keeps its `open` attribute.** It is a wait, which no person closes, so Escape stays deaf to it. A modal dialog draws above it, so a wait that appears while Profile is open shows behind Profile.
- **`escape-closes-dialogs` is the new scenario.** It signs an account up with Later on both forms, so the account has no name. Then it presses Escape in each dialog, and checks that the dialog is gone and the URL has lost its parameter. Against the code before the fix, the limbs failed at Escape. With the fix, it passed in 4.1 s.
- **Each limb has two mutations of its own, and every one was caught by its own limb's message.** The unmutated run after them passed in 3.4 s. `vue-tsc` passes, as do the Studio UI's audits and `check-vapor-dist.mjs`.
  - `profile-open-attr`, Profile opened by its `open` attribute: *Escape must close the dialog holding profile-nickname*.
  - `profile-no-close`, its `close` unanswered: *the URL must lose ?profile*.
  - `transcript-open-attr` and `transcript-no-close`, the same for the transcript: the same messages, naming `stream-transcript-missing` and `?transcript`.
  - `about-open-attr` and `about-no-close`, the same for About: the same messages, naming `about-name` and `?about`.
  - `create-open-attr` and `create-no-close`, the same for Create an app: the same messages, naming `create-name` and `?create`.

**The closing suites and sweep ran on `87f1128`.** The `frontend`, `chromium` and `ui-smoke` projects passed 417 tests in 46 files. The local sweep, `drive.ts all`, passed 91 of 91 in 54.3 min with no rerun.

**The closing deployed pass ran on `87f1128`, and 8 of its 9 scenarios passed.** `deploy-test.sh` printed that the test worker matched HEAD, and `check-vapor-dist.mjs` passed on the built bundle. The drives took 46.5 min at `--concurrency=2`.

- **These passed:**
  - `escape-closes-dialogs`
  - `home-lists-every-profile`
  - `signup-to-first-app`
  - `first-app-built`
  - `logout-everywhere`
  - `dev-tab-frame`
  - `persona-tabs`
  - `auth-pages-render`
- **`deleted-on-cloudflare` failed at limb 4, on row RM220 of [roadmap-backlog.md](../roadmap-backlog.md).** Its teardown now waits `LOG_WAIT_MS`, and both objects logged `reset as ordered` within 1.4 s of the delete. 0.8 s after the Galaxy's reset, a scanner sent `GET app.kept.test-1208-dock1te8k.lumenize-test.dev/_public/`. The page step forwards any Star host to its app's Galaxy, the deleted one included, and that Galaxy's start wrote its tree again. Workers Logs hold the request, and the capture holds the Galaxy's `onStart` and its `address stored` after the reset. The sweep's listing failure on `c99eb06` was this, and RM220's row now says so.
- **Workers Issues since the pass began held no new issue**, read with `node scripts/issues.mjs --worker test-nebula --since 2026-12-08T12:17:55Z`. `scope-deleted` and the three that name an old run's host are standing. One `teardown failed`, reading *Durable Object reset because its code was updated*, came from `first-app-built`'s cleanup at 12:44, 25 minutes after the deploy. Row RM264 holds it.

**The shared `Modal` goes to RM317** (Larry, 2026-12-08). The Escape fix is to be a pattern for our pages and for generated apps alike. [the-store-answers-in-values.md](../the-store-answers-in-values.md) gains DI19, a `Modal` component in `@lumenize/ui` that Studio's modals move to, and `src/modal.ts` goes then.

**A move of the page to another document now fails the `chromium` test that made it** (Larry, 2026-12-08, from § *Phase Retro*). The project gains a setup file, `test/chromium/page-moves.ts`. It cancels each such move and fails the test in `afterEach` unless the test took the move with `takeMoves()`. `host-wait.test.ts` takes its moves from it in place of a listener of its own, and `page-moves.test.ts` tests the setup. The project passes `12 passed | 1 skipped (13)` files and `34 passed | 1 skipped (35)` tests, one file and three tests more than before.

- **The browser loaded the setup and a test's import of it as two modules.** The first run failed both move tests in `afterEach`, after each test's own `takeMoves()` had passed. With the list moved onto `globalThis`, and the listener added only once, both pass.
- **A move that goes through cannot fail a run.** With the cancel removed, the frame leaves after the test's own assertions run, and vitest reported the file passed. One run printed its "iframe … was reloaded during a test", and one run printed nothing, even with `--dangerouslyIgnoreUnhandledErrors=false`, which the config cannot set per project. So each test of the setup reads `defaultPrevented` in the same tick as its move. With the cancel removed, the file then reports `Tests (3)` with no verdict, beside vitest's "Cannot connect to the iframe", and the run exits 0.

Mutations, run with `scripts/mutate.mjs` from `apps/nebula`:

- `HostWait` leaving for its host as it mounts: CAUGHT at "nothing leaves while the host does not answer".
- the reload test leaving its move untaken: CAUGHT at the setup's "the page tried to leave for".
- the setup cancelling a hash change: CAUGHT at "the setup lets the hash change go".
- the setup recording a move without cancelling it: SURVIVED, as above. The file reports no verdict.

### What the generated-app file takes

One row for each thing this build found. Each construct was measured on `rc.18` in Phase 2, in the development build the dev server runs and in a production build. Phase 4 converted our pages and ran the runtime check on builds made wrong on purpose.

| Written | What Vapor did | What catches it now |
|---|---|---|
| `import { Trash2 } from 'lucide-vue-next'` | development: a `TypeError` at mount and no `<svg>`. Production: no node at all where the icon belongs, with no console message and a green build. DI7's example row said a comment node, which `rc.18` no longer leaves | the check refuses the import, naming `~icons/lucide/trash-2`. `signup-to-first-app` limb 16 waits for the Home icon's `<svg>` |
| `import Home from '~icons/lucide/home'`, with `unplugin-icons` and `compiler: 'vue-vapor'` | an `<svg>` with Lucide's paths, carrying its `class`. `home`, `loader-2` and `trash-2` resolve as aliases of `house`, `loader-circle` and `trash`, so the check's kebab-case name was right for every icon our pages import | a name Lucide lacks fails the bundle step |
| `createApp(App)` in `main.ts` | development: a `TypeError` at mount, warning that the Vapor interop is not installed. Production: draws nothing, with no error | the check refuses the import. `check-vapor-dist.mjs` reds the build (`create-app-mount`) |
| `createVaporApp(App)` in `main.ts` | runs, but `vue-tsc` 3.3.14 refuses it with TS2345, because it types a `.vue` default export as a virtual-DOM `DefineComponent` | `npm run type-check` reds without a directive. Our mounts put `// @ts-expect-error` above the call, marked TEMP, and `vue-tsc` fails that directive with TS2578 the day it types a Vapor component. The build job's type check reads each `.vue` under `src/` and each `.ts` under `src/ontology/` (`job.ts`), and never reads `main.ts`, so the scaffold's mount needs no cast to build |
| `.use(vaporInteropPlugin)` on the app | ships both renderers | `check-vapor-dist.mjs` reds the build (`interop-plugin`). The check does not refuse it |
| `vue()` with no `features.vapor` | every component compiles in the ordinary mode | `check-vapor-dist.mjs` reds the build (`no-vapor-feature`) |
| a `.vue` with only a plain `<script>`, as the root | a `TypeError` at mount, in both builds | the check refuses the Options API |
| a `.vue` with only a plain `<script>`, as a child | development: a `TypeError` at mount. Production: draws nothing, with no error | the check refuses the Options API. `check-vapor-dist.mjs` reds a build holding one (`ordinary-component`) |
| `v-memo` | ignored in both builds: the subtree re-renders though the memo key did not change | the check refuses it, saying to delete it |
| `@vue:mounted` on an element | never fires, in both builds | the check refuses it, naming the hook that replaces it |
| `@vue:mounted` on a component | fires once, in both builds | nothing is needed. The check passes it |
| `getCurrentInstance()` | `null` in setup, in `onMounted` and in an update | the check refuses the call |
| `createApp` imported through a local module that re-exports `vue` | not measured past the check | the check misses it, because it reads each file alone and matches the module an import names. `check-vapor-dist.mjs` reds a build that mounts with `createApp`, by whatever path |
| `import('vue').then((V) => V.getCurrentInstance())` | not measured past the check | the check misses it, since it follows a dynamic import's namespace only when the import is awaited. Nothing else catches it: the call returns `null` and brings in no renderer |
| a decorator in a `.ts` file, or JSX in a `.tsx` or `.jsx` file | builds | the check parses each script with the plugins compiler-sfc picks for its language. A file the check cannot parse is refused at its line, saying to fix the syntax |
| `~icons/lucide/<name>` with `unplugin-icons/types/vue` in `tsconfig.json`'s `types` | `vue-tsc` types each icon as a virtual-DOM `FunctionalComponent<SVGAttributes>`, and accepts it in a Vapor template. The built icon is a Vapor component | nothing is needed |
| `unplugin-icons` 24 in a package whose tree holds `unplugin` 2 at the root | npm nests `unplugin-icons` and its own `unplugin` 3. Its optional peer `@vue/compiler-sfc` `^3.0.2` admits no prerelease | the root's `overrides` gives that peer `$vue`. A scaffold that adds `unplugin-icons` meets the same peer range, which its install was not run against |
| an edit to a component under the dev server | hot-reloads in place, keeping a field's text and `window` state (C3) | not needed by a generated app, which runs no dev server |

Every *Write instead* was enough to fix its line, and the runtime check redded every build made wrong on purpose.

The small app Phase 2 built to measure the production column was not committed. After a Vue bump, `check-vapor-dist.mjs`' header says how to measure again, by building Studio twice.

The development build throws where the production build is silent. So a refused construct that slips past the check fails a local scenario loudly, and shows only as a missing element deployed.

## Phase Retro

1. **What did we learn?**
   - **Vapor's development build throws where its production build draws nothing.** An Options API child, a `lucide-vue-next` icon and a `createApp` mount each threw under the dev server, and left a blank in a production build. § *What the generated-app file takes* has a row for each.
   - **`vue-tsc` 3.3.14 types every `.vue` default export as a virtual-DOM component,** whatever `vueCompilerOptions.vapor` says. So C2 was false. Each mount carries a `// @ts-expect-error`, which `vue-tsc` fails as unused the day it types a Vapor component.
   - **Chromium sends Escape only to a `<dialog>` opened by `showModal()`.** Removing an open modal fires no `close`, and a prevented `cancel` holds the dialog for one Escape only. A `@cancel.prevent` that never ran, deleted in Phase 3, is what showed that Escape closed none of Studio's dialogs.
   - **In the `chromium` project, `vi.mock` does not reach a module outside `apps/nebula`'s root.** A test of code that navigates keeps its frame only by cancelling the move in a `navigate` listener.
2. **What did we struggle with?**
   - **The lockfile kept vite 5 at the root,** and `npm install` kept a restored pin's old copies, so the Vue bump took several installs to land whole.
   - **`signup-to-first-app` limb 5 counted the account page's aborted refresh as Studio's refusal.** Four runs were refused or flaked on it before the limb counted an abort only when Studio's page sent it.
   - **A mutation whose `expect` named another limb's message was REFUSED.** Each was run again with its own limb's message.
3. **Did any tests fail unexpectedly?**
   - **The `chromium` test of `HostWait` passed on a dead frame,** because `dangerouslyIgnoreUnhandledErrors` reports one as passed. [roadmap-backlog.md](../roadmap-backlog.md), row RM104, holds it.
   - **`ui-smoke`'s `delete-scope.test.ts` had been red for two days,** against two UI commits of 2026-12-06. `apps/nebula`'s `npm test` names neither `ui-smoke` nor `chromium`, so nothing ran it.
   - **`build-box` lost its Galaxy deployed about one build in four,** on this build's commit and on the one before. What resets the Galaxy is not found. Row RM318 holds it, and it is the next work.
   - **`deleted-on-cloudflare` failed on a scanner, not only on its wait.** It waited a fixed 60 s where `LOG_WAIT_MS` belongs, a bound from 2026-10-03, and the verifier panel's fixes changed that. Limb 4 still failed deployed: a scanner's request to a Star host under the deleted app woke its Galaxy, whose start wrote its tree again. Row RM220 holds that defect, which predates this build.
4. **Impact on follow-on work?**
   - [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md)'s Pass 1 is revised from § *What the generated-app file takes*, so its phases can be written. It owes a criterion that the shared `Modal` still closes on Escape under `createVaporApp`.
   - [the-store-answers-in-values.md](../the-store-answers-in-values.md) builds the shared `Modal` (its DI19) beside its toasts.
   - Row RM318 is new. Row RM68 notes the publish build's TS2688, and row RM104 the dead-frame pass. Row RM220 now says `deleted-on-cloudflare` fails deployed until it is fixed.
5. **Process changes?**
   - **Adopted: a build that changes Studio's source runs the `chromium` and `ui-smoke` projects at its close** (Larry, 2026-12-08). A change to the store factory in `packages/resources/src/frontend` runs them too. `apps/nebula/vitest.config.js` keeps `ui-smoke` out of `npm test` for a stated reason: it boots real infrastructure and is slow. The edit is one line in `/build-task` § *Verify, once the last phase is in*, beside its first bullet: a build touching `apps/nebula-studio-ui` also runs `npx vitest --run --project chromium --project ui-smoke` in `apps/nebula`.
   - **Adopted as a setup file, not a rule: a `chromium` test whose code moves the page to another document fails unless it takes the move** (Larry, 2026-12-08). The store factory these tests drive can reload the page or send it to login on its own, and a rule reaches only code its author knows navigates. § *The hand-off* records it, and `testing.md` § *Real-browser tests: put the page where production puts it* gains a sentence naming the file.
   - **Adopted: a deployed red is run on the commit before the build before it is reported as the build's** (Larry, 2026-12-08). A rerun on the shared target repeats a red that predates the build. `live.md` gains a sentence after its paragraph on a build's own deployed pass: deploy the base commit, run the red scenario there, then deploy `HEAD` again. A build that adds or removes a Durable Object class cannot deploy its base that way.
