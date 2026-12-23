# Nebula — Pre-alpha (master plan)

**Status (2026-11-18):** production, `nebula.lumenize.com`, was last deployed on 2026-07-06. Everything built since waits for a wipe and redeploy (§ *RM50: The wipe*), so production is no evidence of current behaviour. The first invite waits on § *What remains*. The wipe need not.

**Goal:** ~4–5 pre-alpha users — Larry's friends, family and business partners ("users," not "partners") — building their own data-bound, multi-user apps on a deployed Nebula, exercised through personas, with enough instrumentation for near-daily conversations as they build.

**How to read this file.** § *What remains* is the plan, in order. Each section after it holds what one item needs and has no task file for yet. Once a task file exists it is the authority, and this file keeps one line. Built work is one line in § *Shipped*. Work deferred past pre-alpha is not tracked here: it lives in `tasks/on-hold/` and [roadmap-backlog.md](roadmap-backlog.md). Task files are written one at a time and archived when built.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number. RM45, RM46 and RM48 are in § *Shipped*. So are RM49, RM51, RM52, RM53 and RM54. RM362, RM364 and RM365 are there too, and so are RM1, RM359 and RM363.

## What remains

**The first invite is the line that matters, not the wipe.** Until someone is invited, production holds only Larry's test data, so wiping it again costs a redeploy and re-entering its secrets (§ *RM50: The wipe*). *Gate* says what a row needs:

- **`data`** changes a stored shape. It lands before the wipe, or production is wiped again after it.
- **`deploy`** only needs to reach production, by any deploy, before the first invite.

**Before the wipe, or wipe again after it:** the rows gated `data` below.

*Task file* says whether a row still needs a task file, or whether its section here is enough to build from.

**Before the first invite, in this order:**

| # | Item | Specified in | Task file | Gate |
|---|---|---|---|---|
| RM360 | **A build too big for one turn is planned in stages** — Studio writes a plan of stages into the workspace, and each later turn builds one of them | § *RM360: A build too big for one turn is planned in stages* | None expected: a session runs experiments, § *RM360* says why | deploy |
| RM29 | **Every app includes an agent** — a chat in the app, whose agent reads and writes the app's data as the person who asked | [rm2-rm29-every-app-includes-an-agent.md](rm2-rm29-every-app-includes-an-agent.md), and § *RM29: Every app includes an agent* | Pass 1 reviewed at Stage 1, and its questions answered; a second Stage 1 review next | deploy |
| RM397 | **An app leans on its chat, and has fewer views** — Studio's agent builds a view for what a person does often, and leaves the rest to the app's agent. One app is built both ways, and people say which they would rather work with | § *RM397: An app leans on its chat, and has fewer views* | Needed, once RM29 is built | deploy |
| RM388 | **A photo from a real iPhone shows in an app** — taken in a generated app's page on the phone, it uploads, and shows in Safari and in the same page on a desktop Chrome. Larry or Jennifer does it by hand | C9 of [archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md) | None: C9 is the spec | — |
| RM389 | **A generated app exports its data as files** — one turn on a local stack is asked for one entry as a PDF and for every entry as a ZIP, with each photo's original inside. Both open with the app gone | § *RM389: A generated app exports its data as files* | None: its section is the spec | Not decided |
| — | **Anything else we want to pull in from [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md)** | § *The items, by when they start* there | That table says, item by item | — |
| RM50 | **The wipe** — a worker-delete from the dashboard, then a redeploy | § *RM50: The wipe* | None: its section is the runbook | — |
| RM47 | **Use the turn record** — Claude Code reads turns back from production, and the first invite waits on it reading one. Its tooling was built on 2026-12-19, and its read from production follows the wipe | § *RM47: Use the turn record* | None: its section is the spec | deploy |

**Why this order.** The riskiest goes first, and risk here is unresolved design, not hard implementation (Larry, 2026-09-02). Our hosts' lifecycle hooks went first, so the Galaxy dropped its seed before the query change built on it (Larry, 2026-11-22). The query change followed, since its open questions were the most unresolved design left, and denied access renders what it decided a caller without `read` is answered. The org tree's history is next, placed there by Larry on 2026-11-24. An app's `onNewOntologyVersion` hook comes after it, so a generated app can name its own nodes in the queries the change introduced. The `computed()` fix comes before Vapor, so Vapor builds on a store whose every read subscribes. RM47 comes last, after the wipe, because its check reads a turn back from the deploy itself. A tab subscribing in batches went first (Claude, 2026-12-17, when Larry moved it here from fast-follow). Its design was settled and it changed a stored shape. It shipped 2026-12-18. RM334 and Vapor then build on its batches, not on the calls it removes. The wipe comes after every item that is built (Larry, 2026-12-19), after a look at what else to pull in from fast-follow, so one wipe covers whatever that brings. RM334 went first, while the subscription code RM329 rewrote was fresh. RM23 moved here from fast-follow the same day. When an invited user says the preview is blank, nobody can see the page's console today. RM359, RM360 and RM1 are what Jennifer needs to start Gigi Kaizen (Larry, 2026-12-19). RM1 comes first of them (Larry, 2026-12-19), since a file given to Studio is proposed as RM1's blob on a chat post, so RM359 and RM363 build on its storage. RM359 comes before RM360, whose plan is written from the documents it brings in. RM363 shares RM359's task file (Larry, 2026-12-19), since both take a file through one button. RM364 comes first of the Gigi Kaizen items (Claude, 2026-12-19), right after Vapor, so RM1's pictures and RM29's chat are built under the policy and not fitted to it later. RM362 follows it (Larry, 2026-12-19), so the font is confirmed under the policy it will run with, and it is one turn. RM365 comes before any stage of her app is built, since a layout built for a wide screen only is rebuilt page by page. RM29 is built last of these, since Jennifer can start without it and every app gains the agent at its next build. Its design is the least settled in this file, so its task file's Pass 1 is written first, for Larry's read, while the smaller items are built. RM389 holds no place in the order until Jennifer says whether she wants it. § *What Gigi Kaizen waits for* points at the list Jennifer is given of what her book asks for that this round leaves out, and [gigi-kaizen-questions.md](gigi-kaizen-questions.md) holds the questions to ask her in her Studio chat.

**The first invite waits on both tables, and on RM47 reading a turn back from production.** Larry then sends ~4–5 users a link to Universe Signup. Each signs up for a Universe of their own, and he recommends their name or nickname as its address. Each has a first-app idea chosen for them (Sydney: secret santa with a wishlist).

**What needs users waits for them, in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md):** the feedback loop (RM19), data-bound generation (RM20) and the model's own findings (RM22).

**Cheap before invites, and never a gate.** Each has a backlog row with its reasoning. They are listed here because the chance closes once someone other than Larry reads the output:

- Typed errors from the scope and admin gates, so "it's broken" can be told from "you were refused": [roadmap-backlog.md](roadmap-backlog.md) § *Nebula*, the bare-`Error` row.
- `@lumenize/structured-clone`'s error rehydration and its published doc caveat: [roadmap-backlog.md](roadmap-backlog.md) § *Lumenize Mesh*, the `globalThis` row.

