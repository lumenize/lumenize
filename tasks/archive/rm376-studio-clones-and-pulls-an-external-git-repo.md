# Studio clones and pulls an external git repo

**Status:** Built and archived on 2026-12-22. It built row RM376 of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md). One criterion is unmet for a reason older than this build, `audit:prose` (§ *Phase 6* of the build notes).

**Where the build departs from the text below (2026-12-22).** § *Build notes* has each reason.

- **`grep` searches file by file.** The Phase 2 text has it use `fs.grep`'s own `exclude`.
- **A second `-C` is refused,** and a command in a reference runs on a git client of its own.
- **`git rm` deletes the file itself,** and `clone` and `init` take only the options the client documents.
- **When a model call fails, the reply is one of two lines of ours,** and a busy model is asked twice more on a deployed Worker too. No phase below planned this.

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
6. **The model runs git on its own workspace too, and can do there all it does in a reference and more,** since its file tools write the workspace and never a reference. `git log -n 5` shows its recent commits, and `git reset --hard <commit>` goes back to one of them. `list_files` and `grep` serve the workspace as they serve a reference.

## Context

**Jennifer's repo is a test case for Studio, and a large one.** She is a test automation engineer. She has put Gigi Kaizen's whole spec in a GitHub repo for us (Larry, 2026-12-20). The spec is 39 files in folders, each chapter a Markdown file, with pictures the chapters name by path. We do not expect most user-developers to arrive with a repo. Most will type what they want, or attach a document through the files task ([rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md)). What her repo tests is whether Studio's model can take in a body of material that large, find its way around it, and build from it.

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

- **The model uses git as it already knows it.** It learned `git pull`, `git log` and `git diff` in training, and the tool takes those commands. Studio's own words are the folder `.references/`, where a clone goes, and `remove_reference`, which deletes one (DI22).
- **The model decides when to read a reference and when to pull it.** It is a folder of files, and the model treats it as one. Nothing is fetched and nothing is added to a prompt on a turn that does not need it.
- **A reference is its owner's.** The model's file tools never write one, and a fresh clone brings back the owner's version.
- **We learn where the model needs help.** A private repo, a folder that is not part of the spec and a picture too large to open are each left for the model to meet. The guidance grows from what it does then.

## Relationships

A row cited by number alone is in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md).

- **After the files task,** [rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md). Its § *Design intent* writes the function that hands the model a picture (DI17 there), and this task calls it. It also decides whose each home of a spec is (D8 there): a document under `docs/spec/` is the workspace's and the model edits it, and the repo is the user-developer's and wins where they disagree. That file says "repo folder" for what this task calls a reference, and it leaves the guidance line on which spec wins to this task (DI10).
- **Before RM360.** Its plan of stages names, for each stage, the chapters that stage is built from. For an app with a reference those are paths under the mount.
- **Row RM47 is where we read what the model did.** Each turn's record holds its tool calls, so the turns read back show how the model met Jennifer's repo.
- **`experiments/experiment-git-clone-in-do/RESULTS.md`** is the evidence that a clone fits, and that `git.cli` clones, pulls and says what changed.
- **`tasks/roadmap-pre-alpha-fast-follow.md`, row RM377,** builds on this task: a private repo, with a token its Galaxy keeps. Its token never rides an address, which DI30 already refuses.
- **Backlog rows this task changes the ground under,** each by its number in `tasks/roadmap-backlog.md`. RM378 is the upstream fix whose arrival deletes the steps of DI26 and DI32. RM76 is likelier to show, and RM215 gains a second way in, as § *Beyond this task* and C4 say. RM237 and row RM19 of the fast-follow file are partly met by `git reset`. RM379 and RM380 are ways to keep references out of a build's push.
- **No test is skipped for this task to un-skip, and it supersedes no file.**

## Current state

Built already:

- **The Workspace and its git client,** `new Workspace({ storage, git: createGitClient(), … })` in `#constructWorkspace`. Carried over. The client also has `git.cli({ argv, cwd })`, which is unused. It takes the arguments of a git command as a list, such as `['pull']`, and answers git's output and exit code. Its commands are most of git's everyday ones, `clone`, `pull` and `diff` among them.
- **A folder beside the workspace.** `DEV_SERVED_DIR`, `/dist-dev`, already sits outside `/workspace`. So the build box never serves it, `assertModelPath` never names it, and the workspace's git never commits it. The exec's sync still carries it into each build box, as its JSDoc says. The references' folder follows it.
- **The reserved mounts of `read_file`,** `.platform/` and `.universe/`. Adapted: one more mount answers from the references.
- **`assertModelPath`.** Adapted: it gains git's folder rule (DI28). It already refuses a write to a path whose first segment starts with a dot, so the file tools cannot write under the new mount.
- **The loop's tools,** `CODEGEN_TOOLS` in `apps/nebula/src/codegen-loop.ts` and `LOOP_TOOL_ENTRIES` in `galaxy.ts`. Adapted: a few tools are added, and each is a thin wrapper over a Galaxy method, as the others are. The new methods have no `@mesh()`, as `buildForTurn`, `invite` and `runInTab` have none (D13).
- **The files task's picture functions,** in `apps/nebula/src/attachments.ts`. `picturePart` turns a picture's bytes and type into the part a model call sends. `ATTACHMENT_PICTURE_LIMIT`, 3.75 MiB, is the most a picture may weigh, and `tooLargeToShow` is the line a larger one gets. Carried over. `StoredImagePart` is how a turn keeps a picture: the id of a file in R2, never the bytes. Adapted: a picture in a clone has no such id (DI31).
- **The workspace, as the model's memory.** The model writes what it wants a later turn to know into files there, and the app's `AGENTS.md` is in every turn's prompt. Carried over.
- **The platform guidance,** `apps/nebula/platform/AGENTS.md`. Adapted: it gains what DI10 says.

Missing: everything § *Objective* describes.

## Design intent

### What a reference is

- **DI1. A reference is a copy of something from outside Lumenize, and a clone of a git repo is the only kind this task builds.** Its name is the folder the model cloned it into, such as `gigikaizen`, and it is the reference's name in the model's paths. An app can have several. The model edits no file in one: `write_file` and `edit_file` refuse the mount, and only a git command moves a reference. A commit the model makes there turns a later pull into a merge once the owner has pushed too, and `remove_reference` deletes it with the folder.
- **DI2. Every reference lives under one folder in the Galaxy's own file system, beside the workspace.** The folder is `/references`, next to `/workspace` and `/dist-dev`, and Jennifer's clone is `/references/gigikaizen`. It is outside the workspace on purpose. The build box serves `/workspace` only, so no build reads a clone under `/references` and no built app ships one. The exec's sync still carries every file of the Galaxy's file system into each build box, a reference's included (D14). A clone into the workspace, such as `git clone <url>` with no folder, is in every build, and the model sees it in `list_files`. The folders there are the list of references, and each clone's own git config holds its address. So the Galaxy stores nothing else about them.

### What the model's tools do

- **DI28. One function checks every path a tool is given, and maps the mount** (Larry, 2026-12-21). It lives beside `assertModelPath`, which gains the reservation of `.references/`, as `.claude/rules/studio-guidance.md` § *Naming the model sees* requires. `read_file`, `list_files`, `grep`, `remove_reference` and the git tool all call it. A relative path is a path in the workspace, and `.references/<name>/…` maps to `/references/<name>/…`. An absolute path or a `..` segment is refused, as the file tools already refuse them. Without the function, git would join a relative `-C` onto the workspace and take an absolute one as given (`parseGlobalOptions` and `resolveDir` in `@cloudflare/computer`).
  - **Git's folders.** `-C` names where git runs, and the folder of a `clone` or an `init` names where it writes. That folder is the command's second argument that is not an option for a `clone`, and the first for an `init`. A `clone` with no folder takes its name from the address, as git does, so `git clone https://host/.platform` is checked as `.platform`. The function first joins the folder onto `-C`, as git does, and then checks both. So `git -C .references/a init .references/b` makes `/references/a/.references/b`. Each has to be a path `write_file` may write, the workspace's root for `-C`, or `/references/<name>` or a folder inside it. So `git -C .references/gigikaizen pull` runs in Jennifer's clone, and `git clone <url> .references/gigikaizen` makes it. A folder of `.platform/x`, `.nebula/x` or `/dist-dev/x` answers an error, so no `clone` or `init` is aimed where a build or the platform writes. A pull or a checkout still writes any path its commit holds, as in any git.
  - **`.` and empty segments.** The function drops them before it checks, so `.references/.` is the mount and never a reference. `git -C . status` runs in the workspace.
  - **A link inside a clone.** A repo may hold a symbolic link, and the file system follows one that leads out of the clone. The function checks the path as written and not where a link leads. So a link can carry a `clone` or an `init` to a folder it could not name, such as one in `/dist-dev`, which the next build prunes.
  - **`.git/`.** `read_file('.references/gigikaizen/.git/HEAD')` answers, as a read of the workspace's `.git/` does. `grep` and `list_files` leave every `.git/` out of their matches and counts, where it is only noise.
- **DI22. `remove_reference(name)` deletes a reference's folder.** It serves every kind. No tool of the model's deletes a folder, and no git command removes a clone with its `.git/`. Its `name` is one folder under `/references`, such as `gigikaizen`, checked by DI28's function, so `remove_reference('../workspace')` answers an error. So does `remove_reference('.')`, which would otherwise delete every reference.
- **DI23. `git(args)` runs a git command, in the workspace or in a reference.** It takes the arguments of a git command and answers git's own output and exit code. `args` is a list of strings, as `git.cli`'s `argv` is, so the tool parses no quoting. It runs in the workspace, and in a reference with `-C` (DI28): `git -C .references/gigikaizen pull`, then `git -C .references/gigikaizen diff --name-status HEAD~1`. In the workspace, `git log -n 5` and `git diff HEAD~1 -- src/App.vue` show the model its own history. A reference is a clone into `.references/` (DI28): `git clone --depth 1 https://github.com/jmaccherone/gigikaizen .references/gigikaizen`. `--branch docs/gigi-kaizen-design` clones a branch other than the default, and the argument after the address names the folder, as in any `git clone`. A failure answers git's own error, such as `HTTP Error: 401 Unauthorized`. The commands are the ones `git.cli` supports, push included (D12).
- **DI29. A commit through the git tool names the person whose post the turn took up.** The tool passes the turn's claims to git as `GIT_AUTHOR_*` and `GIT_COMMITTER_*`, built by `commitIdentities` as `writeSource` does. So a commit, and a merge a pull makes, each name the poster, with the agent as committer. An `--author` the model passes wins, as in any git, and the turn's record still holds the claims the call ran under. `git.cli` takes the names in its `env`, and `commit`, `merge` and `pull` each use them (run in Node on 2026-12-21). `stash` does not, and fails with git's own error for want of a name.
  - **The platform's own commit names itself.** `git config user.name` is open to the model, and git prefers it over the client's default. So `#readOntology` passes `GIT_AUTHOR` when it commits the platform's types, and no person's name lands on that commit.
  - **A call an eviction cuts off records its claims too.** Today such a call is recorded with an error alone, though it may have run. The loop records the claims on the turn's row beside that error, for every tool ([ADR-016](../../docs/adr/016-record-the-acting-principal.md)).
