---
name: write-task
description: Draft a task file in two passes with a human gate between them — design intent FIRST, hand-reviewed, then phases written against it. Use when creating a new task file, or when an existing one needs restructuring because its lower sections fight its goal. Sits between /task-management (which routes) and /review-task (which reviews).
---

# Write Task

Drafts a task file in **two passes with a gate**: write the *design intent* and stop; get Larry's read; only then write the phases. The pipeline is `/task-management` (route) → **`/write-task`** (draft) → `/review-task` (review) → `/build-task` (implement).

## Why the gate, not just the section

The failure this exists to prevent: phases and mechanism written before the design intent is settled, so the lower half of the file encodes assumptions the reviewer then has to *overcome* rather than confirm. That is expensive in the one resource that is actually scarce — reviewer time.

Empirically (`tasks/archive/nebula-invite.md`, 2026-07-25/26): a mechanism was specified before the question it depended on was answered, survived **two** `/review-task` Stage-1 passes, and was then deleted outright once the underlying model was decided. A separate stated rationale ("both changes are on the same call chain") was simply false and went unnoticed for a week. Both are design-intent defects, and both are the kind a gate catches cheaply.

⚠️ **The gate is the mechanism. The section is just where the gate's subject lives.** Writing a design-intent section and then continuing straight into phases in the same pass gets you the cost and none of the benefit.

## When to skip

Small, mechanical, single-surface tasks — a rename, a version bump, a one-file fix. If you cannot write three non-obvious sentences of design intent, the task does not need this; write the file directly per `tasks/README.md`. **Do not manufacture intent to satisfy the outline.**

## When to start OVER instead — the -alt route

When the file being restructured **spun out of other work and its framing predates the design questions** — the tells: rescope banners stacking, non-goals fencing things the human now wants, an "open question" the file's own structure keeps answering — consider replacing it rather than evolving it:

1. Create a sibling `-alt` file holding only the title and a status line describing the experiment.
2. The human writes increments, **one open question or approach idea at a time**; the agent confirms or pushes back — checking *premises*, not grading verdicts. Deleting an increment is a normal outcome.
3. The agent stays **blind to the old file's arguments** until the end (standing guidance still applies; narrow facts may be fetched, and say so).
4. When the prose is loved, **mine** the old file section-by-section — disposition every piece as *carried / superseded / dropped-on-purpose*, so nothing exits by omission — then replace it at the original path in one pass (refs repointed, `-alt` deleted). Do not carry archaeology that neither prevents a review finding nor helps a builder; a rejected alternative's home is the Decisions table.

Why blind-then-mine, not evolve: **a review panel correctly enforces recorded non-goals and framing, so by review time anchoring has already won.** Evidence (`nebula-invite`, 2026-08-19): the fresh path generated the mesh-facade invite design that the old file's own non-goals had fenced out ("mixes the Registry and mesh domains"), while the mining pass recovered everything the old file was right about. The retro's split: fresh prose won on design generation; the old file won on completeness; mining is what closes the gap.

## Before you draft — read the voice rule

Read `.claude/rules/prose-voice.md` and one section of `docs/vision/auth.md` BEFORE writing
a line of the file. The rule's `paths:` glob fires when you touch a matching file, which is
too late for a new task file — the draft is already composed by then.

## Pass 1 — design intent only

Write the file down to and including *Open questions*, then **stop and ask for a read.** Nothing below it exists yet, except the two artifacts the gate may start (below).