**Close-out, after pre-alpha ships.**

- 👤 **Larry hand-reviews ADR-011 onward.** Its inputs are in § *ADR hand-review*.
- **Mesh 1.0.0-alpha.1 ships** before the npm publish. [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) holds what an adopter needs that Nebula does not.
- **npm publish** from merged `main`, with `/release-workflow`. No package has been published from this branch yet.
- **`pre-alpha` becomes `alpha`:** a PR from `pre-alpha` to `main`, a release, then a branch `alpha` off `main`. An open draft PR from `pre-alpha` to `main` gives continuous CI until then.

---

## RM360: A build too big for one turn is planned in stages

**Goal:** a user-developer asks for an app too big for one turn. Studio writes a plan of stages into the workspace, and each later turn builds one stage and leaves a preview that works.

**Status (Larry, 2026-12-21):** a session is running experiments to find the plan for this item, and no task file is expected. Each cycle makes a small change to Studio and then runs the experiments again. Larry expects those cycles to leave Studio good enough to call this item done. The shape below is where the experiments started, not a design to build.

**Why:** every app built so far was built in one turn, and Gigi Kaizen is too big for that (Larry, 2026-12-19). Its proposed first version has a few parts:

- **Entry types:** Recipe, Plant, Adventure and Memory.
- **Workflow States:** Imagine, Learn, Prepare, Remember and Reflect.
- **Classification:** seasons, default and custom, and eight archetypes, one primary and the rest supporting.
- **Entry points:** Today, Inspiration and Season.
- **Content:** curated templates, and photos on every entry.

A run stops at 256 rounds or 14 minutes, and a model asked for all of that at once builds a thin copy of each part.

**Before the first invite** (Claude, 2026-12-19). RM359 and RM376 came first, and both are built. The plan is written from an app's spec, which is a repo RM376 clones or the files RM359 brings in.

**What exists:**

- **The skills are stages already.** `define-the-cast`, `define-ontology` and `wire-a-view` in `apps/nebula/platform/skills/` are the order a first build follows.
- **The model can write files that last across turns**, under `docs/` and `.agents/`, and git keeps their history.
- **A later stage can add types to the ontology with no migration**, since a type's change is expand and contract.
- **RM26, a long chat is compacted**, is in [roadmap-agent-generalization.md](roadmap-agent-generalization.md). A build of many turns makes a long chat, so this item may pull RM26 forward.

**The shape, not yet designed:**

- **The plan is a file, `docs/plan.md`**, which the user-developer can read and change by asking. Each stage names what a person can do in the preview when it is done, and the chapters of the spec it reads, in a cloned repo or under `docs/spec/`.
- **A new skill writes it.** The model reads the skill when a request is larger than one turn, and how it tells is the hardest part to specify.
- **The cast and the ontology come first**, for the whole app. Every later stage hangs on them, and a stage that changes them late costs the most.
- **Each stage ends with a build that passes**, and the model marks the stage done in the plan.
- **The plan holds the questions the model must ask.** Jennifer's chapter 12 calls its first version "subject to validation", and her architecture chapter leaves questions open on templates, seasons and Prepare plans. A model that guesses at them builds the wrong app with confidence.

**Her spec is now a repo, and it assumes its team picks the infrastructure** (Claude, 2026-12-21). `jmaccherone/gigikaizen` holds her book since 2026-12-20, and RM376 clones it. A few things in it bear on the plan:

- **Its workshop file lists nine stages**, each with what a person can do when it is done. That is the order she expects, so the experiments can compare the plan Studio writes against it.
- **The same file asks where files are stored, how search is indexed and how backups run.** The platform decides those, and a model that reads them as its own work designs storage in place of the app. § *What Gigi Kaizen waits for* says how we answer the file.

**Open: who starts the next stage.** The user-developer can say "next", or the agent can post the next stage to itself until a question stops it. The first is safe and slow. The second is what RM15's wake check in the agent roadmap would make cheap.

**Done when:**

- A request the size of Gigi Kaizen's first version ends its first turn with `docs/plan.md` and no half-built app.
- A later turn builds one stage, and the plan shows that stage done.
- Jennifer's own build is the real test, and RM47 reads its turns back.

## RM29: Every app includes an agent

**Its task file is [rm2-rm29-every-app-includes-an-agent.md](rm2-rm29-every-app-includes-an-agent.md), which has its design intent and no phases yet. It also builds row RM2.** Where the two differ, the task file is right. Its D3 replaces the split into a core that this section's Goal describes.

**Goal:** Agent chat becomes a capability a user-developer's app includes. Studio's chat splits into a core any app composes and the Galaxy's own tools (Larry, 2026-12-04).

**Why:** In `docs/vision/agent-first-ui.md` § *A grocery list app*, Jennifer tells "the app's agent" what she wants, in the chat inside her app's preview.

**Before the first invite** (Larry, 2026-12-19). This item was in [roadmap-agent-generalization.md](roadmap-agent-generalization.md) until then. RM30, code mode, came with it and went back the same day: an experiment found code mode gains little on DeepSeek, Studio's default model. Jennifer's North Star for Gigi Kaizen asks for an AI that helps a person notice, connect and reflect, so her app is not itself without one. The agent is also the short-term answer to search: asked for everything about Grandma's peach cobbler, it reads the recipe, its plans, its photos and its reflections.

**What pre-alpha asks of it:**

- **It answers when a person asks, and may speak first when they come back to the page.** One that brings a memory back at the right season needs a wake of its own and comes later, as RM396 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **It is checked in a `.dev` Star, as a persona.** A tenant Star serves nothing until fast-follow's RM5. The design below still holds for a tenant Star, so nothing is redone then.
- **The rest of that file stays where it is:** the branded persona, the reply UI, compaction and the wake check keep their own triggers.

**The shape:**

- **The core is the chat and the agent that answers it.** That is the chat's nodes and posts, the turn a post starts, the agent reading the chat and posting as `agent:lumenize` under `lmz.asAgentPrincipal`, and its tools running under the claims recorded on a post through `Resources.actUnderClaimsOf`. All of it is in `apps/nebula/src/galaxy.ts` today.
- **Some of the loop's tools serve only Studio.** `read_file`, `write_file`, `edit_file` and `build` work on a Galaxy's source, and `run_in_tab` runs code in a dev Star's page. Which of the others, such as `invite`, an app's agent gets is part of the design.
- **A step toward it has landed.** The Galaxy creates its chat's nodes through `newOntologyVersionContext`, the object an app's `onNewOntologyVersion` hook is handed ([nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)). So an app's chat nodes can come from its own hook.
- **Every app includes the agent unless its user-developer opts out (Larry, 2026-12-05).** Asked to remove it, Studio's agent first proposes making it less visible, by moving it under the app's avatar menu. It removes the agent only when the user-developer confirms they want it gone. Until then it resists, and it complies only when it is convinced that removing the agent is the only way forward.
- **In pre-alpha the app's agent calls a tool per operation, as Studio's loop does** (Larry, 2026-12-19). Its tools are reads, queries and transactions on the app's resources. Writing a script in their place is RM30, in [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **The agent can do everything the person who prompted it can do, and nothing more** (Larry, 2026-12-05). There is no narrower tier and no approval step, because its actions are reversible and attributed. Each tool runs under the claims recorded on the post its turn took up.
- **It works in a tenant Star from the start, not only in `.dev`** (Larry, 2026-12-05). Jennifer is to include the agent in her app's first publish, so that she tests it. So the agent reads and writes a tenant's real data under the claims of the person who prompted it.
- **Its docs say what an app's agent does, and under whose claims,** in `website/docs/nebula`. The Mesh methods underneath are documented once, in the Mesh 1.0 rewrite (`roadmap-mesh-1-alpha.md` § *Docs ideas*).

