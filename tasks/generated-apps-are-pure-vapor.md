# A generated app is a pure Vapor app

**Status:** Pass 1, written 2026-12-06. It was revised on 2026-12-08 from [our-own-pages-are-pure-vapor.md](archive/our-own-pages-are-pure-vapor.md) § *What the generated-app file takes*, once that file was built. It has no phases yet (Larry, 2026-12-06). [the-store-answers-in-values.md](archive/the-store-answers-in-values.md) was built between the two, on 2026-12-10. Pass 1 was checked against the code on 2026-12-17, while RM329 built, and RM329 landed on 2026-12-18, so Pass 2 is next. RM334 and RM23 landed on 2026-12-19, and Pass 1 was checked against both that day. It is row RM54 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), gated `deploy`, so the first invite waits on it and the wipe does not. No question is open.

## Conventions

Items carry IDs, numbered in the order they were raised and never reused. D3 is the third decision made, wherever its row sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent.
- `C` is a claim the design rests on that someone can check.
- `Q` is an open question.
- `D` is a decision.

## Objective

**Every app Studio builds is a pure Vapor app from its first build, and the model writes nothing to make it one.**

| Where | Today | After |
|---|---|---|
| `src/main.ts` | `createApp(App).mount("#app")` | `createVaporApp(App).mount("#app")` |
| A component | `<script setup lang="ts">`, compiled as an ordinary component | the same text, compiled as Vapor by the build |
| An icon | `import { House } from 'lucide-vue-next'` | `import House from '~icons/lucide/house'` |
| The seed page's JavaScript, gzipped | 25.31 KB | about 15 KB |
| `v-memo` in a template | works | the build refuses it by name |

## Context

**Larry asked for this on 2026-10-03, so that nobody's app needs migrating after the first user builds one.** Vue 3.6 compiles a component in one of two modes. The ordinary one builds a virtual DOM. Vapor compiles a template to code that touches the DOM directly, and its runtime is smaller. An app that mixes them ships both runtimes: a Vapor component inside an ordinary app measured 50.58 KB against 25.31 KB today. A pure Vapor app measured 14.66 KB ([experiments/vue-vapor-autosubscribe/RESULTS.md](../experiments/vue-vapor-autosubscribe/RESULTS.md) § *Bundle size*).

**The store already works inside a Vapor component.** The same experiment ran every read site in three modes, and its mutation test showed the Vapor pass comes from the scope path. Vapor also releases a removed `v-for` item's subscription at once, where an ordinary component holds it until unmount.

**What is hard about Vapor is that its failures are silent.** Each of these builds green today and shows nothing wrong until a person looks at the page:

- **B1. `lucide-vue-next` renders nothing in a pure Vapor app.** Each of its icons is built with `h()`, so it is an ordinary component. On `3.6.0-rc.18` a production build leaves no node where the `<svg>` belongs, with no console message. The development build throws a `TypeError` at mount, but a generated app is only ever built. `@lucide/vue` and `@iconify/vue` were not measured. `lucide-vue-next` is the one package `apps/nebula/platform/AGENTS.md` lets an app import.
- **B2. The Vapor compiler accepts things Vapor does not run.** `v-memo` compiles and the memo is dropped. `@vue:mounted` on an element compiles and never fires, though on a component it fires. `getCurrentInstance()` compiles and returns `null`. A `.vue` holding only a plain `<script>` compiles as an ordinary component. As a child it draws nothing inside a production Vapor app, and as the root it throws a `TypeError` at mount.
- **B3. A component compiles as Vapor only when its file says so.** The per-file form is `<script setup vapor>`. A model that forgets the word once produces an ordinary component inside a Vapor app.
- **B4. The scaffold is an ordinary app.** `container/app/src/main.ts` calls `createApp`, the seed `App.vue` imports `House` from `lucide-vue-next`, and the image bakes that package in.
- **B5. The type check compiles a component as an ordinary one.** `checkVueSfc` in `container/compiler/sfc-check.ts` calls `compileScript` and `compileTemplate` with no Vapor option. So it can pass a component the build then compiles differently.

**Vue 3.6.0 has not shipped.** On 2026-12-06 npm's `latest` is a 3.5 release and its `rc` tag is a 3.6.0 release candidate. The repo pins `3.6.0-rc.18` in every workspace that uses Vue. On 2026-12-17 the `rc` tag is `3.6.0-rc.19`, one past the pin, and 3.6.0 has still not shipped. On 2026-12-19 it is `3.6.0-rc.20`, two past the pin. Whether a newer candidate fixes B1 or B2 is unmeasured.

