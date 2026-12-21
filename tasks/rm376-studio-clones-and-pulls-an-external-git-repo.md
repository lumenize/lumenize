# Studio clones and pulls an external git repo

**Status:** Pass 1, in pen rounds with Larry since 2026-12-21. It builds row RM376 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), before the first invite. § *Relationships* says what it follows and what waits for it.

## Conventions

Each list item carries an ID: `B` for a blocker in today's code, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So DI3 is the third item of design intent written, wherever it sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Studio's model clones a repo a user-developer names, reads it, and pulls it again, and it runs git itself to do so.**

Studio keeps each clone in a folder of its own, which this task calls a reference. The model reads a reference, and its file tools never write one. A repo is the first kind of reference, and there may eventually be other kinds.

In Studio:

1. **The user-developer gives a repo's address in the chat.** Jennifer's is `https://github.com/jmaccherone/gigikaizen`.
2. **The model adds it as a reference,** with `git clone --depth 1 https://github.com/jmaccherone/gigikaizen .references/gigikaizen`. A wrong address or a private repo is git's own error, such as `HTTP Error: 401 Unauthorized`, and the model tells the user-developer what to do.
3. **The clone is a folder the model reads when a request bears on it,** as it reads any file. It lists a folder and opens what it needs, such as `.references/gigikaizen/docs/gigi-kaizen/vision/06-seasonal-archetypes.md`.
4. **The model sees a picture the way it sees an attached one.** Chapter 9 shows `assets/09-icons-and-emblems/media/seasonal-archetype-cards.png`, and the model opens that path and gets an image.
5. **The model pulls when it is asked to, or when it has reason to.** She says "I changed chapter 6", and the model runs `git -C .references/gigikaizen pull`. If it wants to know what changed, it asks git.
6. **The model runs git on its own workspace too, and can do there all it does in a reference and more.** `git log -n 5` shows its recent edits, and `git reset --hard HEAD~3` undoes three of them. `list_files` and `grep` serve the workspace as they serve a reference.

## Context

**Jennifer's repo is a test case for Studio, and a large one.** She is a test automation engineer. She has put Gigi Kaizen's whole spec in a GitHub repo for us (Larry, 2026-12-20). It holds 39 files in folders, each chapter a Markdown file, with pictures the chapters name by path. We do not expect most user-developers to arrive with a repo. Most will type what they want, or attach a document through the files task ([rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md)). What her repo tests is whether Studio's model can take in a body of material that large, find its way around it, and build from it.

**So this task gives the model a capability and little instruction.** The model can run git on an outside repo and read what it cloned. A spec is one use. Another is a library's source the model wants to read once, to see how a component is built, as Larry has Claude Code read the MCP repo and a few others. What a repo is for, when to read it, when to pull it and what to remember about it are the model's calls. We watch what it does with hers.

Her repo, read on 2026-12-21 with Larry's login, shapes the design:

- **It is private.** It stays private until the model first tries to clone it, so we see how the model deals with the refusal (D5).
- **The spec is one folder of it** (D6). `docs/gigi-kaizen/` holds 39 files, most of them Markdown and a few of them pictures, the largest 395 KB. The rest of the repo is an ASP.NET project with a copy of Bootstrap. It is a template site whose home page says "Coming Soon". Jennifer put it up to prove her custom address worked.

These things in today's code stand in the way:

- **B1. No loop tool runs git.** `createGitClient()` in `apps/nebula/src/galaxy.ts` builds a client that can clone and pull, but the Galaxy only inits the workspace and commits to it. Nothing calls `git.cli`, and nothing puts a clone outside `/workspace`.
- **B2. The model reads two trees, and neither is this one.** `read_file` reads a workspace path, or a path under the `.platform/` mount. `.universe/` is reserved and answers an error.
- **B5. The model has no way to list a folder.** It knows the workspace's paths from the scaffold and from what it wrote. A repo's paths are whatever its owner chose.
- **B6. The model has no way to search files.** The git client has no `grep` command, and no loop tool searches. The Workspace's file system has a `grep` method, `fs.grep`, that nothing calls. A model that wants one word in 39 files has to open each. The same holds in the workspace today.