- **DI30. The git tool refuses an address that carries a user or a token** (Larry, 2026-12-21). It checks every argument of every command, and refuses one that is an address with a user in it, such as `https://x:<token>@github.com/jmaccherone/gigikaizen`. A list of the commands that take an address would miss one: `git config remote.origin.url <address>` stores it as `git remote add` does. The refusal says that a private repo comes with RM377, that a token never goes in the chat, and that the person should revoke this one. It does not repeat the address. Without it the client would use the token for every command (`extractAuthFromUrl` in `@cloudflare/computer`), and a clone would write it into its `.git/config`, which `read_file` reads. The refusal keeps the token off the network and out of that file. It does not keep it out of the chat: the token is already in the person's post, and in the call's arguments, which a round stores before the call runs. It stays there, and revoking it is the fix (D21).
- **DI32. A clone into a folder that holds anything is refused, as git refuses it** (Claude, 2026-12-21). The error is git's own: `destination path '.references/gigikaizen' already exists and is not an empty directory`. The client has no such check, and a clone that fails deletes the `.git/` of the folder it was given. Run in Node on 2026-12-21, `git clone <private address> ./` answered `401 Unauthorized` and deleted the workspace's whole history. So this check is what makes DI25's "every commit stays in the store" true. It goes when a version of `@cloudflare/computer` we run has it.
- **DI33. The scaffold gains a `.gitignore` that names `dist/` and `.nebula/`** (Claude, 2026-12-21). Without one, `git status` lists every built file, `git add -A` commits them, and `git clean -fd` removes them. With one, this client's `status`, `add -A` and `clean -fd` each leave both folders alone (run in Node on 2026-12-21). An app made before this build has no such file until the wipe, and C9 says that costs it nothing but noise.
- **DI34. What `git`, `grep` and `list_files` print is cut at 256 KiB, with a line that says so** (D19). The limit is there for the rare huge output. A plain `git log` of the Lumenize repo prints 3.35 MB, about 840,000 tokens, and the model's window holds 1,048,576. `grep` answers a matching line whole, so one match in a minified script can answer the whole script. The added line gives the full length and says to ask for less, such as with `-n` or a narrower path. The output is kept in the round itself, as `run_in_tab`'s value is. A round is one row of at most 8 MB that holds the results of all its calls, so about 30 outputs of full length fit in one.
- **D11. A reference is cloned shallow unless the model means to read its history** (Larry, 2026-12-21). The git tool's description says to clone one as `git clone --depth 1 <url> .references/<name>`, and why, and nothing else says it: a full clone keeps every earlier version of every picture, so the history is worth its size only when the model means to read it.
- **DI25. Git is not confined, in the workspace or in a reference** (Larry, 2026-12-21). In the workspace the model can move the head, such as with `git reset --hard <commit>` to go back a few edits. It picks the commit from `git log`, since a build may add a commit of its own for the platform's types. That is as safe as a write: every commit stays in the store (DI32), and each turn's record names the commit the turn started from. In a reference the same commands run: a checkout of another branch, a reset, a commit (DI1).
- **C7. Nothing the Galaxy keeps assumes that the workspace's head only moves forward.** Checked by reading in Stage 2, 2026-12-21. `headCommit` reads the latest commit to label a turn, before the turn's first model call. `catFile` reads an earlier version by its id, which a moved head leaves in the store. The ontology's version is a hash of the files in `src/ontology/` as they stand, so it follows them wherever the head is. `.dev` compares versions for equality only, so an earlier one installs as a new one does. A build after a reset may commit the platform's types again, on top of the commit it was reset to. A scenario resets the head and builds. A reference needs no such claim. Its head is kept in its own clone, and no record of the Galaxy's names a commit of a reference (DI2).
- **C9. A `git clean -fd` in the workspace costs the next build nothing.** Checked by reading in Stage 2, 2026-12-21. In an app with no `.gitignore` it removes `dist/` and `.nebula/ontology-row.json`. The build job writes `dist/` whole each time, and `.dev` serves its own copy in `/dist-dev`. The landing reads the row only when the job was asked to compile one, and the job has then just written it. An app with DI33's `.gitignore` keeps both.
- **C10. What a reference costs a build, measured deployed.** The build times its build box's first exec with no reference, with a shallow clone of `adam-p/markdown-here` (457 files, 15 MB), and with a full clone of it. Jennifer's repo may still be private then, and the fixture is too small to show a cost. It records the time, and the entries and bytes the push sent, which the push's span (`workspace.sync.pushed`) and its progress report. The result is recorded and accepted for pre-alpha, whatever it is (D14).
- **DI26. The tool corrects the commands that fail without saying so.** Each correction lives in one place, labelled `TEMP → target=@cloudflare/computer fix (RM378)`, and goes when a version we run has the fix.
  - **`diff` with a name git cannot resolve.** The client answers nothing, with exit code 0, for a short id such as `76a6478` (C6). It does the same for a misspelled branch, and for a path given with no `--` before it. So the tool resolves each commit `diff` is given through `rev-parse` first, and answers an error for one that does not resolve.
  - **`reset` with a commit and no `--hard`.** The client leaves the head where it was and answers exit code 0, whether the id is short or full. So the tool answers an error that says this git moves the head only with `--hard`. `git reset` and `git reset -- <path>` still unstage.
  - **A command that says why it failed needs no correction.** `reset --hard`, `log`, `show` and `checkout` each answer `Could not find 76a6478` for a short id and change nothing, and `rev-parse` gives the model the full one (run in Node on 2026-12-21). Our own prompt prints a short id of each turn's commit (`renderHistoryBundle` in `codegen-loop.ts`), so it prints the full one instead.
- **D7. The model pulls whenever it sees fit, such as when the user-developer says the repo has been updated** (Larry, 2026-12-21). It reads a reference when a request bears on it, as it decides about any other file. So the Galaxy pulls nothing on its own, and no prompt lists a reference's files.
- **D1. Whoever passes the chat floor, `write` at the `messages` node (`requireChatFloor`), may have the model run the tools this task adds** (was Q1; Larry, 2026-12-21). Each tool runs under the claims of the post its turn took up, as every loop tool does. So the Galaxy's orgTree gates them through the same check as a post ([ADR-025](../../docs/adr/025-fine-grained-access-is-the-orgtree.md)).
- **C4. A reference's folder is written by these tools, one call at a time.** One turn runs at a time, behind `#turnInFlight`, and the loop runs a round's tool calls one after another. So no read of a reference overlaps a clone or a pull of it within a turn. This task accepts the gaps below.
  - **A host that never answers.** The client's `fetch` has no timeout, so such a clone holds its turn until the turn's 14-minute deadline. The next turn may then start while the old clone still writes. A `remove_reference` and a fresh clone repair it.
  - **A direct write beside a `git reset --hard`.** A `writeSource` or `keepAttachment` from a client does not wait on `#turnInFlight`, and each awaits between its write and its commit. So a reset that lands in between drops the write, though the call answered that it succeeded. Studio's own pages call neither, and only tests and scenarios do. It sits beside `tasks/roadmap-backlog.md`, row RM215, which records the same race between a direct write and a build's commit.
- **C6. `git.cli` clones, pulls and says what changed.** Run deployed on 2026-12-21 (`experiments/experiment-git-clone-in-do/RESULTS.md`), against `lumenize/experiment-reference-fixture`. A shallow clone, a push of one commit to the repo, then `pull` took 0.4 s and brought the commit. `diff --name-status HEAD~1` then listed the file changed, the file added and the file removed. A clone of Jennifer's private repo answered `HTTP Error: 401 Unauthorized`. A second deployed run, `/shallowdiff`, cloned a branch other than the default through the client's own `clone`. One branch it cloned has a slash in its name. In Node on 2026-12-21, a `pull` in a shallow clone of such a branch brought its new commit. A pull fails when the owner has pointed a symbolic link somewhere else, and so does every later one, so the model has to remove the reference and clone again.

### How the model reads it

