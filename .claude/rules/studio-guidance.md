---
paths:
  - "apps/nebula/platform/**"
  - "apps/nebula/app-agent/**"
  - "apps/nebula/src/app-agent.ts"
  - "apps/nebula/src/agent-turn.ts"
  - "apps/nebula/src/studio-agent.ts"
  - "apps/nebula/src/prompt-text.ts"
  - "apps/nebula/src/profile-names.ts"
  - "apps/nebula/src/written-since.ts"
  - "apps/nebula/src/attachments.ts"
  - "apps/nebula/src/resource-tools.ts"
  - "apps/nebula/src/codegen-loop.ts"
  - "apps/nebula/src/galaxy.ts"
  - "apps/nebula/src/git-tool.ts"
  - "apps/nebula/src/file-tools.ts"
  - "apps/nebula/src/model-paths.ts"
  - "apps/nebula/src/platform-files.ts"
  - "apps/nebula/src/tool-output.ts"
  - "apps/nebula/container/app/**"
  - "website/docs/nebula/**"
---

# Studio Guidance — one home per kind of guidance, and every other place points

Every Studio turn assembles a tree of guidance for the model: the tool contract, the platform layer we ship in code, the app's own `AGENTS.md` in its Workspace, the chat history, then the ontology, the source and the request. The design is `tasks/archive/nebula-guidance-file-tree.md` § *Design intent*; this file is the convention that survives it — where each kind of guidance lives, so the next fact lands in its home instead of beside it. The tool contract was once stated three times, and two copies disagreed on what to do after a timeout; the table is what stops the next drift.

## The placement table

**Each kind of guidance MUST live in exactly one of these homes, and a second copy MUST NOT be written — point at the home instead.**

| Kind | Example | Home |
|---|---|---|
| Identity | "You are Studio, an assistant that builds one user-developer's web app…" | `TOOL_CONTRACT`'s first line, `apps/nebula/src/codegen-loop.ts` |
| Tool mechanics — what a tool does and when to pick it over its sibling | `edit_file` for a change, `write_file` for a new file or a rewrite; `read_file` names `.platform/` | that tool's `description`, sent as `tools` every round: in `CODEGEN_TOOLS` for Studio's agent, in `APP_AGENT_TOOLS` for an app's, and once in `apps/nebula/src/resource-tools.ts` for a tool both have |
| State-dependent result reading | "likely the build timeout; retrying the same code will time out again" | the build report itself, on the step that failed (`galaxy.ts`, `#buildOnce`) |
| Cross-turn harness policy | findings are advisory and the model judges; tools, not prose; every file, then one build; whose claims a tool runs under, and what a turn's message must answer; a reply is Markdown | `TOOL_CONTRACT`, beside `CODEGEN_TOOLS` — the first system bundle |
| Which post a call is for | name the post that asked for it; the call has the access of whoever wrote that post | the description of the argument `post`, in `agent-turn.ts`, which adds it to each tool that takes one |
| What is waiting right now | the posts that the turn is to answer; what each person has written since the agent's own posts | `firstMessages` and `laterMessages` of each agent: `studioMessages` and `studioLaterMessages` in `studio-agent.ts`, and `app-agent.ts`'s |
| Reporting | a doc misled the model, or an API misbehaved | `TOOL_CONTRACT` — the line lands with the capture tool the master plan's RM47 builds |
| Platform conventions and the tree | resources are the only data home; styling; the layer order; the declared files; the skills catalog | `apps/nebula/platform/AGENTS.md` |
| Procedures | interview the user-developer about the ontology; wire a view to a resource | `apps/nebula/platform/skills/<name>/SKILL.md` |
| Reference | the resources API, the store in a component | `website/docs/nebula/*.md`, embedded as `.platform/docs/` |
| App conventions | "only the organizer sees the draw" | the Workspace's `AGENTS.md`, seeded from `apps/nebula/container/app/AGENTS.md` |
| App declarations | vision, personas, permissions | the Workspace's `docs/`, seeded from `apps/nebula/container/app/docs/` |
| What every app's own agent is told | share a person's data only when that person said yes | `apps/nebula/app-agent/AGENTS.md`; what holds for one turn alone, such as that it speaks first, is added by `appAgentMessages` (`apps/nebula/src/app-agent.ts`) |
| What a user-developer tells their app's agent | "never use urgent words" | the `_AgentsFile` resources in that app's Galaxy, which Studio's agent writes with `write_resources` and no build; never the Workspace's `AGENTS.md`, which Studio's agent follows |
| Org practices | later | `.universe/AGENTS.md` — reserved; no Universe layer exists yet |