§ *Goals* comes next. § *Design intent* then says what a reference is, what the model's tools do, and how the model reads a reference.

## Goals

- **The model uses git as it already knows it.** It learned `git pull`, `git log` and `git diff` in training, and the tool takes those commands. Studio adds two words of its own. The folder `.references/` is where a clone goes, and the tool `remove_reference` deletes one, since no file tool deletes there.
- **The model decides when to read a reference and when to pull it.** It is a folder of files, and the model treats it as one. Nothing is fetched and nothing is added to a prompt on a turn that does not need it.
- **A reference is its owner's.** The model's file tools never write one, and a pull or a fresh clone brings back the owner's version.
- **We learn where the model needs help.** A private repo, a folder that is not part of the spec and a picture too large to open are each left for the model to meet. The guidance grows from what it does then.

## Relationships

A row cited by number alone is in [roadmap-pre-alpha.md](roadmap-pre-alpha.md).

- **After the files task,** [rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md). Its § *Design intent* writes the function that hands the model a picture (DI17 there), and this task calls it. It also decides whose each home of a spec is (D8 there): a document under `docs/spec/` is the workspace's and the model edits it, and the repo is the user-developer's and wins where they disagree. That file says "repo folder" for what this task calls a reference, and its wording follows D3 here.
- **Before RM360.** Its plan of stages names, for each stage, the chapters that stage is built from. For an app with a reference those are paths under the mount.
- **Row RM47 is where we read what the model did.** Each turn's record holds its tool calls, so the turns read back show how the model met Jennifer's repo.
- **`experiments/experiment-git-clone-in-do/RESULTS.md`** is the evidence that a clone fits, and that `git.cli` clones, pulls and says what changed.

## Current state

Built already:

- **The Workspace and its git client,** `new Workspace({ storage, git: createGitClient(), … })` in `#constructWorkspace`. Carried over. The client also has `git.cli({ argv, cwd })`, which is unused. It takes the arguments of a git command as a list, such as `['pull']`, and answers git's output and exit code. Its commands include `clone`, `pull`, `fetch`, `log`, `diff`, `status` and `checkout`.
- **A folder beside the workspace.** `DEV_SERVED_DIR`, `/dist-dev`, already sits outside `/workspace`. So the build box never mounts it, `assertModelPath` never names it, and the workspace's git never commits it. The references' folder follows it.
- **The reserved mounts of `read_file`,** `.platform/` and `.universe/`. Adapted: one more mount answers from the references.
- **`assertModelPath`.** Carried over. It already refuses a write to a path whose first segment starts with a dot, so the model cannot write under the new mount.
- **The loop's tools,** `CODEGEN_TOOLS` in `apps/nebula/src/codegen-loop.ts` and `LOOP_TOOL_ENTRIES` in `galaxy.ts`. Adapted: a few tools are added, and each is a thin wrapper over a Galaxy method, as the others are.
- **The workspace, as the model's memory.** The model writes what it wants a later turn to know into files there, and the app's `AGENTS.md` is in every turn's prompt. Carried over.
- **The platform guidance,** `apps/nebula/platform/AGENTS.md`. Adapted: it gains what DI10 says.

Missing: everything § *Objective* describes.

## Design intent

### What a reference is

- **DI1. A reference is a copy of something from outside Lumenize, and a clone of a git repo is the only kind this task builds.** Its name is the folder the model cloned it into, such as `gigikaizen`, and it is the reference's name in the model's paths. An app can have several. The model edits no file in one: `write_file` and `edit_file` refuse the mount, and only a git command moves a reference. A commit the model makes there turns a later pull into a merge once the owner has pushed too, and `remove_reference` deletes it with the folder. A fresh clone brings back the owner's version.
- **DI2. Every reference lives under one folder in the Galaxy's own file system, beside the workspace.** The folder is `/references`, next to `/workspace` and `/dist-dev`, and Jennifer's clone is `/references/gigikaizen`. It is outside the workspace on purpose. The build box mounts `/workspace` only, so a clone under `/references` is in no build and in no built app. A clone into the workspace, such as `git clone <url>` with no folder, is in every build, and the model sees it in `list_files`. The folders there are the list of references, and each clone's own git config holds its address. So the Galaxy stores nothing else about them.