- **DI8. The model reads a reference through `read_file`, under one mount for all of them (DI28).** `.references/gigikaizen/docs/gigi-kaizen/vision/06-seasonal-archetypes.md` reads that file of Jennifer's clone. A Markdown, text or HTML file answers as it is. A path under a clone's `.git/` answers too (DI28). The file tools' write rule refuses the mount, since its first segment starts with a dot.
- **DI18. A new tool lists a folder.** `list_files(path)` answers one folder's entries: each file with its size, and each folder with the number of files beneath it. `list_files('.references')` answers each reference. `list_files('.references/gigikaizen')` answers `docs/` with 39 files and `GigiKaizen/` with 79, among others. So the model sees what a repo holds before it opens anything, and a folder of Bootstrap files costs one line. A symbolic link is listed as `name -> target` and never followed. `list_files('.references')` answers an empty list in an app that has cloned nothing. It serves the workspace too, where the model today knows only the paths it remembers writing (B5).
- **DI27. A new tool, `grep`, searches files.** `grep(pattern, path)` answers each matching line with its file and line number. Its name is the one the model already knows the job by (Larry, 2026-12-21). `grep('archetype', '.references/gigikaizen/docs')` finds where Jennifer's book uses the word. It calls `fs.grep`, a method the Workspace already has, which takes a plain string or a regular expression, and a limit on the matches. It serves the workspace too (B6). The tool leaves out every `.git/` folder (DI28), and every file that is not text, since `fs.grep` searches both. It leaves them out before the limit counts a match, or `.git/` could use up the limit and hide the real matches.
- **C8. `fs.grep` searches a clone that sits outside `/workspace`.** Run deployed on 2026-12-21 (`experiments/experiment-git-clone-in-do/RESULTS.md`). A plain string found 23 lines in a clone of `adam-p/markdown-here`, 457 files, each with its path and line number. A regular expression, `^#+ `, found the heading of each chapter in the fixture. A search for `chapter` also answered the raw bytes of `.git/index`, and a search for `PNG` answered the first line of a picture.
- **DI9. A picture answers as an image.** `read_file` on a `.png`, `.jpg`, `.jpeg`, `.gif` or `.webp` under the mount hands the bytes to the files task's `picturePart`, which returns an image part. An `.svg` answers as text. The picture's type comes from its first bytes, through `sniffImage` in `profile-pictures.ts`, and not from its name. A picture sent under the wrong type can fail the whole request to the model, as D2 says of one too large. A file whose bytes are no picture's answers an error that says so. A Git LFS pointer is one of these, and its error says the picture is kept in LFS and has to be an ordinary file, since the bytes never arrived.
- **DI31. A turn keeps a picture it read from a reference as a blob in the workspace's git store.** `read_file` keeps a text file's content that way today, and the round records the blob's id. A later request of the same turn sends the picture again, and by then a pull may have changed the file or `remove_reference` deleted it. So the turn reads the blob, never the path. `StoredImagePart` holds a file's id in R2 today, and it gains a second form that holds a blob's id. `writeBlob` and `readBlob` take and answer text, so each gains a form for bytes, which the git client's `hashObject` and `catFile` already handle. As with an attached picture, the image follows the round's results in a user message, since a tool's result is text.
- **D2. A clone takes every file whatever its size, and a picture too large for the model is refused when the model opens it** (was Q3; Larry, 2026-12-21). The bound is the files task's `ATTACHMENT_PICTURE_LIMIT`, 3.75 MiB. `read_file` answers an error with the picture's size, and the model deals with it then, such as by asking for a smaller copy. The tool has to refuse it there: a picture sent past a lane's limit fails the whole request to the model, and the model would never see why. The pictures of one turn together have a limit as well (D22).
- **DI35. `read_file` cuts a long text file, and takes an `offset` to read on from** (D20). It answers at most 256 KiB, the limit DI34 sets, which is about 65,000 tokens. The limit is a constant of its own, and an attached text file keeps `ATTACHMENT_TEXT_LIMIT`. Without a cut, a file longer than the model can hold fails its request, and the model never learns why.
  - **The offset is a line number, counted from 1.** `grep` answers a line number, so `read_file('.references/gigikaizen/data/log.csv', 4200)` opens the file at a line `grep` found. An offset past the end answers an error that gives the number of lines.
  - **The answer ends at a whole line, and says where it stopped.** Its last line reads `[lines 1 to 812 of 4200; read on with offset 813]`. A line that is longer than the limit by itself, as in a minified script, is cut inside the line, and the answer says that too.
  - **It holds for every text file `read_file` answers.** The longest file under `.platform/` is 135 KB, so those still answer whole. `edit_file` reads the file by its own path, so it still matches its anchor against the whole file.
- **DI10. The guidance says little.** It has these points, and each tool's description carries its own mechanics (`.claude/rules/studio-guidance.md`).
  - **What the mount is.** `.references/` holds the clones of repos from outside Lumenize. They are someone else's material, and the model reads them and does not edit them.
  - **Which spec wins.** Where a document under `docs/spec/` and a reference that holds the app's spec disagree, the reference wins, since a person is still editing it (the files task's D8). The files task's build left this line here (Larry, 2026-12-21). It goes beside that build's rule that a kept copy is the source of truth, in `AGENTS.md` § *Files a person attaches to a post*.
  - **What a later turn knows.** A later turn knows of a reference only what the workspace says. So the model writes down what it wants to remember about one, wherever in the workspace it keeps such things. A library it read once may need no note at all.

### What is stored

- **C5. Nothing here changes what is already stored,** an app's scaffold included (DI33), so the row's gate stays `deploy`. Each clone is new files in a Galaxy's file system. A picture the model reads is a new blob, and the second form of `StoredImagePart` only adds to what a turn's record may hold (DI31). A `Round` types a call's `result` as `unknown`, so the chat's types do not change.

## Constraints

- **[ADR-025](../../docs/adr/025-fine-grained-access-is-the-orgtree.md).** D1 is its case.
- **No git in `onStart`.** `Galaxy.onStart`'s JSDoc records why: a deletion constructs every Galaxy it tears down, and git's locks are shared by every Galaxy that runs in one Worker instance. A command the git tool runs, in the workspace or in a reference, runs only inside a turn's tool call.
- **`live.md`.** The scenario has the model add `lumenize/experiment-reference-fixture`, pushes a real commit to it, and has the model pull. Its last step has the model remove the reference, and checks that `/references` no longer holds it. A second scenario has the model reset the workspace's head and build, and checks that the build follows it, and that the next turn's record names the moved head (C7). A fixture that starts with the changed chapter already there cannot show that a pull works (`calibration.md` §13). The scenario's own push to the fixture needs a GitHub credential, which D16 names.
- **`.claude/rules/studio-guidance.md`.** It places DI10's sentences.
- **A deployed pass.** A clone fetches from another host under the deployed Worker's limits, which local `wrangler dev` does not have, and the experiment's first clones after a deploy failed once with `internal error`. The build's own scenarios run against `test-nebula` before it closes.

## Beyond this task

- **The model's undo is `git reset`.** `tasks/roadmap-pre-alpha-fast-follow.md`, row RM19, records an undo "once Studio has an undo". A user who asks for one now gets the model's reset, and the turn's record holds the call. RM19 decides whether that counts.
- **A fresh start is a reset to the workspace's first commit.** `tasks/roadmap-backlog.md`, row RM237, asks for a way to blank an app's source. The model can now do most of it when asked, and the row keeps its question of whether a fresh start wipes the data too.
- **More git in one Worker instance makes a known stall likelier.** `tasks/roadmap-backlog.md`, row RM76, records two Galaxies that ran git at once in one Worker instance, where one stopped. The git tool adds commands that write far more than a commit does, such as a clone. The fix belongs in `@cloudflare/computer`, and this task accepts the risk.
- **Keep the references out of a build's push** (`tasks/roadmap-backlog.md`, row RM379). C10 says what they cost. One way is a path limit on a backend's push in `@cloudflare/computer`, asked for upstream as package feedback and forked only if upstream declines. Another is to let several `@cloudflare/computer` Workspaces run in one Durable Object, each with its own prefix on its tables, so the references' Workspace has no backend. Today the tables have fixed names, such as `vfs_nodes`, so that is a package change too. Either builds the same thing, and which one is chosen there.
- **Build from Cloudflare Artifacts** (`tasks/roadmap-backlog.md`, row RM380). The Galaxy pushes only the workspace to Artifacts, and a build box restored from a container snapshot pulls it from there. The push then carries only what the build reads. It is worth building only if it gives more than this fix, since it moves the files over the network and is likely slower.
- **⚠️ Design consideration: a push to the owner's repo.** It needs a token that may write, and RM377's token only reads. It waits for a user who asks for one.
- **⚠️ Design consideration: another kind of reference.** A Google Doc or a folder in Drive would be a second kind, with its own way to copy and to see what changed. It gets a folder under `/references` and the same mount and list. So nothing the model learns here changes.
- **⚠️ Design consideration: a place in Studio that shows an app's references.** The chat is the only way in. A page that lists them waits for someone who looks for one.
- **⚠️ Design consideration: a picture from a reference as part of the app.** A drawing in the spec may belong in `src/assets/`. RM321 puts a picture into an app's source, and a tool that copies one from a reference would follow the files task's `keep_attachment`.
- **⚠️ Design consideration: a private repo.** Row RM377 adds a token. A token has to belong to the address it was given with, so a change of address drops it. Otherwise a collaborator could point a reference at a server of their own, and the next pull would send the owner's token there. Git is not confined, so `git config` can change a clone's address. It can also set `http.corsProxy`, which sends every request to another host with the address unchanged. RM377 keeps the address beside the token, outside the clone, and whatever adds the token checks the host the request goes to.
- **⚠️ Design consideration: a host other than GitHub.** The address is any `https` or `http` git remote. Only GitHub is run here.
- **⚠️ Design consideration: Git LFS.** DI9 tells the model a picture is missing. Fetching LFS objects is a second protocol, and it waits for a user whose repo needs it.

## Decisions