The design below runs in this order:

- **What makes an app Vapor:** DI1 and DI2.
- **Icons:** DI3.
- **What the build refuses, and what the agent reads:** DI4, DI11 and DI5.
- **What the model is told:** DI6 and DI12.
- **How we know it works:** DI7 and DI8.
- **The Vue version and the docs:** DI9 and DI10.

## Goals

1. **No generated app ships both runtimes.** A component cannot be an ordinary one by omission (B3), and nothing an app may import is one (B1).
2. **Nothing Vapor drops in silence reaches a person.** Each of B1 and B2 either cannot be written or is refused by name, with the line it is on.
3. **The model's guidance gets shorter, where it can.** What the build can do for the model, the guidance does not ask of it. The guidance names only what the model has to choose differently, such as the icon import.
4. **A Vue bump is checked by a run.** The store finds the running getter through Vue's untyped `setActiveSub`, and Vapor is still a release candidate. The cases that would break run in a real browser under Vapor.

## Relationships

- **After [our-own-pages-are-pure-vapor.md](archive/our-own-pages-are-pure-vapor.md)**, which moved Studio, the account's page and the login pages to Vapor first. That build moved the Vue pin, added the icon packages to the repo, and wrote the check of DI4 as a module with an audit over our own source. Its build notes' § *What the generated-app file takes* is what this file's phases are written from, and Pass 1 here is revised from it first.
- **After [the-store-answers-in-values.md](archive/the-store-answers-in-values.md)**, which was built between the two Vapor files on 2026-12-10, where Larry placed it on 2026-12-07. It edited the seed's `main.ts`, the platform's `AGENTS.md` and the taught examples first, so this build converts examples that are already final. Its seed installs an error handler that shows a toast, and this file's phases owe a criterion for it: under `createVaporApp`, a throw in a component's render still shows that toast. They owe a second for its `Modal` in `@lumenize/ui`, which each app compiles as it compiles its own components: under `createVaporApp`, Escape still closes it. The `chromium` project already holds both at Vue's runtime. `vue-error-handler.test.ts` shows Vue hands an app's handler a throw in a Vapor render, and `modal.test.ts` closes `Modal` with Escape under `createVaporApp`. Neither goes through the scaffold's build, so Pass 2 says what each criterion still needs there.
- **After the `computed()` fix of 2026-12-04**, commit `adb66fd`. A getter that switches ids subscribes the new id, and `apps/nebula/test/frontend/q-computed-switch.test.ts` holds each case on ordinary components in Node. This file runs them under Vapor in a browser (DI8).
- **After RM329 and RM334, and before the wipe**, in [roadmap-pre-alpha.md](roadmap-pre-alpha.md)'s order since 2026-12-19. RM329's [a-tab-subscribes-in-batches.md](archive/a-tab-subscribes-in-batches.md), built 2026-12-18, touched none of this file's code. RM334 was built on 2026-12-19, in commit `8bd0c9b`. All three builds edit `coding-your-ui.md` and `api-reference.md`, so DI10's edits there are written against what RM334 left. RM334's `raw-handle-release.test.ts` mounts its fixture as a Vapor component and again with `createApp`. Its header gives the second case's reason as how a generated app's components are compiled today, so this build drops the case or gives it another reason.
- **After RM23**, built 2026-12-19 in commit `1180b2b`. The error handler `createLumenizeUi` sets now also writes the Error into the page's log, which code run by `run_in_tab` reads as `log`. The toast criterion above therefore checks the log too: a throw in a render under `createVaporApp` is an entry there. The log holds nothing for B1 or B2, since neither throws.
- **Beside RM47**, which logs at error when a turn's last build had findings, so that the turn raises a Workers Issue. A build that DI4 refuses has to count there too (DI11).
- **Before [anonymous-visitors-read-what-anyone-may.md](anonymous-visitors-read-what-anyone-may.md)**, row RM24, which Larry moved into pre-alpha on 2026-12-19. Neither needs the other's code. RM24 writes its sign-in into the docs DI10 edits, after this build has made them say Vapor.
- **Beside [roadmap-backlog.md](roadmap-backlog.md), row RM331.** No check reads a generated app's `main.ts`, so the `createVaporApp` line DI1 writes there is checked only by a run: DI7's limbs and the criteria above.
- **Before the first invite.** [roadmap-pre-alpha.md](roadmap-pre-alpha.md) carries this as row RM54, gated `deploy`.
- **Before [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md)'s first publish.** A published app is then a Vapor app from its first version.