### What the model's tools do

- **DI22. `remove_reference(name)` deletes a reference's folder.** It serves every kind. The references are in the Galaxy's file system and in no container, so no file tool of the model's deletes one.
- **DI23. `git(args)` runs a git command, in the workspace or in a reference.** It takes the arguments of a git command and answers git's own output and exit code. It runs in the workspace, and in a reference with `-C` (DI28): `git -C .references/gigikaizen pull`, then `git -C .references/gigikaizen diff --name-status HEAD~1`. In the workspace, `git log -n 5` and `git diff HEAD~1 -- src/App.vue` show the model its own history. A reference is a clone into `.references/` (DI28): `git clone --depth 1 https://github.com/jmaccherone/gigikaizen .references/gigikaizen`. `--branch docs/gigi-kaizen-design` clones a branch other than the default, and the last argument names the folder, as in any `git clone`. A failure answers git's own error, such as `HTTP Error: 401 Unauthorized`. The commands are the ones `git.cli` supports. A push runs too, and it fails at the owner's repo, since Studio holds no credential (D5). It succeeds to an address that carries its own token (D12).
- **D11. A reference is cloned shallow unless the model means to read its history** (Larry, 2026-12-21). The git tool's description says to clone one with `--depth 1`, and why, and nothing else says it: a full clone keeps every earlier version of every picture, so the history is worth its size only when the model means to read it.
- **DI25. Git is not confined, in the workspace or in a reference** (Larry, 2026-12-21). In the workspace the model can move the head, such as with `git reset --hard HEAD~3` to undo a few edits. That is as safe as a write: every commit stays in the store, and each turn's record names the commit it built from. A commit the model makes names the person whose post the turn took up, as a write does. In a reference the same commands run: a checkout of another branch, a reset, a commit. A commit there stays in the clone, since a push to the owner's repo needs a credential Studio does not hold, and the model is trusted to see that. When a later task builds push, this tool already serves it.
- **C7. Nothing the Galaxy keeps assumes that the workspace's head only moves forward.** Read in `galaxy.ts` on 2026-12-21, and not run. `headCommit` reads the latest commit to label a turn. `catFile` reads an earlier version by its id, which a moved head leaves in the store. The ontology's version is the hash of the tree at `HEAD:src/ontology`, so it follows the files wherever the head is. Stage 2 checks this claim, and a scenario resets the head and builds. A reference needs no such claim. Its head is kept in its own clone, and no record of the Galaxy's names a commit of a reference (DI2).
- **DI26. The tool expands a short commit id before `diff` runs.** The client's `diff` answers nothing, with exit code 0, for a short id such as `76a6478`, and answers rightly for the full id or `HEAD~1` (C6). `git log --oneline` prints short ids, so the model would meet this. The tool resolves the id first. A fix is to be proposed to `@cloudflare/computer` (`tasks/roadmap-backlog.md`, row RM378), and the tool's own step goes when a version we run has it. The step lives in one place and is labelled `TEMP → target=@cloudflare/computer fix (RM378)`.
- **D7. The model pulls whenever it sees fit, such as when the user-developer says the repo has been updated** (Larry, 2026-12-21). It reads a reference when a request bears on it, as it decides about any other file. So the Galaxy pulls nothing on its own, and no prompt lists a reference's files.
- **D1. Whoever passes the chat floor, `write` at the `messages` node (`requireChatFloor`), may have the model run the tools this task adds** (was Q1; Larry, 2026-12-21). Each tool runs under the claims of the post its turn took up, as every loop tool does. So the Galaxy's orgTree gates them through the same check as a post ([ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md)).
- **C4. A reference's folder is written by these tools, one call at a time.** One turn runs at a time, behind `#turnInFlight`, and the loop runs a round's tool calls one after another. So no read of a reference overlaps a clone or a pull of it. This is read in the code and not run.
- **C6. `git.cli` clones, pulls and says what changed.** Run deployed on 2026-12-21 (`experiments/experiment-git-clone-in-do/RESULTS.md`), against `lumenize/experiment-reference-fixture`. A shallow clone, a push of one commit to the repo, then `pull` took 0.4 s and brought the commit. `diff --name-status HEAD~1` then listed the file changed, the file added and the file removed. A clone of Jennifer's private repo answered `HTTP Error: 401 Unauthorized`. The second run cloned a branch other than the default, one with a slash in its name included, through the client's own `clone`.

