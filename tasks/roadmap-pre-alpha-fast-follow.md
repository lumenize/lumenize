# Nebula Pre-Alpha Fast-Follow

**What this file is.** The work that follows pre-alpha's first invite and comes before the agent work in § *Items in other files*. Most items are picked up when their trigger fires. A few are here because Jennifer's app needs them. [roadmap-pre-alpha.md](roadmap-pre-alpha.md) comes first, and nothing here jumps ahead of it. The table in § *The items, by when they start* says which items need a task file. One is drafted with `/write-task` when its item goes active, and this file then keeps the item's goal and a pointer. The publish file for RM4, RM5 and RM321 is the exception: Larry had it stubbed ahead on 2026-12-17, with its objective and references only.

**Nothing here is done.** When an item is built it leaves this file: its archived task file, or pre-alpha's § *Shipped*, records it.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number. RM7 became pre-alpha's personas work, built on 2026-11-14 ([archive/nebula-personas-are-real-members.md](archive/nebula-personas-are-real-members.md)), RM8 was built as [archive/nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md), RM9, a connected client that never re-checked its token, was fixed on 2026-09-03 (`4066b17`), RM17, reading a user's turns, became pre-alpha's RM47 on 2026-11-18, and RM21, a query that names the node it reads under, became pre-alpha work in [nebula-query-upgrade.md](archive/nebula-query-upgrade.md) on 2026-11-20, built 2026-11-25. RM23, the preview's error channel, moved back into pre-alpha on 2026-12-17.

**Not an item: spec drift across a user-developer's documents.** Jennifer's first two spec documents contradicted each other: one required a photo first, and the other let a person start with text. Her current spec settles it, since photos are optional. Catching such a contradiction is a question for Studio's coaching loop and needs its own framing; coaching covers it by hand during alpha. Revisit it when the Studio eval suite resumes.

## The items, by when they start

*Task file* says whether an item needs a task file before it is built. Within each group the items are in order.

| When | Item | Task file |
|---|---|---|
| At the first invite | RM19 The feedback loop | Needed |
| | RM22 The model reports what misled it, after RM19, whose digest is its trigger | None: its section is the spec |
| | RM20 Data-bound generation | None: its section describes an exploratory loop, with nothing to transcribe |
| | RM32 A URL-synced view-state store | Needed |
| | RM418 The docs say what rides the URL, with RM32 | None: its section is the spec |
| | RM421 The checks stop reporting known noise | None: its section is the spec |
| Jennifer needs them, so before the agent work | RM4 A first publish's ontology · RM5 The published tier · RM321 Studio takes files into an app's source | Stubbed: [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md) |
| | RM24 Anonymous visitors read what anyone may, after RM5 | Pass 1 written: [rm24-anonymous-visitors-read-what-anyone-may.md](rm24-anonymous-visitors-read-what-anyone-may.md) |
| | RM366 An almanac is inherited: resources copied from one Star into others, after RM5 | Needed |
| | RM406 A Star's data is kept safe, and a person can take all of theirs. Recovery comes after RM5 and before real users sign up. The ZIP waits until someone asks | Needed |
| Once RM5 serves a tenant Star | RM397 An app leans on its chat, and has fewer views | Needed |
| | RM425 People who came for someone else's app are offered their own, after RM422 | None: its section is the spec |
| Before wrangler's support ends | RM12 `cf` replaces `wrangler` | Needed |
| When users ask, or a problem shows | RM25 The build checks templates | Needed |
| | RM403 An app has tests that run by themselves | Needed |
| | RM3 An app's server code runs on its Star, after RM30 | Needed. It and RM367 to RM370 each start from [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) |
| | RM367 An app calls an outside API with a key it keeps, after RM3 | Needed |
| | RM368 An app takes webhooks and inbound email at a stable URL, after RM3 | Needed |
| | RM369 An app runs work on a schedule, after RM3 | Needed |
| | RM370 An app sends and receives email through its own account, after RM367 and RM368 | Needed |
| | RM377 Studio reads a private repo, with a token its Galaxy keeps, after RM367 | Needed |
| When a large app is ready to build | RM374 Effort and coaching on a large app | None: its section is the spec, and its runs are an experiment |