## Current state

Built already:

- **The scaffold**, `apps/nebula/container/app/`. Its `package.json` pins `vue` at `3.6.0-rc.18` and lists `lucide-vue-next`. Its `vite.config.ts` runs `swcDecorators`, `vue()` and `tailwindcss()`. *Adapted:* `main.ts`, the seed `App.vue`, `vite.config.ts` and `package.json` change (DI1 to DI3). The decorator plugin and `base: "./"` are carried over unchanged.
- **The seed's `main.ts` installs `@lumenize/ui`'s plugin:** `createApp(App).use(createLumenizeUi({ store })).mount("#app")`. The plugin sets the app's error handler to show a toast. *Adapted:* DI1 carries the `.use(...)` over to `createVaporApp`, and the toast criterion in § *Relationships* checks it.
- **`@lumenize/ui`** (`packages/ui/`) holds `createLumenizeUi`, the toast list and `Modal`, and each app compiles it as it compiles its own components. Its plugin already mounts the toast list with `createVaporApp`, so today's ordinary app also calls into Vapor's runtime. *Carried over:* DI1 compiles it as Vapor, and the `Modal` criterion in § *Relationships* checks it.
- **The seed's `nebula.ts` never finishes loading on a page with no session** (`585b9f4`, 2026-12-17). `main.ts` imports it, so the app mounts only once `ready` resolves, and every component may read `client.claims.sub` at setup. *Carried over:* `main.ts` keeps the import, whatever it mounts with.
- **`scaffold-seed.ts`**, which `scripts/gen-scaffold.mjs` writes from the scaffold, and which the Galaxy seeds into a new Workspace. A drift test reds when the two disagree. *Adapted:* regenerated.
- **The image bakes the scaffold's dependencies at `/`** (`container/Dockerfile`), and an app can import no other package, since the build installs nothing. *Adapted:* the baked set changes with `package.json` (DI3).
- **`@vitejs/plugin-vue` 6.1.1 has `features.vapor`.** It compiles every `<script setup>` component and every template-only component as Vapor, whatever the file says. It cannot force a `.vue` file that holds only a plain `<script>`. *Carried over:* DI1 turns it on.
- **The container job reports its work step by step** (`container/compiler/job.ts`): `ontology`, `typeCheck`, then `bundle`. A `typeCheck` finding never stops the bundle. The Galaxy holds a build with findings back from `.dev` unless the model builds again with `{ "preview": true }`. *Adapted:* the job reports one more step, `sourceCheck`, which fails the build (D2, D4).
- **`checkVueSfc` parses each `.vue` and holds its descriptor.** Since `949731a` its module declarations reference Vue's types, so a component that imports nothing from `vue` finds `defineProps`. *Adapted:* it compiles as the build does (DI5), and the same descriptor feeds the check of DI4.
- **`TOOL_CONTRACT` in `codegen-loop.ts` says "Vue 3 single-file components under src/".** *Adapted:* it says Vapor (DI6).
- **`first-app-built` builds a real app with the real model and loads it in Studio's preview.** `build-box` builds in the container with no model. *Adapted:* each gains a limb (DI7).
- **The `chromium` test project runs the store in a real browser** (`apps/nebula/test/chromium/`). It compiles each `.vue` under its `vapor/` folder as Vapor. Its tests already mount with `createVaporApp` for a store read's release, a raw handle's release, the error handler and `Modal`. *Carried over:* DI8's cases join it, with their fixtures under `vapor/`.
- **Our own pages**, `apps/nebula-studio-ui/`, are converted by the file before this one, which leaves the Vue pin moved and the check's module in the repo even if its conversion stops (its DI3). *Carried over:* DI3 and DI4 reuse the icon packages and the module.
- **Workspaces seeded before this lands hold the old scaffold.** Their next build fails at the bundle step, on the `lucide-vue-next` import the new image no longer has. *Left behind:* nobody has been invited, the harness seeds a fresh Workspace for each run, and production's are Larry's test data (C6).

Missing:

- A scaffold that mounts with `createVaporApp` and compiles every component as Vapor.
- Icons that render in a Vapor app.
- A check that refuses what the Vapor compiler lets through.
- A type check that compiles as the build does.
- Guidance and a tool contract that say Vapor.
- A limb that sees an icon's `<svg>`, and the store's getter cases under Vapor in a browser.