D1 and D2 are stated in § *Design intent* only. D7 and D11 are stated there too, and their rows here carry the rejected alternatives.

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D3 | The thing is a "reference", in `/references` and under the mount `.references/` (was Q2; Larry, 2026-12-21). | **"Repo folder", `/repo` and `.repo/`:** an app can have several, and a later kind may come from Google Docs. **"Reference copy" and `.reference-copies/`:** longer in every path the model types. **`.spec/`:** one character from `docs/spec/`, the workspace's home for a spec. |
| D5 | A reference is a public repo, and this task holds no token and takes none in an address (DI30) (was Q4, Q5 and Q6; Larry, 2026-12-21). Jennifer's repo stays private for the model's first clone, which answers `HTTP Error: 401 Unauthorized` (C6). She makes it public once the model has told her what to do (Larry, 2026-12-21). A private repo waits for `tasks/roadmap-pre-alpha-fast-follow.md`, row RM377, which builds with the rest of the outside-world work. | **A read-only token the Galaxy keeps:** it needs a place to type a secret and a way to store one encrypted, and the outside-world work designs both for an app's own keys. Building them here first would build them twice. |
| D6 | The model gets the whole repo (Larry, 2026-12-21). We learn from Jennifer's build how the model deals with the ASP.NET project beside her chapters. | **A clone limited to one folder:** it hides the question we want to watch the model answer. |
| D7 | The model pulls whenever it sees fit, such as when the user-developer says the repo has been updated, and reads a reference when a request bears on it (Larry, 2026-12-21). | **A fetch at the start of every turn, and a list of changed files in every prompt:** the first draft. Jennifer's repo will likely stop changing once she builds in Studio, so every turn would pay for a fetch and a list that say nothing. The model already decides which files to read. |
| D8 | A reference is cloned and pulled in the chat, by the model (Larry, 2026-12-21). | **A list of references in the app's settings:** a settings page built for one repo of one kind would not suit several repos or a second kind. |
| D9 | The model gets a `git` tool that takes any git command, and the guidance tells it little (Larry, 2026-12-21). Jennifer's repo is a test of what the model does with a large body of material, so each thing we do for the model is a thing we do not learn. Beside it stay `remove_reference`, since no tool deletes a clone with its `.git/` (DI22), and `list_files` and `grep`, which serve every folder, tracked or not. A clone goes into `/references` by its path (DI28). | **A tool named for each step,** with a `pull_reference` that lists changed files and a rule to note each reference in `AGENTS.md`: a second vocabulary for what the model already knows as git, and it decides for the model what to remember. **A `git` tool confined to reading, or to the references:** the confinement guarded the Galaxy's record of what was built, and that record does not need it (C7). **An `add_git_reference` tool that clones into the references:** with git's paths read by DI28, `git clone --depth 1 <url> .references/<name>` does the same in git's own words. |
| D10 | The pull check and the build's scenario use `lumenize/experiment-reference-fixture`, a public repo of a few Markdown files and a picture (was Q7; Larry, 2026-12-21). | **A repo under Larry's own account:** the org's repo is named `experiment-`, so it reads as a throwaway there. |
| D11 | The git tool's description tells the model to clone a reference with `--depth 1` unless it means to read the history, and only the description says why (Larry, 2026-12-21). | **Always shallow:** the first draft. It decides for the model that no history is ever worth reading. **A line of guidance in `AGENTS.md`:** the model needs the reason at the call, where the description already is. |
| D12 | `git push` stays open (Larry, 2026-12-21). A push to the owner's repo fails, since Studio holds no credential (D5). A push to an address that carries its own token, such as `https://x:<token>@github.com/them/repo`, is refused (DI30). A push to a host that takes one with no credential succeeds, and from the workspace it sends the app's history. The build box's open outbound access already lets a build send the same files out (`docs/vision/_ai-security.md`, its table of claims), so the exposure is not new. A push leaves from the Galaxy, not the build box, so it is a second way out beside the build box's. | **Refuse `push` until a task builds it:** one line, but it closes one path of several to the same files. |
| D13 | The Galaxy methods behind the new tools have no `@mesh()`, and the loop gates each one at the chat floor under the post's recorded claims, as it gates `build` (Claude, 2026-12-21). | **`@mesh(requireChatFloor)`, as `readSource`, `writeSource` and the files task's `readAttachment` and `keepAttachment` have:** any member at the chat floor could then run `git reset --hard` or a push straight from a client, and no turn's record would hold the call. Nothing in Studio needs that entry (D8). |
| D14 | Every build box receives the references in its push, and pre-alpha accepts the cost whatever C10 measures (Larry, 2026-12-21). The exec bracket of `@cloudflare/computer` pushes every file of the Galaxy's file system, and only the build box's serving is limited to `/workspace` (`experiments/fuse-bisect/RESULTS.md`). `/dist-dev` already pays the same cost. | **Store the references outside the Workspace:** git and the file tools would need a second file system. **A second Durable Object that holds the references:** every read of a reference would cost a hop. **Keep them out of the push now:** § *Beyond this task* holds the ways as potential backlog items. |
| D15 | A turn keeps a picture it read from a reference as a blob in the workspace's git store, as it keeps a text file it read (DI31) (Claude, 2026-12-21). The same bytes read twice are one blob. | **A copy in R2 under a new file id, as an attached picture is kept:** `StoredImagePart` would need no second form, but every read would store another copy, and nothing removes one before the Galaxy is deleted. **The path, read again for each request:** a pull or `remove_reference` later in the turn changes or removes what the model already saw. |
| D16 | The scenario pushes to the fixture with a token in `.dev.vars`, `GITHUB_FIXTURE_TOKEN` (Claude, 2026-12-21). It is a fine-grained token that may write the contents of `lumenize/experiment-reference-fixture` and nothing else. Each run works on a branch of its own, `run-<id>`, which it makes through GitHub's API and deletes at its end. So two runs never meet, and the fixture's default branch never changes. | **Larry's `gh` login:** it is on one machine, and it may write every repo he can. **A fixture that already holds the changed chapter:** it cannot show that a pull works (`calibration.md` §13). **A commit to the default branch each run:** two runs at once would each pull the other's commit. |
| D17 | The tool refuses a clone into a folder that holds anything (DI32) (Claude, 2026-12-21). It is the check git itself makes. | **Leave the client as it is:** a wrong address, the case we expect the model to meet first, then deletes the `.git/` of whatever folder it named. **Refuse only the workspace's root:** a second clone of Jennifer's repo with a mistyped address would still ruin the first. |
| D18 | The scaffold's `.gitignore` names `dist/` and `.nebula/` (DI33) (Claude, 2026-12-21). | **Refuse `add -A` and `clean`:** it confines git, which DI25 does not. **Leave the build's files untracked:** `git status` then lists every one, and a model that reads it commits them. |
| D19 | `git`, `grep` and `list_files` results are cut at 256 KiB and kept in the round (DI34) (Larry, 2026-12-21). | **20,000 characters, as `run_in_tab`'s value is cut:** the first draft. `git show` of 117 of the Lumenize repo's last 300 commits prints more, and 8 print more than 256 KiB. **1 MiB, with each output kept as a blob and its id in the round:** about seven outputs of 1 MiB would fill the round's row, so the limit needs the blob, and 256 KiB does without it. **No limit:** one `git log` of a long history ends the turn with an error the model never reads. |
| D20 | `read_file` cuts a text file at 256 KiB, the same limit as D19's, and takes an optional `offset` (DI35) (was Q8; Larry, 2026-12-21). The offset counts lines (Claude, 2026-12-21). | **64 KiB, as an attached text file is cut:** the first draft. Two of our own files under `.platform/` are longer, and the model reads them whole today. **No limit:** a file of several megabytes ends the turn, and the model never learns why, so it may open the file again. **A cut with no `offset`:** the rest of a long file could be read only through `grep`. **An offset in characters:** it could read on inside one very long line, but `grep` answers line numbers, and the model could not turn one into the other. |
| D21 | A refused token stays in the turn's record (was Q9; Larry, 2026-12-21). The refusal tells the person to revoke it (DI30), and RM377 gives a token a proper place. | **Strip it from the call before the round is stored:** the person's post and the turn's prompt still hold it, so the person has to revoke it anyway. **Strip it from the post too:** it means scanning every post for secrets and rewriting what a person wrote, which is a task of its own. |
| D22 | One turn is shown at most 12 MiB of pictures, those of its post and those it opens together (Larry, 2026-12-22). A picture past that answers an error, which tells the model to work from what it has seen and to name what it has not. A later turn can open the rest, since a request carries only its own turn's pictures. The number is Claude's. Workers AI refuses a request past 20 MiB, and 12 MiB of pictures is 16 once encoded, which leaves 4 for the conversation. | **No limit, as first built:** a turn that opened five large pictures ended on Workers AI's error, and the model never learned why. **14 MiB:** it leaves 1.3 MiB for the conversation, which a long turn can pass. **Leave out the oldest pictures of the turn to make room:** the model would answer from a picture its next request no longer holds, with nothing to say so. |

## Phases

Each phase ends with its own tests green and a commit. A `/live` scenario is the default tier (`live.md`). Which git command the model picks, and with which arguments, cannot be asked of the real model. So each refusal gates in the lane that scripts the model behind the real loop, as `apps/nebula/test/test-apps/baseline/attachment-tools.test.ts` does, and Phase 5's scenarios gate on what holds whatever the model chooses. A handle of this file, such as `DI28`, is turned into prose or a rule's name wherever a phase puts it in source (`workflow.md` § *Referring to things across files*).

1. **The model runs git, in the workspace and in a reference, and no `clone` or `init` is aimed where it should not write.** One function beside `assertModelPath` checks every path a tool is given and maps `.references/<name>/…` to `/references/<name>/…` (DI28). `assertModelPath` reserves `.references/`. The Galaxy gains a method that runs one git command through `git.cli`, with no `@mesh()` (D13). `LOOP_TOOL_ENTRIES` and `CODEGEN_TOOLS` gain `git`, and the loop gates it at the chat floor as it gates `build`. The method does these things before `git.cli` runs:
   - **It checks git's folders** (DI28), and hands git the mapped ones.
   - **It refuses a clone into a folder that holds anything** (DI32), with git's own words.
   - **It refuses an address that carries a user or a token** (DI30), in any argument of any command.
   - **It passes the turn's claims as git's identity** in `env` (DI29), built by `commitIdentities`.
   - **It corrects `diff` and `reset`** (DI26), in one place labelled `TEMP → target=@cloudflare/computer fix (RM378)`.

   The loop and the Galaxy change around it:
   - **The tool's arguments.** An interface in `TOOL_ARGS_TYPES`, an entry in `TOOL_ARG_TYPE`, regenerated validator seeds, and a new `TOOL_ARGS_BUNDLE_ID`. A missed id serves the old validator from a warm Worker, and no test sees it.
   - **The detector of a repeated call.** `git` joins `LOOP_DETECTOR_EXEMPT`, or a second `git status` ends the turn.
   - **Dispatch.** `write_file` is the `default:` case today and gets a case of its own. `mark_complete` is found by its position in `CODEGEN_TOOLS` and is found by its name instead.
   - **The result.** It is cut at DI34's limit. The step line names the subcommand and never the arguments.
   - **A call an eviction cut off** records the claims on the turn's row beside its error (DI29). `INTERRUPTED_CALL_ERROR` adds that a git command may have moved the head, so the model reads `git log -n 1` before it repeats one.
   - **The step limit's sentence.** `stepLimitFallback` says "I changed no files" after a turn that only ran `git reset --hard`. A git command in the workspace counts there as a write, unless it is one of the commands that only read, such as `log` or `status`.
   - **`#readOntology`** passes `GIT_AUTHOR` with its commit (DI29), and `renderHistoryBundle` prints the full commit id (DI26).
   - **The scaffold** gains `.gitignore` (DI33), through `gen-scaffold.mjs`, with its drift test.

   The tool's description carries its mechanics: `args` is a list, `-C .references/<name>` runs in a reference, a reference is cloned with `--depth 1` unless the model means to read its history (D11), and `remove_reference` deletes one.
   - **Success criteria (capable of failing):** a new file in the scripted lane, `git-tool.test.ts`, since each is a refusal or a result of one named command. The lane has no network, so a `clone` there fails whatever the tool does. Each criterion on a `clone` therefore asserts the refusal's own words, and `init` shows what was written.
     - `git log -n 1` in the workspace answers the commit the turn's last `write_file` made, with exit code 0. The same call again answers the same, and the turn goes on.
     - `git init .references/a` makes `/references/a/.git`, and `git -C .references/a status` answers from it. `git -C .references/missing status` answers git's own error. `git -C . status` answers from the workspace.
     - An `init` whose folder is `.platform/x`, `.nebula/x`, `/dist-dev/x`, `/references/x` written as an absolute path, or `../x` answers the refusal, and the folder does not exist afterward. A `clone` with each answers the same refusal, and so does `-C` with each.
     - `git clone https://host.invalid/.platform` and `git clone https://host.invalid/a .nebula/x --depth 1` answer the refusal.
     - `git -C .references/a init .references/b` makes `/references/a/.references/b`, and no `/references/b`.
     - `git clone https://host.invalid/a ./`, and the same into `.references/a`, answer that the folder is not empty. `git log` in each still answers its commits.
     - An address that carries `x:secret` answers the refusal that names RM377, in a table with a row for each of `clone`, `fetch`, `pull`, `push`, `remote add` and `config remote.origin.url`, and one row with `-C`. The refusal does not hold `secret`. No `.git/config` holds it, and the global `fetch`, which the client calls, is never called.
     - `git commit --amend -m x` in the workspace leaves a head commit whose author is the poster and whose committer is the agent. After `git config user.name Mallory` and an email, a build that commits the platform's types names Lumenize on that commit.
     - `git diff --name-status <short id>` answers `M\t<path>`, where the id is the commit before the one that changed that file. So does the form with two short ids. `git diff nosuch` answers an error.
     - `git reset <full id>` answers the error that names `--hard`, and the head has not moved.
     - After a build whose seam wrote `dist/` and the row, `git status --short` answers nothing, `git add -A` stages neither folder, and `git clean -fd` leaves both.
     - `git show` of a commit with more than 256 KiB of text answers the cut text and the line that gives the whole length.
     - A turn that ran only `git reset --hard <id>` and met the step limit does not say it changed no files.
     - A git call that a wake finds cut off is recorded with the poster's claims, in `turn-wake.test.ts`.
     - A poster whose `write` at `messages` was removed after posting gets the chat floor's refusal as the call's error, added to `source-chat-floor.test.ts`.
     - `apps/nebula/test/test-apps/dev-studio/galaxy-resource-surface.test.ts` holds that the new method has no `@mesh()`.
     - `write_file('.references/a/x.md', …)` and `edit_file` on the same path are refused, and nothing is written.
   - **Mutation note:** dropping the folder check lets `init .platform/x` make the folder. Checking the folder without joining it onto `-C` approves `/references/b`, which is not what git made. Reading the last argument as the folder reads `1` from `--depth 1` and passes `.nebula/x`. Dropping the check for a folder that holds anything loses the workspace's `.git/`. Checking addresses by a list of commands without `config` stores the token. Dropping the identity names Lumenize as the author of the amended commit. Dropping the resolution of `diff`'s commits answers nothing with exit code 0. Dropping the loop's chat-floor call lets the removed poster's command run.