## RM397: An app leans on its chat, and has fewer views

**Goal:** Studio's agent plans an app knowing that its chat can do anything rare or open-ended. It builds a view for what a person does many times, such as checking off a grocery item, and leaves the rest to the app's agent. When people keep asking the chat for the same thing, it offers them a button for that.

**Why:** `docs/vision/agent-first-ui.md` puts chat over components. RM29 gives every app the chat, and its guidance does not say to build less because of it. So Studio's agent would go on building every view it builds today, with a chat beside them.

**Before the first invite, and not in fast-follow** (Larry, 2026-12-22). It comes after RM29, since nobody has used an app's agent yet. It also comes after RM360, whose experiments are changing the same guidance.

**One app is built both ways, and people try both** (Larry, 2026-12-22). One build follows today's guidance, and the other leans on the chat. What we want to know is which one people would rather work with, and only people can say. Larry would like Austen, who is a UX designer, to lead it. She has not been asked.

- **Gigi Kaizen is a poor app for this.** Jennifer's first-release spec already names the places a person goes and what each offers, so most of its views are decided.
- **The grocery list in `docs/vision/agent-first-ui.md` § *A grocery list app* fits** (Claude). It has a thing people do many times, things they do rarely, and more than one person.
- **We run both builds ourselves first** (Claude), as RM360's experiments do. A build whose agent cannot do what its missing views did is not worth anyone's time to compare.

**Not settled:**

- Whether the first invite waits for what people say, or only for both builds to work.
- Where people open the two apps. A tenant Star serves nothing until fast-follow's RM5, so it would be each app's `.dev` Star.

## RM389: A generated app exports its data as files

**Goal:** a person downloads one entry as a PDF, and everything they own as a ZIP that opens with the app gone.

**Why:** Jennifer approved both for Gigi Kaizen's first release on 2026-12-20, in `docs/gigi-kaizen/decisions.md` of her repo. Our list of what waits had put export after this round. Her repo's audit of the same day names that gap as her highest delivery risk, and asks for a small export before the rest is built.

**It is open until Jennifer says what she wants** (Larry, 2026-12-22). These requirements may have come from her Claude, and she may not care about them. So our answer in her repo says only that retention, recovery, export and migration require discussion. Larry owns that discussion. A few facts for it:

- **Export, backup, restore and migration may be one mechanism**, which RM366's copy between Stars would share.
- **Cloudflare can restore a Durable Object to any moment of the last 30 days.** Nothing here uses it yet, and it works only deployed. A Star's files stay in R2 while the Star exists, so they would still match.
- **A page cannot load a copy back whole.** What it writes is dated now and recorded as written by whoever runs it. To keep each version's date and author, the platform has to do the load.

What follows is the check as first proposed.

**It is a check first, as RM362 was for a font** (Claude, 2026-12-21). What exists suggests a page can do all of it:

- **The PDF can be the browser's own print.** The page shows a preview under a print stylesheet, and the person saves it as a PDF.
- **The ZIP can be built in the page.** A page reads each entry with the queries it already has, and each earlier version with `querySnapshots`.
- **A page can save a file it built.** On 2026-12-22 a page served with the policy `pageContentSecurityPolicy` gives an app saved a 5 MB file through a `blob:` link, in its own tab and in a frame of another origin. That was Chromium. Safari is not run.
- **A page can read a photo's original bytes.** `client.resources.files.url` resolves with a `blob:` address, as `website/docs/nebula/files.md` teaches.

**Not known, and what the check is for:**

- Whether the model writes the ZIP format itself or needs a library, and whether a build can add one.
- How long a ZIP of a few hundred photos takes in a tab.

**Done when:** one turn on a local stack, asked for both, leaves a preview where a persona downloads a PDF of one entry and a ZIP of every entry. Unzipped on a disk, the ZIP holds a Markdown file for each entry, each photo in its original bytes, and a JSON file whose ids and paths all resolve. Whatever the check finds missing becomes a row of its own.

**RM366 may share the file.** Its section in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) says a file of resources, their photos and their authors could be read into another Star.

## What Gigi Kaizen waits for

**The source of truth for her app is her private repo, `jmaccherone/gigikaizen`** (Larry, 2026-12-22). She has left the Google Docs behind. We build Studio, and Studio builds Gigi Kaizen, so her book is read here only for what it asks Studio and the platform to do.

**The list of what waits is our written answer in her repo,** `docs/gigi-kaizen/lumenize-architecture-workshop.md` § *Answers from Lumenize*. She asked there for a workshop on how to build her first release, and we answer in writing, as a pull request (Larry, 2026-12-21). It says of each question whether the platform does it, the choice is hers, or it waits. When her Studio chat finds something else that waits, that file gains a line. It takes over from the first list, which the repo keeps as `docs/gigi-kaizen/vision/working-notes/what-comes-after-this-first-round.md`.

Where each thing that waits is tracked:

- **Publishing, and photos and font files that ship with the app:** RM4, RM5 and RM321 in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md).
- **An AI that speaks first**, such as one that brings a memory back at the right season: RM29's agent, in this round, may speak first when a person comes back to the page. One that wakes with nobody there is RM396 in [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **Her first release has the app's agent** (Larry, 2026-12-22), so RM29 stays before the first invite. Her decision log of 2026-12-20 defers all AI, because Larry had suggested that when he expected the agent to take too long. She would rather have it, and Studio's own agent has settled much of the design.
- **Trying the app at phone size:** RM365, which shipped 2026-12-20. A photo from a real phone's camera is checked by hand, as RM388.
- **Inheriting an almanac**, a copy of its entries into other people's Stars: RM366 in fast-follow. Jennifer asked on 2026-12-19 that it be built in from the start. It cannot matter before RM5, since every persona of a `.dev` Star is in one Star (Larry, 2026-12-19).
- **A link to an entry that opens without a login:** RM24, in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), after RM5.
- **Export**, one entry as a PDF and a whole almanac as a ZIP: RM389, which is open until she says what she wants.
- **Keyword search across an almanac:** the app's agent does it in this round, which is part of why RM29 stays (Larry, 2026-12-22). The search box in her specs has no row yet. A query's `$contains` is case-sensitive, and the platform has no full-text index.
- **Restoring a whole almanac:** no row yet, and it is part of the same discussion.
- **Permanent deletion and retention periods:** not planned until an enterprise customer requires them (Larry, 2026-12-22). We do not offer them to her.
- **Who sees a tenant's data, and what the app tells people about it:** our answer recommends that only Jennifer has that access, and no collaborator until someone does end-user support for her. It also recommends a standard EULA (Larry, 2026-12-22). RM5's publish is when both start to matter.
- **What storage costs at volume:** no row yet. Her workshop file asks for it.
- **An entry two Stars both edit, and more about each photo:** no row yet.