## Design intent

### What makes an app Vapor

**DI1. The build compiles every component as Vapor, and no file says so.** The build's `vite.config.ts` calls `vue({ features: { vapor: true } })`, and the image owns that file (D5). The job runs `vite build --config` on the copy baked beside `job.cjs`, and a Workspace holds none, so no edit in a Workspace can turn the mode off. The model writes `<script setup lang="ts">` as it does today. A component with no `vapor` word is therefore still a Vapor component, so B3's mistake cannot be made.

- **C1.** With `features.vapor` on, a `<script setup>` component and a template-only component compile as Vapor with no per-file word. Read in the plugin's `canForceVaporMode`; the build's first phase checks it on a built page.
- **C2.** The one file the plugin cannot force is a `.vue` with a plain `<script>` and no `<script setup>`. DI4 refuses that file.

**DI2. `main.ts` mounts with `createVaporApp`.** The model has no reason to edit `main.ts`, and the guidance says to leave it. A `main.ts` that calls `createApp` is refused by DI4, because an ordinary root with Vapor children ships both runtimes.

- **C9.** No step of the build type-checks `main.ts`. The job's type check reads each `.vue` under `src/` and each `.ts` under `src/ontology/` (`job.ts`), so the scaffold's `createVaporApp(App)` needs no cast to build. Our pages' `vue-tsc` 3.3.14 refuses that call with TS2345, because it types a `.vue` default export as a virtual-DOM `DefineComponent`, so their mounts carry `// @ts-expect-error` above it. Whether the job should type-check `main.ts` is this file's to decide.

### Icons

**DI3. An icon is a Vapor component compiled at build time.** `unplugin-icons` with `compiler: 'vue-vapor'` joins the scaffold's `vite.config.ts`, and `@iconify-json/lucide` supplies Lucide's set. An app writes `import House from '~icons/lucide/house'`. Both packages join the scaffold's `package.json` and so the image, and `lucide-vue-next` leaves both (D1).

- **Removing the package fails the import, and the check says what to write.** An app that imports `lucide-vue-next` fails its bundle step on an unresolved import. The check refuses the same import first, with the `~icons/lucide/<name>` form as its *Write instead*, so the model reads a fix and not only a missing module.
- **The type check has to know the import.** `~icons/lucide/house` is a module the plugin makes up at build time, so `tsc` finds no file for it. `unplugin-icons` ships a declaration for `~icons/*`, and the scaffold's `tsconfig.json` names it. Without that, every icon import is a finding, and every app with an icon is held back from `.dev`.
- **C3.** With that declaration named, `checkVueSfc` reports no finding for `import House from '~icons/lucide/house'`.
- **C4.** An icon name Lucide does not have, such as `~icons/lucide/hosue`, fails the bundle step and names the import.
- **The check's kebab-case name resolved for every icon our pages import.** Lucide renamed `Home` and `Loader2`, and `~icons/lucide/home` and `~icons/lucide/loader-2` still resolve, as aliases of `house` and `loader-circle`.

### What the build refuses

**DI4. The build runs the check the file before this one wrote, over the app's source.** That module is `apps/nebula/container/compiler/vapor-check.ts`, and its `VaporRefusalKind` is the list of what it refuses. It owns its rule of reading parsed source, and the message a refusal carries. It reads each file alone, so `createApp` imported through a local module that re-exports `vue` escapes it. `apps/nebula/scripts/check-vapor-dist.mjs <dist>` then fails a bundle that holds the virtual-DOM renderer, by whatever path it came in. It redded a `createApp` mount, a `vaporInteropPlugin`, a plain `<script>` component and a build with no `features.vapor`. This file adds what is its own:

- **It runs over every file under the app's `src/`**, `main.ts` among them, where the type check runs.
- **The job runs `check-vapor-dist.mjs` on the bundle**, which catches what the check cannot see.
- **A refusal fails the build** (D2), in a step the job's report names `sourceCheck` (D4).
- **The refusal reaches Studio's model whole** (DI11).

**DI11. Studio's agent reads every refusal whole, in the build's reply.** The job's report reaches the model through code that names each step by hand, so a new step is unseen until each of these names it:

