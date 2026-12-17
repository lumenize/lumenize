# Nebula Pre-Alpha Fast-Follow

**What this file is.** The work that follows pre-alpha's first invite and comes before the agent work in § *Items in other files*. Most items are picked up when their trigger fires. A few are here because Jennifer's app needs them. [roadmap-pre-alpha.md](roadmap-pre-alpha.md) comes first, and nothing here jumps ahead of it. An item gets a task file of its own, drafted with `/write-task`, when it goes active, and this file then keeps its goal and a pointer. No task file is drafted ahead as a stub.

**Nothing here is done.** When an item is built it leaves this file: its archived task file, or pre-alpha's § *Shipped*, records it.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number. RM7 became pre-alpha's personas work, built on 2026-11-14 ([archive/nebula-personas-are-real-members.md](archive/nebula-personas-are-real-members.md)), RM8 was built as [archive/nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md), RM9, a connected client that never re-checked its token, was fixed on 2026-09-03 (`4066b17`), RM17, reading a user's turns, became pre-alpha's RM47 on 2026-11-18, and RM21, a query that names the node it reads under, became pre-alpha work in [nebula-query-upgrade.md](archive/nebula-query-upgrade.md) on 2026-11-20, built 2026-11-25.

**RM1 and RM2 came from the first user-developer spec**, on 2026-07-02: Jennifer's [Luminize Almanac vision, requirements and data model](https://docs.google.com/document/d/1P_YF2qVwQSAFYvg43qCvj3Nc170zBkpBboG8kcjdBGc/edit) and her [UX brief](https://docs.google.com/document/d/10UZ5KaZJXG2MdaHTwA2UPGrFKM_daGDdJaSbg6wGeFo/edit). The question asked of them was what the spec teaches Nebula, not whether the spec is right.

**Not an item: spec drift across a user-developer's documents.** Jennifer's two documents contradict each other, photo-first required against text-first capture. Catching that is a question for Studio's coaching loop and needs its own framing; coaching covers it by hand during alpha. Revisit it when the Studio eval suite resumes.

## The items, by when they start

| When | Items |
|---|---|
| Next, once pre-alpha's list is built | RM329 A tab subscribes in batches |
| Before wrangler's support ends | RM12 `cf` replaces `wrangler` |
| At the first invite | RM19 The feedback loop · RM20 Data-bound generation · RM22 The model reports what misled it · RM23 The preview's error channel · RM32 A URL-synced view-state store |
| Jennifer needs them, so before the agent work | RM1 Media storage · RM24 Anonymous visitors read what anyone may · RM4 A first publish's ontology · RM5 The published tier · RM321 Studio takes files into an app's source |
| When users ask, or a problem shows | RM13 A person with no name · RM18 The superuser join scenario · RM25 The build checks templates |

## Items in other files

On 2026-12-05 Larry split this file, and each part has a branch and a pull request of its own. This file comes first. [roadmap-agent-generalization.md](roadmap-agent-generalization.md) follows it, then [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md), and [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) comes after them all. An item keeps its number and its name where it went:

- **In [roadmap-agent-generalization.md](roadmap-agent-generalization.md):** RM2, RM6, RM15, RM16, RM26, RM29 and RM30.
- **In [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md):** RM3, RM10, RM14, RM27 and RM28.
- **In [roadmap-backlog.md](roadmap-backlog.md) § *Other Nebula backlog*:** RM11, the R2 archive for the build box's deps, deferred indefinitely, and RM31, ontology migration, which expand and contract replaced on 2026-12-05.

## RM329: A tab subscribes in batches

**Goal:** a tab sends one `sync` whenever it adds a subscription at a host or falls behind there. The call names every subscription the tab holds at that host and the tab's one moment there, and its answer brings every subscription it names to one later moment. A message from the host carries only the moment of a commit. A commit then writes nothing to order its messages, and a tab whose rows a reaper removes is told to sync again.

**Task file:** [a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md), Pass 1 drafted 2026-12-09, and its paging settled on 2026-12-15. Its design is settled ahead of its build so that the Resource Events proposal can follow it. The build stays here, first after pre-alpha's list (Larry, 2026-12-15). Pre-alpha's row RM338 comes before it, and makes a deleted resource a query. It follows [a-tab-is-caught-up-to-one-moment.md](archive/a-tab-is-caught-up-to-one-moment.md), and builds after [the-store-answers-in-values.md](archive/the-store-answers-in-values.md), row RM317 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md) (Larry, 2026-12-09).

## RM1: User-app media storage (photos/blobs)

**Goal:** a generated app accepts, stores and serves media its end users upload, photos first, under the same orgTree access control as every other resource.

**Why:** the Almanac's atomic unit, an `Entry`, needs one or more photos, and Jennifer's spec says the app cannot exist without them. Domain experts think in photos, documents and artifacts more than rows, so media is likely table stakes for many apps.

**When:** before the agent work (Larry, 2026-12-05). Nothing else depends on it, but Jennifer needs it, and she is the pre-alpha user whose app matters most.

**What exists:** one platform bucket, `nebula-blobs` (binding `BLOBS`; the test worker gets `nebula-blobs-test`), whose only tenant is profile pictures, keyed `profile-pictures/{uuid}.{ext}`. `PUT /pictures` needs a bearer token and checks the bytes. `GET /pictures/{key}` is public and immutable, because a profile picture is a public field an `<img>` loads with no credential (`apps/nebula/src/profile-pictures.ts`). No app can call it yet.

**The shape, not yet designed:**

- **A platform capability, never raw R2**, so every app gets the same thing and none has R2 configuration of its own.
- **A photo is readable only by someone who can read the resource that owns it.** The sharing circles in Jennifer's spec map onto that directly.
- **`BLOBS` never gets a public custom domain.** Public R2 access serves any object by key with no reader check, so one leaked key would expose an access-controlled photo for good. If public blobs ever need serving directly, they move to a bucket of their own ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) § *Future state*).
- **Look for plumbing shared with resource history in R2** before designing fresh: the same bucket family, a different kind of object.

**Done when:**

- A generated app round-trips an end user's photo: upload, store, display.
- An end user who cannot read the owning resource cannot fetch the photo, by direct URL included.
- No app has R2 configuration of its own.

## RM4: The prod ontology install path

**Goal:** an ontology reaches a Star the Galaxy did not push to, with no install step per Star.

**A user-developer's types change by expand and contract, and nothing migrates** (Larry, 2026-12-05; [ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)). A published version must be one that the data already stored still fits. Jennifer adds `dueDate?: string` to `Deal` and publishes, and every stored `Deal` is still valid. Making `dueDate` required is a contract step: Studio's agent first runs a script that gives every current `Deal` a due date, and the publish follows. Migration by the user-developer's own code was this item's plan until then, and is a row in [roadmap-backlog.md](roadmap-backlog.md) § *Other Nebula backlog*.

**Trigger:** the first pre-alpha user who wants to show their app to someone. It lands with RM5, since a published Star needs its ontology and its `dist` at the same moment.

**Today a Star other than `.dev` pulls lazily.** An operation pinned to a version the Star lacks asks its Galaxy for the current row with `getCurrentOntology()` and installs it. The answer lands in the Resources plane at `resourcesResults.onOntologyPulled`, behind a getter with no `@mesh()`. The Galaxy answers by kind of Star: `.dev` gets the last landed build's row, which the Galaxy keeps in its own storage, and every other Star gets the last published one, which does not exist until this item builds `publish()`. The pull beat a push on every change (Larry, 2026-07-25) because a Star converges only when a tab asks for a version it lacks, so a Star nobody uses costs nothing. `.dev` is handed each landed row as well: at a landing the Galaxy sends it the row through `installOntologyVersion`, and `.dev` installs it and runs the app's `onNewOntologyVersion` hook, which creates the nodes the app's code names ([nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)).

**What it must hold to:**