```markdown
# [Title — what it delivers, not what it touches]

**Status:** [one line: what this is, what it blocks or is blocked by, any pinned business decision + date]

## Conventions
[What the file's IDs mean, said once, with an example: `G` a goal, `B` a blocker in today's code,
 `DI` an item of design intent, `C` a checkable claim, `Q` an open question, `D` a decision, each numbered in the
 order raised and never reused, so "D7 is the seventh decision made, wherever its row sits"
 (`workflow.md` § *Referring to things across files*). No list below repeats it.]

## Objective
**[The capability, in the sentence a stranger would need.]**
[Then the goals, `G1`, `G2`, …, when one sentence is not enough. Each is one thing that is true once
 this lands, with its example in it. See the goals rules below.]

## Context
[Why this, and why now. One sentence when the cause is a bug; a few paragraphs when it is history.
 Each thing in today's code that stands in the way is `B1`, `B2`, ….]

## Relationships
[What gates this and what this gates, one line each, by file. Seeded here — completed in Pass 2.]

## Current state
Built already: [what exists, anchored on symbol + quoted fragment — never line numbers —
                AND what becomes of each part: carried over, adapted, or left behind]
Missing: [numbered, specific, each a thing this task adds or changes]

## Design intent
[The contract the phases must conform to. See the rules below.
 Each item is `DI1`, `DI2`, …, and each checkable claim `C1`, `C2`, ….]

## Constraints
[Which ADRs bind this, which rules apply, what the milestone allows.]

## Beyond this task
[What this makes possible next, and what it must not foreclose. Never what the system looks like
 once this task lands: Design intent says that.]

## Open questions
[Decisions that must be made and that gate something, each with its options and a recommendation.
 Each is `Q1`, `Q2`, ….]
```

**Each section is a heading of its own so a sibling file can cite it by name** — `§ *Constraints*`, not a section whose title lists its children (Larry, 2026-10-06, from the pen round on `tasks/archive/mesh-is-built-on-the-scope-tree.md`, which first used this outline).

**Rules for the Pass 1 sections — these are what make it worth reviewing:**

- **Context says why; Current state says what exists.** History and motivation go in Context, the inventory and each part's fate in Current state. Merged, the two left motivation with no home, so it got wedged above the goals.

- **State the RATIONALE once.** This section is a *contract*, not a summary of the phases. If a reason appears here and again in a phase, delete the phase's copy and cite the section by name — it is the copy that drifts, and the implementer does not need it to do the work. (The identity-mint file stated one fact in **five** places; a reviewer then has to diff five copies to find the current one.) A phase repeating the **instruction** is different and is fine: the phase has to stand alone for whoever transcribes it. `.claude/rules/prose-voice.md` § *Duplication — the reader decides it* carries the split and a worked example of each side.
- **Positive form only.** No "not X" disclaimers, no dated self-corrections, no rebutting an objector the reader cannot see. The negative belongs in the Decisions table as a rejected alternative — that is its home, per the `answer-by-describing-not-asserting` rule.
- **Name the invariant, not the incidental property.** "This is safe because *nothing currently mints such a principal*" expires silently. "This is safe because authority is confined to the node it runs in" does not. See `.claude/rules/calibration.md` § 4.
- **State every load-bearing assumption as a checkable claim.** If the intent depends on "these two changes share a call chain" or "this test is blocked only on X", write it as a claim so review can falsify it. Both of those examples were false in a real file.
- **Say the order in which paths that change the same held state apply.** When a push, a page and a reconnect each change a list a client holds, the design says which waits for which, as a checkable claim. The query-upgrade task file said how each changed a list and not how they interleave, and its build's verifier panel found ordering bugs there that every test passed (2026-11-25).
- **Constraints:** which ADRs bind this, which rules apply, what the milestone allows. Cite; do not restate.
- **Beyond this task:** what this makes possible next, and what it must not foreclose. Mark forward guidance inline as `⚠️ Design consideration:` — it gates nothing and must not become a tracked open question (`tasks/README.md`). Files before 2026-11-08 call it *Future state*, a name Larry read as the state this task leaves behind, which Design intent describes.
- **Goals sit inside the Objective, and each is said once** (from Larry's note on RM29, 2026-12-22). The bold sentence is the *deliverable*. Under it, each goal is one thing that is true once the task lands, with the example that shows it: "**G3. A chat is the people in it.** Sally adds Sam. That opens the chat of Sally and Sam, and Sam sees nothing Sally said before."
  - **Order them as a person meets them**, under a line for each place they happen, such as *In the app* and *In Studio*. The ones a person never meets come last, such as "both chats are built from the same components".
  - ⚠️ **A walk-through and a separate list of goals say everything twice.** The outline had a section for each until 2026-12-22. `tasks/archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md` got out of it by keeping only the properties its walk-through did not show. RM29's first draft did not, and its goals repeated its steps nearly one for one.
  - **When the goals and the `Missing` list come out near-parallel, merge them the same way:** give each goal its own "today, this is how it goes wrong" clause and delete `Missing`. Keep both only where they sit on different axes, `Missing` for specific defects and goals for outcomes, as in `nebula-passage-dominion-from-scope.md`.
- **`Built already` states a FATE, not just an inventory.** For each part: carried over unchanged, adapted, or left behind. "What exists" alone leaves a cold implementer to guess which existing code they may keep, and the guess is usually "all of it". The verdicts are also load-bearing evidence — a part carried over unchanged is why a change is a migration rather than a rewrite, and that is a fact a reviewer wants when pricing it.
- **Open questions** are decisions that must be MADE and that gate something. If the honest answer to *"what happens if we never decide this?"* is "nothing — we keep a seam open," it is a design consideration, not an open question.
- **Relationships sits after Context and above Current state, and Pass 1 seeds only the gating half.** It is orientation — a reader who knows why and what for wants the constellation before the inventory — and it is read at the Pass-1 gate, which is the whole reason it moved up: below Phases it sits under content the reviewer skips. Write only what gates this and what this gates; supersessions, invalidated backlog rows, and un-skip obligations are outputs of the design and land in Pass 2. ⚠️ **Say each gating fact once.** The Status line already carries "what this blocks or is blocked by", so a Relationships row restating it is the backward duplication `prose-voice.md` § *Duplication* rules out — keep the one-line verdict in Status and the per-file detail here.

**Then stop.** Present the section and ask for a read. Expect to iterate here — it is cheaper than iterating on phases.

⚠️ **Two Pass-2 artifacts MAY be started during the gate, and often should be: the Decisions table and a draft list of things that must end up in the criteria.** Both are *outputs* of the design conversation rather than inputs to the phases, so writing them while the intent is being argued captures reasoning at the moment it is cheapest — a rejected alternative is easy to state when it was just rejected and expensive to reconstruct a week later. **Only settled things go in**; an open question written as a decision is the defect the gate exists to prevent. Phases stay unwritten either way.

## Where the review stages go: Stage 1 → phases → Stage 2

**`/review-task`'s two stages straddle Pass 2, they do not both follow it.** Run Stage 1 (framing &
scope) on the phase-less file, resolve it, *then* write phases, *then* run Stage 2 (conformance).