## RM50: The wipe

**A worker-delete from the Cloudflare dashboard, then a redeploy.** Every database is created fresh. The runbook is [archive/do-exports-and-toolchain-upgrade.md](archive/do-exports-and-toolchain-upgrade.md) § *Phase 4*, not the surrogate-sub file's older narration, which is written for `migrations` and was superseded when the config moved to declarative `exports`.

**Production's next deploy has to be a wipe, never an upgrade in place.** Built work rewrote stored shapes on the understanding that nothing in production would carry the old ones: the identity model's collapsed `REGISTRY_MIGRATIONS` baseline, `Snapshots.recordedClaims`, and `subscriptions.ts`'s migration edited in place.

**Free schema surgery lasts until the first invite, not until the wipe.** Until then production holds only Larry's test data, and a dashboard worker-delete takes the Worker's secrets with it, so a second wipe costs a redeploy and re-entering secrets. After the first invite, it costs users their data.

**The wipe comes last of the rows in § *What remains* (Larry, 2026-12-19).** RM329, the last row gated `data`, shipped 2026-12-18, so no row left there forces a second wipe. An item pulled in from fast-follow could, which is why the wipe waits for that look. The plan's old rule of one wipe dates from July, when the aim was to fold the auth foundation's wipe into everyone else's. It was never about users.

**At the wipe:**

- **Secrets.** `deploy.sh`'s preflight refuses to deploy without `AUTH_BOOTSTRAP_EMAIL`, the JWT key pair, `RESEND_API_KEY` and `CERTIFICATE_API_TOKEN`, and prints the command for each. `AUTH_BOOTSTRAP_EMAIL=larry@lumenize.com, claude@lumenize.io` seeds the superusers: Larry, and Claude acting as itself (Larry, 2026-10-03). Claude acting on Larry's behalf waits for the consent-gated support session in [roadmap-backlog.md](roadmap-backlog.md) § *Other Nebula backlog*.
- **Production's JWT pair and certificate token are its own, set only as its secrets and never copied from `.dev.vars`.** A shared key pair would let an admin token minted on the test target or a local stack verify in production, and `.dev.vars` holds the test zone's certificate token, which would order packs on the wrong zone ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) § *Decisions*). Every other value still comes from `.dev.vars`. What stays open on email is in [roadmap-backlog.md](roadmap-backlog.md) § *Nebula Auth*, the Resend rows.
- **DNS and certificates, after the worker-delete.** Production's `CERTIFICATE_ZONE_ID` var, and proxied `*.lumenize.dev` and apex records on `lumenize.dev`, whose Advanced Certificate Manager has been on since 2026-09-11. The same step gives `lumenize.dev` a null SPF record (`v=spf1 -all`) and a `p=reject` DMARC record, since the zone sends no mail and goes live here. Each of these is outward-facing ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) § *Constraints* has the test zone's matching list).
- **The Galaxy's container application is created here, under the `durable_object` scheduling policy.** Production has never had one: its last deploy predates the Galaxy.
- **`wrangler containers delete` the retired `nebula-devcontainer` application**, still listed on the account on 2026-10-08. A dashboard worker-delete removes Durable Object namespaces and leaves container applications.
- **Smoke test:** a login against real Workers KV, then a refresh from another colo. A KV miss falls back to the registry's `RefreshTokenIndex`, which is a live path on purpose.

## RM47: Use the turn record

**Claude Code reads turns back from production, and the first invite waits on it reading one.** This section was titled *Capture live* until 2026-11-18. Every turn was stored by then, so what remained was reading the record.

**What is recorded.** Each agent `Message` carries a `codegen` value object: `sourceCommit`, captured before the loop writes, so a prompt can be replayed from the code it started on; `stop`, how the turn ended; and the paths it wrote. With [archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md), each round of a turn is a `Round` Resource holding its tool calls, and a turn cut off at its deadline ends in a `Message` whose `codegen.stop` is `deadline`. `codegen.stop` is the record of how a turn ended, so `Message.status` needs no terminal value of its own.

**Before the first invite: read a turn back from production.** After the deploy, one turn runs on production, and Claude Code reads back its `Message` and its `Round`s. `apps/nebula/harness/prod.ts` signs in to production and lists the Universes, then stops; the read extends it, and `apps/nebula/harness/lib/turn-calls.ts` already reads a turn's calls from its rounds on a local stack. It runs under Larry's superuser login, which holds dominion on every host (§ *Building blocks that exist*), so the same read reaches any tester's Galaxy with no impersonation. It writes a local JSON corpus that Claude reads to answer Larry's questions about how a user's builds went. It is local tooling inside the harness and never rides a deploy. Both were built on 2026-12-19. `npx tsx apps/nebula/harness/prod.ts turns acme.crm` writes each turn of that app under the gitignored `harness/.turns/`, and with `LUMENIZE_PROD_ORIGIN` set to the test target it read a kept app's turn there. Only the read from production is left, and it waits for the wipe.

**A notice to Larry when a turn ends badly.** The Galaxy knows as the turn ends. A turn past its deadline and a turn that throws already log at error level, so each raises a Workers Issue. A turn that stops on `max-depth`, `loop-detected` or `build-unavailable`, or whose last build had findings, ends through the loop's own commit and logs nothing at error. One error-level line there, `a turn ended badly: max-depth` for that stop, names the Galaxy and covers those, so no sink of ours is built. It was built on 2026-12-19. An Issue can reach Larry by email: Cloudflare Notifications offers an *Issue Detected* alert for Workers Issues, and the account's email destination is ready. The account has no such policy yet, and creating one is Larry's step. With four or five testers, hearing of a stuck turn within the hour is most of what stepping in live would buy.

**Later uses of the same record are in fast-follow:** the daily digest (RM19), the model's own findings (RM22), and the nightly replay loop, which runs testers' turns against the bench in [on-hold/offline-prompt-harness.md](on-hold/offline-prompt-harness.md).

⚠️ Design consideration: after a turn ends badly, the Galaxy could run the next one on a stronger model, through the AI Gateway. It is the same agent on another model, and no second participant. That is routing, not a use of the record, so it is not owed here; the notice above is what tells us how often it would have helped.

## ADR hand-review

After pre-alpha ships (Larry, 2026-09-02). Reviewing is not ratifying, and no ADR is ratified until after launch. ADR-010 was the last one Larry reviewed closely by hand. His standing read narrows the pass: ADR-015 is solid and is kept current as we go, 012 and 013 have settled, and the rest are what the pass is for. Its inputs:

- **The coarse-grained access model has no ADR of its own.** Its best statement is frozen at [archive/nebula-identity-data-model.md](archive/nebula-identity-data-model.md) § *The invariant* and § *Settled*. Decide what lifts into an ADR or a rule, and whether ADR-012 shrinks back to visibility once an access ADR owns "a profile is never an input to authorization".
- **008, 012, 013 and 015 each cover one facet of one model.** Should they stay separate ADRs or become one?
- **008, 009 and 013 carry dated amendment notes**, against `docs/adr/README.md`'s forward-facing discipline. Decide per file, and write any carve-out into the README. ADR-009's note may earn its place, since it stops sessions citing a withdrawn latency figure.
- **ADRs written before November 2026 are wordier than they need to be**, and the pass is a good time to reword them (Larry, 2026-11-12).

---

## Where pre-alpha sits

- **Pre-alpha, this file:** user-developers build data-bound multi-user apps, which they and we evaluate through personas. There is no real third-party end-user signup and no migration testing, since users have the wipe.
- **Alpha:** the publish path for real use, plus data migration. Writing migration code is easy. Testing it is the hard part, and probably needs Star branching (`tasks/icebox/branches.md`).
- **Beta:** automated testing, to near production-ready. Then production.

**The turn record is where involvement and feedback meet.** Every turn is stored from the first one. Involvement runs through the wipe (RM50) to the first invite, which waits on RM47 reading a turn back from production. Feedback reads the same record, in RM47 and in fast-follow RM19.

**Pre-alpha users are Universe admins.** Each signs up for a Universe of their own through a link Larry sends, and so is its admin. Each picks the address, for which Larry recommends their name or nickname, and is asked for the account's and the app's name on its own page ([nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md)). This shrinks the security story, because acting as anyone beneath you is not an escalation. The cleanup it leaves, dropping `AuthorizedActors` for admins-only, is [on-hold/delegation-hardening.md](on-hold/delegation-hardening.md). Signing up creates the first app, at an address the user picks, so no starter Galaxy is provisioned for them (Larry, 2026-12-06).

**What that leaves unproven:**

- **Tenant isolation.** With every user a Universe admin, "pre-alpha worked" says codegen and in-app multi-user work. It says nothing about the boundary between Galaxies.
- **Cost.** A ceiling is set and Larry watches the Cloudflare dashboard. A spend line in the digest would be nice to have.

**A Durable Object class added, renamed or deleted is a migration forever.** That has been true since the first production deploy on 2026-06-26, and the wipe resets it only once.

## Building blocks that exist

The code is the authority for each of these, so do not re-derive them.

- **A superuser** holds an ordinary membership at the reserved platform scope, `PLATFORM_SCOPE`, which is the root of the scope tree. Dominion everywhere is then the downward rule applied from the top: one branch inside `isAtOrAbove`, and no special case at any call site. `superuser-front-door.ts` and `superuser-end-to-end.ts` drive it.
- **Impersonation** is one mint endpoint, reached from the client as `NebulaClient.impersonate`. It writes an RFC 8693 `act.sub` chain and is audited. Fine-grained checks key on the minted token's `sub` and never on `act`, so an impersonator gets what the person they impersonate has.
- **A galaxy-tier invite mints a membership at the galaxy and a second at its `.dev` workspace.** The invitee signs in at the galaxy, and one acceptance takes up both. The workspace membership's admin bit is the inviter's dominion verdict, so a peer's invite enrolls the invitee without it. See `issueInvites` in `packages/mesh/src/auth/auth-registry.ts`; `four-party-chat.ts` drives it.
- **Listing every user** is the Registry's job (`AuthRegistry`), the singleton that holds the global index from email to scope.
- **The passage step** is `requirePassage(name, claims)` in `packages/mesh/src/scoped-mesh-do.ts`, which `ScopedMeshDO` runs on every call. It is the one audit point on every scoped node, and what lets turn-log inspection and a support engineer read, write and administer anywhere with one identity.

## Open decisions

1. **A second wipe between pre-alpha and alpha.** An option kept open, not a plan (Larry, 2026-08-24). Before it, stash each user's Workspace repo, which holds the code and the ontology's git history, and the codegen corpus: the Galaxy's `Message`s with their `codegen` value objects and their `Round`s, the record RM47 reads. Then wipe and restore. Their `.dev` data is lost, and we say so up front. Identities are minted again on re-invite, and stamped attribution degrades to display-only. It eases the squeeze on structural work without licensing deferral, because every wipe spends user goodwill.

## Links

- **Engine design**, reference only: `tasks/reference/agentic-engine-design.md`. Dev and publish flows: `tasks/reference/dev-flows.md`.
- **Fast-follow**, picked up on demand after the core: [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), where each item carries its own trigger. Two files follow it, each with a branch of its own (Larry, 2026-12-05): [roadmap-agent-generalization.md](roadmap-agent-generalization.md), then [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md). Outside-world connectivity has its own design file, [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md).
- **Deferred out of pre-alpha:** `tasks/on-hold/`. Each file's status line says why it waits and what would bring it back.
- **The live harness.** Local runs use `apps/nebula/harness/`, through the `/live` skill and the `live.md` rule. Production is driven and read through `apps/nebula/harness/prod.ts`, with standing authorization when Larry asks; writes and deploys stay deliberate. Findings are in `apps/nebula/harness/FINDINGS.md`.
- **Turnstile is off in production** (`TURNSTILE_SECRET_KEY` is unset). The `AUTH_TURNSTILE_BYPASS_TOKEN` header exists for when it is turned on.

## Shipped

One line each. The archived file is the record, and the code is the authority.

Newest first. Where a build's own date was not recorded, the date is the day its task file was archived.