**Why this order** (Claude, 2026-12-17, with Larry's agreement). RM1 was first of Jennifer's items until 2026-12-19, when it moved to pre-alpha. The publish items are what remain of hers here, since she needs them only to show her app. RM24 and RM366 follow RM5, since each needs a tenant Star, and RM24 comes first of the two because its Pass 1 is written. RM397 follows RM5 too, so that each household trying it has a Star of its own. It came from pre-alpha on 2026-12-23 (Larry). What it finds changes how Studio builds every app, so it does not wait for a user to ask. RM32 and RM25 waited for pre-alpha's RM54, which changed how a generated app mounts and compiles. It shipped 2026-12-20. RM3 and RM367 to RM370 are an app's reach to the outside world. Larry split them out of RM3 on 2026-12-19, so that each piece sits where the need for it arrives, and RM3 comes first of them since the others run on it.

## Items in other files

On 2026-12-05 Larry split this file, and each part has a branch and a pull request of its own. This file comes first. [roadmap-agent-generalization.md](roadmap-agent-generalization.md) follows it, then [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md), and [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) comes after them all. An item keeps its number and its name where it went:

- **In [roadmap-agent-generalization.md](roadmap-agent-generalization.md):** RM6, RM15, RM16 and RM26. RM30 is there. RM2 and RM29, an agent in every app, have shipped ([roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *Shipped*).
- **In [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md):** RM10, RM14, RM27 and RM28. RM3 was there until 2026-12-19, when it came back here, split.
- **In [roadmap-pre-alpha.md](roadmap-pre-alpha.md):** RM1, media storage, moved on 2026-12-19, since Jennifer is ready to start Gigi Kaizen and an `Entry` in it needs a photo. RM24, anonymous visitors, moved there the same day and came back the same day: see § *RM24: Anonymous visitors read what anyone may*.
- **In [roadmap-backlog.md](roadmap-backlog.md) § *Other Nebula backlog*:** RM11, the R2 archive for the build box's deps, deferred indefinitely, and RM31, ontology migration, which expand and contract replaced on 2026-12-05.
- **In [roadmap-backlog.md](roadmap-backlog.md) § *Nebula Studio UI*:** RM13, a person with no name is asked for one, moved on 2026-12-17 to sit beside RM347, whose app login is its first trigger.

## RM4: The prod ontology install path

**Goal:** an ontology reaches a Star the Galaxy did not push to, with no install step per Star.

**[rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md) is this item's task file, shared with RM5 and RM321.** It is a stub, with an objective and references only, so this section stays the authority until its Pass 1 is written.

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

- **How a change reaches the data of every tenant Star** (Larry, 2026-12-26). He leans to eager migration, and away from migrating a resource when a tab reads it. A backfill script is eager already, but nothing yet says who runs it in every Star.
  - **It runs in each Star before the publish, in batches, and goes on where it stopped.** A batch that looks for what is not yet changed needs no record of its place: "each `Deal` with no `dueDate`", 200 at a time, until none is left.
  - **A new security model is the case he fears most.** Splitting one orgTree node into two, moving resources between them and granting each anew changes no type. So the check that stored data fits passes, and a Star not yet changed goes on showing people what the new model hides. A half-changed Star must never show more than either model allows.
  - **The platform's own backfills need the same sweep** ([roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md) § *RM27: Retiring the code that writes an old platform shape*).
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

**A built app keeps working when the platform changes under it** (Larry, 2026-12-22). This is the platform's version, not the app's own two versions ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)). Publishing is what makes it matter, because the people using a published app cannot rebuild it.

- **Nothing is built until the first breaking change to the platform.** From then on each app carries a platform version. An app that carries none is at version 1, so nothing is backfilled.
- **The platform supports its current version and the one before it.** A user-developer sees deprecation warnings while their app is one version behind, and moves it in that time.
- **The version is a setting on the app, not a label in its host.** `almanac.gg.1.lumenize.dev` would need a certificate for each app at each version, and every upgrade would change the app's address.
- **One Worker serves both versions.** A Durable Object belongs to the Worker that defines it, so a Worker per version would mean copying an app's data at each upgrade.
- **A platform data type needs no setting.** Each Star already holds the platform types its app was built with, and [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md) § *RM27: Retiring the code that writes an old platform shape* works from those.
- **Candidate: a user-developer tries the next version on a `preview` Star,** at `preview.almanac.gg.lumenize.dev`. That slug is reserved, and the app's certificate already covers the host.

**An app too old to connect has to say so.** This part is built before the first publish, or before the next change to the wire protocol if that comes first. A page keeps the client it was built with, so a fix made later never gets into apps already built. Today such an app retries forever:

- **The Gateway refuses it before any version is compared.** `client-gateway.ts` answers 426 to a Client that does not offer the current `WS_PROTOCOL`, today `lmz.2`. The browser hides that status, so the Client takes it for a dropped connection and reconnects with backoff.
- **The ontology version does not catch it.** The platform's types enter that version only when an app builds (`#readOntology` in `apps/nebula/src/galaxy.ts`). After a deploy, an app nobody rebuilt still matches its Star.
- **A reload does not fix it,** since it brings back the same build.

The fix is for the Gateway to accept that socket and close it with a code of its own. The Client then stops, and the page says the app needs an update. `WS_CLOSE_GONE` (4410) already does this for a deleted host. The same problem is [roadmap-backlog.md](roadmap-backlog.md), row RM247.

This item replaces [icebox/ontology-history-file.md](icebox/ontology-history-file.md), iceboxed on 2026-10-11.

## RM5: The published tier serves one `dist` to every tenant Star

**Goal:** every Star but `.dev` serves its app's published build. One copy, `/dist-prod/`, serves every tenant Star, and a per-Star staged rollout is deliberately not a thing. Today a tenant Star's page answers 404 (`#serveBuiltApp` in `apps/nebula/src/galaxy.ts`).

**Trigger:** RM4's. The two land together, in RM4's task file.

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

**This is also where an app's agent is checked in a tenant Star.** RM29 built the agent, and could check it only in `.dev`. So this row is done only when a published tenant Star passes this too. A member who is no persona opens the app's chat, and the agent answers them. Then the user-developer changes what the agent is told, and that member's next turn follows it with no publish.

**Open: privacy of a user-developer's source.** If that demand appears, the design restarts here under two constraints (Larry, 2026-08-24): no cookies, and browsers send no `Authorization` on a document or sub-asset load. Together they likely mean the serve itself is never gated, since a published app's end users need `index.html` before they can log in.

**Not this item:**

- **Custom domains**, where an app's Stars are served at its own domain. [ADR-021](../docs/adr/021-every-scope-has-its-own-host.md) § *Deliberately open* holds them.
- **Scale**: an edge cache, the release herd, R2 as an escalation. Measured experience decides those, in [roadmap-backlog.md](roadmap-backlog.md) § *Future bigger things*.

## RM321: Studio takes files into an app's source

**Goal:** a user-developer gives Studio an image, and it lands in the app's source, where the build serves it like any other file.