- the reply the `build` tool hands the model, which prints type findings under their own heading (`codegen-loop.ts`);
- the `build` tool's description, which lists the steps the model will read;
- the loop's test of whether a build was clean, which decides whether the model is told to fix and build again;
- the Galaxy's choice of what lands in `.dev` (D2);
- the Galaxy's test of whether a turn ended badly, which RM47 adds and which reads the type findings alone.

A type finding is cut to a length budget, and a long list is cut to a count with "more findings truncated". A refusal is never cut inside its message: *Write instead* and *Why* arrive together or the refusal is not listed, and the reply says how many were left out.

- **C7.** With a refused construct in the app's source, the text the model receives from `build` holds the refusal's file, line, *Write instead* and *Why*. Checked in a lane that scripts the model's output, on the reply itself.

- **C8.** Studio's model fixes a refused construct from the message. A `/live` limb seeds a refused construct into an app's source, asks the real model to build, and reports how many rounds the fix took. It is reported and never gates, since the model chooses how it fixes.

**DI5. The type check compiles a component the way the build does.** `checkVueSfc` passes the Vapor option to `compileScript` and `compileTemplate`. A template the Vapor compiler rejects is then a finding with its line, before the bundle step reports the same error from inside vite.

- **C5.** The compiler bundled into the image's `job.cjs` can compile Vapor. The Dockerfile aliases `@vue/compiler-sfc` to one of its `dist` files, and that file has to hold the Vapor compiler.

### What the model is told

**DI6. The guidance names what the model has to choose differently, and nothing the build does for it.** The icon line in `apps/nebula/platform/AGENTS.md` gives the new import. One line says the app is a Vapor app: Composition API in `<script setup>` only, and `main.ts` left alone. Nothing else DI4 refuses is named there (D3). The model reads `AGENTS.md` on every turn, and most apps never write `v-memo`. The icon is the exception, since nearly every app has one, so a line of guidance costs less than a build round in each first build. For the rest, the refusal is the guidance: we write the build's reply, so it carries what to write instead and where to read more (DI12). `TOOL_CONTRACT` says "Vue 3 Vapor single-file components". Each piece lands where `studio-guidance.md` places it.

**DI12. Studio's model has a short reference of ours for Vapor, and a refusal's *Why* names it.** Vue publishes none, and Vapor is too new for the model to know it from training. That was judged of GLM-5.3, Studio's model when this was written. Studio has run DeepSeek V4.1 Flash since 2026-12-14, and nobody has checked the claim against it. The file before this one measured what Vapor does differently on `rc.18`, and its § *What the generated-app file takes* holds the table. This file turns that table into a section of `website/docs/nebula/using-vue.md`, which the platform layer carries to the model as it carries `api-reference.md`. It says what a Vapor app may not write and what to write instead, in a page the model can read whole. A refusal's *Why* stays a few words. It ends with the page's path as the model reads it, `.platform/docs/using-vue.md`, and the section's name, so a model that wants more opens it with `read_file`. The check and the page ship in one image and one bundle, so they cannot drift apart between releases.

- **C10.** Every section a refusal names exists in the page the platform bundle carries. A test reads each kind's *Why* and fails on a name the page lacks.

Where the platform layer places the page is `studio-guidance.md`'s to say.

### How we know it works

**DI7. A real build shows an icon's `<svg>`, and a real model's app is pure Vapor.** The model chooses whether an app has an icon, so a `/live` limb on the model's app cannot gate on one (`live.md` § *`/live` is the DEFAULT tier*).

- **`build-box` gates the icon.** It builds the seed scaffold, whose `App.vue` imports `House`, and loads the built page in Chromium. The limb asserts an `<svg>` holding Lucide's paths. With `lucide-vue-next` put back, the page holds no node where the icon belongs, and the limb reds.
- **`first-app-built` gates the mode.** Whatever the model wrote, the built app renders in the preview, and `check-vapor-dist.mjs` passes its bundle. A build with `features.vapor` off is the mutation that reds it.

**DI8. The store's getter cases run under Vapor in a real browser.** The cases of `q-computed-switch.test.ts` run in the `chromium` project inside a `createVaporApp` app. The case where the store already holds the id is among them. A Vue bump that moves `setActiveSub` reds this run, which is Goal 4.

### The Vue version and the docs

**DI9. The Vue pin is the one [our-own-pages-are-pure-vapor.md](archive/our-own-pages-are-pure-vapor.md) leaves.** That file has already moved every pin, the scaffold's and the image compiler's among them, to the newest release candidate or to 3.6.0 once it ships.