The reason is what each stage can see. Stage 1 judges design intent, and phases present at that point
anchor reviewers on a shape that is about to move — the same argument that keeps phases out of a
pre-review draft at all. Stage 2 judges architecture, security and test strategy, which have almost
nothing to bite on *without* phases: a security reviewer wants the landing order, a test-strategy
reviewer wants to know which phase carries which criterion.

Validated on `tasks/archive/nebula-auth-decouple-from-auth.md` (2026-07-31). Stage 1 returned 20 findings, all
framing/scope, none of them "you are missing phases". Stage 2 then returned 40+ across two passes that
were **specifically about the phases** — decomposition, ordering, intermediate-commit health, criteria
that could not fail, mutation notes — none of which Stage 1 could structurally have seen. The ordering
also let a late scope change land *before* Stage 1, so Stage 1 reviewed the real scope; and it exposed
a defect that lives only in the delta between decisions (a Decisions row whose second rationale a
later-added phase silently stranded), which no single-snapshot review can catch.

**Larry stops reading at the end of Stage 1 (2026-10-11).** He reads Pass 1 and decides the Stage 1 items that need him; Pass 2 and everything after it are reviewed by the Stage 2 panel and `/build-task`'s verifiers, not by him. So **a phase MUST NOT carry a decision Pass 1 lacks.** When writing phases surfaces one, it goes back into Pass 1, § *Design intent* or § *Decisions*, and to Larry as a teed-up item before Stage 2 runs. A phase that quietly settles a design question is one nobody he trusts will read. The same holds at Stage 2's gate: tee up only what is genuinely his, and apply the rest without asking.

⚠️ **If the task exercises a `Proposed` ADR, ratify it between Stage 2 and `/build-task`** — Stage 2 is the stage that reads ADRs in full, and build is when code starts depending on the commitment. Conditional, not a step: most tasks exercise none. See `docs/adr/README.md` § *Lifecycle*.