**Why: content that belongs to an app rather than to one tenant ships with the app** (Larry, 2026-12-09). Jennifer's Gigi Kaizen has curated templates and editorial inspiration photos that every person's almanac shows. Its spec is in her private repo, `jmaccherone/gigikaizen`, under `docs/gigi-kaizen/vision/`: chapter 8 on photography, chapter 12 on the product and chapter 13 on what it asks of us. Keeping that content in a store above the Stars would need new mechanism, because a call from a Star to another mesh node carries no version and is answered only in platform types ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)). Shipped with the app, it needs none:

- **A template is a typed constant in the app's source**, which the agent already writes, and the build's type check covers it.
- **An image is the part with no way into the source.** Studio's chat takes a picture as an attachment, and the model sees it. But `keep_attachment` copies only a text, Markdown or SVG file into the workspace, and `write_file` takes text.
- **Adding one is a new build**, and RM5's publish ships it to every tenant Star. Jennifer's docs place curation outside the end user's workflow, and the content changes about once a season, so a release per change suits it.
- **The release is the provenance.** RM5's publish commits the source and points a shipped ref at that commit, so each image is tied to the build that shipped it. An entry a person starts from a template records the template's id and that build, so a later release never overwrites a personal entry.

**When:** with RM4 and RM5, in their task file. A tenant Star serves nothing until RM5, and Jennifer needs all three.

**What exists:**

- **`serve.ts` already serves images.** It gives `jpg`, `png` and `webp` files their image content types, as it does `gif` and `svg`. It reads each file from the Galaxy's SQLite file system.
- **Vite gives an image imported from `src/` a hashed name**, such as `assets/hero-3f2a9c.webp`, and `serve.ts` answers a hashed file as immutable.
- **RM321 starts from a stored attachment.** A post's files are `_File` values, kept in R2 under the Galaxy's `files/{scope}/`. A picture longer than 1600 px on a side also has a display copy, which the upload drew in the browser. `keep_attachment` refuses a picture today, so the step this item adds is a picture's copy into `src/assets/` ([archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md) § *In Studio's chat*).
- **Profile pictures have an upload path that checks the bytes** (`apps/nebula/src/profile-pictures.ts`). It writes to the `BLOBS` bucket, not to an app's source.

**The shape, not yet designed:**

- **The file lands under `src/assets/` in `/workspace`**, so git commits it and RM5's publish carries it with the code.
- **The copy kept is the attachment's display copy**, which the upload already drew at 1600 px on its long side. Git keeps every image that is replaced, so each one's size sets how fast the repo grows. The original is not kept, since editorial content needs a copy for the web, not an archive.
- **The turn tells the model the file's path**, so the code it writes can import it. A model that can see images can also draft the caption and alt text from the picture.
- **No reader check.** `serve.ts`'s header says the route is deliberately ungated, and a published app's end users load the same files. A file meant for some readers only belongs in pre-alpha's RM1.

**What to watch:**

- **Every first load of an image is a request to the app's one Galaxy Durable Object.** A browser caches a hashed file for good. RM5 leaves the edge cache to measured experience, and photos will bring that measurement sooner than JavaScript does.
- **How the Galaxy's SQLite file system holds a file of a few hundred KB is unmeasured.**

**Not this item:**

- **End users' own photos**, which are pre-alpha's RM1.
- **Templates an end user writes, and sharing between almanacs.** Jennifer's docs mark both as future work. Both would need a page on one Star to read another Star's app types.

**Done when:**

- A user-developer gives Studio an image, and the next build serves it from `src/assets/`.
- A published tenant Star shows that image after a publish.
- A `/live` scenario does both with a real image file.

## RM24: Anonymous visitors read what anyone may

**Someone who never logs in opens a link to a Star's host and reads what that Star's app grants to `anyone`.** [rm24-anonymous-visitors-read-what-anyone-may.md](rm24-anonymous-visitors-read-what-anyone-may.md) holds its Pass 1.

- **When:** after RM5. Larry moved it to pre-alpha on 2026-12-19, for the calendar app Jennifer meant to build first, and moved it back the same day when she chose Gigi Kaizen.
- **Why it waits for RM5.** In Gigi Kaizen a person shares a plan by sending a link to a node in their own Star. That Star exists only once RM5 serves tenant Stars. Until then every person in her app is a persona in one `.dev` Star, and a persona is a member.
- **It is the first way to share between Stars.** RM366's copy comes after it.

## RM366: Resources are copied from one Star into others

**Goal:** a person passes resources from their Star into other people's Stars, and each copy keeps who wrote it and where it came from.

**Why:** in Jennifer's Gigi Kaizen each person's almanac is a Star of its own, and she wants an almanac inherited (2026-12-19): all the grandchildren receive Grandma's recipes, each into their own almanac. She asked that it be built in from the start, so nobody has to work it out when someone passes.

**When:** after RM5 (Larry, 2026-12-19). Every persona of a `.dev` Star is in that one Star, so a second Star to copy into exists only once tenant Stars are served.

**What exists:**

- **Every snapshot records who wrote it** ([ADR-016](../docs/adr/016-record-the-acting-principal.md)), so a copy has an author to carry.
- **Both Stars run one app**, so they share an ontology. A call from one Star to another carries no version and reaches only platform types ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md)), which is the part to design around.

**The shape, not yet designed:**

- **It is a copy, not a shared resource.** Each receiver owns what they received and can change it. That fits her words, "import into their almanac", and needs no live link between Stars.
- **The giver chooses what goes and to whom**, while they can. Who acts for a person who has died is a question of policy and law that her chapter 14 leaves open, and this item does not answer it.
- **Export may be the same mechanism.** A file that holds resources, their photos and their authors can be read into another Star or kept on a disk.

**Done when:** a `/live` scenario copies a resource with a photo from one tenant Star into two others, and each copy names its first author.

## RM406: A Star's data is kept safe, and a person can take all of theirs