2. **The model lists, searches and removes, and reads a reference's files.**
   - **`read_file`.** It gains the `.references/` mount, through Phase 1's function (DI8). It also gains the cut and the `offset` of DI35, for every text file. The cut goes in `read_file`'s own entry in `loopToolDeps` and never in `readSource`, which `edit_file` reads through. The blob a round keeps holds the text as the model was shown it, so a rebuilt turn repeats it. A reference's file is read by a Galaxy method of its own with no `@mesh()`, since `readSource` is `@mesh()`-decorated and `edit_file` reads through it too.
   - **The new tools.** `LOOP_TOOL_ENTRIES` and `CODEGEN_TOOLS` gain `list_files` (DI18), `grep` (DI27) and `remove_reference` (DI22), each over a Galaxy method with no `@mesh()`, gated at the chat floor. `list_files` and `grep` join `LOOP_DETECTOR_EXEMPT`, and their arguments join the validator as `git`'s did, with `read_file`'s `offset`. Their results are cut as `git`'s is (DI34).
   - **What they leave out.** `list_files` and `grep` leave every `.git/` out, `grep` through `fs.grep`'s own `exclude`. `grep` also leaves out every file that is not text, before the limit counts its matches.
   - **The words that go with them.** Each tool's description carries its own mechanics, and `read_file`'s names the mount, says what `offset` does, and no longer says a file is read whole. The JSDoc of `LOOP_TOOL_ENTRIES` and `.claude/rules/security.md` then state D13 as a property and list no names: a Galaxy entry that only a turn may run carries no `@mesh()`, and the loop checks the chat floor. They point at the surface test for the names.
   - **Success criteria (capable of failing):** in the scripted lane, `reference-tools.test.ts`. The lane's Galaxy writes a small clone's files under `/references/a` itself, since the lane has no network. That fixture is enough for a table of results and refusals, and Phase 5 reads a real clone.
     - `read_file('.references/a/chapters/01.md')` answers the file. `read_file('.references/a/.git/HEAD')` answers too. A missing file answers `no such file` with the model's path.
     - A text file of many lines, longer than 256 KiB, answers whole lines up to the limit and a last line that names the next offset. Reading on from each offset in turn gives back the whole file, with no line lost or repeated. A file in `src/` does the same. The rounds rebuilt from storage give the model the same text.
     - `edit_file` on that `src/` file changes an anchor that sits past the limit. An offset past the end answers an error with the number of lines. A file that is one line longer than the limit answers its first 256 KiB and says the line was cut.
     - `list_files('.references')` answers an empty list in a fresh app, and `a` once the fixture is there. `list_files('.references/a')` answers each file with its size and each folder with the count of files beneath it, and no `.git`. It lists the fixture's symbolic link as `name -> target`. A missing folder's error holds the path as the model wrote it.
     - `list_files('src')` answers the workspace's folder.
     - The fixture holds one drawn word in a chapter, in a text file under `.git/` and in the picture's bytes. `grep(<the word>, '.references/a')` answers the chapter's line alone, with its line number and its path as the model types it. As a control, `fs.grep` itself matches all three files. With more matches in `.git/` than the limit, the chapter's line still answers.
     - `remove_reference('a')` leaves no `/references/a`. `remove_reference` with `'../workspace'`, `'a/chapters'`, `'missing'`, `'.'`, `'./'` or `''` answers an error. A second reference and the workspace are whole afterward.
     - A poster whose `write` was removed is refused each of the tools, and the surface test holds that no new method has `@mesh()`.
   - **Mutation note:** counting `.git/` reds the counts of `list_files`. Answering `/references/a/…` paths reds the `grep` criterion, since the model could not pass them back. Dropping either filter answers the drawn word from `.git/` or the picture. Filtering after `fs.grep` answers finds no chapter line under the limit. Cutting in `readSource` makes `edit_file` miss the anchor past the limit. Counting the offset from 0 repeats a line or loses one. Joining `name` onto `/references` unchecked removes the workspace, or every reference for `'.'`.

3. **The model sees a picture in a reference, and a turn keeps what the model saw.** `read_file` on a `.png`, `.jpg`, `.jpeg`, `.gif` or `.webp` under the mount answers an image part through `picturePart` (DI9). The turn keeps the picture as a blob in the workspace's git store (DI31, D15): `writeBlob` and `readBlob` each gain a form for bytes, and `StoredImagePart` gains a form that holds a blob's id. `withPictureBytes` reads either form. These also hold what `read_file` answers as text today, and each learns of a picture: `LoopToolDeps.read_file`, `BlobStore`, `rebuildTurn` and `readOids`. The blob's id sits inside the result's `picture`, never at the result's own `oid`, where `readOids` would decode the bytes as text. The type comes from `sniffImage`. The image follows the round's results in a user message, as `read_attachment`'s does. A picture over `ATTACHMENT_PICTURE_LIMIT` answers an error with its size (D2), and a Git LFS pointer answers the error DI9 names. An `.svg` answers as text.
   - **Success criteria (capable of failing):** in the scripted lane, added to `reference-tools.test.ts`, with a real PNG in the fixture.
     - After `read_file` on the picture, the next request to the model carries an image part whose bytes are the file's.
     - The round's record holds the blob's id and the picture's media type, and no bytes.
     - After `read_file` on the picture and then `remove_reference('a')`, the request that follows still carries the same bytes. A turn rebuilt from its stored rounds carries them too.
     - The same bytes at two paths are one blob id. Different bytes at one path, read before and after a change, are two, and the next request carries each picture as it was read.
     - A picture one byte over the limit answers an error that states its size, and the next request carries no image part.
     - A file that begins `version https://git-lfs.github.com/spec/v1` under a `.png` name answers the LFS error. JPEG bytes named `.png` are sent as `image/jpeg`. A text file and an empty file named `.png` each answer an error, and the next request carries no image part. An `.svg` answers its text.
     - A `Round` read back by a client of the chat validates, so no chat type changed (C5).
   - **Mutation note:** reading the path again for each request reds the third criterion, with `no such file`. Storing the bytes through the text form corrupts them, and the first criterion's comparison fails. Dropping the size check sends the oversize image. Keying the blob by path makes two ids of one picture, and one of two. Taking the type from the name sends the JPEG as `image/png`.

4. **The platform guidance says what a reference is.** `apps/nebula/platform/AGENTS.md` gains DI10's points: what the mount is, which spec wins, in § *Files a person attaches to a post*, and what a later turn knows. That section says a kept copy is the source of truth from then on, and the phase rewords that sentence, since a reference wins over it. `apps/nebula/scripts/gen-platform.mjs` regenerates the embed, and the embed is committed. This phase comes after the tools, since it names them.
   - **Success criteria (capable of failing):**
     - `gen-platform.mjs --check` and `test/platform-embed-drift.test.ts` pass.
     - A test reads § *Files a person attaches to a post* from the embed and finds both `docs/spec/` and `.references/` in it.
   - **Mutation note:** editing `src/platform-embed.ts` by hand, or skipping the generator, reds the drift check. Leaving the new line out of the section reds the second.