- 2026-12-22 — RM376, Studio clones and pulls an external git repo. The model runs git itself, with a `git` tool that takes git's own arguments, in the workspace or in a clone under `.references/`. It lists with `list_files`, searches with `grep`, and deletes a clone with `remove_reference`. `read_file` reads text and pictures there, and no file tool writes there. A turn is shown at most 12 MiB of pictures. A model call that fails now ends in a plain line, and the provider's error stays in our logs. `model-pulls-a-reference` and `reset-then-build` drive it. Task file: [archive/rm376-studio-clones-and-pulls-an-external-git-repo.md](archive/rm376-studio-clones-and-pulls-an-external-git-repo.md).
- 2026-12-21 — RM1, RM359 and RM363, an app stores files and Studio takes them. A `_File` value names bytes kept in R2 under `files/{scope}/`, and a page stores and reads them with tickets its mesh node signs. A read ticket names the version the page shows. `FileImage` and `FileLink` in `@lumenize/ui` show a picture and save a file. Studio's chat takes files: the model sees a picture, reads a text or Markdown file, and copies one into the workspace with `keep_attachment`. A `.docx` or a PDF is stored and not read. C9, a photo from a real iPhone, waits on a hand check, as RM388 → [archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md)
- 2026-12-20 — RM364, every page answers with a strict Content-Security-Policy. `pageContentSecurityPolicy` in `packages/mesh/src/auth/page-policy.ts` builds the header for each kind of page, and its JSDoc is the record of what each may load. A refused load is an error in the page's log. A few things differ from the plan. Every Star's page may build a function from a string, not only a `.dev` Star's, so an app is published under the policy it was tested under. `blob:` and `data:` pictures are allowed already. Every page may load Cloudflare's Web Analytics script, which Cloudflare's edge adds to each page of the deployed zone (Larry, 2026-12-20). `hosts-and-frames` reads the header on every kind of page, and `toasts-in-an-app` builds an app under it. A local stack serves Studio and the sign-in pages from vite, without the policy, so those pages meet it only deployed. No task file
- 2026-12-20 — RM365, a persona's preview switches to phone and tablet size. A control on the preview's bar sets the frame to a tablet's or a phone's width, and `?size` in Studio's URL holds it. The guidance tells the model to build for a phone first, in `coding-your-ui.md` § *Screen sizes*. `persona-tabs` drives the control, and `shared-lists-turn` reports what is wider than the frame at phone size. No task file. The app built after the guidance had nothing wider than a 388-pixel frame, and so did the one built before it
- 2026-12-20 — RM362, a generated app loads a web font. One turn on a local stack was asked for Playfair Display headings. Its headings computed to that font, the font loaded from Google Fonts, and the policy refused nothing. Before any guidance the model named the family once, in a rule in `src/style.css`, not on each heading. The guidance now shows it as a theme variable, in `coding-your-ui.md` § *Fonts, and what a page may load*, and the next turn wrote it that way. No task file
- 2026-12-20 — RM373, Studio's model works at low effort. `STUDIO_MODEL_OPTIONS` sends `reasoning_effort: 'low'`, `TOOL_CONTRACT` ends with five lines on working efficiently, and a new app's `AGENTS.md` ends with the headings `## Conventions` and `## Lessons`. Across 12 `shared-lists-turn` runs each way, every app landed at under half the cost and time. No task file: the runs are in [experiments/freehand-studio/RESULTS.md](../experiments/freehand-studio/RESULTS.md), § *Evolving the baseline*. Fast-follow's RM374 tests it on a large app
- 2026-12-20 — RM54, a generated app is a pure Vapor app. The image builds every app as Vapor from a `vite.config.ts` and a `tsconfig.json` it owns, and the app mounts with `createVaporApp`. Each icon is compiled into a Vapor component at build time. The build's `sourceCheck` step refuses what Vapor drops in silence, and a bundle that ships the virtual-DOM renderer. Each refusal sends the model to `website/docs/nebula/vapor.md`. Every Vue pin is `3.6.0-rc.20`. A Workspace seeded before it needs a fresh app before its next build passes → [archive/rm54-generated-apps-are-pure-vapor.md](archive/rm54-generated-apps-are-pure-vapor.md)
- 2026-12-19 — RM18, the superuser join scenario, from fast-follow. `superuser-join` chains a superuser's login, Home, a tester's app, and impersonating that tester. The chain holds from the account's host and stops at the app's. A tester's membership is on their account, so the mint refuses from the app's host. The child lives on the account's page, where the app's chat does not answer it. So a coach works in a tester's Studio under their own name, by dominion on its host. The scenario's header records both refusals.
- 2026-12-19 — RM23, the preview's error channel. A dev Star's page framed by Studio keeps its last 200 log entries: what `@lumenize/debug` output there, and each Error the page threw. An entry from a persona's page carries the persona's slug. Code the model runs with `run_in_tab` reads the entries as `log`, and the tool's description says to return `log` first when a preview is blank. No tool was added, and the app's own `console` calls are not kept. `persona-tabs` limb 5b drives it.
- 2026-12-19 — RM334, a subscription made in code goes away with its component. A handle a component takes in its setup is released when the component unmounts, whether it came from `subscribe` or from a query subscription such as `subscribeCurrent`. The Client passes each handle it hands out to the store factory, which disposes it with the Vue effect scope active at the call. A call made under no scope, or after an `await` in setup, stays manual, as `website/docs/nebula/coding-your-ui.md` says. `apps/nebula/test/chromium/raw-handle-release.test.ts` holds it.
- 2026-12-18 — RM329, a tab subscribes in batches. A tab sends one `sync` at each host whenever it adds a subscription there or falls behind, naming every subscription it holds there and its one moment, and a host's message carries only a commit's moment. A roster is sent only while connected, and every connection sends each one again → [archive/a-tab-subscribes-in-batches.md](archive/a-tab-subscribes-in-batches.md)
- 2026-12-17 — RM52, denied access shows in the app. A subscription a person cannot read rejects with `PermissionDeniedError`, whose `nodeId` names the node. An entry or a query that loses `read` holds that Error as its `readError`, and a page reads it through `isPermissionDeniedError`. Studio's guidance has a generated app show the refusal where the data would be and name who can grant access. A refusal the page does not show adds a toast. How an ask for access travels waits in [on-hold/request-access.md](on-hold/request-access.md) (Larry, 2026-12-17) → [archive/nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md), [archive/the-store-answers-in-values.md](archive/the-store-answers-in-values.md)
- 2026-12-17 — RM338, a deleted resource is found by a query: one engine answers every query call, `queryDeleted` and `subscribeDeleted` among them. An `undelete` op restores a deleted resource, and a stored `latest` marks each resource's newest snapshot. Its closing sweep found a built app mounting with no session, fixed in the scaffold → [archive/a-deleted-resource-is-found-by-a-query.md](archive/a-deleted-resource-is-found-by-a-query.md)
- 2026-12-10 — A deployed run reuses its apps: the test target keeps a small pool of apps, and a scenario that needs a Galaxy leases one, reset to a fresh claim by `Galaxy.resetToClaimed`, which only the test deploy turns on. A deployed run prints the certificate packs it ordered, and its pass of the 27 leasing scenarios ordered none. [Archived file](archive/a-deployed-run-reuses-its-apps.md).
- 2026-12-10 — RM317, the store answers in values: a page reads a value and needs only `v-if`. A loading value shows a skeleton, and a failure nothing shows adds a toast. A refused read is `readError`, and a query's result is `store.query`. Its deployed pass moved the test target's certificates to Let's Encrypt → [archive/the-store-answers-in-values.md](archive/the-store-answers-in-values.md)
- 2026-12-09 — RM320, a tab is caught up to one moment. A write names the moment it worked from, and a stale write's refusal carries the host's `latestMoment`. A catch-up brings every query and every resource by id the tab holds from a host to one moment. A refused write is decided from the copy that catch-up brought. A Client whose catch-ups keep failing stops with `OutOfSyncError` → [archive/a-tab-is-caught-up-to-one-moment.md](archive/a-tab-is-caught-up-to-one-moment.md)
- 2026-12-08 — RM53, our own pages are a pure Vapor app: Studio and the auth screens compile every component as Vapor and mount with `createVaporApp`, each icon is compiled into a Vapor component at build time, `npm run audit:vapor` refuses what the Vapor compiler accepts and Vapor does not run, and each deploy refuses a bundle that ships the virtual-DOM renderer → [our-own-pages-are-pure-vapor.md](archive/our-own-pages-are-pure-vapor.md)
- 2026-12-07 — RM51, every account and app has a name, a picture and a description. The account's page asks a new founder for the account's name, and Studio asks for the app's. Galaxy create asks for each later app's name, and Studio shows each name and picture. Every page an app sends a person to is ours: a page with no session goes to the platform host's login with `return_to` naming itself (Larry, 2026-12-17). An app's own login and signup pages wait in [roadmap-backlog.md](roadmap-backlog.md), row RM347 → [archive/nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md)
- 2026-12-05 — A Client's resource calls name the mesh node they are sent to: `client.at('galaxy')` returns `resources` and `orgTree` for any mesh node the caller has passage into, `store.at` holds that mesh node's entries, and a platform type is read there with no ontology version → [archive/nebula-resource-calls-name-their-mesh-node.md](archive/nebula-resource-calls-name-their-mesh-node.md)
- 2026-12-04 — An app's code creates its nodes: its ontology is the folder `src/ontology/`, and the `onNewOntologyVersion` hook it exports runs in a facet when a Star moves onto a new ontology version, so its pages can name their nodes in every Star → [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)
- 2026-12-04 — A `computed()` or `watch` getter that switches to another resource id subscribes it, whether the store holds the id or not; found 2026-10-03, when a getter that Vue re-ran outside its component subscribed nothing. No task file: commit `adb66fd`, at the close-out of [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)
- 2026-12-02 — A Client's method resolves only when it did what its name says: a transaction resolves only `committed`, and a refusal rejects with a typed Error naming what each op became; a read or a subscription the caller cannot read rejects with `PermissionDeniedError`, and a subscription that loses `read` ends with `error` on its handle and store entry; nothing throws at the call; an Error says by `retryable` whether to try again; a write whose answer was lost is sent again; a Client whose session ended stops; and the tree's create is `ensureNode` → [archive/nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md)
- 2026-12-01 — The org tree keeps its history: each node is a resource in `Snapshots` holding its parents and grants, and a tab holds the tree as a live query; a delete writes a tombstone covering no time; every app's ontology version covers the platform's types, a snapshot's meta among them; a query can name a snapshot's `meta`; and a snapshots read lists what is deleted → [archive/nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md)
- 2026-11-25 — Queries upgraded: a query names the node it reads under and is checked once there; a read once arrives in pages of about 2 MB with no ceiling; a subscriber holds the whole result, kept current by merge patches; a tab that missed writes catches up from the moment it holds; and a roster is read from its handle → [archive/nebula-query-upgrade.md](archive/nebula-query-upgrade.md)
- 2026-11-23 — The Galaxy builds its own tree: its `onStart` creates `chat`, `messages` and `rounds` and writes the agent's grant back, as its system principal; the tree seed and the protected grant are gone; `createNode` is idempotent; and an invite carries every grant it gives → [archive/nebula-galaxy-builds-its-tree.md](archive/nebula-galaxy-builds-its-tree.md)
- 2026-11-19 — A turn is stored round by round: a turn is a row and a `Round` per model round, at a `turns` node under `chat`; the Galaxy's `onStart` continues a turn an eviction cut off; and a tab call leaves by its result handler → [archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md)
- 2026-11-17 — From driving Studio by hand: the preview is drawn as a browser window, with tabs, Reload and an address bar, and locks while a turn runs; a running turn shows a clock and its steps; Home links to create an account and to log out; an app's page says nothing is built yet before its first build; the step limit is 64; and the platform guidance says what lives outside Resources and that an app imports no other package. No task file: commits `f203698`, `5641938`, `dfbcfeb`, `4ab5493`, `3c17dbb` and `a9be297`
- 2026-11-16 — From hand-driven runs of a shared-lists request: the store is typed from the app's ontology, with a reference read as its id; an op missing a field its kind requires is refused by name; a created resource's meta names its node; and the guidance says a thing shared on its own gets its own node. No task file: commits `b5e7468`, `8352c22`, `05356f9`, `54c33dc` and `189cba9`; [fast-follow](roadmap-pre-alpha-fast-follow.md) § *A hand-driven turn, traced from its record* has the runs
- 2026-11-14 — RM46, personas: a test user the model defines is a real member of the dev Star, in a preview tab of its own, and the agent works through a person's tab with `run_in_tab`. It replaced a first build reverted on 2026-11-13 → [archive/nebula-personas-are-real-members.md](archive/nebula-personas-are-real-members.md)
- 2026-11-14 — Query subscriptions take a filter, so a persona can find what a teammate made → [archive/nebula-query-subscriptions-take-a-filter.md](archive/nebula-query-subscriptions-take-a-filter.md)
- 2026-11-11 — The agent posts as itself and acts for several people in one chat. A turn its Galaxy's reset cuts off is answered at the next post, and the agent asks whether to proceed; answering on wake is fast-follow RM15 → [archive/nebula-agent-posts-as-itself.md](archive/nebula-agent-posts-as-itself.md)
- 2026-11-08 — `validFrom` is a resource's only version → [archive/resources-validfrom-is-the-only-version.md](archive/resources-validfrom-is-the-only-version.md)
- 2026-10-15 — A build reaches every Studio, which tells each one which build landed → [archive/nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md)
- 2026-10-14 — Every stored value is in a form a merge patch can address. Sending patches is fast-follow RM14 → [archive/structured-clone-patches-small-and-exact.md](archive/structured-clone-patches-small-and-exact.md)
- 2026-10-12 — The `.dev` Star runs the last build's ontology, and its compiled row lives in the Galaxy's own storage. Where a published version's validator lives is fast-follow RM4 → [archive/nebula-star-ontology.md](archive/nebula-star-ontology.md)
- 2026-10-11 — RM49, the ontology history file, was iceboxed. During development the ontology's history is the file's git history → [icebox/ontology-history-file.md](icebox/ontology-history-file.md)
- 2026-10-09 — The Gateway routes a Client's call, and a call it refuses wakes nothing → [archive/mesh-gateway-routes-client-calls.md](archive/mesh-gateway-routes-client-calls.md)
- 2026-10-08 — Mesh is built on the scope tree: `@lumenize/mesh` took in what Nebula layered on it, and Resources ships beside it as `@lumenize/resources` → [archive/mesh-is-built-on-the-scope-tree.md](archive/mesh-is-built-on-the-scope-tree.md)
- 2026-10-08 — The build box runs `@cloudflare/computer` 0.4 under the `durable_object` scheduling policy, with its deps still baked into the image. No task file: commit `4c6e1d4`, measurements in [experiments/container-snapshot-deps/RESULTS.md](../experiments/container-snapshot-deps/RESULTS.md). Snapshots replacing the baked deps is fast-follow RM11
- 2026-10-07 — A Client connects to its scope's node, so no Client needs a Gateway of its own → [archive/nebula-clients-connect-to-their-scope.md](archive/nebula-clients-connect-to-their-scope.md)
- 2026-10-06 — Calls to and from a Client behave like calls between nodes → [archive/mesh-calls-to-and-from-clients.md](archive/mesh-calls-to-and-from-clients.md)
- 2026-10-04 — The scope moved from a URL segment to a subdomain (ADR-021, ADR-022), with the certificate wait shown on Galaxy create. It also deleted `/create-star` and `createDevWorkspace`, so nothing creates a tenant Star with no members, and whether a stranger could claim one is no longer a question → [archive/nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md)
- 2026-10-04 — The test toolchain moved to `@cloudflare/vitest-plugin`, then every Worker to compatibility date 2026-10-01, which keeps a Galaxy turn in memory after its request has answered. No task file: commits `c2b04d2` and `53f2e94`; `packaging.md` § *Toolchain bumps* holds what outlives it
- 2026-09-28 — RM48 Every Resources guard lives in the Resources plane. A subscriber sees what it can read and is told which nodes it cannot, on every kind of subscription → [archive/nebula-data-plane-owns-its-guards.md](archive/nebula-data-plane-owns-its-guards.md)
- 2026-09-27 — Broadcast is core to every mesh node and delivers directly → [archive/mesh-broadcast-is-core-and-direct.md](archive/mesh-broadcast-is-core-and-direct.md)
- 2026-09-25 — A remote caller reaches only `@mesh()`-decorated members → [archive/mesh-entry-and-walk-gaps.md](archive/mesh-entry-and-walk-gaps.md)
- 2026-09-18 — Decided: a persona has no address, membership or cookie. Its tab gets a plain token with no `act`. Reversed on 2026-11-13: a persona is a real member, invited at an address its host spells, and its tab holds an impersonation token → [ADR-022](../docs/adr/022-every-session-lives-on-the-platform-host.md) § *A persona's host*
- 2026-09-08 — Profile access control: acceptance is enforced at the mint, and the owner branch has no `act` clause → [archive/nebula-profile-access-control.md](archive/nebula-profile-access-control.md); [ADR-012](../docs/adr/012-global-profile-visibility.md) and `security.md` outlive it
- 2026-09-06 — RM45 The guidance file tree: a platform layer in code and a Galaxy layer in the Workspace, both read every turn → [archive/nebula-guidance-file-tree.md](archive/nebula-guidance-file-tree.md); `studio-guidance.md` is the convention that outlives it
- 2026-09-03 — The turn-liveness heartbeat beats through the whole turn, and model output streams as it is written. No task file: `apps/nebula/src/turn-heartbeat.ts` and `model-stream.ts`; `calibration.md` §13 keeps what the build taught
- 2026-09-02 — Login prove-then-choose and the data-use notice, with `discover(email)` deleted → [archive/nebula-login-prove-then-choose.md](archive/nebula-login-prove-then-choose.md)
- 2026-08-30 — The Galaxy collapse and chat history UI. Generation capture became the `codegen` value object on each agent `Message`, the preview survives redeploys, and the ontology installs only by lazy pull → [archive/nebula-galaxy-collapse-and-chat.md](archive/nebula-galaxy-collapse-and-chat.md)
- 2026-08-30 — Container vite on rolldown, with `unplugin-swc` for decorators; `vite.config.ts` says why the plugin is required
- 2026-08-30 — Compilers moved out of the Worker, with no bundle split → [archive/nebula-move-compilers-out-of-the-worker.md](archive/nebula-move-compilers-out-of-the-worker.md); `check-worker-graph.mjs` is the standing tripwire
- 2026-08-20 — The auth foundation, archived from 2026-07-13 to 2026-08-20: surrogate `sub` → [archive/nebula-auth-surrogate-sub.md](archive/nebula-auth-surrogate-sub.md) · identity data model → [archive/nebula-identity-data-model.md](archive/nebula-identity-data-model.md) · dominion vocabulary → [archive/nebula-dominion-vocabulary-rename.md](archive/nebula-dominion-vocabulary-rename.md) · passage and dominion from scope → [archive/nebula-passage-dominion-from-scope.md](archive/nebula-passage-dominion-from-scope.md) · registry route guards → [archive/nebula-registry-route-guards.md](archive/nebula-registry-route-guards.md) · invite → [archive/nebula-invite.md](archive/nebula-invite.md)
- 2026-08-20 — `Snapshots.recordedClaims`, the ADR-016 record; `identityKey`'s JSDoc in `snapshots.ts` carries the argument
- 2026-08 — `createGalaxy` bundles `{galaxy}.dev`; its JSDoc carries the rationale
- 2026-07-07 — The `/mint-narrower-token` escalation fix → [archive/rfc-act-chains.md](archive/rfc-act-chains.md); `security.md` pins the delegation invariants
- 2026-07-06 — Mesh continuation-only calls and `callAsync` → [archive/mesh-continuation-only-calls.md](archive/mesh-continuation-only-calls.md) · [archive/mesh-client-callasync.md](archive/mesh-client-callasync.md)
- 2026-07-04 — The DevContainer wakeup fix → [archive/nebula-container-wakeup-fix.md](archive/nebula-container-wakeup-fix.md)
- 2026-07-01 — Reactive AI chat → [archive/nebula-reactive-ai-chat.md](archive/nebula-reactive-ai-chat.md); its one deferral, the viewport window driver, is a [roadmap-backlog.md](roadmap-backlog.md) § *Nebula Studio UI* row
- 2026-06-30 — Parent-child query subscriptions → [archive/nebula-query-subscriptions.md](archive/nebula-query-subscriptions.md)
- 2026-06-30 — The data-use consent flag was removed, and no consent column exists anywhere → [archive/nebula-consent-flag.md](archive/nebula-consent-flag.md); `@lumenize/sql-migrations` → [archive/sql-migrations.md](archive/sql-migrations.md)
- 2026-06-29 — DevStudio data-plane extraction → [archive/nebula-devstudio-data-plane.md](archive/nebula-devstudio-data-plane.md)
- 2026-06-26 — The first production deploy → [archive/nebula-release-process.md](archive/nebula-release-process.md)
- 2026-06-24 — Studio UI served from a single origin → [archive/nebula-studio-vite-proxy.md](archive/nebula-studio-vite-proxy.md)
- 2026-06-24 — Local UI smoke, the `ui-smoke` Playwright lane → [archive/nebula-local-smoke.md](archive/nebula-local-smoke.md); [roadmap-backlog.md](roadmap-backlog.md) § *Testing & Quality* owns its `it.skip`s. `ui-smoke/smoke.test.ts` also drives the create-app flow
- 2026-06-23 — `onBeforeCall` downward dominion → [archive/nebula-onbeforecall-higher-admin-reach.md](archive/nebula-onbeforecall-higher-admin-reach.md)
- 2026-06-22 — The self-correcting codegen loop → [archive/nebula-codegen-loop.md](archive/nebula-codegen-loop.md)