**Goal:** everything in a Star can be put back after something goes wrong, and a person can download everything they own as a ZIP that opens with the app gone.

**Why:** Jennifer's documents asked how an almanac is retained, recovered, exported and migrated. Most of those questions came from her Claude. She is glad we think about them, and they are not important to her (Larry, 2026-12-23). So our answer in her repo is that recovery is ours to work out before real owners are invited, and that the ZIP waits until after pre-alpha. Permanent deletion and retention periods are in neither half ([roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *What Gigi Kaizen waits for*).

**When:** the recovery half after RM5, before a user-developer's first real users sign up. Until then a Star holds only test data. The ZIP waits until someone asks for it.

**What exists:**

- **Cloudflare can restore a Durable Object to any moment of the last 30 days.** Nothing here uses it yet, and it works only deployed. A Star's files stay in R2 while the Star exists, so they would still match.
- **A page can build the ZIP.** It reads each entry with the queries it already has, and each earlier version with `querySnapshots`. `client.resources.files.url` resolves with a `blob:` address, so it reads a photo's original bytes too.
- **A page can save a file it built.** On 2026-12-22 a page served with the policy `pageContentSecurityPolicy` gives an app saved a 5 MB file through a `blob:` link, in its own tab and in a frame of another origin. That was Chromium. Safari is not run.

**What to design around:**

- **Export, backup, restore and migration may be one mechanism**, which RM366's copy between Stars would share.
- **A page cannot load a copy back whole.** What it writes is dated now and recorded as written by whoever runs it. To keep each version's date and author, the platform has to do the load.

**Not known:**

- Whether the model writes the ZIP format itself or needs a library, and whether a build can add one.
- How long a ZIP of a few hundred photos takes in a tab.

**Done when:**

- **Recovery:** on a deployed Star, an entry with a photo is destroyed along with its history, and the Star is put back to a moment before that. The entry, its photo and its earlier versions all open.
- **The ZIP:** a persona downloads every entry. Unzipped on a disk, it holds a Markdown file for each entry and each photo in its original bytes. It also holds a JSON file whose ids and paths all resolve.

## RM397: An app leans on its chat, and has fewer views

**Goal:** know how much of an app should be screens and how much should be chat, and have Studio's agent build that way. We start from the belief in `docs/vision/agent-first-ui.md`. A view is worth building for what a person does many times, such as checking off a grocery item, and the app's agent does the rest. When people keep asking the chat for the same thing, Studio's agent offers them a button for that.

**Why:** that document puts chat over components. RM29 gives every app the chat, and its guidance does not say to build less because of it. So Studio's agent would go on building every view it builds today, with a chat beside them.

**After RM5, and not before the first invite** (Larry, 2026-12-23). It was in [roadmap-pre-alpha.md](roadmap-pre-alpha.md) until that day. A few things make this the better place:

- **The people who would try it are the ones that invite brings in.**
- **Each household needs data of its own.** RM5 gives each one its own tenant Star. Before that, every household would share the app's one `.dev` Star.
- **Condition 3 below takes new work in the chat,** and the first invite no longer waits for it.

What it costs is that every app built until then gets all its views, with the chat beside them.

**One app is built once for each condition below, and people try every build** (Larry, 2026-12-23). What we want to know is which one people would rather work with, and only people can say. Larry would like Austen, who is a UX designer, to lead it. She has not been asked.

| Condition | How a person changes something | How a person sees what is there |
|---|---|---|
| 1. Screens only, the control | forms and buttons, as before AI | screens |
| 2. Chat for input | asks in the chat | screens |
| 3. Chat for everything | asks in the chat | asks in the chat, which shows it there |

**In condition 3, what someone asked to see can stay in view** (Larry, 2026-12-23). Sally says "show me the list for my trip to the store". The list appears in the chat and is pinned there, with a checkbox beside each item. She checks things off as she shops. Once she is done she unpins it, and it scrolls away as the chat moves on. On her next trip she asks again.

**Printed output is the same in every condition** (Larry, 2026-12-23). What changes is how a person asks for it. Condition 1 has a button for a PDF or a printout. Condition 3 has none, and the person asks in the chat. Condition 2 may go either way.

**The app: a household's weekly meals and shopping** (proposed by Claude and agreed by Larry, 2026-12-23). The shopping list alone is too simple, since it has one input screen. This keeps that list and adds two more:

- **A recipe:** its name and how many it serves, then its ingredients with amounts, its steps and a photo.
- **The week's plan:** which recipe is for which evening, how many will eat, and who cooks.
- **The shopping list:** filled from the plan, with anything else a person adds, sorted by store and department.

Why it fits:

- **Each condition should win somewhere.** A week seen at a glance suits a screen. "Move Thursday's dinner to Saturday, and make it for six" suits the chat. A new recipe could go either way, since a person can fill in a form, or paste the text or a photo into the chat.
- **It has two moments for a pinned view.** One is the list in the store. The other is the recipe while someone cooks it.
- **It has something to print:** the week's plan for the fridge, and a recipe card.
- **Two people share it,** and nobody needs to be taught what it is for. A household uses it every week, so people can get past the novelty of the chat.
- **RM29's examples are already this app.** Its agent, Basil, plans a week's meals and adds bananas to the list.

What was passed over:

- **A group trip,** with an itinerary, a packing list and shared costs. It has enough screens and a good moment at the airport. But people would test it on a trip they are not taking.
- **A team's or volunteers' schedule.** It takes a whole team to try it.
- **Secret santa,** Sydney's first app. It has few screens, and its season is once a year.

**What each condition needs beyond RM29:**