5. **Scenarios show the real model clone, read, pull and remove, and build after a reset.** They are in `apps/nebula/harness/scenarios/` and the registry in `drive.ts`, and they run locally first. `.dev.vars.example` gains `GITHUB_FIXTURE_TOKEN` (D16). A helper under `harness/lib/` makes the run's branch of `lumenize/experiment-reference-fixture`, commits to it and deletes it, through GitHub's API. It names the missing key when `.dev.vars` lacks it. **Larry makes the token before this phase starts,** since no one else can make one for the `lumenize` organization.
   - **`model-pulls-a-reference`,** with `needsContainer = false`. The owner posts from Studio, and each post waits for the agent's reply.
     - **The model clones the run's branch and reads it.** The harness commits a chapter that holds a word drawn at random. The post gives the address and the branch, and asks for the word. The reply holds it. *Reds when the git tool is gone or the mount does not read.*
     - **The model sees a picture in the clone.** The branch holds a picture of a second drawn word, and the reply to a post that asks for it holds the word. *Reds when the picture answers as text.*
     - **The model pulls.** The harness commits a changed chapter with a third word, after the first reply. A post tells the model to run `git -C .references/<name> pull` and asks for the word now. The reply holds the third word. The turn's rounds hold a `pull` with exit code 0, and no `clone` or `remove_reference` since the first limb. *Reds when a pull brings nothing, even if the model clones again to find the word.*
     - **The model removes the reference.** A post asks for it. The turn's rounds hold a `remove_reference` call with no error, and a `list_files('.references')` the harness asks for through a last post answers no folder in the reply's rounds. *Reds when the folder stays.*
     - **Every git call ran under the poster's claims.** The rounds hold the `clone` and the `pull`, and each names the owner, with the agent as actor. *Reds when the loop runs a tool without the post's claims, or when either call is missing.*
   - **`reset-then-build`,** with `needsContainer = true`. It covers C7. The harness makes both edits itself through `writeSource`, whose answer names each commit, and builds after each with `buildNow`. The first edit changes the page's text. The second changes it again and adds a field to `src/ontology/types.d.ts`.
     - **A build follows a moved head, back to an earlier ontology version.** A post tells the model to run `git reset --hard` with the first edit's full commit id and then build. The rounds hold the reset with exit code 0 and a build whose `preview.refreshed` is true. `.dev` serves the first edit's text, and its page names the ontology version the first build landed. *Reds when anything the Galaxy or `.dev` keeps still holds to the second edit.*
     - **The next turn's record names the moved head.** A turn records its `sourceCommit` before its first model call, so the turn that resets still names the old one. A second post asks the model to run `git rev-parse HEAD` and change nothing. The reply's `sourceCommit` is the id that call answered, and not the second edit's. *Reds when the record is kept from before the reset.*
   - **Mutation note:** each limb's own red is beside it. A reply can hold a drawn word only by reading the file that holds it, so no limb passes on a model that guessed.
   - **The sweep.** `drive.ts all` runs once here, since `read_file` and the loop's tools are shared by scenarios this build did not write.

6. **Close-out: the deployed pass, and what a reference costs a build.** `bash apps/nebula/scripts/deploy-test.sh`, then both scenarios with `HARNESS_TARGET_URL`, counted only once the deploy's self-check matches `HEAD`. A clone leaves from the deployed Worker under its limits, which no local stack has.
   - **C10 is measured and recorded.** On `test-nebula`, the first exec of a build box is timed with no reference, with a shallow clone of `adam-p/markdown-here`, and with a full clone of it. The time, and the entries and bytes the push sent, are written under § *Build notes*. The result is accepted whatever it is (D14).
   - **Success criteria (capable of failing):**
     - Both scenarios pass deployed, and each captured the Worker's logs.
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue, or each new one is written up as a finding.
     - The source-handle grep of `workflow.md` § *Referring to things across files* prints nothing over the files this build changed.
     - `npm run type-check`, `npm run audit:do-http`, `npm run audit:act-readers` and `npm run audit:prose` pass.
     - RM376's row in `tasks/roadmap-pre-alpha.md` says built, and `.claude/rules/studio-guidance.md` § *Naming the model sees* names `.references/` among the reserved paths. In `tasks/roadmap-backlog.md`, RM378 gains the client's other faults this task met: `reset` without `--hard`, a failed clone that deletes an existing `.git/`, `clean` that ignores the path it is given, and a pull over a changed symbolic link. RM215 gains the `git reset` of C4.
   - **Mutation note:** a deploy that failed leaves the previous Worker up, and the scenarios would pass against it, so the pass waits on `Test worker live and matches HEAD`.

## Non-goals

- **A private repo, and any token.** `tasks/roadmap-pre-alpha-fast-follow.md`, row RM377.
- **A push that Studio helps with.** § *Beyond this task*.
- **Keeping references out of a build's push.** `tasks/roadmap-backlog.md`, rows RM379 and RM380.
- **A Studio page that lists references, another kind of reference, a host other than GitHub, and Git LFS.** § *Beyond this task* holds each.
- **A fix inside `@cloudflare/computer`.** `tasks/roadmap-backlog.md`, row RM378, and a bump of the package is its own work.
- **Guidance on how to read a large spec.** RM360 writes the plan of stages, and this task watches what the model does without one.

## Open questions

None. Q1 to Q9 are answered, and § *Decisions* and § *Design intent* hold the answers.

## Build notes

Each phase's findings are here. C10's measurement goes under Phase 6.

### Phase 1

- **Changed from the file: a command in a reference runs on a git client of its own.** The workspace's client lives as long as the Galaxy does, and it keeps every pack it has read. A clone's history is one pack, so several references could fill the 128 MB a Durable Object has. The client made for a reference ends with its command.
- **Changed from the file: a second `-C` is refused.** Git joins several. The client would run in the second one, which the tool had not checked.
- **Changed from the file: a git command warms the build box.** The first write of a turn wakes the box, so that a build that follows finds it up. A git command that wrote the workspace now does the same.
- **`attachmentText` shares the cut.** `firstBytes` in `apps/nebula/src/tool-output.ts` ends a cut at a whole character. `attachmentText` used to answer a U+FFFD where its cut split one. Its limit and its wording are as they were.
- **Edits outside the diff.**
  - `turnCallsSaying` in `apps/nebula/test/test-helpers.ts` replaces the same polling loop in `attachment-tools.test.ts` and `run-in-tab.test.ts`.
  - `WRITE_TOOLS` in `codegen-loop.ts` is the one list of the file tools that write.
- **`/simplify` on an untouched file** picked `apps/nebula/src/cast.ts`. It is 45 lines. I read it without the review agents, saw nothing to change, and made no edit.
- **Close-out candidates, not built.**
  - Each update of a round rewrites the whole round, and Resources keeps every version. A round of several long git outputs therefore stores each one again for every call after it. Keeping the output in the round was decided (D19), so this is a cost to know and no defect.
  - The chat floor is asked for by each source tool's wrapper in `#runFromRow`. A map with the floor as the default, and the few exceptions named, would leave no wrapper to forget.