### How the model reads it

- **DI28. Every tool reads a path by one rule, `assertModelPath`'s** (Larry, 2026-12-21). The rule covers `read_file`, `list_files` and `grep`. It also covers each argument that names the folder git runs in or writes to: `-C`, and the folder of a `clone` or an `init`. A relative path is the model's path, in the workspace. `.references/<name>` maps to `/references/<name>`, so `git -C .references/gigikaizen pull` runs in Jennifer's clone. An absolute path or a `..` segment is refused, as it already is for the file tools. So `git clone <url> /dist-dev/x` answers an error, and nothing reaches the folder `.dev` serves except a build. The reservation of `.references/` is added in `assertModelPath`, as `.claude/rules/studio-guidance.md` § *Naming the model sees* requires. Without the rule, git would join a relative `-C` onto the workspace and take an absolute one as given (`parseGlobalOptions` and `resolveDir` in `@cloudflare/computer`). `grep` and `list_files` leave each `.git/` folder out of their matches and counts, where it is only noise, and `read_file` reads it.
- **DI8. The model reads a reference through `read_file`, under one mount for all of them (DI28).** `.references/gigikaizen/docs/gigi-kaizen/vision/06-seasonal-archetypes.md` reads that file of Jennifer's clone. A Markdown, text or HTML file answers as it is. A path under a clone's `.git/` reads as one under the workspace's `.git/` does. The mount is read-only by the rule that already holds for every dot path.
- **DI18. A new tool lists a folder.** `list_files(path)` answers one folder's entries: each file with its size, and each folder with the number of files beneath it. `list_files('.references')` answers each reference. `list_files('.references/gigikaizen')` answers `docs/` with 39 files and `GigiKaizen/` with 79, among others. So the model sees what a repo holds before it opens anything, and a folder of Bootstrap files costs one line. It serves the workspace too, where the model today knows only the paths it remembers writing (B5).
- **DI27. A new tool, `grep`, searches files.** `grep(pattern, path)` answers each matching line with its file and line number. Its name is the one the model already knows the job by (Larry, 2026-12-21). `grep('archetype', '.references/gigikaizen/docs')` finds where Jennifer's book uses the word. It calls `fs.grep`, a method the Workspace already has, which takes a plain string or a regular expression, and a limit on the matches. It serves the workspace too (B6). The tool leaves out every `.git/` folder (DI28) and every file that is not text, since `fs.grep` searches both.
- **C8. `fs.grep` searches a clone that sits outside `/workspace`.** Run deployed on 2026-12-21 (`experiments/experiment-git-clone-in-do/RESULTS.md`). A plain string found 23 lines in a clone of `adam-p/markdown-here`, 457 files, each with its path and line number. A regular expression, `^#+ `, found the heading of each chapter in the fixture. A search for `chapter` also answered the raw bytes of `.git/index`, and a search for `PNG` answered the first line of a picture.
- **DI9. A picture answers as an image.** `read_file` on a `.png`, `.jpg`, `.gif` or `.webp` under the mount hands the bytes to the files task's function, which returns an image part. An `.svg` answers as text. A file that is a Git LFS pointer answers an error that says the picture is kept in LFS and has to be an ordinary file, since the bytes never arrived.
- **D2. A clone takes every file whatever its size, and a picture too large for the model is refused when the model opens it** (was Q3; Larry, 2026-12-21). `read_file` answers an error with the picture's size, and the model deals with it then, such as by asking for a smaller copy. The tool has to refuse it there: a picture sent past a lane's limit fails the whole request to the model, and the model would never see why.
- **DI10. The guidance says little.** It has these points, and each tool's description carries its own mechanics (`.claude/rules/studio-guidance.md`):
  - **What the mount is.** `.references/` holds the clones of repos from outside Lumenize. They are someone else's material, and the model reads them and does not edit them.
  - **What a later turn knows.** A later turn knows of a reference only what the workspace says. So the model writes down what it wants to remember about one, wherever in the workspace it keeps such things. A library it read once may need no note at all.
  - **Which wins** is not written here. The files task's DI19 writes it, and its wording follows D3.

