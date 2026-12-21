# Studio reads a spec from a git repo <!-- This title seems too narrow. That's an example use case, but I can imagine one other right now and more may come. I would say something like, "Studio can work with an external repo". We can say that push is out of scope and editing a local one, while it might already be possible, is not useful until we can push. You could name clone and pull if you'd rather specify what it can do rather than what it shouldn't. -->

**Status:** Pass 1 written 2026-12-21, and revised the same day for Larry's replies in chat. It waits for his read of the file. It builds row RM376 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), before the first invite. § *Relationships* says what it follows and what waits for it.

## Conventions

Each list item carries an ID: `B` for a blocker in today's code, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So DI3 is the third item of design intent written, wherever it sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**A user-developer names a git repo and Studio's model reads that repo, at the start of each turn.** <!-- Why at the start of each turn? Why not when it needs to reference it. -->

Studio keeps a copy of the repo, which this task calls a reference. The model reads the copy and never changes a file in it. Studio alone changes it <!-- It's not really "changes it" -->, by bringing in what the repo's owner pushed. A repo is the first kind of reference, and there may eventually be different kinds.

In Studio:

1. **The user-developer gives a repo's address,** in the app's settings <!-- Let's drop the "in the app's settings". Once there are different kinds or more repos to reference, this would not age well. For instance, for my MCP work, I have Claude Code reference the MCP's main repo, but also other repos. --> or in the chat. Jennifer's is `https://github.com/jmaccherone/gigikaizen`. The repo will be public before it can be read but we may not make that change until the model tries just so we can see how it deals with a private one (D5).
2. **Studio clones the repo and says whether that worked.** A wrong address or a private repo shows there, before any turn runs.
3. **Each turn starts from the repo's latest commit <!-- Meh, it's not automatic that it pull. It's only if prompted -->.** She pushes a change to chapter 6, posts in the chat, and the turn that takes up the post reads the new chapter 6.
4. **The model is told which references the app has and which files in each changed** since the last turn. <!-- Not really.  The repo ends up in the references/ folder and the model should be smart enough to read them when appropriate --> It may list a folder and open the files the request needs, such as `.references/gigikaizen/docs/gigi-kaizen/vision/06-seasonal-archetypes.md`.
5. **The model sees a picture the way it sees an attached one.** Chapter 9 shows `assets/09-icons-and-emblems/media/seasonal-archetype-cards.png`, and the model opens that path and gets an image.

## Context

**Jennifer has moved Gigi Kaizen's chapters into a GitHub repo** (Larry, 2026-12-20). Each chapter is a Markdown file, and each picture is a file near its chapter. The files task ([rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md)) lets a user-developer attach a document to a post. A repo serves her better in these ways:

- **She goes on editing the book while the app is built <!-- I won't rule that out, but I think it's more likely that the GitHub repo stops evolving once she starts working in Lumenize Studio -->.** An attachment is a copy from the day it was posted. A repo is read again as needed. Her repo took five commits on 2026-12-20 alone. <!-- Don't read too much into that. She was just getting it setup for us. --> 
- **Its pictures arrive.** `toMarkdown` drops the bytes of a picture inside a `.docx`, so the model has to ask for each one. In a repo each picture is a file.  <!-- No `.docx` this round -->
- **The book stays hers.** She edits it with her own tools, and git keeps her history of it. <!-- This seems unecessary to say. She may never edit them again once Lumenize Studio takes over coding it for her. -->

Her repo, read on 2026-12-21 with Larry's login, shapes the design:

- **It is private.** Jennifer makes it public while her app is built (D5).
- **The spec is one folder of it, and the model gets the whole repo** (D6). `docs/gigi-kaizen/` holds about 40 Markdown files and a few pictures, the largest 395 KB. The rest of the repo is an ASP.NET project with a copy of Bootstrap. It is a template site whose home page says "Coming Soon", from two commits on 2026-08-16. Jennifer put it up to prove her custom address worked.

These things in today's code stand in the way:

- **B1. A Galaxy's git client has no remote.** `createGitClient()` in `apps/nebula/src/galaxy.ts` only inits the workspace and commits to it. Nothing there clones or fetches.
- **B2. The model reads two trees, and neither is this one.** `read_file` reads a workspace path, or a path under the `.platform/` mount. `.universe/` is reserved and answers an error.
- **B4. Neither the settings nor a tool names anything the model reads.** `AppSettings.vue` lists tenants and deletes the app.
- **B5. The model has no way to list a folder.** It knows the workspace's paths from the scaffold and from what it wrote. A repo's paths are whatever its owner chose.