- **Retro.**
  - Two tests outside the files the phase touched list the loop's tools by name, `waiting-posts.test.ts` and `chat-trigger.test.ts`. A grep for `run_in_tab', 'mark_complete'` finds them.
  - The client answers exit code 1 where git answers 128, both for a missing `-C` folder and for a clone that fails.
  - The client's `status --short` prints an untracked file as ` ? name`, where git prints `?? name`.
- **Runs.**
  - `npm test` in `apps/nebula` passed: 1900 tests, with 2 skipped.
  - `/live` ran by name, and each scenario passed on its first run. `rounds-as-they-land`, `deploy-cuts-a-turn` and `refusal-reaches-the-model` cover what a turn records of a call. `model-sees-a-file` covers `attachmentText`. `build-box` covers the scaffold's new `.gitignore`.
- **Mutations.** Each was caught by the assertion it aims at.
  - In `git-tool.test.ts`, on the folders:
    - every command run at the root, and no folder check at all
    - the last argument read as the folder, `--depth`'s value read as one, and what follows `--` ignored
    - no name taken from the address, and the folder not joined onto `-C`
    - a second `-C` let through, and the mount itself let through
    - no check for a folder that holds anything, and `.references/` not reserved for `write_file`
  - In `git-tool.test.ts`, on what a command carries and answers:
    - the address check skipped for `config`, blind to a user that holds a space, blind to an address inside a longer argument, and widened to any `@`
    - the author dropped, the committer dropped, and the platform commit's identity dropped
    - `diff` left to the client, `reset` left to the client, and `reset --hard` refused
    - the output uncut, and `git` out of the detector's exemptions
  - In `tool-output.test.ts`: a cut that splits a character, and a length counted in characters.
  - In `ontology-landing.test.ts`: git never counted as a write, a reading command counted, a failed one counted, and one in a reference counted.
  - One each in `source-chat-floor.test.ts` (no floor for git), `turn-wake.test.ts` (no claims on a cut call), `history-bundle.test.ts` (a short commit id) and `galaxy-resource-surface.test.ts` (`@mesh()` on `runGit`).

### Phase 2

- **Changed from the file: `grep` searches file by file.** The file asked for `fs.grep`'s own `exclude`. `searchFiles` in `apps/nebula/src/file-tools.ts` lists the files first, with `.git/` excluded. It then checks that each one is text, and calls `fs.grep` on that file alone. `fs.grep` has no filter for a file that is not text, so one search over a folder would let a picture spend the limit.
- **Changed from the file: `grep` says when it stopped at its limit.** It answers 1000 matches when the model names no `limit`, and a last line says that there are more.
- **A text file is one with no NUL byte in its first 8000,** which is the test git itself makes. `read_file` refuses any other file under the mount, with an error that says so.
- **`file-tools.ts` is a new source file** and joins the `paths:` of `.claude/rules/studio-guidance.md` in Phase 6, with the ones Phase 1 made.
- **A bug the tests found.** The file system's error for a missing path reads `no such path`, which `noSuchFile` did not match, so the model would have read `/references/a/none.md`. `noSuchFile` and `readCast` now ask for the error's code.
- **Edits outside the diff.**
  - `LOOP_TOOLS` in `apps/nebula/harness/lib/turn-calls.ts` replaces a list written by hand in each of `waiting-posts-answered`, `post-edited-mid-turn` and `rounds-as-they-land`. Those lists lacked the new tools. `waiting-posts-answered` compares its count with Studio's marks, so a turn that called `git` would have failed it.
  - `answered` in `codegen-loop.ts` records a result as the tool answered it. `invite` uses it too.
- **`/simplify` on an untouched file** picked `apps/nebula/src/cast.ts` again, which Phase 1 had read. The next pick was `apps/nebula/src/index.ts`, a list of exports. I made no edit.
- **Close-out candidates, not built.**
  - Each page of a long file reads and splits the whole file. A 10 MB text file takes about 40 pages, and each reads all 10 MB.
  - `grep` has no limit on the bytes it collects before the cut. A search that matches many minified files holds each of their lines whole. DI34 keeps a matching line whole.
  - `list_files('.platform')` answers that there is no such folder, though `read_file` serves its files.
- **Retro.**
  - A mutation's test filter that matches no test passes, and `mutate.mjs` then calls the mutation a survivor. Check that the filter names a test before reading a survivor as a weak test.
  - Mutations ran in two copies of the tree at once, each made with `cp -c`, which shares the disk blocks. Each copy is a git repo of its own, so `mutate.mjs` keeps its state apart. This left the tree free for the suite.
- **Runs.**
  - `npm test` in `apps/nebula`: 1909 passed, 2 skipped, and one failed. The failure is in `query-holds-its-result.test.ts`, which this phase does not touch. It waits on one of two subscriptions and then compares both. Run alone, the file passed whole, so this is a flake under load.
  - `/live` ran by name, and each scenario passed on its first run. `waiting-posts-answered`, `post-edited-mid-turn` and `rounds-as-they-land` read `LOOP_TOOLS`. `studio-guidance-loop` and `closing-step` cover `read_file` and the longer list of tools.
- **Mutations.** Each was caught by the assertion it aims at.
  - In `reference-tools.test.ts`, on `read_file`: the mount read in the workspace, the error's code ignored, the offset named one line late, the offset not passed on, no check past the end, no check below 1, and no cut inside a line longer than the limit.
  - In `reference-tools.test.ts`, on `list_files`: `.git/` counted, `.git` listed, folders counted as files, a link followed, and an absent mount refused.
  - In `reference-tools.test.ts`, on `grep`: the file system's path answered, either filter dropped, the options dropped, a missing path answered with nothing, the answer uncut, and no line that says there are more.
  - In `reference-tools.test.ts`, on `remove_reference`: the name unchecked, a slash let through, and a missing one answered as removed.
  - In `reference-tools.test.ts`, on the detector: `list_files` or `grep` out of the exempt tools.
  - In `tool-output.test.ts`: the limit off by one line, and by one byte.
  - In `source-chat-floor.test.ts`: no floor for each new tool. In `galaxy-resource-surface.test.ts`: `@mesh()` on each new method.

### Phase 3

- **A picture is one the name says is a picture.** `readReferenceFile` in `apps/nebula/src/file-tools.ts` takes the name to pick the way it reads, and the first bytes to pick the type it sends. A file named as a picture whose bytes are not one answers an error, as DI9 asks.
- **Moved for Node.** The harness loads `codegen-loop.ts` in Node, which cannot load `cloudflare:workers`. `file-tools.ts` now imports `sniffImage`, whose module leads there. So `GREP_LIMIT` sits in `tool-output.ts` and `isMissing` in `model-paths.ts`, and `codegen-loop.ts` imports only types from `file-tools.ts`.
- **A client fault, for RM378.** The git client compares a file by its size and by whole seconds. A change of the same size, made in the same second as the last `add`, is not staged, and the next commit is empty. Git itself reads such a file again. A probe with the same two pictures staged the change after a wait of 1.1 seconds, and staged nothing without the wait.
- **Edits outside the diff.** `scripted-app.ts` now holds the one-pixel `PNG` and `images`, which `attachment-tools.test.ts` had to itself.
- **`/simplify` on an untouched file** picked `apps/nebula/src/platform-types.ts`. I made no edit.
- **Close-out candidate, not built.** A picture read twice in a turn is loaded and encoded once per read for each request, though both reads share one blob.
- **Retro.** A review of the diff asked for one wording for both oversize errors, and I took it. It dropped the picture's size, which this phase's criteria require. Reading the criteria again after `/simplify` caught it.
- **C5** holds through the tests' own reads. Each reads the turn's rounds back with a Client's query of the chat, at the chat's ontology version.
- **Runs.**
  - `npm test` in `apps/nebula`: 1914 passed, 2 skipped.
  - `/live` ran by name: `model-sees-a-file`, `rounds-as-they-land` and `deploy-cuts-a-turn` each passed on the first run. They cover an attached picture, the stored rounds, and a turn rebuilt from them. No scenario reads a picture in a reference until Phase 5.
- **Mutations,** each caught by the assertion it aims at, in `reference-tools.test.ts`.
  - On what is sent: the picture answered as text, its path read again for each request, and its bytes stored through the text form.
  - On the record: the blob's id at the result's own `oid`, and the blob keyed by its path.
  - On the type: taken from the name, a file that is no picture let through, and a pointer to LFS not named.
  - On which files are pictures: an `.svg` counted as one, a name left out, and the case of a name kept.
  - On the size: the limit off by one byte.

### Phase 4

- **The guidance has two homes in `apps/nebula/platform/AGENTS.md`.** § *Files a person attaches to a post* says which spec wins. A new section after it, § *References: repos from outside Lumenize*, says what `.references/` holds and what a later turn knows of it.
- **"The source of truth" is gone from the section on attached files.** It now says the kept copy is the one the model works from, and the next line says a reference wins over it.
- **`/simplify` was not run on the phase's own diff,** which is prose and one test. On an untouched file it picked `apps/nebula/src/platform-host.ts`, which routes and does nothing else. I made no edit.
- **Mutations.** The new test in `platform-embed-drift.test.ts` ran red against the embed as it was before the generator ran. That is both a skipped generator and a section with the line left out.
- **Runs.**
  - `npm test` in `apps/nebula`: 1915 passed, 2 skipped. It ran in a copy of the tree, while `/live` ran in the tree itself.
  - `/live` ran by name, and each scenario passed on its first run. `studio-guidance-loop`, `four-party-chat` and `first-app-built` are the ones `.claude/rules/studio-guidance.md` names for a change of guidance. `model-sees-a-file` covers the section on attached files.

### Phase 5

- **`model-pulls-a-reference` first ran against a git server on this machine.** `GITHUB_FIXTURE_TOKEN` was absent until 2026-12-22, so a stand-in took the place of `reference-fixture.ts` in a scratch copy. All its limbs passed on the first run there. Its runs against GitHub are under § *Phase 6*.
- **`reset-then-build` uses no browser.** It posts through a Client, since no limb looks at a page.
- **Shared by several scenarios now.**
  - `harness/lib/studio-chat.ts` opens an app's Studio and posts from it. `model-sees-a-file` moved onto it.
  - `harness/lib/limbs.ts` runs each limb and fails at the end with every one that failed.
  - `servedScript` in `harness/lib/own-app.ts` was a copy inside `dev-star-follows-the-build`.
- **The generated `worker-configuration.d.ts` files changed,** since `npm run types` reads its keys from `.dev.vars.example`. One of them also gained `BLOBS`, which an earlier task had left out.
- **The untouched file was `harness/scenarios/anyone-reads.ts`.** It held a copy of the loop in `limbs.ts`, and now uses that one.
- **Close-out candidates, not built.** About twenty scenarios write out the loop that `limbs.ts` holds. `chat-takes-files` opens Studio as `studio-chat.ts` does. A run stopped by a signal leaves its branch in the fixture repo.
- **Mutations,** each run live in the copy, and each caught by the limb it aims at.
  - In `model-pulls-a-reference`: every clone refused, a picture answered as an error, a pull run at the workspace's root, a removal that deletes nothing, and a git call recorded with no claims. I stopped the first of these once its limb had failed, since the model went on trying to clone.
  - In `reset-then-build`: a reset that answers 0 and moves nothing, and a `sourceCommit` kept from an earlier turn.

### The verifier panel's findings

The panel read Phases 1 to 5 on 2026-12-21, one verifier each. It passed Phases 1 to 4 with small findings, and failed Phase 5 on its first limb.

- **Fixed.**
  - **Phase 5's first limb could pass with the mount broken,** since the model can print a file through git itself. The post now asks for `read_file`, and the limb needs a read of the chapter under `.references/` that answered. The pull's limb needs the same.
  - **An option such as `--constructor` hid the folder from the check.** The client finds that name on its option table's prototype and takes the next argument as its value. So `git init --constructor foo .platform/x` made the folder, and a failed clone written that way deleted the workspace's `.git/`. The tool now refuses any option of `clone` or `init` that the client does not document.
  - **`git rm` answered exit code 0 and left the file on disk,** so the next build still read it. The tool now deletes the file, and answers an error for a path git does not track. This belongs in RM378's list too.
  - **A turn that only ran `git branch`, `remote`, `tag`, `config` or `fetch` said its changes were saved.** They leave every file as it was, and now count as reading.
  - **`grep` took a limit of 0 or -1** and answered that it had stopped with more to find. It is an error now.
  - **The platform guidance called the app's `AGENTS.md` "your only memory",** which works against DI10. It now says the file is the one given on every turn. A test covers both bullets of the section on references.
  - Comments that described a picture's record or its size limit wrongly, the count in a mutation comment, and the list of what `/live` needs in `.dev.vars`.
- **A test step had done nothing.** The test of whom a commit names ran `git rm` on the platform's types, which git does not track there before the first build. The client answered 0. The step now lists the tracked files instead.
- **Recorded, not changed.**
  - The criterion on a git call cut off by an eviction is met with a cut `build` call. The loop handles a cut call before it looks at the tool's name.
  - A commit message that starts with an address and holds a later `@` is refused as a credential. The client reads such an argument as an address with a user in it.
  - A `grep` fails when a build deletes a `dist/` file between the listing and the read. A repeat succeeds.
- **For the close-out: too many bytes of pictures ended a turn, and one picture with too many pixels still ends one on the alternate model.** Measured on 2026-12-22 on a local stack, with pictures in a reference, each under the 3.75 MiB limit.
  - **On Studio's model, the bytes were the fault, and D22's limit fixes it.** Four pictures of 3.53 MiB each passed, and a turn that opened five ended with Workers AI's error 8006, "wrapper body size limit". Requests padded to a chosen size then found the limit: 19.9 MiB passed and 20.1 MiB was refused. That was over REST. The deployed `AI` binding has the same limit (`experiments/experiment-ai-binding-errors/RESULTS.md`).
  - **On the alternate model, a side over 8000 pixels ends the turn, and still does.** The Messages API refused a picture of 9000 by 1200 and one of 10000 by 10000. Studio's model read the word in both. The alternate model took ten pictures of 3.53 MiB in one turn.
  - **The reply to such a failure said "Try again in a moment",** though the same request fails again, and it showed the provider's error to the person. This was older than the build, and Larry had it fixed here (§ *The reply when the model call fails*).
  - **A reply's record named Studio's model when the alternate one answered.** `codegen.model` was always `STUDIO_MODEL`, and only the `nebula.Galaxy.model` log line named the model that ran. This was older than the build too. Fixed on 2026-12-22: the record and the log both take `modelInUse`'s answer, in `apps/nebula/src/studio-model.ts`. Two mutations, each caught: the record ignoring the boot's choice, and the name without its effort.
- **Run after the fixes.** Both scenarios passed in the copy, `model-pulls-a-reference` against the git server on this machine. Two mutations ran live there. With a reference's text file made to answer an error, the first limb and the pull's limb failed on the missing read. With a git call recorded without claims, only the claims limb failed.
- **Mutations,** each caught: the option check dropped, the file left on disk, `--cached` ignored, an untracked path let through, the limit's two halves, and `branch` counted as a write. `gen-platform.mjs --check` went red on an embed edited by hand, and so did the new guidance test.

### The limit on a turn's pictures

Built on 2026-12-22 after the panel, from D22.

- **The count is worked out from the turn's stored rounds,** as the rest of a turn's state is. So a turn that a restart rebuilt has the same count. Each stored picture now holds its size in `bytes`. A picture stored before this has none, and its turn goes on with no limit, as it did.
- **Both tools and the post share one check,** `pastTurnLimit` in `apps/nebula/src/attachments.ts`. A smaller picture that still fits is shown after a larger one was refused.
- **With the real model, in a copy on a local stack.** The post asked for six pictures of 3.53 MiB in one go. The model saw three and got the error for the other three. Its reply described the three, named the rest, and said a later turn could open them. The next post asked for those, and the model saw all three.
- **A test that ran four pictures of 3.75 MiB through the test Galaxy was dropped.** The scripted model keeps each request it is sent in the Durable Object's key-value store, which refuses a value that large. The same case runs in `codegen-loop.test.ts`, against the loop itself.
- **The whole suite of `apps/nebula` passes,** 1924 tests with 2 skipped. That is the count before this change and the two tests it adds.
- **`/simplify` was not run,** since the change is one function and its three callers. I read the diff for the same things.
- **Mutations,** each caught:
  - On the count: a post's picture left out while its prompt is built, a post's pictures left out of the turn, and an opened picture left out.
  - On the check: dropped from `read_file`, dropped from `read_attachment`, and refusing a picture that fills the limit exactly.
  - On the size: the original measured in place of its display copy.

### The reply when the model call fails

Built on 2026-12-22 after the panel, on Larry's answer.

- **What a person saw.** The reply was *"I couldn't finish — the model call failed: Workers AI REST 400 at /client/v4/accounts/…. Try again in a moment."* The thought process showed the same error. When the model had written something before the call failed, the reply was that text alone, and nothing said the turn had stopped.
- **What a person sees now.** A line of ours follows whatever the model wrote, and no error text is shown. When the service did not answer, the line says to ask again in a moment. When it refused the request, the line says the same request may end the same way, and suggests asking for a smaller part of it. The error stays in our logs.
- **A deployed Worker calls the model through the `AI` binding, and only a local stack with a token uses REST.** I had this wrong when I put the question to Larry. So the account id was shown only on local stacks, and a person on a deployed Studio saw the binding's error, such as `8006: Invalid data for body`.
- **The two paths now share one handler,** `#modelResponse` in `apps/nebula/src/galaxy.ts`. The binding is asked for its raw response, which carries the HTTP status its Error leaves out.
- **So a deployed turn is now retried, which it was not.** A model that is out of capacity is asked twice more, as REST already did. A refused call on the binding is now logged with its whole body as well.
- **A refusal ends the turn as `model-refused`,** a stop of its own. It logs at error, so it raises a Workers Issue. A 408, a 429 or a 5xx still ends it as `error`.
- **Every other 4xx counts as a refusal,** a bad token included. The line's advice does not help there, and our own set-up is at fault.
- **Seen in a running stack,** in a scratch copy that called the binding. A real turn streamed its answer. A model id that does not exist gave the refused line at once. A made-up 429 gave the other line after two retries and 20 seconds. The next turn knew that the last one had stopped, and why.
- **RM59 was most likely the row Larry remembered,** and `c582b5e` had fixed it on 2026-10-14. Its lines are deleted.
- **`/simplify` was not run.** The change itself merged two copies of the retry and the refusal log into one.
- **The whole suite of `apps/nebula` passes,** 1931 tests with 2 skipped. That is the count before this change, its six tests, and one for the model's name in a reply's record.
- **Mutations,** each caught:
  - On the retry: none at all, a refused request retried, and 408, 429 and 5xx each left out.
  - On the kind of Error: a refusal thrown as an outage, an outage thrown as a refusal, and the loop ending both the same way.
  - On the log: the body cut short, the line dropped to debug, and the refusal kept out of the stops that raise an issue.
  - On the reply: one line for both, no line for an outage, and the raw error back in the thought process.
  - On the binding: the raw response not asked for.