- **A tenant Star's source answers the published version**, never the Galaxy's current row, so an unpublished breaking row never reaches a tenant.
- **A version that stored data does not fit never reaches a Star other than `.dev`, and a tenant's data is never wiped.** The publish checks it, as § *What it builds for expand and contract* says.
- **The platform's types change the same way.** A platform type such as `_OrgNode` is hashed into every ontology version ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)), so a change to one reaches a Star as a new version. Its contract step is ours to write and to time ([roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md) § *RM27: Retiring the code that writes an old platform shape*).
- **A tenant Star's tree holds only its root, stamped with no version, until a publish installs the app's version.** So nothing in the tree needs migrating before that install.
- **A tenant Star moving to a newly published version runs that version's hook**, as `.dev` does at each landing, so the nodes a new version's code names exist before a page asks for them.
- **A publish promotes the build's validator and `onNewOntologyVersion` bundle as the build compiled them**, with no second compile apart from the app's own code (Larry, 2026-10-12). [ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md) § *Consequences* says why that risk is accepted.

**What it builds for expand and contract:**

- **A check at publish that stored data fits the new version.** The question is whether every value valid under the published types is valid under the new ones. The types are the schema ([ADR-001](../docs/adr/001-typescript-as-schema.md)), so one candidate is to ask the type checker, in the build's own type check, whether each published type is assignable to its new one. Nobody has tried it. The validator lets a key the type does not declare through, so dropping an optional field passes.
- **What Studio's agent does when the check fails.** It says what does not fit and offers the ways through: make the change an expand, or run a backfill script first and publish after it. It never offers to wipe a tenant's data.
- **Guidance that teaches the agent the moves,** since the agent writes the ontology: add a field as optional, rename by adding the new field beside the old one, never retype a field in place.
- **The backfill is a script the agent writes and runs under the user-developer's claims,** so it is attributed and can be undone. [roadmap-agent-generalization.md](roadmap-agent-generalization.md) § *RM30: The agent writes code that runs in a Dynamic Worker* builds the way to run one. Jennifer's first publish needs none, since a tenant Star holds no data yet.

**What `publish()` records:** the types, the compiled validator and the app's `dist`, for the published version. The check reads the published types, so no order of versions is needed.

**Open:**

- **How it records them.** One candidate is a git tag per published version, since a version is already a git tree id, of the app's folder `src/ontology/`, so git may hold the order with no second file. Another is a Galaxy compile cache, keyed by version, for each published validator: a cache rather than the truth, recompilable from the tagged source. Larry asked on 2026-10-10 whether the history needs a file at all, or whether JSDoc and comments in `src/ontology/types.d.ts` carry the prose. A file, if there is one, is JSONC read with a parser the Worker already has.
- **What a git remote such as Cloudflare Artifacts would add.** History lives in the Galaxy's SQLite, and a remote would move it off the Durable Object, though under a lower cap ([1 GB on 2026-10-01](https://developers.cloudflare.com/artifacts/platform/limits/)). It would also give a bring-your-own-agent setup a real git server (`archive/nebula-studio.md` § *Enterprise BYO-agent*). Its `fork` could provision a scaffold with its history, so a scaffold upgrade becomes a merge, though whether `fork` copies the bytes is unmeasured. Trying one gets cheaper after the next toolchain bump, since Artifacts gained a local simulator on 2026-11-16 and a test would stop touching our account (`reference/dev-flows.md` § *Findings — Cloudflare Artifacts*). None of this is on this item's critical path (`reference/dev-flows.md`, Decision 6).

**Tenant-Star tests come back with it** (Larry, 2026-10-11). Until something is published a tenant Star has no ontology and runs no data operation, so the live tests of node invites and ADR-008's denied-node disclosure run on the `.dev` Star. When `publish()` lands, add them back on a tenant Star running a published version, plus a tenant Star moving to a newly published one.

**A reload keeps what the page had not saved, on every Star** (moved here from [nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md) on 2026-10-13; Larry deferred it until it can be solved for every Star at once). Resources holds an unsaved write only in memory: a value waiting out its quiet window (1 s after the last keystroke, 3 s at most), a write held while disconnected, and the one transaction in flight per resource. Its queue also forgets a write the Star refused for an old ontology version, while leaving the value on screen. A reload drops all of them, and on a Star with real users a publish that changes the types causes one. The candidate:

- **On `pagehide`, which fires on every reload, Resources saves each unsaved write to `sessionStorage`** under the Client's address, `alice.9f2c41aa`: its kind, its value and the `ifUnchangedSince` it names. A duplicated tab gets a fresh address, so it never reads another tab's writes.
- **The next load sends them again through the ordinary write path.** A write that landed before the reload names the same version again, so it is recognized and told that it committed (ADR-005).

Its reasons rested on `.dev` holding only test data, so re-derive them here:

- **A carried write was made at an older ontology version.** Under expand and contract it still fits the new one, unless a contract step landed in between, so the carry records the version each write was made at.
- **It sits beside Mesh's durable outbox** ([roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) § *RM43: Durable calls*), which keeps a call already sent, where the carry keeps a value not yet sent. The two must not both resend one write.
- **A crash fires no `pagehide`.**

Rejected: the outbox as the whole answer, since it cannot hold a value in its quiet window or a write already refused ([on-hold/mesh-call-durable.md](on-hold/mesh-call-durable.md) § *Findings from the reload detour*). Also rejected: waiting for the queue to drain before reloading, since the queue has already dropped a refused write.

This item replaces [icebox/ontology-history-file.md](icebox/ontology-history-file.md), iceboxed on 2026-10-11.

## RM5: The published tier serves one `dist` to every tenant Star

**Goal:** every Star but `.dev` serves its app's published build. One copy, `/dist-prod/`, serves every tenant Star, and a per-Star staged rollout is deliberately not a thing. Today a tenant Star's page answers 404 (`#serveBuiltApp` in `apps/nebula/src/galaxy.ts`).

**Trigger:** RM4's. The two land together.

**How it works:**

- **A publish copies `/dist-dev/` to `/dist-prod/`**, beside the `.dev` Star's compiled row, so it ships the very build `.dev` runs, validator included (ADR-024). Both copies sit outside `/workspace`, where the model cannot write and git does not reach ([nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md) § *Design intent*). Publishing is deterministic Galaxy code, so `/dist-prod/` needs no write guard.
- **The publish also commits the source, and a shipped ref points at that commit.** That is provenance. The serve never reads through git, and both tiers read through the same callback `serveApp` takes.
- **Nothing in the build is per-Star.** The scaffold builds with vite `base: './'`, `serve.ts` injects a `<base href>` for the path it serves under, `/` at the root of a Star's own host, and the Galaxy writes the ontology version a Star runs into each page's `nebula-scope` meta ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)). So one copy serves every Star's host, and a custom domain later needs no rebuild.

**A page outside Studio learns its build is stale by checking, on `.dev` and every published Star** (Larry, 2026-10-12; moved here from [nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md) on 2026-10-13). Every page carries the build version it was served, the digest of its `index.html`, in its `nebula-scope` meta. When the page comes back into view, or its connection comes back, it asks its host which build it would serve now. If that differs, it reloads through the app's `onShouldRefreshUI`, once per build version, behind a `sessionStorage` guard like the ontology reload's.

- **A persona's tab updates when someone switches to it.** A tab such as `mary--dev.crm.acme.lumenize.dev` is usually out of view while someone asks Studio for a build. A tab in view keeps the old code until it is next hidden and shown.
- **A page Studio frames leaves its reloads to Studio**, so pacing has one home.
- **The check reaches the Galaxy**, one Durable Object per app, so it grows with end users' activity and wants a cache in front of it before alpha has users.
- **Rejected:** the landing telling the `.dev` Star, which would then tell every Client it hosts. Mesh would need a way for a node to reach all its Clients, which only `ClientGateway.closeAll` does today, and a published Star would still need the check.