### What is stored

- **C5. Nothing here changes a stored shape,** so the row's gate stays `deploy`. Each clone is new files in a Galaxy's file system, and nothing else is stored.

## Constraints

- **[ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md).** D1 is its case.
- **No git in `onStart`.** `Galaxy.onStart`'s JSDoc records why: a deletion constructs every Galaxy it tears down, and git's locks are shared by every Galaxy that runs in one Worker instance. A git command on a reference runs only inside a turn's tool call.
- **`live.md`.** The scenario has the model add `lumenize/experiment-reference-fixture`, pushes a real commit to it, and has the model pull. Its last step has the model remove the reference, and checks that `/references` no longer holds it. A second limb has the model reset the workspace's head and build, and checks that the build and the turn's record follow the moved head (C7). A fixture that starts with the changed chapter already there cannot show that a pull works (`calibration.md` §13).
- **`.claude/rules/studio-guidance.md`.** It places DI10's sentences.
- **A deployed pass.** A clone is many subrequests to another host, and local `wrangler dev` has none of the deployed limits. The build's own scenarios run against `test-nebula` before it closes.

## Beyond this task

- **The model's undo is `git reset`.** `tasks/roadmap-pre-alpha-fast-follow.md`, row RM19, records an undo "once Studio has an undo". A user who asks for one now gets the model's reset, and the turn's record holds the call. RM19 decides whether that counts.
- **A fresh start is a reset to the workspace's first commit.** `tasks/roadmap-backlog.md`, row RM237, asks for a way to blank an app's source. The model can now do most of it when asked, and the row keeps its question of whether a fresh start wipes the data too.
- **RM360 reads what this task writes.** Its plan names chapters by their paths under the mount.
- **⚠️ Design consideration: a push.** The model edits a clone and pushes it only once Studio can hold a token (row RM377 in `tasks/roadmap-pre-alpha-fast-follow.md`). Until then a commit in a clone stays in the clone.
- **⚠️ Design consideration: another kind of reference.** A Google Doc or a folder in Drive would be a second kind, with its own way to copy and to see what changed. It gets a folder under `/references` and the same mount and list. So nothing the model learns here changes.
- **⚠️ Design consideration: a place in Studio that shows an app's references.** The chat is the only way in. A page that lists them waits for someone who looks for one.
- **⚠️ Design consideration: a picture from a reference as part of the app.** A drawing in the spec may belong in `src/assets/`. RM321 puts a picture into an app's source, and a tool that copies one from a reference would follow the files task's `keep_attachment`.
- **⚠️ Design consideration: a private repo.** Row RM377 adds a token. A token has to belong to the address it was given with, so a change of address drops it. Otherwise a collaborator could point a reference at a server of their own, and the next pull would send the owner's token there.
- **⚠️ Design consideration: a host other than GitHub.** The address is any `https` git remote. Only GitHub is run here.
- **⚠️ Design consideration: Git LFS.** DI9 tells the model a picture is missing. Fetching LFS objects is a second protocol, and it waits for a user whose repo needs it.