§ *Goals* comes next. § *Design intent* then says what a reference is, how it is kept current, and how the model reads it.

## Goals

- **The model reads what the user-developer last pushed.** A turn never builds from a copy older than its own start without saying so.
- **A reference costs the model's context only for what the model opens.** The prompt carries each reference's name and its changed files. A chapter's text arrives when the model reads it.
- **The model knows what changed.** A stage built from chapter 6 last week is wrong if chapter 6 changed since, and only a list of changed files tells the model to look.
- **A reference is the user-developer's.** Nothing in Studio writes to it, commits to it or pushes to it.
- **The model walks a person through the rough spots.** A private repo, or a repo that has gone away, is told to the model, and the model tells the user-developer what to do about it.

## Relationships

A row cited by number alone is in [roadmap-pre-alpha.md](roadmap-pre-alpha.md).

- **After the files task,** [rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md). Its § *Design intent* writes the function that hands the model a picture (DI17 there), and this task calls it. It also decides whose each home of a spec is (D8 there): a document under `docs/spec/` is the workspace's and the model edits it, and the repo is the user-developer's and wins where they disagree. That file says "repo folder" for what this file calls a reference. It is in Stage 2 now, so its wording changes once Q2 here is answered.
- **Before RM360.** Its plan of stages names, for each stage, the chapters that stage is built from. For an app with a reference those are paths under the mount.
- **`experiments/experiment-git-clone-in-do/RESULTS.md`** is the evidence that a clone fits. The Worker it deployed is deleted from the dashboard now that C2 has run there.

## Current state

Built already:

- **The Workspace and its git client,** `new Workspace({ storage, git: createGitClient(), … })` in `#constructWorkspace`. Carried over. The client's `clone`, `fetch`, `checkout` and `diffSummary` are there and unused. The same file system holds each clone, in a folder outside `/workspace`.
- **A folder beside the workspace.** `DEV_SERVED_DIR`, `/dist-dev`, already sits outside `/workspace`. So the build box never mounts it, `assertModelPath` never names it, and the workspace's git never commits it. The references' folder follows it.
- **The reserved mounts of `read_file`,** `.platform/` and `.universe/`. Adapted: one more mount answers from the references.
- **`assertModelPath`.** Carried over. It already refuses a write to a path whose first segment starts with a dot, so the model cannot write under the new mount.
- **The loop's tools,** `CODEGEN_TOOLS` in `apps/nebula/src/codegen-loop.ts` and `LOOP_TOOL_ENTRIES` in `galaxy.ts`. Adapted: two tools are added, and each is a thin wrapper over a Galaxy method, as the others are.
- **A turn's record of what it built from,** `sourceCommit` on the agent's message in `apps/nebula/src/chat-constants.ts`. Adapted: an optional field beside it names each reference's commit.
- **One turn runs at a time,** behind `#turnInFlight`. Carried over, and C4 leans on it.
- **The platform guidance,** `apps/nebula/platform/AGENTS.md`. Adapted: it gains what DI10 says.

Missing: everything § *Objective* describes.

## Design intent

### What a reference is

- **DI1. A reference is a named copy of something the user-developer keeps elsewhere.** No tool of the model's writes a file in it, and only a clone or a fetch changes it. A Galaxy holds a list of them. Each has a name, a kind and where it comes from. Example: `{ name: 'gigikaizen', kind: 'git', url: 'https://github.com/jmaccherone/gigikaizen' }`. `git` is the only kind this task builds. The name defaults to the repo's own, and it is the folder's name on disk and in the model's paths.
- **DI2. Every reference lives under one folder in the Galaxy's own file system, beside the workspace.** The folder is `/references`, next to `/workspace` and `/dist-dev`, and Jennifer's clone is `/references/gigikaizen`. The build box mounts `/workspace` only, so no build reads a reference and no built app ships one.
- **DI17. A reference is the whole repo, at one branch.** The model sees everything the repo holds, such as the ASP.NET project beside Jennifer's chapters. `branch` is optional and names a branch other than the repo's default, such as `{ …, branch: 'docs/gigi-kaizen-design' }`. It goes to the clone as its `ref`, and each fetch follows that branch. The address is `https`, since the git client has no other transport.
- **DI3. A clone is shallow.** It holds the latest commit and takes `depth: 1`. A turn reads the book as it is now, and the history is on GitHub for anyone who wants it. A full clone keeps every earlier version of every picture, so it grows with each push, and each of the experiment's timings is of a shallow clone. Storage is then about the tree plus its pack.
- **DI16. A reference is added, changed or removed in the app's settings, and the model can add one too.** The settings list each reference with its commit. A tool, `add_reference(url, branch?)`, lets the model add one when the user-developer pastes an address into the chat. For a repo that is private it answers so, and the model tells the user-developer to make it public for now.
- **D1. Whoever may `write` at the chat's node may add, change or remove a reference** (was Q1; Larry, 2026-12-21). The Galaxy's orgTree gates the operation through the same check as a post ([ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md)). Each reference records who set it and when.