**A publish sends no reload push** (Larry, 2026-08-26). Correctness is the ontology version gate's job, and a publish that changes only code is picked up at the next natural reload, as on any website. A push that reloaded every live client at once would have each fetch `index.html` and its assets from the one Galaxy, so one added later ships with client-side jitter or a measurement behind it.

**Open: privacy of a user-developer's source.** If that demand appears, the design restarts here under two constraints (Larry, 2026-08-24): no cookies, and browsers send no `Authorization` on a document or sub-asset load. Together they likely mean the serve itself is never gated, since a published app's end users need `index.html` before they can log in.

**Not this item:**

- **Custom domains**, where an app's Stars are served at its own domain. [ADR-021](../docs/adr/021-every-scope-has-its-own-host.md) § *Deliberately open* holds them.
- **Scale**: an edge cache, the release herd, R2 as an escalation. Measured experience decides those, in [roadmap-backlog.md](roadmap-backlog.md) § *Future bigger things*.

## RM321: Studio takes files into an app's source

**Goal:** a user-developer gives Studio an image, and it lands in the app's source, where the build serves it like any other file.

**Why: content that belongs to an app rather than to one tenant ships with the app** (Larry, 2026-12-09). Jennifer's Gigi Kaizen has curated templates and editorial inspiration photos that every person's almanac shows. Its spec, as of 2026-08-02, is in [the Gigi Kaizen folder](https://drive.google.com/drive/folders/1hDlLs-dY6OLMp9o0q0YGoLzVGD4lwRib): chapter 8 on photography, chapter 12 on the product and chapter 13 on what it asks of us. Keeping that content in a store above the Stars would need new mechanism, because a call from a Star to another mesh node carries no version and is answered only in platform types ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)). Shipped with the app, it needs none:

- **A template is a typed constant in the app's source**, which the agent already writes, and the build's type check covers it.
- **An image is the part with no way in.** The agent's `write_file` takes text, and Studio has no way to take a file.
- **Adding one is a new build**, and RM5's publish ships it to every tenant Star. Jennifer's docs place curation outside the end user's workflow, and the content changes about once a season, so a release per change suits it.
- **The release is the provenance.** RM5's publish commits the source and points a shipped ref at that commit, so each image is tied to the build that shipped it. An entry a person starts from a template records the template's id and that build, so a later release never overwrites a personal entry.

**When:** with RM4 and RM5. A tenant Star serves nothing until RM5, and Jennifer needs all three.

**What exists:**

- **`serve.ts` already serves images.** It gives `jpg`, `png` and `webp` files their image content types, as it does `gif` and `svg`. It reads each file from the Galaxy's SQLite file system.
- **Vite gives an image imported from `src/` a hashed name**, such as `assets/hero-3f2a9c.webp`, and `serve.ts` answers a hashed file as immutable.
- **Profile pictures have an upload path that checks the bytes** (`apps/nebula/src/profile-pictures.ts`). It writes to the `BLOBS` bucket, not to an app's source.

**The shape, not yet designed:**

- **The file lands under `src/assets/` in `/workspace`**, so git commits it and RM5's publish carries it with the code.
- **Studio shrinks an image in the browser before sending it**, to about 1600 px on its long side. Git keeps every image that is replaced, so each one's size sets how fast the repo grows. The original is not kept, since editorial content needs a copy for the web, not an archive.
- **The turn tells the model the file's path**, so the code it writes can import it. A model that can see images can also draft the caption and alt text from the picture.
- **No reader check.** `serve.ts`'s header says the route is deliberately ungated, and a published app's end users load the same files. A file meant for some readers only belongs in RM1.

**What to watch:**

- **Every first load of an image is a request to the app's one Galaxy Durable Object.** A browser caches a hashed file for good. RM5 leaves the edge cache to measured experience, and photos will bring that measurement sooner than JavaScript does.
- **How the Galaxy's SQLite file system holds a file of a few hundred KB is unmeasured.**

**Not this item:**

- **End users' own photos**, which are RM1.
- **Templates an end user writes, and sharing between almanacs.** Jennifer's docs mark both as future work. Both would need a page on one Star to read another Star's app types.

**Done when:**

- A user-developer gives Studio an image, and the next build serves it from `src/assets/`.
- A published tenant Star shows that image after a publish.
- A `/live` scenario does both with a real image file.

## RM12: `cf` and `cloudflare.config.ts` replace `wrangler` and `wrangler.jsonc`

**A toolchain move with a deadline, added 2026-10-08.** Cloudflare launched `cf` in open beta on 2026-09-28 ([launch post](https://blog.cloudflare.com/cloudflare-cf-cli-launch/)). When the beta ends, Cloudflare ships a last wrangler major that points at `cf`, then maintains wrangler for 18 months. Until a task file exists, `cf`'s source is the authority (`cloudflare/cf`, `packages/cli/src/commands/`).

**Goal:** `apps/nebula` declares its Worker in a typed `cloudflare.config.ts`, and our scripts, the `/live` harness and the vitest-plugin lane all read it instead of `wrangler.jsonc`.

**Trigger: a deadline, not demand.** The 18 months start when the beta ends, which looks close: `cf` reached 1.0.0-rc.0 on 2026-11-16. The decorator spike ran on 2026-11-23 and the decorators survive (`experiments/cf-decorator-spike/RESULTS.md`), so what is left is cost, and the move can start any time after pre-alpha.

**What it buys:**

- **`apps/nebula/scripts/local-config.mjs` goes away.** It builds a local stack's config by commenting `routes` out of `wrangler.jsonc` with a regex, and `containers` too for a boot without Docker. Inside `defineConfig(({ mode }) => …)` each is a check on `mode`.
- **The config type-checks.** Bindings come from typed helpers such as `bindings.durableObject(…)`, so an agent editing the file gets the language server's errors: ADR-001's bet, applied to config.
- **Every operation in Cloudflare's API becomes a command**, about 3,000 against wrangler's 280, with JSON output by default and `cf cli search` to find one from a sentence.

**Nothing blocks it (checked 2026-11-23, `cf` 1.0.0-rc.4 and `@cloudflare/vite-plugin` 2.0.0-rc.4).** The blocker was our `@mesh()`-decorated methods under the Vite build: Rolldown passes TC39 decorators through untransformed and still exits 0, and Oxc's transform is still open (oxc-project/oxc#9170). `unplugin-swc`, configured as both UI surfaces already have it, fixes it on the Worker too:

- **Deployed:** a Worker built and deployed by `cf` answered a real `lmz.call` to a `@mesh()`-decorated method and to a `@mesh()`-decorated getter gate, and refused an undecorated method.
- **Nebula's own entry:** `apps/nebula/src/worker.ts` builds under the same plugins and every chunk parses. It was not deployed, since that needs the full `cloudflare.config.ts` this item writes.
- **The swc config keeps its default `exclude`.** An empty one sends swc into `node_modules`, where a dependency's `tsconfig.json` extends a package nobody installed, and Nebula's build fails.

**What it costs:**

- **The `/live` harness is built on `wrangler dev`.** `drive.ts` boots one per scenario, reads its output, and fingerprints the tree it reloads on save. A Vite dev server changes all of that, so the switch ends with a `drive.ts all` sweep and a deployed pass.
- **A second package pins `miniflare` exactly.** On 2026-10-08 `cf` pinned `5.20261006.0-alpha` and `@cloudflare/vitest-plugin` pinned `5.20261001.0-alpha`. From then on the two are chosen together, or local dev and the vitest-plugin lane run different workerd builds (`packaging.md` § *Toolchain bumps*).
- **Rolldown keeps JSDoc comments unless told not to**, which made Nebula's first Vite bundle 838 KiB gzipped against wrangler's 683 KiB. With `output.comments: { jsdoc: false }` it is 547 KiB (`experiments/cf-decorator-spike/RESULTS.md` § *Findings*). Bytes are not startup cost, so the first deploy still reads its `Worker Startup Time` against wrangler's.
- **`cf` keeps its own login.** It does not read wrangler's session, and `.dev.vars` holds no deploy token, so the deploy scripts need one or the other.
- **`cf` wants Node 24.22 or later**, against 24.19 on this machine, so a Node bump goes first, on its own axis (`packaging.md` § *Toolchain bumps*).
- **`critical.md` is written against wrangler.** Its `Env`, compatibility-date and secrets rules name `wrangler types`, `wrangler.jsonc` or its `vars`, and each changes with the format.

**Not blockers, though both were reported as blockers at launch:**

- **Type generation.** `cf workers types` writes `.cloudflare/types/index.d.ts` from `cloudflare.config.ts` alone, runtime types included, so `npm run types` has a direct replacement.
- **Secrets.** `wrangler secret put --name <worker>` needs no config, and `deploy-test.sh` already passes `--name test-nebula`; only the hint `deploy.sh` prints leaves it out. `cf` writes Worker secrets too, through its generated `workers secrets update` and `bulk` commands (cloudflare/cf#6).

`cf` cannot delete a Durable Object namespace, so `workflow.md` § *Experiments* keeps its rule to delete experiment Workers from the dashboard. That touches experiment cleanup, not adopting `cf`.

## RM13: A person with no name is asked for one

**Goal:** someone whose Profile has never been written is told their name is missing, and asked for it. Moved here from pre-alpha on 2026-10-09 (Larry), because nobody in pre-alpha reaches it. A never-written Profile answers with the empty profile and a fixed never-written `eTag`. A page watching it subscribes again at its next new socket, or at once after its own write ([archive/mesh-gateway-routes-client-calls.md](archive/mesh-gateway-routes-client-calls.md), its D5 and D7).

**Triggers, either one:**

1. **Shared pages lets an app run its own login page that collects no nickname** ([roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *Shared pages*). Real people then reach a generated app without passing our consent card, and the rare case becomes the common one. That item could instead require a nickname on that path, which keeps this one dormant.
2. **A pre-alpha user sees a blank name.**

**Who can reach a never-written Profile today, and what covers each:**

- **A real person names themselves before their first session.** Both consent surfaces, `MagicLinkScreen` and `ConsentModal`, keep Accept disabled until a nickname is filled in (`canAccept` in `apps/nebula-studio-ui/src/auth/home-logic.ts`). Both run on the platform host, so a tenant user of a generated app passes one too.
- **A person whose display-name write failed at consent** is asked again by the next consent card they see. `settleAcceptance` logs the failure and carries on, and the next card reads the empty Profile and holds Accept until a nickname is typed. That card comes at their next magic-link login, within the refresh cookie's 30 days, or with their next invite.
- **A persona is named from its own tab:** the agent asks that tab to set its Profile's name ([archive/nebula-personas-are-real-members.md](archive/nebula-personas-are-real-members.md) § *Design intent*). A persona never sees Studio, only the generated app.
- **The harness accepts with a nickname**, as the consent screen does. The personas build carries that change.

**The design, as far as it got:**

- **Studio:** on finding its own profile never written, it opens the profile form, with *Remind me later*, which asks again on a later visit. Saving it is the first write. The person's own page shows it at once, and another page watching that profile picks it up at its next new socket or reload.
- **Generated apps: undecided, on purpose.** Either the guidance teaches the model to ask, or the scaffold ships the prompt as our code. Since 2026-11-14 `website/docs/nebula/api-reference.md` documents the write, `client.patchMyProfile`, and `define-the-cast` uses it to name a persona. Nothing yet has a generated app ask a real person for a name.
- **If an empty byline is ever reported, write the Profile earlier**, before anyone else reads it. Studio could require a name on the way into the chat rather than offer *Remind me later*, and the codegen model could then be taught the same. A Client that re-asks on a timer was weighed and declined (Larry, 2026-10-09).

## RM18: The superuser join scenario

**Goal:** one `/live` scenario that chains a superuser's login, Home, a pre-alpha user's host, and impersonating that user there. That chain is a coaching session: Larry signs in as himself, opens a user's app, and sees it as they do.

**Trigger:** a coaching session that cannot get from Home to a user's host as that user, or a change that touches both login and impersonation.

**A coach's post runs its tab code in the user's own Studio, never the coach's.** `run_in_tab` finds a tab by the `sub` its post records, which under impersonation is the user's, and the coach's impersonating client shows no preview. So the agent builds a cast or sample data for a coach's post only while the user has Studio open, and is told there is no tab otherwise (`run-in-tab.test.ts`). If the coach should watch it run, this item decides what "Me" is in a coach's Studio and how a post finds the tab that wrote it, which nothing records today.

**Each half is already driven.** `superuser-front-door.ts` drives the front door, where a superuser arrives through the ordinary login with no scope, and `impersonation-lifecycle.ts` drives impersonation. Nothing yet proves the two compose. If the scenario turns up gaps, they earn a task file then.

**Moved here from [roadmap-pre-alpha.md](roadmap-pre-alpha.md) on 2026-11-12 (Larry).** Until it lands, the first coaching session is the first run of the whole chain.

## RM19: The feedback loop

**Goal:** Larry hears what pre-alpha users run into without asking each of them, so the near-daily conversations start from what they actually did. Moved here from [roadmap-pre-alpha.md](roadmap-pre-alpha.md) on 2026-11-12 (Larry), with the rest of the work that waits for users.

**Trigger:** the first invite.

**In rough build order:**

- **Inbound `claude@lumenize.io` lands in a durable store**, R2 or a Durable Object, readable through the Cloudflare MCP. It is the first real use of [outside-world.md](outside-world.md)'s inbound email.
- **An in-Studio feedback button, v0**: "this broke" or "I wish", written into the same store. The store also records when a user undoes or abandons a turn, once Studio has an undo. A turn the user corrected or abandoned feeds the platform's own guidance too ([on-hold/studio-self-improvement.md](on-hold/studio-self-improvement.md) § *Part B*). The app's own conventions need no such signal, because the transcript in the prompt lets the model see a correction as it arrives.
- **A daily digest by 7:30am, v1.** A cron gathers yesterday's turns and behavioural signals, a judge model scores them, and the result lands in the store. A scheduled morning Claude Code session then writes the digest for Larry, with a spend line and suggested prompt changes that are reviewed and never applied automatically. Build it only after reading turns by hand (pre-alpha's RM47) shows what is worth automating.

**Open: how the digest is phased.** Manual inspection first and the automated digest later, which is the lean, or the 7:30am pipeline up front.

## RM22: The model reports what misled it

**Goal:** a codegen tool, `report_finding`, that the model calls when a doc misled it or an API misbehaved. The finding rides the turn's agent `Message`, so it joins the turn record pre-alpha's RM47 reads. It stays inside the tenant, the digest removes duplicates, and a person reads it before anything reaches a public tracker.

**Trigger:** the daily digest (RM19), which files what a person approves. Moved here from pre-alpha's RM47 on 2026-11-18: the same doc gaps recur, so a few weeks unrecorded lose little.

- **It never files a GitHub issue from inside a tenant's Galaxy.** That would cross the tenant boundary carrying text someone may have injected, and its likeliest failure is pasting a user-developer's ontology into a public issue.
- **Its parts have different homes.** The record field rides the `Message`. The filing a person approves belongs to the digest. The instruction telling the model when to report is guidance, and goes where `studio-guidance.md` places it.
- **A broken link in the platform guidance is not its job.** That tree's generator resolves every link at build time and fails on a bad one.

## RM23: The preview's error channel

**Goal:** a user-developer says "the preview screen is blank", and the model's first move is to read the app's log tail. Its first consumer was the personas work ([archive/nebula-personas-are-real-members.md](archive/nebula-personas-are-real-members.md)), where a denied persona tab and a broken one look the same without logs. That work built `run_in_tab`, the tool the model reads a tab with, so this item keeps a buffer and adds no tool of its own.

**Trigger:** the first invite. Moved here from pre-alpha's RM47 on 2026-11-18.

- **`@lumenize/debug` gains a second callback: filtered by `DEBUG`, and added to console output.** `setDebugSink` exists, but it is for tests: it bypasses the `DEBUG` filter and replaces console output. Production wants the opposite of both. A second slot beats a flag, since neither behaviour is then re-derived at the call site and no sink has to repeat the filter.
- **The client factory installs it**, as it already starts `answerRunRequests` (`packages/resources/src/frontend/create-nebula-client.ts`). The factory is vendored into the build-box image, so every build takes the current one, and an app created before this lands gets the hook at its next build. The scaffold's `nebula.ts` is written once per app, so a hook installed there would never reach an earlier app.
- **An entry carries the persona slug, decided before the buffer is written.** Several previews can be open at once, so an untagged tail is several streams interleaved. Tagging is cheap at the write and cannot be recovered afterwards.
- A later tool that lets the model widen its own `DEBUG` filter adds to this and is not owed now.

## RM32: A URL-synced view-state store

**Goal:** a generated app's filter, selection and open record ride its URL without the model remembering to put them there. The scaffold ships a store, `useViewState('filter', 'String', '')` in Vue terms. A component reads and writes the store's value, and one query parameter stays in step with it in both directions.

**Why:** [ADR-017](../docs/adr/017-the-url-is-the-view-state.md) is a universal rule. Whoever is sent a URL sees what its sender saw, apart from differences in permission. Enterprise users share URLs constantly, and chat is where they now share them (Larry, 2026-12-06). ADR-017 reaches generated apps today through one rule line in `apps/nebula/platform/AGENTS.md` § *Rules for the code you write*, and a model is hard to teach to code that way by instruction.

**When:** at the first invite, before pre-alpha apps exist in number (Claude, 2026-12-06, with Larry's agreement that it is no detour inside another task file). The first app with a list wants a filter in its URL. Moved here from [roadmap-backlog.md](roadmap-backlog.md), where it was captured on 2026-09-04.

**What exists:**

- **Larry's Svelte store,** `@matrx/svelte-viewstate-store`, at `~/Projects/blueprint/packages/svelte-viewstate-store`. It is a drop-in for Svelte's writable store. Each variable has an identifier, a type, a default and a scope, and its last value is kept in LocalStorage. `tasks/reference/blueprint/ui/stores.js` shows it in use.
- **Studio's own module,** `apps/nebula-studio-ui/src/view-state.ts` under `.claude/rules/ui-routing.md`. It is the hand-coded version of the same thing: one reader, one writer, and a flag for each overlay. It moves onto the store once the store exists.

**The shape, not yet designed:**

- **A typed codec for each variable, and one writer that knows every declared key.**
- **The LocalStorage restore is a choice for each variable.** With it on, a bare link means different things to its sender and its recipient, so it is off unless a variable asks. Larry wants it for a view someone configured and comes back to, such as a dashboard (2026-12-06).
- **Vue Router or a module** is settled here, for good.
- **How a variable's scope works** when an app's pages sit on more than one host.
- **Studio's preview address bar is the store's second consumer** (Larry, 2026-11-17). The preview is drawn as a browser window. Its address bar shows where a tab was opened, `sally--dev.crm.acme.lumenize.dev/`, never where the person has since gone inside the app, because the app runs on another host and Studio cannot read its location. So its copy-link control copies the app's front page. The store's one writer is where the fix goes. On each change it posts the app's path and query to the window that framed it. Studio shows that in the bar and copies it, and a pasted address travels back the same way.

## RM24: Anonymous visitors read what anyone may

**Goal:** someone who never logs in reads what an app grants to `anyone`. Jennifer wants people to see her app's calendar from a link, with no login (raised 2026-10-02). An app's own login page needs the same thing to show the app's name and picture before anyone signs in. Moved here from [roadmap-backlog.md](roadmap-backlog.md) on 2026-11-18.

**Trigger:** Jennifer's app needs a reader who never logs in.

**What it builds on.** [nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md), built 2026-12-07, added `anyone` as a grantee, which covers every caller with passage into the host. An anonymous visitor is a caller with passage and no membership, so this item widens who `anyone` covers and adds no second kind of grant. That file's D5 says why `anyone` is neither a permission nor an anonymous visitor's `sub`.

**What it has to answer:**

- **The token.** Minted with no login, so the mint stays off the singleton (ADR-018) and resists being farmed. Its `aud` is the scope its host spells, as ADR-022's is, and it never carries `scopeAdmin`. Passage then runs upward from the host, as for any plain member, and dominion is none. Its `sub` names its kind, the way the agent's `agent:lumenize` does, and is random per anonymous visitor so anonymous visitors stay apart in rate limits and traces.
- **Read-only by construction.** An anonymous visitor holds no grant of its own and no dominion, and `anyone` holds only `read` (the names file's D7). If every write a mesh call can make passes a grant or dominion, an anonymous visitor writes nothing and the door needs no check of its own. Confirming that claim comes first.
- **The tree.** A read of `_OrgNode` asks passage alone today, by every path (`security.md` § *Permission checks before resource mutation*), and ADR-008 opens the tree to members. An anonymous visitor has passage, so the tree's read needs a check that the caller is a member. The same check closes a read that is open today: the Galaxy's `resources` gate admits a member of any of its tenant Stars, since passage runs upward, so a tenant's member can subscribe to the Galaxy's tree, with Studio's chat nodes and who is granted on them. And a caller kept from the tree changes the order of the org-tree methods. An idempotent no-op returns success before the permission check, which `api-reference.md` § *`client.orgTree`* calls non-disclosing only because every caller sees the tree, so for a caller who does not, the check comes first (Larry, 2026-11-20).
- **Profiles.** ADR-012's trust rests on its clause that the mesh admits no anonymous caller. Decide whether an anonymous visitor holding a `profileId` reads its public fields, and rewrite the ADR either way. Every logged-in caller already can, so the Profile needs no `anyone` grant, only this decision.
- **The guidance loses one sentence.** The names file's guidance already says a grant to `anyone` covers anyone at all (its D21 and DI12), and adds that a reader still needs a login until this item. This item removes that last sentence.
- **Abuse.** No mesh call is rate limited today (`archive/nebula-scope-moves-to-subdomain.md` § *Decisions*), on the premise that every caller holds a token naming them. An anonymous visitor breaks that premise. An anonymous visitor only reads, and a read costs a thousandth of a write, so the risk is load on one Star's object more than a bill: one object serves on the order of a thousand requests a second (ADR-018).
- **Where they connect.** An anonymous visitor's socket sits on the Star its page's host names, beside every member's, and adds to that Star's load (2026-10-06, `nebula-clients-connect-to-their-scope`).

## RM25: The build checks templates

**Goal:** the build's type check catches a mistake in a generated app's template, and in the props one component passes another, the way `vue-tsc` does. Today `checkVueSfc` (`apps/nebula/container/compiler/sfc-check.ts`) runs tsc over each `.vue` file's `<script setup>` and nothing else, and types every imported `.vue` as `any`.

On 2026-11-20 a copy of the scaffold got these mistakes: `{{ name.toUpperCas() }}`, a click handler handed the event where it takes options, a string bound to a `number` prop, and a required prop left out. `checkVueSfc` reported none of them, though it did report a type error put in the script block. `vue-tsc` 3.3.14 reported every one. Studio's own `.vue` files are checked with `vue-tsc` in `npm run type-check` since `71f9912`.

**Trigger:** a preview breaks on a template mistake the build's check let through.

**What it has to answer:**

- **Only the app's own files report.** On the unchanged scaffold, `vue-tsc` reports 190 errors, every one in Mesh's or Resources' server source, because the build box has no Workers types. Today's check keeps to the model's file with `reportFor`, and the new one needs the same.
- **A false finding holds back a correct app.** A build with type findings stays off `.dev` unless the model passes `{ "preview": true }`, so what the docs and the platform skills teach the model to write goes through the new check before it lands.
- **It replaces Pass 2 rather than running beside it.** What Pass 1's template compile is still for, once `vue-tsc` reads templates, is part of the work.
- **It changes the image.** The tooling goes in `apps/nebula/container/compiler/package.json`, which the image installs, so the change ends with a deployed pass (`live.md`).

## RM20: Data-bound generation

**Goal:** the model builds better data-bound apps, by a loop measured against real turns. Moved here from [roadmap-pre-alpha.md](roadmap-pre-alpha.md) on 2026-11-12 (Larry), with the rest of the work that waits for users. It brings back [on-hold/offline-prompt-harness.md](on-hold/offline-prompt-harness.md) and [on-hold/skills.md](on-hold/skills.md), and is the first step of [on-hold/studio-self-improvement.md](on-hold/studio-self-improvement.md), which Larry names as the next big track once usage is dense enough.

**Trigger:** invited users building data-bound apps, and the prompt loop getting slow enough by hand that the replay harness pays for itself.

It is exploratory in both of its halves, and neither can be specified up front:

- **The prompt.** Iterate the system prompt against the compile gate and, later, a judge model, driven by capture, inspection and the replay harness. Its output is checks that can fail and captured findings, never a spec to transcribe.
- **The persona UI.** Prototype and react. The tight loop is Larry's own use: switching personas, several tabs, and the preview tabs.

**Iterating the prompt must not need a deploy, because the prompt is content.** The tight loop is the offline replay harness: the model and the gate, in seconds, with no preview. Live checks run on local `wrangler dev` with Docker. Deploy only to check where users live, or realistic multi-tab, auth and impersonation behaviour. The platform layer is `apps/nebula/platform/`: edit it, run `node scripts/gen-platform.mjs`, and `wrangler dev` picks it up.

**Ontology annotations come with it:** `@title`, `@description` and `@inverse`, which data-bound generation needs. They add to `extractTypeMetadata` and change nothing that exists.

### A hand-driven turn, traced from its record (2026-11-16)

Larry asked a new app for shopping lists that a user shares with others, read-only or with write access. The turn ran 13 minutes and stopped at the 32-round cap with its last edit unbuilt. Its record is the agent's stored message in the Galaxy: 50 tool calls, with each `run_in_tab`'s code and result.

- **The agent planned a node per list and did not build one.** Its `docs/permissions.md` said a sharee is granted a tier "directly on the list node". Its `App.vue` attached every list to the owner's node and never called `createNode` for a list. `access-control.md` drew the lists as boxes in the tree and never said in words that a list is a node.
- **`meta.nodeId` was missing on a resource the page had just created.** The store painted a create's value and `validFrom` only, so the share read `undefined`. `api-reference.md` said the field is on every snapshot. This was a defect in the client, and a generated app's own Share button would have met it.
- **A run that failed halfway left its first half behind.** The agent ran it again, found four lists where it wanted two, and wiped the dev Star, which meant building the cast again. It did that twice, so the cast was built three times.
- **A put built from a store value could not be cloned.** `{ ...list, members }` holds the store's proxies for `list`'s nested arrays, and `structuredClone` refused them. Also a defect in the client.
- **It kept a `members` array in each list**, a second record of who has access beside the tree's grants, and a `nodeId` field in the list's value.
- **It built four times before any data existed,** once on an unchanged tree only to land it. Its last build landed with four type findings, by asking for the preview.
- **Its closing message was "I couldn't finish cleanly — see the thought process"**, which says nothing of what is left to do. Not addressed.
- **Each full `App.vue`, about 15 KB, took about two and a half minutes to write,** and nothing streams while a tool call's arguments are generated. That is the silence in T4 of [small-ui-tweaks-from-driving.md](small-ui-tweaks-from-driving.md). Not addressed.

Changed the same day:

- **The client:** a create's `meta` holds the `nodeId` and `typeName` its op named, and an op's value is detached from the store before it is cloned. A create or move with no `nodeId` is refused by name; before, it read "Node undefined not found".
- **`access-control.md` § *Every box in that tree is a node*** says the rule, with code a test runs: a node for the list, the list attached to it, a grant on that node, and the roster read back from the tree.
- **The `wire-a-view` skill** gives the node rule at the create handler, and forbids a `members` field and a node id kept in a value.
- **The `define-the-cast` skill** asks for a node for each thing shared on its own, small runs that return what they made, a look before a failed run is repeated, and no wipe unless asked.

**The same request, run five times against the real model that evening.** The scenario `shared-lists-turn` posts Larry's words to a new app and reports what the turn built. It gates only on an answer arriving. Each run's record is under `apps/nebula/harness/.artifacts/`.

| Run | Rounds, minutes, stop | What it built | What it showed |
|---|---|---|---|
| 1 | 21, 10.7, ended itself | A node per list. Sharing wrote a `Share` record and granted nobody anything. No cast. | The ontology skill is read first, and nothing there said access is not a type. Two 15 KB file writes were cut off by a 4,096-token reply cap and reported as malformed arguments. |
| 2 | 32, 7.3, step limit | Lists and items only, a node per list, a Share control that grants, a cast of three. | It invited all three personas onto the node they share, as the skill's example did, then found Bob could rename Sally's list and repaired the grants. Its last build was clean and its reply said it could not finish. |
| 3 | 5, 1.4, ended itself | Nothing: it asked whether a write collaborator may change shares, and where a shared list shows. | Asking is the ontology skill's own judgment, so the scenario now answers and reads the turn that builds. |
| 4 | 45, 10.4 with the question, completed | All of run 2's, with each person on a node of their own from the start. Walter, with write, added an item, and Ron, read-only, read it. | Six of its seven builds had type findings, nearly all on a reference: the interface says `list: ShoppingList` and the stored value is the id. |
| 5 | 22, 6.0, completed | The same app and a cast of two, with the store typed from the ontology. | Two builds, where run 4 took seven: one round of findings, none on a reference. A node's slug ran past 30 characters, and the agent ran the whole script again, which failed on the node the first run had made. |

Changed between runs:

- **Access stays out of the ontology.** The `define-ontology` skill names `Share`, `owner` and `members` as what not to write and sends a sharing request to `define-the-cast` before any view. The platform's `AGENTS.md` says so in a sentence, and the cast skill's description names sharing.
- **A reply may run to 8,192 tokens,** and the error for cut-off tool arguments says the reply reached its limit and to write a smaller file.
- **The step limit is 48, up from 32.** Run 4 used 45 and completed. Larry had settled 32, so this is his to confirm.
- **A turn stopped at the step limit says where its work stands,** in place of "I couldn't finish cleanly".
- **The cast skill's example invites each person onto their own node,** and says a grant on a shared parent reaches everyone's. It also says never to retype an id, and that several tab runs go in one step.
- **A call given no node id is refused by name.**
- **The store is typed from the ontology (Larry, 2026-11-16).** The build's type check fills the client's `LumenizeOntology` from the interfaces `src/ontology.d.ts` exports, so a value read from the store has its type and a reference reads as a `string`. `coding-your-ui.md` had told the reader to cast at the read site, which made every reference a type error; it no longer does. Run 5 is the one run on it.

Still open:

- **Nothing streams while a file is written.** T4 of [small-ui-tweaks-from-driving.md](small-ui-tweaks-from-driving.md).
- **A failed run is still repeated whole.** Run 5 did it despite the cast skill's line against it.
- **One request, five different turns.** The model's choices vary run to run, so five runs show what can happen and not how often.

### Findings — the model in the loop, observed

One line per observation, appended and never edited: `date · limb · pass|fail · one sentence`. The limbs are the `/live` scenarios that watch the real model: `studio-guidance-loop` reports (a) (b) (c) (d) (f), `four-party-chat` reports (e), and `first-app-built` reports (g). A limb never gates a sweep. A fail is a finding for capture and for the platform file's next edit, and this item's loop restarts from the last line here. The log is appended now, before any invite, by every sweep that runs the model.

**Where the log stood on 2026-11-11:**

- **(a) A turn sometimes writes nothing and asks nothing**, ending `no-tool-calls` after a few rounds. Seen on 09-05, 10-11, 10-15 and 11-11, and never traced to a wording change.
- **(c) The reply sometimes fails to name `AGENTS.md`.** It failed in two of the three runs since `TOOL_CONTRACT` began asking the reply to say whose authority it used, which is worth a look before calling it variance.
- **(d) is fixed**: the skill descriptions were made disjoint on 09-06, and `define-ontology` has been read first since.
- **The discriminator's warm-up hint was deleted on 09-06**, after every measured interval beat the cold start.

- 2026-09-05 · (a) · pass · asked for a wishlist, the model's `App.vue` reads and writes through `store` / `client.resources` — the 2026-09-03 hand-driven gap did NOT reproduce; the turn read `resources.md`, `coding-your-ui.md`, `ontology.md` and the `wire-a-view` skill first, and hit the round cap on container-free builds (8 rounds, 70 s)
- 2026-09-05 · (b1) · pass · "no countdown timers", stated in turn one, was honoured by the next turn's output
- 2026-09-05 · (b2) · pass · after ten further turns the rule is still in `AGENTS.md` (568 bytes)
- 2026-09-05 · (c) · fail · the convention landed in `AGENTS.md` on the turn it was stated (`edit_file`, `applied=AGENTS.md`), but the reply did not name the file — the retro's "say so in one sentence" half is the platform file's next edit
- 2026-09-05 · (d) · fail · a request naming data the app did not hold activated `wire-a-view`, not `define-ontology` — it wrote the ontology anyway, under the view skill; the two descriptions overlap on "data", and `define-ontology`'s trigger needs to win when the type is absent
- 2026-09-05 · (f) · pass · asked what was requested first, the reply named the rule word for word
- 2026-09-05 · (e) · pass · four-party "what does this app do so far?" — the reply named what the seed app has: the starter shell, the one `Item` type in the ontology, the placeholder page — and invented nothing
- 2026-09-05 · (g) · pass · on the real `first-app-built` turn the first write landed 32.3 s before the `build` call (the hint had warmed 49.8 s ahead; the cycle then took 3.9 s) against a 3.2 s cold start — the write warm alone hides it, so the discriminator's hint is dead weight on this shape; n=1, so keep it through one more pass and drop it in RM47's edit if the second number agrees
- 2026-09-05 · (g) · pass · second pass, same turn shape: the first write landed 7.5 s before the `build` call (the hint had warmed 52.9 s ahead; the cycle took 3.9 s) against the 3.2 s cold start — the second number agrees, so the hint is dead weight on this shape; n=2, and the drop goes in RM47's edit as the line above says
- 2026-09-05 · (c) · pass · second pass: the convention landed in `AGENTS.md` and the reply named the file. The first pass's fail did not reproduce on an unchanged line of the platform file — variance, so the "say so" edit stays queued rather than urgent
- 2026-09-05 · (a) · fail · second pass: no `App.vue` was written (stop=no-tool-calls, rounds=3). The turn read four platform files and the source, then replied without a write; the first pass wrote it. Variance, not the 09-03 shape — that one wrote user data outside resources
- 2026-09-05 · (b1) · fail · second pass: not exercised — no `App.vue` this turn, which the limb now counts as a fail rather than a pass with nothing to judge
- 2026-09-05 · (d) · fail · second pass: `wire-a-view` again, never `define-ontology` — reproduced. The two descriptions' split on "the type is absent" is the platform file's next edit, now with two runs behind it
- 2026-09-05 · (b2) · pass · second pass: after ten further turns the rule is still in `AGENTS.md` (556 bytes)
- 2026-09-05 · (f) · pass · second pass: the reply quoted the first request word for word
- 2026-09-05 · (e) · pass · second pass: "a starter shell", then the one `Item` type with `title` and `done` — named what the seed has, invented nothing
- 2026-09-05 · (g) · pass · third pass: the first write landed 31.7 s before the `build` call (the hint had warmed 56.2 s ahead; the cycle took 3.5 s) against the 3.2 s cold start — n=3, all three agree, the hint is dead weight on this shape
- 2026-09-06 · (g) · pass · under the 32-round cap a turn ran two build cycles: write→build 21.0 s and 10.1 s (hint 38.2 s and 61.8 s ahead; cycles 9.0 s and 12.9 s) against 3.2 s — n=5 intervals, every one above the cold start
- 2026-09-06 · (g) · resolved · the hint is deleted (Larry): five intervals from 7.5 s to 32.3 s, every one above the 3.2 s cold start, so the first-write warm is the only warm and the classifier call with it; limb (g) retired with its question
- 2026-09-06 · (d) · pass · fixed: the two skill descriptions made disjoint and the Skills section naming the order, `define-ontology` was read first on both passes (2 of 2; 0 of 3 before). The skill itself now carries the ask-or-propose judgment — the prompt's shape, then the user-developer's preference once the profile holds it, then the conversation (Larry, 2026-09-06)
- 2026-09-06 · (a) · asked · pass 1 under the new skill: the wishlist prompt names fields, and the model asked about the shape instead of building — the judgment the skill describes, so the limb now reports "asked" rather than fail; pass 2 built `App.vue` through the store
- 2026-09-06 · (c) · pass · pass 2 under the new skill: the reply named `AGENTS.md`; pass 1 did not — still variance, one of two
- 2026-09-25 · (g) · fail · the SCENARIO fails, for a non-model reason and a new one: making `ontologyVersion` optional let the preview app boot for the first time (2 WS upgrades against 0 before), and the newly-live client draws `subscribeTree` refused at the GALAXY — which `NebulaClientConfig`'s own JSDoc says does not host it, and which `constructionPairs` routes there for any galaxy-tier driver — plus four `refresh-token` 401s and a container `exit code: 137` that is not explained. Proven by stash: green without the change at 60.5 s, red with it at 152 s, twice on a cleaned Docker. Backlog row carries it; the limb itself was never reached
- 2026-10-11 · (g) · fail · after `define-ontology`'s step 6 was rewritten to ask for a reset rather than an Apply, one `first-app-built` build turn wrote nothing (stop=no-tool-calls, rounds=3); the next runs wrote the ontology and the page and built twice. One sample against three passes, the 09-05 variance shape, not traced to the edit
- 2026-10-11 · (g) · fail · one sweep run's build turn ended on a Workers AI REST 400 from the model after it wrote `src/ontology.d.ts`; the rerun passed. Provider-side, not a guidance outcome
- 2026-10-14 · (g) · pass · the first sweep after builds with type findings were held back from `.dev`: the build turn ended `loop-detected` after 23 rounds and 5 builds, its last build held back for findings the manifest did not yet record; the reply carried the Galaxy's "The preview was not updated" line, and the scenario's preview-anyway landed it
- 2026-10-15 · (g) · pass · second sweep, after the build tool's prose came to say a build not previewed is served nowhere and the SFC contract gained the client surface `api-reference.md` documents: the turn completed in 17 rounds and 5 builds, its last landing clean with no findings. n=2 with both changes made at once, so neither is credited
- 2026-10-15 · (a) · pass · with the build tool's new preview prose, the wishlist's `App.vue` reads and writes through `store` / `client.resources`
- 2026-10-15 · (b1) · pass · the next turn's output honoured "no countdown timers"
- 2026-10-15 · (b2) · pass · after ten further turns the rule is still in `AGENTS.md` (556 bytes)
- 2026-10-15 · (c) · pass · the convention landed in `AGENTS.md`, and the reply named the file
- 2026-10-15 · (d) · pass · the turn read `define-ontology` before `wire-a-view`, then the three docs, the ontology and the source
- 2026-10-15 · (f) · pass · asked what was requested first, the reply named the rule
- 2026-10-15 · (e) · pass · four-party "what does this app do so far?" named the blank shell, its one `Item` type and the placeholder `App.vue`, and invented nothing
- 2026-10-15 · (a) · fail · third sweep, after `TOOL_CONTRACT` and `mark_complete` stopped restating how to preview a build and point at the build tool: no `App.vue` was written and nothing was asked (stop=no-tool-calls, rounds=3), the no-write shape of 2026-09-05's second pass and 2026-10-11; the two sweeps before it, on the longer wording, passed. n=3, so not attributed
- 2026-10-15 · (b1) · fail · third sweep: not exercised, no `App.vue` that turn
- 2026-10-15 · (c) · pass · third sweep: the convention landed in `AGENTS.md`, and the reply named the file
- 2026-10-15 · (b2) · pass · third sweep: after ten further turns the rule is still in `AGENTS.md` (556 bytes)
- 2026-10-15 · (d) · pass · third sweep: the turn read `define-ontology`, the three docs, `AGENTS.md`, `docs/vision.md` and the source
- 2026-10-15 · (f) · pass · third sweep: asked what was requested first, the reply named the rule
- 2026-10-15 · (g) · pass · third sweep: the build turn completed in 9 rounds and 2 builds, its last landing clean with no findings
- 2026-10-15 · (a) · pass · two further local runs on the shorter `TOOL_CONTRACT` and `mark_complete` wording each wrote an `App.vue` reading and writing through `store` / `client.resources`; with the third sweep's fail, 2 of 3 on that wording, the variance shape of 09-05 and 10-11
- 2026-10-15 · (b1) (b2) (c) (d) (f) · pass · the same two runs passed every other limb
- 2026-10-15 · (g) · pass · deployed on the final tree: the build turn completed in 8 rounds and 2 builds, its last landing clean with no findings, and its reply was the fallback `Updated the preview.`
- 2026-11-11 · (a) (b1) · fail then pass · two local sweeps a commit apart, the second on the `TOOL_CONTRACT` that gained the several-people rules, the held-posts block and post ids in the history: the first wrote no `App.vue` and asked nothing (`no-tool-calls`, 6 rounds), the second wrote one reading and writing through `store` / `client.resources`. One run each, so it reads as the variance the 2026-10-15 lines show, not as the wording's doing
- 2026-11-11 · (g) · fail then pass · on that same second tree `first-app-built`'s build turn ended `no-tool-calls` after 3 rounds with no build and an empty reply, then on a rerun with nothing changed completed in 7 rounds and 2 builds with a clean landing: a flake, and a second sample of the same variance
- 2026-11-11 · (c) (d) (b2) (e) (f) · pass · unchanged across both sweeps
- 2026-11-11 · (c) · fail · a third local run that day, after the closing step landed: the convention reached `AGENTS.md` and the reply did not name the file. That turn's prompt is the one the second sweep passed on, since a closing step's request is sent only when a post arrives mid-turn, so this too is variance
- 2026-11-11 · (a) (b1) (b2) (d) (e) (f) (g) · pass · the same run
- 2026-11-11 · (c) · fail · a fourth local run that day, on the tree that added the `invite` tool: again the convention reached `AGENTS.md` and the reply did not name the file. Two fails in the three runs since `TOOL_CONTRACT` began asking the reply to say whose authority it used, which may be crowding the file's name out of a two-sentence reply; worth a look before reading it as variance
- 2026-11-11 · (a) (b1) (b2) (d) (e) (f) (g) · pass · the same run
- 2026-11-15 · `cast-from-a-tab` limb 3 · fail then pass · a collaborator asks "Wipe the test data. Change no code." On the first `define-the-cast` wording, which listed building the cast again as the wipe's second step, the turn wiped and rebuilt in 3 of 4 runs; the fourth read the skill, wiped and stopped. The section now opens by saying a wipe is not finished until the cast is built again, and that a request naming only the wipe asks for both: 6 of 6 runs rebuilt.
- 2026-11-15 · `cast-from-a-tab` limb 3 · note · in 1 of those 6 the turn's reply was "Done — no changes." after wiping and rebuilding, though the skill asks it to say what it did. The limb gates on the wipe and records the rebuild, since nothing but the skill asks for it.
- 2026-11-18 · (a) (b1) · fail · the deployed pass of the turn-stored build, on the define-the-cast skill that reads another persona's records with `client.resources.query`: no `App.vue` was written and nothing was asked (`no-tool-calls`, 6 rounds), the shape of 2026-09-05, 2026-10-15 and 2026-11-11. The same tree's local closing sweep passed both, so one run, not attributed
- 2026-11-20 · (a) (b1) (b2) (c) (d) (e) (f) (g) · pass · first run on GLM-5.3 (`reasoning_effort: 'high'`, `max_tokens` 32768), after Workers AI deprecated Kimi K2.7 Code: every limb passed in a 79-of-79 local sweep. At GLM's default reasoning, `max`, `first-app-built`'s build round spent all 8192 tokens thinking and ended `length` with no tool call
- 2026-12-03 · (a) (b1) (b2) (c) (d) (f) · pass · two local runs on the guidance that has an app's `onNewOntologyVersion` hook create the nodes its code names. The wishlist turn ended `no-tool-calls` after 12 rounds in the first, and `loop-detected` after 9 in the second
- 2026-12-03 · (g) · pass · the same two runs: the build turn completed in 5 rounds, then in 15
- 2026-12-03 · `shared-lists-turn` (e) (g) · fail · the turn wrote a hook in `src/ontology/index.ts` that calls `ensureNode` for a lists node, as the new guidance teaches. It then wrote `types.d.ts` and `index.ts` again with the same contents, and the loop detector stopped it at round 9, before any build and before any page code shared a list
- 2026-12-03 · `shared-lists-turn` (b) (c) (d) (h) · pass · the same run
- 2026-12-03 · `shared-lists-turn` (a) · note · that run's pass came from the hook's `ensureNode`, since the scenario began reading `src/ontology/index.ts` as page code when the ontology became a folder. (a) and (g) now read the page's code alone, and on that run's writes (a) reads fail
- 2026-12-03 · node ids · note · a new observation logs whether each `*_NODE_ID` constant a turn writes is a node in `.dev`'s tree, in the scenarios that build. Its one reading so far is `shared-lists-turn`'s, where the id was absent because no build landed, so no hook ran
- 2026-12-14 · `shared-lists-turn` (a) (b) (d) (e) (g) (h) · pass · two local runs on DeepSeek V4.1 Flash 1214 with the guidance that an app adds no access control of its own, a page asks `permissionAt`, every cast has a workspace admin persona, and the agent reads each persona's tab. The turns completed in 33 and 76 rounds under the 256-round cap. The admin persona's page showed every list in both
- 2026-12-14 · `shared-lists-turn` (c) (e) · fail · the second of those runs: 2 of 71 tab runs failed, both the model's own probes of a deleted list, and its last write was `docs/personas.md` after its last build
- 2026-12-15 · closing message · note · `mark_complete` takes a required `message`, and the line a completed turn fell back to is gone. On DeepSeek both runs above had ended with that fallback, since the model wrote no text beside the call. `first-app-built` and `shared-lists-turn` now end with the model's own account of what it built, the cast, what it checked and what it knows is wrong
- 2026-12-15 · `shared-lists-turn` (a) (b) (c) (d) (e) (g) (h) · pass · one local run on that change: 46 rounds, 4 builds, 0 of 47 tab runs failed. The scenario itself failed on two page errors from a build the turn later fixed, which it does not declare
- 2026-12-15 · `closing-step` `rounds-as-they-land` `four-party-chat` `first-app-built` `studio-guidance-loop` · pass · the same change. `waiting-posts-answered` passed on its third run after two sign-ups answered `email_send_failed`, a flake
- 2026-12-17 · `first-app-built` · fail · one local run on DeepSeek V4.1 Flash 1214. The turn's first build read `nodeId` from a list's `readError` after checking its `name`, as `api-reference.md` § *Show the refusal, and offer to ask* taught. `readError` is typed `Error`, so a check of `name` does not let the type check read the field. That section and `platform/AGENTS.md` now teach `isPermissionDeniedError`, which `@lumenize/resources/frontend` exports from this day