### Phase 6

- **C10, measured on `test-nebula` on 2026-12-21,** at `3f2230f`. Every build gets a new build box, so each build below is that box's first exec. The time is the whole `buildNow` call, as a Client sees it. Each case ran three builds in a row, in one app, in the order of the table. The repo is `adam-p/markdown-here`.

  | What `/references` held | Files on disk | Build time | Entries pushed |
  |---|---|---|---|
  | Nothing | none | 7.6, 7.3, 7.4 s | 123, 133, 142 |
  | A shallow clone | 15.0 MB, and 4.1 MB in `.git/` | 8.0, 8.5, 8.9 s | 659, 668, 678 |
  | A full clone, the shallow one removed | 15.0 MB, and 18.1 MB in `.git/` | 9.4, 8.9, 9.4 s | 1193, 1203, 1212 |

  - **A shallow clone adds about 1 second to a build, and a full one about 2.** An earlier run that stopped before the full clone gave the same first two rows, within half a second.
  - **The bytes are not the push's own.** Neither the push's span nor the job's report carries bytes. The sizes come from cloning the same repo with git on a Mac.
  - **A removed reference still costs entries.** The full clone holds about as many files as the shallow one, yet the push grew by about 515 more. `@cloudflare/computer` pushes a delete record for each path that was ever removed, and a new box receives all of them. A record holds a path and no content. This belongs in RM379.
- **The deployed pass.** `deploy-test.sh` printed "Test worker live and matches HEAD" at `3f2230f`, run from the checkout `deployed-sweep.sh` keeps. `reset-then-build` and `model-sees-a-file` passed there on the first run. `model-pulls-a-reference` passed there on 2026-12-22, once the token was in, with the Worker still at `3f2230f`. A deployed run starts its capture of the Worker's logs before its first request, and keeps the file only when it fails.
- **For the close-out: a turn that ends destroys the build box a direct `buildNow` is using.** `#asRun` has done so since 2026-11-18, so it is no fault of this build. It cut off a build in the first measuring run, where the script asked for one while a turn ran. Studio's pages never call `buildNow`. RM391 holds what would fix it.
- **The closing sweep.** `drive.ts all` ran on the committed tree and took 73 minutes. It passed 104 of 108, with the two scenarios that redeploy the test Worker parked, as always. The four that failed:
  - `model-pulls-a-reference`, for want of the token.
  - `first-app-built` and `broadcast-120-subscribers`, while the Mac slept. The harness records no verdict for either.
  - `persona-tabs`, which never started. Cloudflare answered "Could not create remote preview session on your account" to the local server it boots.
- **The rerun of those four,** with nothing changed. `first-app-built`, `broadcast-120-subscribers` and `persona-tabs` passed. `persona-tabs` is a flake, since the harness had recorded its failure on this tree. `model-pulls-a-reference` failed again for want of the token.
- **`model-pulls-a-reference` against GitHub, on 2026-12-22.** It passed on its first run in each venue, 26 seconds locally and 46 deployed. The model cloned from `github.com`, and pulled a commit made through GitHub's API. Both runs deleted their branch, and no log holds the token. The harness calls the local pass a flake, since it had recorded a failure on this tree. It is none: the missing token was the cause. With it, 108 of the 108 scenarios a sweep runs have passed.
- **The phase's other criteria.**
  - `npm run type-check`, `audit:do-http` and `audit:act-readers` pass.
  - `npm run audit:prose` exits 1, since 20 files of the repo are over budget. None of them is a file this build changed, and that gate is judged by the diff (`.claude/rules/prose-voice.md` § *The budgets*).
  - The source-handle grep found one old handle, in the header and the title of `chat-trigger.test.ts`. Both are reworded, and the file passed again.
- **Workers Issues on `test-nebula` since the deploy:** no new kind. Those seen again date from 2026-12-17 or before. The run of 2026-12-22 raised only `galaxy-reset`, which every lease of a kept app raises.
- **The last closing sweep, on 2026-12-22 at `e56988a`.** `drive.ts all` passed 108 of 108 in one run of 69 minutes, with no rerun. The two scenarios that redeploy the test Worker were parked, as always. No file the sweep covers has changed since.
- **The last deployed pass, on 2026-12-22 at `e56988a`,** which holds every source change of the build. `deploy-test.sh` printed "Test worker live and matches HEAD". `model-pulls-a-reference`, `reset-then-build` and `model-sees-a-file` each passed on the first run, and no certificate was ordered.
  - **It ran the binding's raw response for real.** `test-nebula` has no `WORKERS_AI_TOKEN`, and its log holds 23 replies from the model.
  - **No model call failed there,** so the two lines a person reads after a failure have been seen only on a local stack.
  - **Workers Issues:** `galaxy-reset`, and the errors of old test apps whose tables predate the `latest` column. Each app the log names for them dates from October or November. `scripts/issues.mjs` lists those errors as standing, and now names `no such column: latest` too.

## Phase Retro

Larry went through it on 2026-12-22.

1. **What did we learn?**
   - The git client in `@cloudflare/computer` often answers exit code 0 for a command it did not carry out. `diff` with a short id, `reset` without `--hard`, `rm`, and a commit after a same-second change each do. RM378 holds the list.
   - The client looks an option up on a plain object, so a name from the object's prototype passes as an option. A check that reads arguments as the client does has to refuse what the client does not document.
   - A push to a build box carries a delete record for every path ever removed, so removing a reference does not shrink it.
2. **What did we struggle with?**
   - A model told to do one thing finds another way. With clones refused, it built the repo by hand from `remote add`, `fetch` and `cat-file`. A limb that read only the reply would have passed.
   - `drive.ts --list` loads the loop in Node, so a new import that leads to `cloudflare:workers` fails far from the line that added it.
   - The build waited on a token that only Larry could make.
   - Nobody had measured how large a request Studio's model takes. The first turn to open five large pictures found the limit, after the panel had passed the build.
   - Claude took the local stack's path to the model for the deployed one, and told Larry what users see from that. The secrets each Worker holds said otherwise, and listing their names is one command.
3. **Did any tests fail unexpectedly?**
   - `query-holds-its-result.test.ts` failed once under load and passed alone. It is a flake, and this build does not touch it.
   - A step of our own test had done nothing since Phase 1. It ran `git rm` on a file git did not track, and the client answered 0.
4. **Impact on follow-on work?**
   - RM378, RM379 and RM215 say what this build found.
   - RM391, RM392 and RM393 hold the candidates named under the phases above.
   - RM394 has local Studio call its model as deployed Studio does. Today a local sweep never runs the path users are on.
5. **Process changes,** made on 2026-12-22.
   - **One rule,** in `live-scenarios.md`: a limb about one tool checks that the tool was called and answered, beside what the reply says.
   - **Two code changes, which need no rule,** since each fails on its own and says why:
     - `scripts/mutate.mjs`: a run whose test filter matches no test gives no verdict. It used to say the mutation survived, which happened twice in this build.
     - `harness/lib/studio-chat.ts`: `post` refuses a text already posted. It finds a post by its text, so a repeated one returned the first one's reply in the measuring script.