### How it is kept current

- **DI4. Adding a reference clones it, and the call answers only when the clone is there.** The settings show the commit it read, such as `a41c9e2, "Audit Winter Solstice decisions"`. A wrong address, a private repo, a folder the repo lacks or a repo with no commit rejects with an Error that says which ([ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)), and nothing is added.
- **DI5. A turn brings each reference to its remote's head before it assembles its prompt.** It fetches and then sets the folder to what it fetched. It does not merge. So a force-push is an ordinary change, and the folder never holds a state the remote never had. A fetch with nothing new took 0.4 s deployed.
- **DI6. A turn that cannot fetch a reference runs on the copy it has, and says so twice.** The prompt tells the model the copy is as of an earlier commit and why. The model's guidance has it tell the user-developer and say what to do, such as making the repo public again. The turn's reply also carries a notice of its own, so the news does not depend on the model. The turn is not refused: most requests do not turn on today's push.
- **DI7. A turn records the commit of each reference it read.** The agent's message gains an optional `referenceCommits` beside `sourceCommit`, such as `{ gigikaizen: 'a41c9e2…' }`. So a turn read back from production says which version of the book it built from, and the next turn knows where to compare from.
- **C4. Only two paths write a reference's folder, and they never overlap.** A turn's start writes it (DI5), and a change to the list writes it (DI4, DI16). A change to the list waits for a turn in flight, and a turn that starts waits for a clone in flight. The one change inside a turn is the model's own `add_reference`, which adds a folder and touches no other. So a turn reads one commit of each reference from start to end.

### How the model reads it

- **DI8. The model reads a reference through `read_file`, under one mount for all of them.** `.references/gigikaizen/docs/gigi-kaizen/vision/06-seasonal-archetypes.md` reads that file of Jennifer's clone. A Markdown, text or HTML file answers as it is. A path under a clone's `.git/` is refused. The mount is read-only by the rule that already holds for every dot path.
- **DI18. A new tool lists a folder.** `list_files(path)` answers one folder's entries: each file with its size, and each folder with the number of files beneath it. `list_files('.references/gigikaizen')` answers `docs/` with 39 files and `GigiKaizen/` with 79, among others. So the model sees what a repo holds before it opens anything, and a folder of Bootstrap files costs one line. It serves the workspace too, where the model today knows only the paths it remembers writing (B5).
- **DI9. A picture answers as an image.** `read_file` on a `.png`, `.jpg`, `.gif` or `.webp` under the mount hands the bytes to the files task's function, which returns an image part. An `.svg` answers as text. A file that is a Git LFS pointer answers an error that says the picture is kept in LFS and has to be an ordinary file, since the bytes never arrived.
- **D2. A clone takes every file whatever its size, and a picture too large for the model is refused when the model opens it** (was Q3; Larry, 2026-12-21). `read_file` answers an error with the picture's size, and the model deals with it then, such as by asking for a smaller copy. The tool has to refuse it there: a picture sent past a lane's limit fails the whole request to the model, and the model would never see why.
- **DI11. Each turn's prompt names the app's references, and the files that changed in each.** For each reference it gives the name, where it comes from, and the commit's id, date and message. It lists each file added, changed or removed since the last turn's `referenceCommits`. A reference the last turn did not have is said to be new, with no list. The model lists the rest itself (DI18).
- **DI10. The guidance says what a reference is.** It is the user-developer's own material, the model never writes it, and it wins over a document under `docs/spec/`. A picture path in a chapter is relative to that chapter. When a chapter that a built part came from is marked changed, the model reads it again before it builds further. When a reference holds something that does not look like part of the spec, the model says what it found and asks what to make of it. Each tool's description carries its mechanics, as `.claude/rules/studio-guidance.md` places them.
- **C2. The git client lists what changed between two commits of a shallow clone.** Run deployed on 2026-12-21 (`experiments/experiment-git-clone-in-do/RESULTS.md`): a clone at `depth: 1`, a fetch of another commit at `depth: 1`, a hard reset to it, and `diffSummary` between the two. Its answer matched GitHub's own compare, file for file in count. The same run cloned a branch other than the default, which DI17 needs.