- **Condition 1 needs nothing.** Studio's agent removes the chat when it is asked to.
- **Condition 2 needs guidance alone,** which tells Studio's agent to build screens with no forms.
- **Condition 3 is the one with new work,** and this item builds it:
  - **A post that shows live data, with a checkbox that works.** RM405 in [roadmap-agent-generalization.md](roadmap-agent-generalization.md) is about charts and layouts a person only reads. This is a first slice of it.
  - **A post that can be pinned and unpinned.**
  - **A PDF or a printout from a request in the chat.** The PDF itself is RM389's, which shipped 2026-12-27: a page shows a print view and the browser saves it. What is new here is getting there from the chat. The agent could answer with a link to that view (Claude).

**The screens in condition 2 keep the checkbox** (Larry, 2026-12-23). Nobody would rather type than tap to check off an item. Condition 3's pinned list has one too, so the two differ only in where the list is shown.

**We run every build ourselves first** (Claude), as RM360's experiments did. A build whose agent cannot do what its missing views did is not worth anyone's time to compare.

**Gigi Kaizen gets a different test** (Jennifer's suggestion, Larry, 2026-12-23). She wants every screen she designed, so none is left out. The chat is there beside them, and we see which one people use for what. The record already tells them apart. A write the agent makes for a person carries the agent in its `act`, and a write from a screen does not (ADR-016). So counting them needs nothing new. Which screens people open just to look is not recorded.

**Not settled:**

- **One sitting, or a week with each.** A week shows what people do once the novelty is gone, and it takes three weeks. Either way, people should start with different conditions, since whatever comes first is where they learn the app.
- **An app for each condition, or one app with a switch.** With a switch, a household keeps its recipes as it moves from one condition to the next. Separate apps are what Studio's agent would really build.

## RM425: People who came for someone else's app are offered their own

**Goal:** someone who has been at work in an app they were invited to is offered one of their own, at a moment when it means something to them.

- **Someone invited to build** is offered "Build your own app". Austen, invited into Jennifer's app, sees it after some work in its Studio.
- **Someone invited only to use an app** sees a small "Built with Lumenize" link. They came for that app, not for us.
- **Someone who already has an account of their own** sees neither, since Home's "New account" is enough.

All of them lead to the signup page, which says what Lumenize is for ([rm422-signup-sign-in-and-home-reworked.md](rm422-signup-sign-in-and-home-reworked.md)). Until this is built, Home shows everyone the same "New account" link.

**Why it waits** (Larry, 2026-12-28): on the day they join, a person has come to help with someone else's app, and has not yet seen what Studio does.

**Open:**

- **What counts as having been at work.** Having posted in the app's chat is one candidate, since Studio already knows it.
- **Where the offer goes.** Home knows a person's memberships and nothing of their work. So Studio's avatar menu may suit a builder better, and it is where [tweaks-from-driving.md](tweaks-from-driving.md) T2 wants "Built with Lumenize".

**Done when:** a new collaborator's first visit to Studio offers nothing, and a later one, after they have worked there, offers "Build your own app".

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

## RM19: The feedback loop

**Goal:** Larry hears what pre-alpha users run into without asking each of them, so the near-daily conversations start from what they actually did. Moved here from [roadmap-pre-alpha.md](roadmap-pre-alpha.md) on 2026-11-12 (Larry), with the rest of the work that waits for users.

**Trigger:** the first invite.

**In rough build order:**

- **Inbound `claude@lumenize.io` lands in a durable store**, R2 or a Durable Object, readable through the Cloudflare MCP. It is Nebula's own mail, which Email Routing hands to one of our Workers, so it needs none of an app's reach to the outside world (RM368 is an app's inbound mail).
- **An in-Studio feedback button, v0**: "this broke" or "I wish", written into the same store. The store also records when a user undoes or abandons a turn, once Studio has an undo. A turn the user corrected or abandoned feeds the platform's own guidance too ([on-hold/studio-self-improvement.md](on-hold/studio-self-improvement.md) § *Part B*). The app's own conventions need no such signal, because the transcript in the prompt lets the model see a correction as it arrives.
- **A daily digest by 7:30am, v1.** A cron gathers yesterday's turns and behavioural signals, a judge model scores them, and the result lands in the store. A scheduled morning Claude Code session then writes the digest for Larry, with a spend line and suggested prompt changes that are reviewed and never applied automatically. Build it only after reading turns by hand (pre-alpha's RM47) shows what is worth automating.

**Open: how the digest is phased.** Manual inspection first and the automated digest later, which is the lean, or the 7:30am pipeline up front.

## RM22: The model reports what misled it

**Goal:** a codegen tool, `report_finding`, that the model calls when a doc misled it or an API misbehaved. The finding rides the turn's `TurnSummary`, so it joins the turn record pre-alpha's RM47 reads. It stays inside the tenant, the digest removes duplicates, and a person reads it before anything reaches a public tracker.

**Trigger:** the daily digest (RM19), which files what a person approves. Moved here from pre-alpha's RM47 on 2026-11-18: the same doc gaps recur, so a few weeks unrecorded lose little.

- **It never files a GitHub issue from inside a tenant's Galaxy.** That would cross the tenant boundary carrying text someone may have injected, and its likeliest failure is pasting a user-developer's ontology into a public issue.
- **Its parts have different homes.** The record field rides the `TurnSummary`. The filing a person approves belongs to the digest. The instruction telling the model when to report is guidance, and goes where `studio-guidance.md` places it.
- **A broken link in the platform guidance is not its job.** That tree's generator resolves every link at build time and fails on a bad one.

## RM32: A URL-synced view-state store

**Goal:** a generated app's filter, selection and open record ride its URL without the model remembering to put them there. The scaffold ships a store, `useViewState('filter', 'String', '')` in Vue terms. A component reads and writes the store's value, and one query parameter stays in step with it in both directions.

**Why:** [ADR-017](../docs/adr/017-the-url-is-the-view-state.md) is a universal rule. Whoever is sent a URL sees what its sender saw, apart from differences in permission. Enterprise users share URLs constantly, and chat is where they now share them (Larry, 2026-12-06). ADR-017 reaches generated apps today through one rule line in `apps/nebula/platform/AGENTS.md` § *Rules for the code you write*, and a model is hard to teach to code that way by instruction.

**When:** at the first invite, before pre-alpha apps exist in number (Claude, 2026-12-06, with Larry's agreement that it is no detour inside another task file). The first app with a list wants a filter in its URL. Moved here from [roadmap-backlog.md](roadmap-backlog.md), where it was captured on 2026-09-04. It comes after pre-alpha's RM54, which shipped 2026-12-20 and settled how a generated app mounts, since this item settles Vue Router or a module for good.

**What exists:**

- **Larry's Svelte store,** `@matrx/svelte-viewstate-store`, at `~/Projects/blueprint/packages/svelte-viewstate-store`. It is a drop-in for Svelte's writable store. Each variable has an identifier, a type, a default and a scope, and its last value is kept in LocalStorage. `tasks/reference/blueprint/ui/stores.js` shows it in use.
- **Studio's own module,** `apps/nebula-studio-ui/src/view-state.ts` under `.claude/rules/ui-routing.md`. It is the hand-coded version of the same thing: one reader, one writer, and a flag for each overlay. It moves onto the store once the store exists.

**The shape, not yet designed:**

- **A typed codec for each variable, and one writer that knows every declared key.**
- **The words in a search box ride the URL too** (Larry, 2026-12-23), as `q=peach` does on Google. Jennifer's slice 7 asks for that, beside her filters for season and year. ADR-017 says a URL carries no personal data, and a search word can be personal. So the ADR should say that search words may ride (Claude). It is still Proposed, and Larry has yet to review it.
- **The LocalStorage restore is a choice for each variable.** With it on, a bare link means different things to its sender and its recipient, so it is off unless a variable asks. Larry wants it for a view someone configured and comes back to, such as a dashboard (2026-12-06).
- **Vue Router or a module** is settled here, for good.
- **How a variable's scope works** when an app's pages sit on more than one host.
- **Studio's preview address bar is the store's second consumer** (Larry, 2026-11-17). The preview is drawn as a browser window. Its address bar shows where a tab was opened, `sally--dev.crm.acme.lumenize.dev/`, never where the person has since gone inside the app, because the app runs on another host and Studio cannot read its location. So its copy-link control copies the app's front page. The store's one writer is where the fix goes. On each change it posts the app's path and query to the window that framed it. Studio shows that in the bar and copies it, and a pasted address travels back the same way.

## RM418: The docs say what rides the URL

**Goal:** the docs Studio's agent reads tell it to keep what a person is looking at in the URL, such as an open panel or a filter. [ADR-017](../docs/adr/017-the-url-is-the-view-state.md) says so, and so does `apps/nebula/platform/AGENTS.md` § *Rules for the code you write* (Larry put it here, 2026-12-27).

**Why:** the model reads both on a turn, and they disagree. An app that follows the docs loses its open panel and its filter on a reload, and a shared link opens the front page. Found while building RM417's search guidance.

**When:** with RM32, whose store changes what these same lines should say. If RM32 slips past the first invite, do it alone.

**What disagrees today:**

- **`website/docs/nebula/coding-your-ui.md`** says to keep "which panel is open" on `store.ui` and "the current view" on `store.app`. A few lines on, it binds a filter to `store.ui.filters.tag`. Its org-tree example keeps the search words on `store.ui.search`.
- **`website/docs/nebula/resources.md` and `api-reference.md`** list the same two uses.
- **What stays on the store:** the open conflict and a title being edited, since those are what a person is doing and not what they are looking at.

**Done when:** no page tells an app to keep in the store what ADR-017 puts in the URL, and the embed is regenerated.

## RM421: The checks stop reporting known noise

**Goal:** a new finding stands out, because a check no longer reports what is already explained (Larry put it here, 2026-12-27).

- **`scripts/issues.mjs`:** its header lists the test Worker's standing issues, and `a platform node could not be written` is missing. RM29 gave the message that name on 2026-12-23. On 2026-12-27 every host that raised it was an app from October, whose tables have an older shape.
- **`npm run audit:mesh-vocab`:** it fails on a line of [rm28-time-series-cube.md](rm28-time-series-cube.md) that says a chart's row is "marked `partial: true`". The line names no `@mesh()` method, so the audit should not match it. Reword the line only if the pattern can't be narrowed.

## RM25: The build checks templates

**Goal:** the build's type check catches a mistake in a generated app's template, and in the props one component passes another, the way `vue-tsc` does. Today `checkVueSfc` (`apps/nebula/container/compiler/sfc-check.ts`) runs tsc over each `.vue` file's `<script setup>` and nothing else, and types every imported `.vue` as `any`.

On 2026-11-20 a copy of the scaffold got these mistakes: `{{ name.toUpperCas() }}`, a click handler handed the event where it takes options, a string bound to a `number` prop, and a required prop left out. `checkVueSfc` reported none of them, though it did report a type error put in the script block. `vue-tsc` 3.3.14 reported every one. Studio's own `.vue` files are checked with `vue-tsc` in `npm run type-check` since `71f9912`.

**Trigger:** a preview breaks on a template mistake the build's check let through. It is designed on what pre-alpha's RM54 shipped 2026-12-20: the build compiles every template as Vapor, and its `sourceCheck` step is a check of its own.

**What it has to answer:**

- **Only the app's own files report.** On the unchanged scaffold, `vue-tsc` reports 190 errors, every one in Mesh's or Resources' server source, because the build box has no Workers types. Today's check keeps to the model's file with `reportFor`, and the new one needs the same.
- **A false finding holds back a correct app.** A build with type findings stays off `.dev` unless the model passes `{ "preview": true }`, so what the docs and the platform skills teach the model to write goes through the new check before it lands.
- **It replaces Pass 2 rather than running beside it.** What Pass 1's template compile is still for, once `vue-tsc` reads templates, is part of the work.
- **It changes the image.** The tooling goes in `apps/nebula/container/compiler/package.json`, which the image installs, so the change ends with a deployed pass (`live.md`).

## RM403: An app has tests that run by themselves

**Goal:** a change that breaks something an app already did is caught before a person meets it (Larry, 2026-12-23). Jennifer asks for a pantry, and the build that adds it also breaks sharing a list. A test shares a list as Sally, looks for it as Sam, and fails. Studio's agent reads that and fixes it in the same turn.

**What exists.** Studio's agent already checks its work by hand. `run_in_tab` runs code in a persona's page of the preview, and each persona is a real member of the `.dev` Star. RM29 has it post to an app's own agent as a persona, and read what that agent did. Nothing keeps what it tried, so the next build starts from nothing. RM336 of [roadmap-backlog.md](roadmap-backlog.md), a run-through shown in a persona's tab, would store its steps, and calls replaying them most of a regression check.

**Trigger:** a change to an app breaks something that worked, and a person finds it. It could also come with the publish path (RM4, RM5), since that is where a break starts to cost a tenant.

**What it has to answer:**

- **What a test is.** The nearest thing today is the code the agent hands `run_in_tab`. A test could be that, kept as a file in the app's Workspace with the persona it runs as.
- **Who writes them, and what the user-developer sees.** Most are not coders. "Sam can see a list Sally shared with him" is what Jennifer would read and agree to.
- **What data they run on.** They share the `.dev` Star with whoever is trying the app, so a test must not leave its lists behind or trip over someone else's.
- **What runs them.** `run_in_tab` needs a Studio tab that is open. That holds while someone is building, and not for a run at night or before a publish.
- **How the app's agent is tested.** Its words differ from run to run. So a test looks at what it did, such as bananas being on the list.

## RM374: Effort and coaching on a large app

**Goal:** know whether Studio's model should think more on an app much larger than the ones measured. Since 2026-12-20 the model runs at low effort with five lines on working efficiently in its tool contract (pre-alpha's § *Shipped*, RM373). That was measured on one small app, shared shopping lists, and on one change to it.

**Trigger:** an app much larger than shared lists is ready to build. Jennifer's Gigi Kaizen is the candidate (§ *RM321: Studio takes files into an app's source* links its spec). Studio plans a build that size in stages since 2026-12-22 ([roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *Shipped*, RM360), so this waits only for the app.

**What to run.** The same request under each condition, several runs each, taken in turn so a day's drift falls on every condition alike:

- **Low effort with the five lines**, which is today's default.
- **High effort with the five lines.**
- **High effort without them**, which was the default until 2026-12-20.

Report cost per app landed, minutes, and how many apps landed, for the first build and for a later turn that changes the app.

**What to watch for.**

- **More thinking may pay on a harder app.** Larry expects it to (2026-12-20). The same instinct was wrong on the small app, where low effort with the five lines was the cheapest, the fastest, and landed every app. So it is tested, not assumed.
- **One of the five lines may hurt where the docs hold no pattern that fits.** It tells the model to take the documented pattern and not argue it again.
- **Gigi Kaizen's spec may be too well defined to be a fair test** (Larry, 2026-12-20). A second request, cut down to a paragraph of the same spec, shows what the model does when it must decide the design itself.

**Where the earlier runs are.** [experiments/freehand-studio/RESULTS.md](../experiments/freehand-studio/RESULTS.md), § *Evolving the baseline*. The branch `experiment-freehand-studio` holds the boot variables that set the effort and the coaching for one run, the change turn in `shared-lists-turn`, and the tally script. It never merges, so this item starts by bringing those onto an experiment branch of its own.

## RM3: An app's server code runs on its Star

**Goal:** an app has server code of its own. Its Star loads that code as a Dynamic Worker facet and hands it a capability `env`, so it can answer a request or run work with no page open. RM367 to RM370 each run on it. Until 2026-12-19 this row was all of an app's outside-world connectivity, in [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md). Larry split it that day.

**Trigger:** the first of RM367 to RM370 that a user asks for. Larry expects the first pre-alpha users to ask, one for `fetch` and one for email.

**Needs:** RM30, in [roadmap-agent-generalization.md](roadmap-agent-generalization.md), whose sandbox and call surface this extends. RM30 runs a short script the agent writes for one turn. This runs code from the app's source, loaded for as long as the Star serves requests.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 2 — App-server facet runtime*, written in June, before RM30. Each of RM3 and RM367 to RM370 lands the guidance for its own piece, which that file gathered as § *Phase 7 — Studio-agent docs*.

## RM367: An app calls an outside API with a key it keeps

**Goal:** an app's server code calls an outside API with `fetch`, using a key its user-developer stored. Every request leaves through one broker Nebula controls, which holds the allow-list and refuses private addresses. A web search is one such call.

**Trigger:** a user asks for `fetch`.

**Needs:** RM3.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 1 — Two-level secrets vault* and § *Phase 3 — Egress broker*.

## RM368: An app takes webhooks and inbound email at a stable URL

**Goal:** a webhook or a forwarded email reaches an app's server code as a request, at a URL that does not change. The app checks the sender's signature with a helper we ship.

**Trigger:** a user's app needs to hear from an outside service, such as a payment provider or an inbound email.

**Needs:** RM3, and the inbound spike the design file names, which is not written.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 4 — Ingress router*, and `verifyWebhook` in § *Phase 6 — Security stdlib*. [roadmap-backlog.md](roadmap-backlog.md), row RM70, would have that helper speak Standard Webhooks, so an app takes MCP Events with no new mechanism.

## RM369: An app runs work on a schedule

**Goal:** an app's server code runs on a schedule, such as a daily pull or a reminder.

**Trigger:** a user asks for scheduled work.

**Needs:** RM3.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 5 — Scheduler*.

## RM370: An app sends and receives email through its own account

**Goal:** Studio's agent wires an app to send through the user-developer's own email provider and to receive the mail it forwards. The account, its domain and its reputation are the user-developer's, so Nebula owns none of the deliverability.

**Trigger:** a user asks for email.

**Needs:** RM367 and RM368.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 8 — Email recipe end-to-end*, and its § *Open forks* on the provider and the domain.

## RM377: Studio reads a private repo

**Goal:** a user-developer adds a private git repo as a reference, with a read-only token for that one repo. The Galaxy keeps the token encrypted and sends it only to the repo's host. It reaches no model, post, log line or file.

**Trigger:** a user-developer whose spec cannot be public. Until then a reference is a public repo (Larry, 2026-12-21).

**Needs:** RM367's vault, and a place in Studio to type a secret.

**Starting point:** [archive/rm376-studio-clones-and-pulls-an-external-git-repo.md](archive/rm376-studio-clones-and-pulls-an-external-git-repo.md) § *Beyond this task*, which says why a token belongs to its address. A clone with a token is unchecked (`git show d759b0e:experiments/experiment-git-clone-in-do/RESULTS.md`).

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
- **Each full `App.vue`, about 15 KB, took about two and a half minutes to write,** and nothing streams while a tool call's arguments are generated. That is the silence in T4 of [tweaks-from-driving.md](tweaks-from-driving.md). Not addressed.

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

- **Nothing streams while a file is written.** T4 of [tweaks-from-driving.md](tweaks-from-driving.md).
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
- 2026-12-20 · `shared-lists-turn` · note · the model now runs at `reasoning_effort: 'low'`, and `TOOL_CONTRACT` ends with five lines on working efficiently (pre-alpha's § *Shipped*, RM373). On an experiment branch, 12 runs each way landed every app: $0.09 and 5.3 minutes an app against $0.20 and 12.9 at `high` without the lines. A second turn that changed the app landed 4 of 4 each way, at $0.02 and 1.3 minutes against $0.10 and 6.1
- 2026-12-22 · `frame-the-app` · note · a new skill holds the conversation before the build: ask for the rest of the idea, say how big it is, propose a first piece, write the order to `docs/plan.md`. On the branch `experiment-studio-framing-eval` a simulated person brought one large idea to DeepSeek. All 9 finished runs with the skill said the idea was too big and wrote an ordered plan, and none of 4 without it did. The runs, their limits and their costs are in that branch's `experiments/studio-framing-eval/RESULTS.md`
- 2026-12-22 · reporting · note · `AGENTS.md` § *What you tell the person* now decides which platform facts go in a message, and `mark_complete`, `wire-a-view` and `define-ontology` no longer ask for type findings and type names. Two replayed conversations on DeepSeek reported two first builds and two later changes with no such words. Both said the workspace's admin can read a private almanac, one before the build and one in the first build's report. Asked "how does it work underneath", the agent answered in full depth and noted the preference in the app's `AGENTS.md`. That sentence of the guidance was then replaced, since everyone who builds the app shares that file: a fact about a person belongs in their Profile (`roadmap-backlog.md`, RM293)
- 2026-12-22 · (g) · pass · two local runs on both changes, the second after the merge with RM376: the build turn completed in 13 rounds each time, with 1 build and then 2, a clean landing and `docs/plan.md` written. The scenario itself exits red on the cloud machine, which cannot look up a `*.localhost` name from Node
- 2026-12-22 · (c) · fail · the same two runs: the convention reached `AGENTS.md` and the reply did not name the file. The limb passed twice earlier that day on `frame-the-app` alone, so the reporting change is the likely cause. Four more first turns were read in full: each told the person the rule was written down and that it lasts, and two named the file. The guidance asks for that sentence and not for the file's name, so the limb is what should change (`tweaks-from-driving.md`, T15)
- 2026-12-22 · (a) (b1) (b2) (d) (e) (f) · pass · the same two runs
- 2026-12-26 · `app-agent-takes-no-early-yes` · note · an app's agent now takes in every post that waits, and names the post that each call is for. Told only the times of the posts, DeepSeek took a "sure" for a yes to a question it asked later, and shared a private list in 4 of 5 runs. Each message to the model now quotes the agent's newest posts, and says what each person has written since. The model is also sent its own reasoning back between the calls of a turn. Four local runs then passed, with 60 people and no list shared. Sent straight to the model, such turns still told Sally what is on the list in 3 of 720, against 16 of 360 with no such words. In those 3 it had read the list for its owner, and then named what is on it to them in the shared chat
- 2026-12-26 · `studio-takes-in-new-posts` · note · Studio's agent is sent the same words as an app's (RM401). Its first live run still took a "Sure." for the yes to a question that came after it. Sent straight to the model, 43 of 60 such turns did. The "Sure." was the one post to answer there, which RM413's cases had not tried. Both agents are now told which post to answer came before one of their own, and not to take it for an answer. None of 160 turns then got it wrong, and all 80 with a real yes acted on it. `experiments/app-agent-early-yes/RESULTS.md` has the cases