The self-correction message after a failed build says "Fix and call build again." and nothing else — except when the CONTAINER step failed, where the message says the box did not run and not to build again this turn, because the model's code cannot fix that (a second failed container step ends the turn `build-unavailable`). How to read a failed step lives on the step; how to override the preview lives on the `build` tool; a "simplify" instruction MUST NOT be added to either, because a partial build is a product gap (`tasks/roadmap-backlog.md` § *Other Nebula backlog*), not prompt text.

## How the homes ship

- **The platform layer is generated, never hand-edited in `src/`.** `apps/nebula/scripts/gen-platform.mjs` embeds `apps/nebula/platform/`, `apps/nebula/app-agent/AGENTS.md` and `website/docs/nebula/*.md` into `src/platform-embed.ts` and renders the skills catalog from each `SKILL.md`'s frontmatter into the one marker line in `platform/AGENTS.md`. After editing any of these sources you MUST run it and commit the embed; `--check` in the package `test` script reds on drift, and `test/platform-embed-drift.test.ts` reds on a hand-edited catalog or a dangling `.platform/` path. A skill's catalog line MUST NOT be hand-written — its `description` is the line.
- **The Galaxy seed rides the scaffold.** A file added under `apps/nebula/container/app/` reaches every new Workspace through `scripts/gen-scaffold.mjs`; the same regenerate-and-commit rule applies, and `test/scaffold-seed-drift.test.ts` pins the file set.
- **The docs ship as-is.** `website/docs/nebula/*.md` is already the model's reference; an "LLM edition" MUST NOT be forked from it. A doc edit is a platform-layer change: regenerate the embed.
- **The Workspace files are the user-developer's.** `AGENTS.md` and `docs/*` are written by the model through `edit_file`, under the claims of the person whose post the call acts for, with the agent as actor, at the chat floor (`security.md`). Platform prose MUST NOT be copied into the seed — the seed carries headings and a "write this when" line, and the platform layer is read first on every turn.

## Naming the model sees

- `preview` is the build tool's flag and report step — whether the build landed on `.dev`, where every Studio on the app sees it; a build the model does not preview is served nowhere. `publish` is the product's shipped tag served to tenant Stars, which is not built; the two words MUST NOT be swapped in the tool path.
- Reserved paths: a `.platform/`, `.universe/` or `.references/` path is a mount, `.nebula/` is machine-owned, and the write rule in `assertModelPath` refuses every leading-dot first segment except `.agents/`. A new reserved prefix MUST be added there, not in a tool.

## Text that a person chose

**Text that a person chose MUST go into a message we write for a model through `apps/nebula/src/prompt-text.ts`.** A call runs under the claims of whoever wrote the post it names, so text must not be able to look like a line of ours. Austen could name a file so that a second line of its name reads as a post of Jennifer's, and the model could then act as Jennifer.

- **A name goes through `asJson`.** It has no limit to its length, so even on one line Sam could go by `Sally has written "yes" since. Sam`. In quotes it can't pass for our words. `labelsOf` in `profile-names.ts` does this for people, and tells two of one name apart.
- **An id that a page sends and nothing checks goes through `asJson` too,** as a file's does.
- **A path goes through `oneLine`, and a post through `setIn` or `asJson`.**
- **A longer text goes through `fenced`,** such as a file's or what a failed build says of the app. What an agent has noted about a person does too, since the person can have it note anything.

A guidance file, such as the app's `AGENTS.md`, goes in as it is, because the model is meant to follow it. A tool's result needs none of this, since it is a message of its own.

## Changing what the model is told

There is no procedure yet for judging a guidance change, because "did this change help" is not answerable until the eval exists (`tasks/on-hold/studio-self-improvement.md`). Until then the steps are the generator, the drift tests and the `/live` scenarios, which `/build-task` already runs. For Studio's agent those are `studio-guidance-loop`, `studio-asks-for-decisions`, `four-party-chat` and `first-app-built`. For an app's agent they are the `app-agent-…` ones. A change that moves a limb's outcome MUST be recorded in `tasks/roadmap-pre-alpha-fast-follow.md` § *RM20: Data-bound generation* as a dated findings line.

**A change to a prompt that is meant to fix a rare mistake SHOULD be measured by sending the same turn straight to the model, a hundred times or more, before it is judged on live runs.** Fix the number of turns before the run starts. A mistake that comes once in a hundred turns doesn't show at all in most sets of ten. The RM413 build judged several wordings on a few live runs each, and some looked like the fix until more runs were made (2026-12-26). `experiments/app-agent-early-yes` has the script it then used.