### What is stored

- **C5. Nothing here changes a stored shape,** so the row's gate stays `deploy`. `referenceCommits` is optional. The list of references is a new key in a Galaxy's storage. Each clone is new files there.

## Constraints

- **[ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md).** D1 is its case.
- **[ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md).** DI4 is its case.
- **[ADR-003](../docs/adr/003-continuation-messaging.md).** The settings page awaits the clone from a Client. The Galaxy holds no Promise across a hop to do it, since the clone is the Galaxy's own `fetch` calls.
- **No git in `onStart`.** `Galaxy.onStart`'s JSDoc records why: a deletion constructs every Galaxy it tears down, and git's locks are shared by every Galaxy that runs in one Worker instance. A clone or a fetch runs only inside a turn or the call that adds a reference.
- **`live.md`.** The scenario clones a real repo and pushes a real commit between two turns. A fixture that starts with the changed chapter already there cannot fail for the reason this task exists (`calibration.md` §13).
- **`.claude/rules/studio-guidance.md`.** It places DI10's sentences.
- **A deployed pass.** A clone is many subrequests to another host, and local `wrangler dev` has none of the deployed limits. The build's own scenarios run against `test-nebula` before it closes.

## Beyond this task

- **RM360 reads what this task writes.** Its plan names chapters by their paths under the mount, and a changed mark on a chapter is what sends a built stage back for another look.
- **⚠️ Design consideration: another kind of reference.** A Google Doc or a folder in Drive would be a second `kind`, with its own way to copy and to see what changed. It gets a folder under `/references` and the same mount, list and changed marks. So nothing the model learns here changes.
- **⚠️ Design consideration: a picture from a reference as part of the app.** A drawing in the book may belong in `src/assets/`. RM321 puts a picture into an app's source, and a tool that copies one from a reference would follow the files task's `keep_attachment`.
- **⚠️ Design consideration: one folder of a repo.** `clone` takes `paths`. A reference is an object, so a `folder` field is added later and none changes.
- **⚠️ Design consideration: a private repo.** Row RM377 adds a token. A token has to belong to the address it was given with, so a change of address drops it. Otherwise a collaborator could change a reference's address to a server of their own, and the next fetch would send the owner's token there.
- **⚠️ Design consideration: a host other than GitHub.** The address is any `https` git remote. Only GitHub is run here.
- **⚠️ Design consideration: a push that starts a turn.** A webhook from the repo could wake the agent, once the agent can post to itself (`tasks/roadmap-agent-generalization.md`, row RM15).
- **⚠️ Design consideration: Git LFS.** DI9 tells the model a picture is missing. Fetching LFS objects is a second protocol, and it waits for a user whose repo needs it.

## Decisions

D1 and D2 are stated in § *Design intent*, where they apply.

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D3 | The thing is a "reference", in `/references` and under the mount `.references/` (was Q2; Larry, 2026-12-21). | **"Repo folder", `/repo` and `.repo/`:** an app can have several, and a later kind may come from Google Docs. **"Reference copy" and `.reference-copies/`:** longer in every path the model types. **`.spec/`:** one character from `docs/spec/`, the workspace's home for a spec. |
| D6 | The model gets the whole repo, and nothing limits a reference to one folder of it (Larry, 2026-12-21). We learn from Jennifer's build how the model deals with the ASP.NET project beside her chapters. | **A `folder` field on a reference,** which `clone` supports as `paths`: it hides the question we want to watch the model answer. A `branch` field stays (DI17). |
| D5 | A reference is a public repo, and this task holds no token (was Q4, Q5 and Q6; Larry, 2026-12-21). Jennifer makes her repo public while her app is built. A private repo waits for `tasks/roadmap-pre-alpha-fast-follow.md`, row RM377, which builds with the rest of the outside-world work. | **A read-only token the Galaxy keeps:** it needs a place to type a secret and a way to store one encrypted, and the outside-world work designs both for an app's own keys. Building them here first would build them twice. |

## Open questions

None is open. Q1 to Q6 are answered, and § *Decisions* and § *Design intent* hold the answers.
