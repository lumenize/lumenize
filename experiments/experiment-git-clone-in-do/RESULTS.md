# Does a clone of a spec repo fit inside a Durable Object?

**Yes.** Run 2026-12-20, deployed, for `tasks/roadmap-pre-alpha.md`, row RM376. A Durable Object cloned every repo below into its own SQLite storage with `@cloudflare/computer` 0.9.0's git client, the one a Galaxy already runs.

## What ran

`src/index.ts` is one Durable Object class. `GET /clone?name=<object>&repo=<owner/name>&depth=1` clones `https://github.com/<repo>.git` into `/spec`, walks the tree and reads the first bytes of the first picture. `GET /pull?name=<object>` pulls into an earlier clone. Each run used a fresh object.

## Results

The time is `curl`'s total for the request. A Durable Object's own clock stands still between I/O, so the `cloneMs` it reports is too low to use.

| Repo | Files | Working tree | Pictures | Storage used | Time |
|---|---|---|---|---|---|
| `sindresorhus/awesome` | 23 | 0.3 MB | 8 | 0.7 MB | 0.5 s |
| `jlevy/the-art-of-command-line` | 23 | 1.1 MB | 1 | 1.8 MB | 0.8 s |
| `adam-p/markdown-here` | 457 | 15 MB | 74 | 20 MB | 2.0 s |
| `github/explore` | 2,254 | 18 MB | 824 | 39 MB | 6.3 s |
| `mdn/learning-area` | 414 | 130 MB | 63 | 161 MB | 5.5 s |
| `microsoft/vscode-docs` | 9,379 | 56 MB | 6,600 | 96 MB | 23.4 s |

- **A picture arrives as its bytes.** The first picture read back with a PNG, JPEG or SVG header in every repo but the last.
- **A pull into `markdown-here`'s clone took 0.4 s** with nothing new to fetch.
- **A 130 MB tree, with one 27.6 MB file, cloned.** So the object's memory is no limit for a spec of Markdown and pictures.

## What to carry into the task file

- **Git LFS pictures do not arrive.** `vscode-docs` keeps pictures in LFS, and the first one read back as an LFS pointer, a small text file that starts `version`. A spec repo has to hold its pictures as ordinary files, or the Galaxy has to fetch LFS objects itself.
- **The first two clones after the deploy failed** with `internal error` from the runtime in under half a second, and the same repos cloned on the retry. Nothing was changed between them. It is recorded as a flake seen once, right after a first deploy.
- **A private repo is unchecked.** `clone` takes `headers`, and `pull` takes `headers` and `onAuth`, so a token has a place to go. No run here used one.
- **Storage is about the tree plus its pack.** A Galaxy's 10 GB holds any spec repo, and a clone at `depth: 1` keeps it near the tree's own size.

## A second run: what changed between two shallow commits

Run 2026-12-21, deployed, for a claim in `tasks/rm376-studio-clones-and-pulls-an-external-git-repo.md` § *Design intent*. `GET /shallowdiff?name=<object>&repo=<owner/name>&to=<ref>` clones the default branch at `depth: 1`, fetches `to` at `depth: 1`, sets the folder to it with `reset({ hard: true })`, and asks `diffSummary` for the files that differ.

- **The git client lists what changed between two commits of a shallow clone.** `adam-p/markdown-here`, from `master` to the tag `v2.15.0`, answered 50 files added, 42 modified and 4 deleted. GitHub's own compare of the two, in the other direction, says 4 added, 42 modified and 50 removed. The request took 5.5 s.
- **The folder moved with no merge.** After the reset, the folder's head was the fetched commit, and `status` listed nothing.
- **`clone` takes a branch as its `ref`, and no tag.** `ref: 'v2.15.0'` failed with `Could not find origin/v2.15.0`. `ref: 'css-update'` cloned that branch's head, and so did a branch with slashes in its name. `fetch` takes a tag as its `remoteRef`.
- **The earlier commit runs backward here.** The clone could not start at the tag, so the fetch went from the newer commit to the older. A fetch forward on one branch is the case a turn meets, and `pull` covered it in the first run.

## Cleanup

Delete the Worker `experiment-git-clone-in-do` from the dashboard, which removes its Durable Object namespace too.
