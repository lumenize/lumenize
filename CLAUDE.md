# Lumenize Project Context

**Lumenize is one brand.** It is a SaaS platform where solopreneurs and intrapreneurs agentically build products that are secure by default. Its **user-developers** (always this term — never "vibe-coder") are domain experts who may not be experienced coders. Opinionated where it matters, flexible where it counts; no foot-guns — even when we let you break a rule, you're loudly warned.

Four names, and each means one thing:

| Name | What it is | Where it lives |
|---|---|---|
| **Lumenize** | The brand, and the product as a whole: what a user-developer signs up for and what a tenant's app runs on | every user-facing word |
| **Lumenize Mesh** | The de✨light✨ful suite of MIT-licensed packages any developer can use on Cloudflare's Workers Development Platform, with particular focus on Durable Objects. Its foundation, `@lumenize/mesh`, is built on the scope tree the platform runs on: Universe, Galaxy and Star, the passage and dominion checks between them, and the auth that mints the tokens those checks read | `packages/` |
| **Lumenize Studio** | Where a user-developer builds: the chat, the preview, and the account and app pages | `apps/nebula-studio-ui`, and the Galaxy's agent loop |
| **Nebula** | The code name for the platform, in code and in these internal files. It is never user-facing | `apps/nebula`, `NebulaClient`, and the Resources plane it builds on (`@lumenize/resources`) |

- **"Lumenize" alone does not mean the packages.** Say "Lumenize Mesh", or "Mesh" for short. Older files use "Lumenize" for the packages.
- **"Studio" does not mean the platform.** Resources, the orgTree, hosts, sessions and the runtime under a generated app are Nebula, and a user knows them as Lumenize.
- **A part gets a "Lumenize {something}" name only when it is offered on its own,** as Mesh is.
- **Nebula's code and `@lumenize/resources` are `UNLICENSED` until external launch.**

Nebula is the **only app** and the packages' **first consumer** — building Nebula is dogfooding Mesh and friends. When Nebula code fights a package API (missing capability *or* awkward ergonomics), that's product feedback for the package: surface it (backlog item, or extend the package), don't quietly work around it in Nebula.
 
For Mesh and Nebula alike, the guiding principles are quality and great LLM DX. Prioritize clear patterns and guard against footguns. Security is on by default. Test coverage targets: Branch >80%, Statement >90%.

---

## Vocabulary — "standing guidance" vs "design intent"

**Standing guidance** = everything that reaches your session context from a source *other than* this conversation's prompts or the code you read for the task at hand. It is durable, applies until countermanded, and is loaded whether or not anyone asked for it. Concretely:

| Source | Holds |
|---|---|
| `CLAUDE.md` (this file) | the index, the vocabulary, project framing |
| `.claude/rules/*.md` | conventions — always-loaded ones, plus path-scoped ones for files you touch |
| `.claude/rules/calibration.md` | **known training biases and their corrections** — not conventions |
| `.claude/skills/*/SKILL.md` | multi-step procedures, loaded when invoked |
| `docs/adr/*.md` | repo-shaping commitments (full text in `/review-task`; one-liners always) |
| `docs/vision/*.md` | product strategy, **and** durable prose on how the product works; `/review-task` reads them and weights each by its frontmatter `status` (`docs/vision/_review-lens.md` § *Status convention*) |
| agent memory | durable facts about the user, project, and past decisions |
| JSDoc + code comments | local invariants, contracts, and warnings at the site |

So *"where in standing guidance should this go?"* is a routing question, and the table answers it. Rough rule: **a commitment** → ADR · **a convention** → the matching rule · **a bias to correct** → `calibration.md` · **a procedure** → a skill · **a durable fact** → memory · **a local invariant** → JSDoc at the site · **project-scoped, dies with the project** → the task file's Decisions table, not here.