## Pass 2 — the rest, written against the approved contract

Only after the intent is approved:

```markdown
## Decisions
| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | [what we do; `(was Q2)` when it answers an open question] | [what we don't, and the reason — this is where every negative lives] |

## Phases
1. **[Goal, not a step list.]** [What this achieves and how.]
   - **Success criteria (capable of failing):** [what reds against pre-fix code and greens after]
   - **Mutation note:** [which single change makes each criterion red — if you cannot name one, the criterion is not capable of failing]

## Non-goals
[Named exclusions, each with a home if it is deferred rather than dropped]

## Relationships  ← COMPLETE the Pass-1 section in place; it stays above Current state
[+ un-skip obligations this task owns in other lanes · what it supersedes · which backlog rows it invalidates]
```

**Notes that carry their weight:**

- **Phases are goals with testable criteria, not step lists.** `/build-task` transcribes phase order, so numbering must equal executable order — and every acceptance obligation must live *in a phase*, or it is neither transcribed nor verified. A floating top-of-file section is not built.
- **Success criteria must be capable of failing.** Name the mutation. Assert the *persisted effect*, not a `200` (a `@mesh` guard runs post-ack, so a denial is not in the synchronous response).
- **An edit to standing guidance goes in the LAST phase that changes what it describes — never the phase that happens to notice it.** The trap is specific: when a phase rewrites an *enumeration whose value is that it is exhaustive* (a reader list, a call-site table, "the N sites that do X") and states the command that checks it, a **later phase in the same task can add a member and silently falsify it**. The list then ships wrong in exactly the way it was rewritten to stop being wrong, and no test can red it. This is `calibration.md` §4 with the clock sped up — the justification expires *before the task ships*, so the "re-derive when the reason dies" reflex never fires.
  - **When drafting, ask of every rule/ADR/README edit: does any LATER phase add a member to what this counts?** If yes, move the edit down; if it must stay early (because an earlier phase would otherwise ship code the rule forbids), say in the phase text which later phase amends it. Bit 2026-07-28: `/mint-narrower-token` Phase 3 wrote *"one CONTENTS reader"* into always-loaded `security.md`; Phase 4, four bullets later, added the second.
  - ⚠️ **This is in tension with "the work lives in the phase that causes it"** — which is right for *code* and for a rule that merely renames. Enumerations are the exception, because their correctness is a property of the whole task's end state, not of one phase's diff. Prefer a **structural** claim over a counted one where you can (*"every ADR-016 site is on this list"* survives a later phase; *"one CONTENTS reader"* does not).
- **Inventories over structure, never a bare count.** "Every `Response` in `src/` with a 4xx status carries `issues[]`" beats "`grep 'error_description'` returns nothing." Counts go stale or are wrong on entry; a count-based criterion passes silently when the count was wrong. Scope any grep the same way the criterion is scoped, or the two disagree.
- **Relationships is load-bearing, not bookkeeping.** Every drift untangled on 2026-07-26 was cross-file: a backlog row asserting the opposite of a decision, a sibling task's premise invalidated, an un-skip obligation with no owner. If this task changes what another file says, say so here.
- **Give every section a meaningful NAME, and expect it to be cited by that name** — a sibling file will refer to it, and a bare `§N` there is opaque and rots the moment a section is inserted or moves out. Number for order where order is load-bearing (phases); otherwise the name is the handle. See `workflow.md` § *Referring to things across files*.
- Keep inline `//` comment lines ≤ ~85 chars — Larry reviews these in Typora.

## Before handing the draft over

Run the voice gate on the file you wrote and bring it within budget:

```sh
node scripts/check-prose.mjs tasks/<file>.md
```

It is diff-scoped by design — most of the repo predates it. Fix what you wrote; do not
open a campaign against the rest of the file if you were editing an existing one.

## Finally

- Run the invisible-character check (`workflow.md` § Stray invisible characters) — a byte count, not a grep.
- If the file contains Mermaid, run the render-safety check. Do not draw a diagram of an **undecided** model; that is the artifact people anchor on.
- Hand off to `/review-task`. If Pass 2 turned into a design conversation that reshaped the intent, go back to Pass 1 rather than forward to review.