## Decisions

D1, D2, D7 and D11 are stated in § *Design intent*, where they apply.

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D3 | The thing is a "reference", in `/references` and under the mount `.references/` (was Q2; Larry, 2026-12-21). | **"Repo folder", `/repo` and `.repo/`:** an app can have several, and a later kind may come from Google Docs. **"Reference copy" and `.reference-copies/`:** longer in every path the model types. **`.spec/`:** one character from `docs/spec/`, the workspace's home for a spec. |
| D5 | A reference is a public repo, and this task holds no token (was Q4, Q5 and Q6; Larry, 2026-12-21). Jennifer's repo stays private for the model's first clone, which answers `HTTP Error: 401 Unauthorized` (C6). She makes it public once the model has told her what to do (Larry, 2026-12-21). A private repo waits for `tasks/roadmap-pre-alpha-fast-follow.md`, row RM377, which builds with the rest of the outside-world work. | **A read-only token the Galaxy keeps:** it needs a place to type a secret and a way to store one encrypted, and the outside-world work designs both for an app's own keys. Building them here first would build them twice. |
| D6 | The model gets the whole repo (Larry, 2026-12-21). We learn from Jennifer's build how the model deals with the ASP.NET project beside her chapters. | **A clone limited to one folder:** it hides the question we want to watch the model answer. |
| D7 | The model pulls whenever it sees fit, such as when the user-developer says the repo has been updated, and reads a reference when a request bears on it (Larry, 2026-12-21). | **A fetch at the start of every turn, and a list of changed files in every prompt:** the first draft. Jennifer's repo will likely stop changing once she builds in Studio, so every turn would pay for a fetch and a list that say nothing. The model already decides which files to read. |
| D8 | A reference is cloned and pulled in the chat, by the model (Larry, 2026-12-21). | **A list of references in the app's settings:** a settings page built for one repo of one kind would not suit several repos or a second kind. |
| D9 | The model gets a `git` tool that takes any git command, and the guidance tells it little (Larry, 2026-12-21). Jennifer's repo is a test of what the model does with a large body of material, so each thing we do for the model is a thing we do not learn. One tool stays beside it, `remove_reference`, since no file tool deletes there. A clone goes outside the build box's mount by its path (DI28). | **A tool named for each step,** with a `pull_reference` that lists changed files and a rule to note each reference in `AGENTS.md`: a second vocabulary for what the model already knows as git, and it decides for the model what to remember. **A `git` tool confined to reading, or to the references:** the confinement guarded the Galaxy's record of what was built, and that record does not need it (C7). **An `add_git_reference` tool that clones into the references:** with git's paths read by DI28, `git clone --depth 1 <url> .references/<name>` does the same in git's own words. |
| D10 | The pull check and the build's scenario use `lumenize/experiment-reference-fixture`, a public repo of a few Markdown files and a picture (was Q7; Larry, 2026-12-21). | **A repo under Larry's own account:** the org's repo is named `experiment-`, so it reads as a throwaway there. |
| D11 | The git tool's description tells the model to clone a reference with `--depth 1` unless it means to read the history, and only the description says why (Larry, 2026-12-21). | **Always shallow:** the first draft. It decides for the model that no history is ever worth reading. **A line of guidance in `AGENTS.md`:** the model needs the reason at the call, where the description already is. |
| D12 | `git push` stays open (Larry, 2026-12-21). A push to the owner's repo fails, since Studio holds no credential (D5). A push to an address that carries its own token, such as `https://x:<token>@github.com/them/repo`, succeeds: the client reads a token in the address (`extractAuthFromUrl` in `@cloudflare/computer`). From the workspace it sends the app's history. The build box's open outbound access already lets a build send the same files out (`docs/vision/_ai-security.md`, its table of claims), so the exposure is not new. | **Refuse `push` until a task builds it:** one line, but it closes one path of several to the same files. |

## Open questions

None is open. Q1 to Q7 are answered, and § *Decisions* and § *Design intent* hold the answers.