**Design intent** is different and narrower: what a *specific piece of work* is trying to achieve and why — the constraints it must honour and the future state it is heading toward. It lives in a task file (see `/write-task`), gets hand-reviewed before the phases are written, and is archived with the project. Standing guidance outlives any one task; design intent does not.

## How conventions are organized

Detailed conventions live in **`.claude/rules/`** (auto-discovered — no reference needed). Rules without a `paths:` glob load **every session**; rules with one load **only when you touch matching files**. This file is the index:

**Requirement levels are marked, so a rule file's binding surface is enumerable without reading its argument.** Within `.claude/rules/*.md`, the ALL-CAPS keywords **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT**, and **MAY** carry the meanings in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) — and only those five, so one grep lists every requirement:

```sh
grep -nE '\b(MUST NOT|MUST|SHOULD NOT|SHOULD|MAY)\b' .claude/rules/*.md
```

Everything else in those files is prose: rationale, evidence, the failure that motivated the rule, the mechanism to use. Lowercase *must* / *never* / *should* there is deliberately **not** a requirement — where a statement binds, it is capped. ⚠️ **The caps are therefore reserved — do not reach for them as emphasis.** House style caps the *object* of emphasis (`RUNNING`, `SOURCE`, `INDEPENDENT`) and that stays; capping a modal now asserts a conformance level someone can check you against. Two files are deliberately un-keyworded: `calibration.md`, which states biases to correct rather than requirements to meet, and `workflow.md`'s ADR one-liner index, which points at commitments rather than restating them (the ADRs themselves do not use the convention).