**DI10. The docs say what a generated app now is.** `using-vue.md`'s CDN example compiles its template in the browser, which Vapor cannot do, so it is labeled as the ordinary mode. Its § *Security: CSP and template compilation* gives the runtime's size, which changes. `coding-your-ui.md` says Studio compiles components "to render-function modules", which stops being true. The `sfc-check.ts` header names `lucide-vue-next`.

- **C6.** No Workspace anyone depends on holds the old scaffold when this deploys. It holds until the first invite, and this lands before it.

## Constraints

- **ADR-020.** A generated app's look goes through its theme. An icon takes its color from a semantic class, as `House class="text-primary"` does today, and the Vapor icon keeps the `class` it is given.
- **`critical.md` and `workflow.md` § *Dependencies*.** A plugin and its icon data join the image (D1). Neither enters a Worker's import graph, so neither adds startup cost to a Durable Object.
- **`live.md`.** The scenarios come first, and a limb gates only on what holds whatever the model chooses (DI7).
- **`studio-guidance.md`.** One home per kind of guidance, and the platform layer is generated into the bundle.
- **`workflow.md` § *No build during development*.** `gen-scaffold.mjs` is a one-shot generator whose output is committed, and stays one.
- **`packaging.md` § *Toolchain bumps*.** The scaffold's pin follows the repo's, which the file before this one moves (DI9).

## Beyond this task

- **A published app is Vapor from its first version**, so fast-follow's first publish inherits this with no step of its own.
- ⚠️ Design consideration: the app's own agent (`roadmap-agent-generalization.md`) brings chat components into every generated app. They have to be Vapor components, or every app ships both runtimes again.

## Open questions

None.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | `unplugin-icons` (MIT) and `@iconify-json/lucide` (ISC) join the scaffold's `package.json` and so the image (Larry, 2026-12-06; was Q1). They are one icon set in two halves: the first is the vite plugin that compiles an icon import into a Vapor component and holds no icons, and the second is Lucide's SVGs as data and holds no code. | `lucide-static` with a vite plugin of our own — one dependency, but the plugin is a Vapor compile step we would maintain across Vue's release candidates, which `unplugin-icons` already tracks. The model inlining each `<svg>` — it costs tokens per icon and loses Lucide's names. |
| D2 | A DI4 refusal is a step of its own in the job's report, and a build that fails it never lands, whatever `preview` says (Larry, 2026-12-06: a deterministic check is critical; was Q2). The check reads the parsed source, so the same word in a comment or a string is not refused. | A type finding — the tool contract tells the model a finding is its to judge, and nothing in DI4's list is a judgment, so the model could land a page with a blank where the component belongs. |
| D3 | `AGENTS.md` names the icon import and says the app is a Vapor app, and names nothing else DI4 refuses. A refusal is the guidance for the rest: it says what to write instead, and its *Why* points at the section of `using-vue.md` that says more (Larry, 2026-12-19; was Q3). We control the build's reply, and the check ships with the pages it points at. | Every refused construct named in `AGENTS.md` — every turn of every app pays for a list most apps never need, against Goal 3, and against Larry's direction of 2026-12-18, which moves guidance into checks. Nothing named, the icon included — nearly every first build then spends a round on the icon refusal. |
| D4 | The job's new step is `sourceCheck`, and what it reports are refusals (Larry, 2026-12-19; was Q4). The name says what the step reads, so it holds when the checker grows past Vapor into checks of grants, performance and cost. `vapor-check.ts` keeps its name in this build, since it also backs `npm run audit:vapor` over our own pages, and is renamed when its first rule that is not about Vapor lands. | `vaporCheck` — renamed at the first grant check, in each place DI11 lists and in the model's tool description. `check` — vague beside `typeCheck`, whose findings the model may judge. `refusals` — it names the verdict, where each other step is named for what it does. |
| D5 | The image owns the build's config (Larry, 2026-12-19). `vite.config.ts` and `tsconfig.json` are baked beside `job.cjs`, the job's bundle and type check read those copies, and the seed puts neither in a Workspace. The seed drops `package.json` too, since the build installs nothing and no step reads it. A later change to any of them reaches every app at its next build, as a change to the vendored client factory does. | The Workspace keeps its config and a check reads it — a second guard on a file that need not be there, and a Workspace seeded earlier still holds the old one after the first invite. The Galaxy rewrites the Workspace's copy before each build, as it does `_platform.d.ts` — the file then looks editable and is not. |