| Rule | Loads when | Covers |
|---|---|---|
| `critical.md` | always | non-negotiable guardrails (npm, sync storage, generated `Env`, compat date, secrets, docs `.md`) |
| `calibration.md` | always | **known training biases + corrections** — privacy overweighting, hardening-vs-deleting, tests-are-not-an-oracle, expired justifications. Not conventions; read it as "you are biased toward X". |
| `workflow.md` | always | task files, ADR index, sequential implementation (no parallel worktrees), no-build-in-dev, experiments, dependencies, releases, semantic search |
| `live.md` | always | drive the *running* system to explore (ground before acting) / verify (before done) / debug user-facing Studio/Nebula work — the `/live` harness; exploration, distinct from `testing.md` |
| `live-scenarios.md` | `apps/nebula/harness/**` | writing a `/live` scenario: no helper that compensates for its environment, reading the stack's logs, what the harness constructs, a mutation check per limb |
| `coding-style.md` | editing `*.ts` | TS-types-as-schema, imports, IDs, optional-over-nullable, JSDoc |
| `workers-projects.md` | `packages/**`, `apps/**` `*.ts` | **layer map** — which of the three DO files below apply, by layer (utility / raw-DO infra / mesh framework / mesh lib / Nebula) |
| `durable-objects.md` | `packages/**`, `apps/**` `*.ts` | *writing a DO* (every layer, incl. Nebula): storage, persist-before-`abort`, failed-`alarm()` retries, initialization (`onStart`), sync methods, no instance state, IDs, billing, DO class registration, Worker Loader, SQL naming + write costs |
| `containers.md` | `packages/mesh`, `packages/resources`, `apps/nebula` `*.ts`, `**/Dockerfile` | *a DO with a Container attached*: the companion-DO-is-the-hub model, container/DO state machines, the `running`×`status` trap, cold ⊋ stuck, what's only verifiable deployed, local dev, base-owned `alarm`/`onStart` |
| `mesh.md` | `mesh` (its `auth/` layer included), `fetch`, `resources`, `apps/nebula` | *talk on Mesh*: `lmz.call`/`ctn` over raw RPC, routing rule, two-one-way, multi-hop, result handler, alarms, structured-clone errors + typed-error design, Gateway, Nebula-never-raw, dep direction |
| `raw-comm.md` | `auth`, `testing`, `ts-runtime-parser-validator`, `mesh`, `resources`, `apps/nebula/src` | *talk without Mesh*: `fetch()` routing, what reaches a DO's `fetch` (the four tracks, `audit:do-http`), raw Workers RPC gotchas + error behavior, hibernation WS, raw alarms |
| `testing.md` | test files, `vitest.config.*` | integration-first philosophy, capable-of-failing, `it.skip` for deferrals, debug-sink log assertions, mesh pyramid, for-docs mini-apps, `vi.waitFor`, initiators vs public API, browser same-origin proxy |
| `packaging.md` | `package.json`, `package-lock.json`, `wrangler.jsonc`, `tsconfig*`, `vitest.config.*`, `.dev.vars*`, `.nvmrc`, CI workflows, `Dockerfile` | package structure, global `Env`, env vars/secrets, self-ref bindings, cross-platform `cloudflare:workers`; the lockfile, a dependency's startup cost, and toolchain and Node bumps — the mechanism behind `workflow.md`'s rules |
| `security.md` | Mesh's `auth/` layer and its tests, its two node bases and the core that dispatches passage, `mesh-client.ts`, `impersonation.ts` and the page origin, `packages/resources` and `apps/nebula` `*.ts` | secrets, test-mode flags, JWT/scope, permission checks, parameterized SQL, trust boundaries |
| `documentation.md` | `website/**`, `*.mdx`, for-docs | hand-written docs, `@check-example`, skip-check annotations, admonitions, sidebars |
| `lumenize-com.md` | `lumenize-com/**` | what a change to lumenize.com also changes: the picture a shared link shows, the other copies of its words, the check of the live site, the preview's address, the decision record |
| `prose-voice.md` | ADRs, `docs/vision/**`, `tasks/**`, rules, skills — ⚠️ **read before DRAFTING, not only when editing** | how Larry writes: one fact per sentence and one name for each thing (from ASD-STE100), concrete over abstract, examples, lead the reader; coinage needs his approval first. Budgets calibrated on the hand-written references, checked by `npm run audit:prose` |
| `ui-theming.md` | `apps/nebula-studio-ui/**`, generated-app scaffold, `*.vue` | color goes through the daisyUI theme on **every** surface; change the theme not the markup; Studio's look and the plain platform pages; warn-and-proceed, never refuse |
| `ui-routing.md` | `apps/nebula-studio-ui/**` | the URL is read in one place (`viewState`) and written by one function (`navigate` / `leaveTo`), in `src/view-state.ts` only; `npm run audit:urls` is the proof. ADR-017 says what rides the URL; this says how |
| `studio-guidance.md` | `apps/nebula/platform/**`, `apps/nebula/app-agent/**`, the source of both agents and their tools in `apps/nebula/src`, `container/app/**`, `website/docs/nebula/**` | the guidance tree the model reads every turn — one home per kind of guidance (the placement table), the platform layer generated into the bundle, the Galaxy seed on the scaffold, `preview` not `publish` |

**Skills** (multi-step procedures you invoke) live in `.claude/skills/`. The task-file pipeline is **`/task-management`** (route: docs-first vs task-file-first) → **`/write-task`** (draft: design intent first, hand-reviewed, *then* phases) → **`/review-task`** (fan out a reviewer panel before "go") → **`/build-task`** (implement phase-by-phase, then fan out verifiers checking each phase against its own success criteria). Plus `/refactor-efficiently`, `/release-workflow`. **Permissions** in `.claude/settings.json` (committed) and `.claude/settings.local.json` (gitignored, wins).

---

## Reference

- `.dev.vars.example` — env var template
- `tasks/README.md` — task templates and conventions
- `docs/adr/` — architecture decision records (repo-shaping commitments; one-liner index in the `workflow.md` rule, full files read during `/review-task`)
- Cloudflare MCP — direct access to CF APIs and documentation search
- https://lumenize.com — the site that presents Lumenize, in `lumenize-com/`
- https://legacy.lumenize.com — the published Mesh docs and blog
