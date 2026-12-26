---
paths:
  - "docs/adr/**/*.md"
  - "docs/vision/**/*.md"
  - "tasks/**/*.md"
  - ".claude/rules/*.md"
  - ".claude/skills/**/*.md"
  - "CLAUDE.md"
---

# Prose Voice — write for Larry, who reads the prose of the files covered by the globs above

One person reads the prose under `docs/adr/`, `docs/vision/`, `tasks/` and `.claude/rules/`. He reads it closely, and usually once. In `tasks/` he reads only the Pass 1 sections. He is the bottleneck, so a sentence he has to read twice costs more than the three sentences it replaced.

⚠️ **You MUST read this before DRAFTING, not only before editing.** The `paths:` glob above fires when you touch a matching file, which is too late for a new one: the draft is already composed. ADR-016 and ADR-019, the documents that drifted furthest, were both new files.

## Where the target comes from

A few pieces of writing in this repo came from Larry's own hand. They are the reference, one per genre. Read a section of the one that matches what you are writing. Do not point a reader at them from inside another file, because loading them costs more context than a draft is worth.

| Genre | Reference |
|---|---|
| Vision prose | `docs/vision/auth.md` |
| ADR | [ADR-015](../../docs/adr/015-passage-and-dominion.md) |
| Task file | `tasks/archive/nebula-invite.md` § *Context* through § *Constraints* (the pass-1 sections; its Decisions table and phases are not his) |
| Rule | **No hand-written reference yet.** `.claude/rules/*.md` is in scope — always-loaded rules are the strongest style example an agent sees, and `calibration.md` is where the abstraction in ADR-016 and ADR-019 leaked from. But its budgets are borrowed from the task-file numbers on a guess. Fix this by making a reviewed rule the reference. |

**Skills are governed on the same terms as rules.** `/review-task`'s SKILL.md is 35KB of prose an agent acts on. Its lens strings are where an abstraction does the most damage, because a panel repeats whatever vocabulary it was handed.

**What transfers to a rule or a skill and what does not.** Both are reference material for an agent, consulted rather than read start to finish. The MUST/SHOULD convention makes them deliberately terse. So leading a reader on a journey does not apply to them, and neither does the roadmap sentence. Everything else does, for the same reason: concrete over abstract, spell it out rather than naming it, and an example wherever something is defined.

**The genres differ, and the difference is real.** A task file is a cold-start spec. It packs a decision, its rationale and its citation into one sentence, and its sentences run about a third longer than `auth.md`'s. That is not drift: the length carries chains of concrete facts. The budgets below are set per genre against the references.

The rest of this file starts with the rules for a single sentence. It then names the moves the references make across a document, the budgets that separate them from the drafts that missed, and the command that checks a file.

## Sentences

These rules come from ASD-STE100, the Simplified Technical English that aircraft maintenance manuals are written in. It exists because an ambiguous sentence in a manual is a safety risk, and many of its readers are not native speakers of English. Andrej Karpathy recommended it in 2026 for reading what an LLM writes, which is the job Larry does with every file here. We took its rules for a single sentence and set its numbers aside (adopted 2026-12-02).

**Write one fact per sentence.** A sentence that joins several facts with commas leaves the reader to find where each one ends, and what each *which* belongs to. The master plan of `../resource-webhooks-on-events` (now `tasks/archive/master-plan.md`) opened its Objective with this sentence: *"Each change arrives as an `mcp.resource.collection.updated` event, sent through SEP-3415's Events, which names the collection a client watches, each resource in it that changed, and the moment of the change, such as `"108"`, and carries none of their contents."* Its *which* can point at Events or at the event. Split, it reads once: *"Each change arrives as an `mcp.resource.collection.updated` event, sent through SEP-3415's Events. The event names the collection a client watches, each resource in it that changed, and the moment of the change, such as `"108"`. It carries none of their contents."* A sentence SHOULD carry one fact. When the facts are parallel, make them a list, as *Information-outline a paragraph that answers more than one question* below says.

**The checker counts commas, because commas are where facts join.** Measured 2026-12-02, 2.9% of `auth.md`'s sentences carry four or more commas. ADR-015 measures 3.3% and invite pass-1 4.1%. That master plan passed every other budget here, with no abstract subjects at all. Yet 9.6% of the sentences in its proposal carried four or more commas, and 14.0% in its phases. The gate is 5%. The edit hook names each sentence an edit adds that carries four or more, and says how to fix it. That is the loop STE's linter runs: the checker names the sentence, and the writer splits it.

**Give each *which*, *it* and *its* one thing to point to.** The same master plan answered its list of problems in one 70-word sentence. One answer read *"so a client skips it when it already holds them"*. To learn that the first *it* meant the catch-up, a reader had to find a rule well below it. When a pronoun could point at more than one thing, you MUST name the thing instead. The checker cannot see this, so you read for it.

**Use one name for one thing, and one thing for each name.** The same master plan's Definitions said *"this proposal says client throughout"*. Its Motivation then said *watcher* and *receiver* in one paragraph. It also wrote *latest value* beside the *latest moment* its Definitions had defined. A rotated synonym reads as a new thing, and a defined word reused reads as the old one. A file that defines its terms SHOULD declare the names it rejects in its frontmatter, as `reading_mode` is declared. Add frontmatter if the file has none:

```yaml
---
vocabulary:            # the key is the name this file uses; the list holds the names it rejects
  client: [watcher, receiver, subscriber]
---
```

The checker then fails the file on each rejected name in its prose. A mention is not a use, so the checker skips inline code and text inside double quotes. It skips tables too, because a Decisions table names the words it turned down. STE keeps one dictionary for every manual. Here each file keeps its own, because the file that defines a word fixes its meaning: to *verify* a signature and to *validate* a schema are different steps, and a shared synonym list would flag them.

**Each rejected name MUST have a row in one of the file's tables that says why it lost.** The master plan's Decisions table has a *Rejected alternative — why* column, and its D17 row says why one word could not serve for both a moment and a revision. Frontmatter is for the next editor (§ *Not for the reader*), so a reason kept there never reaches the reader. The checker fails a file whose rejected name appears in no table row. It cannot tell a reason from a bare name, so you read for that.

**A sentence that states a rule MUST say what a call does, and MUST NOT say what it "reaches".** *Reach* can mean that a call is sent, that it is admitted, that it reads or that it writes, and the reader has to work out which. Write the verb meant, and where the rule is about who may call, say passage or dominion. The subject of such a rule is the call, not "a page". Larry, 2026-12-05, on rule sentences drafted for `security.md`: *"When I see 'reach', I need to either think too hard about the context or ask what is meant."* `workflow.md`'s ADR-015 line already keeps *reach* from becoming a term.

**Keep every fact; shorten the sentences, not the content.** The author of webSTE100, an STE linter, found a small model scoring well by saying less. Its 430-word answer on jump-starting a car became 32 words, and lost which cable goes where. His fix was a line in the prompt: *"Keep every fact, value, and safety step."* A split MUST keep every fact the sentence carried. To delete a clause to get under the comma line is the same cheap repair as to delete a true ⚠️ to keep a count flat, which *Density is a consequence, not a target* below records.

**What STE gave us, and what it did not.** STE's numbers were measured against the references on 2026-12-02 with webSTE100, and set aside:

- **The 20- and 25-word caps.** 23–28% of the references' sentences run past 25 words. The caps would put Larry's own prose over budget, and § *The budgets* sets every number where a reference passes.
- **The 0–100 score.** It ranked ADR-016 at 69 and ADR-019 at 63, above every reference: `auth.md` 0, ADR-015 33, invite pass-1 39. It scores length and voice. The defect in those ADRs is abstraction, which the abstract-subjects budget measures.
- **The approved-word dictionary and its synonym lists.** A shared list cannot know a file's terms, as above.
- **No introduction and no summary.** Every reference ends its context with a roadmap sentence, and *Tell the reader where they are going* below keeps it.

## The moves that make the difference

**Open with the plain claim, then unpack it in order.** ADR-015 begins *"Coarse-grained access control is determined by three concepts — scope, dominion, and passage."* `auth.md` § *Scopes* opens with a seven-word sentence on its own line. Neither opens with a compressed aphorism. You SHOULD write the specific sentence first, and then ask whether the summary above it survives. **How to catch it mid-draft:** the first clause of a paragraph contains *everything*, *every*, *the only*, *always* or *never*. The sentences after it are specific. Read that first clause against the last ones before moving on. It is usually the enumeration that is true. **This matters more than it looks.** The overclaim is the sentence most likely to be quoted back: it is short, quotable and sounds load-bearing. So its error travels further than the accurate list beneath it. Three went into `docs/vision/auth.md` in one session on 2026-08-10/11, and Larry caught every one. *"Everything above is a mesh node"* was falsified by the Gateway, which that document's own third paragraph then said was not a mesh node.

**Tell the reader where they are going.** ADR-015: *"The rest of this ADR is spent precisely specifying those calculations…"* `auth.md`: *"The sections that follow expand on the model above."* Every Context section SHOULD end with a sentence like this.

**Put a literal value beside every definition.** `auth.md` defines a scope with a real host, `https://tenant1.crm.acme.lumenize.dev/`. It gives the scope that host spells, `acme.crm.tenant1`, and warns that the two list the same slugs in opposite orders, because a reader would otherwise trip. ADR-015 shows `u.g.s1` against `u.g.s10` and `acme` against `acme-2`, and says why: *"the second is the one a naive `startsWith` gets wrong."* Every section that defines something MUST carry one real example.

**Walk the reader down a numbered path.** `auth.md` has M1–M7 and R1–R5. ADR-015 says *"These things follow:"* and lists the consequences. `auth.md` even switches to second person for the walk: *"You enter by authenticating… You then open a connection by presenting one."*

**Do not count what you list.** *"Three things stand in the way:"* is wrong the day the list gains a fourth, and nothing updates the number. Write *"A few things stand in the way:"*, or introduce the list with no number, as ADR-015's *"These things follow:"* does. A count MUST NOT introduce a list in the same document, or refer to one: *"two questions at the end"* goes stale the same way. A number that is itself the fact stays: *seven attempts, then nothing* is a measurement, and *exactly two capability levels* is the commitment. Larry replaces these by hand every day (2026-11-12). The checker lists each one it finds, and the edit hook reports any that an edit adds.

**Information-outline a paragraph that answers more than one question.** Write one labeled bullet per concern, a bold claim and then only its own support, instead of a semicolon chain. The term is Larry's, adopted 2026-08-27 from the collapse hand review, where it was the single most-used repair. The test: a reader who wants just one of the answers can find and read only it. When the section contains a config or code block, **the block is the spine**. Explanations become comments on the lines they explain, and prose keeps only what has no line: "the config is the explanation."

**Reach for a picture when the point is a judgement call.** ADR-015 on why downward is generous: *"A Universe or Galaxy admin stands to their tenancy roughly as we stand to our own Cloudflare account."* ADR-018: *"The singleton absorbs load by running out."*

**Spell it out rather than naming it.** A phrase like *the reflex*, *the shape*, *what is replaceable* or *the tell* asks the reader to hold a definition you never gave them. Say the thing instead. Where an abstraction genuinely earns its place, the concrete case MUST follow in the same paragraph. Where there is no concrete case to give, delete it.

**Name the decorator.** A `@mesh()` method or getter MUST be written as "`@mesh()`-decorated", or as having no `@mesh()`, and MUST NOT be called "marked" or "unmarked". A class can carry other decorators, so "marked" does not say which, and the TC39 decorators proposal itself says "decorated". `npm run audit:mesh-vocab` finds the shorthand, and a hook reports any line an edit adds.

**A warning usually means the positive instruction above it is missing.** When you reach for ⚠️, check what the surrounding sentences actually told the reader to do. A warning saying *"don't confuse X with Y"* is generally load-bearing only because the paragraph never said plainly what X is and when to reach for it. Write that sentence, and the warning is redundant. Most of the ⚠️ in this repo came from this. Hand-editing them out one at a time is how it was found: fixing the instruction deleted the warning every time, and the reverse never worked.

⚠️ **Density is a consequence, not a target — and there is deliberately NO budget on it.** A file whose subject is traps (`security.md`, `calibration.md`) should carry many. A file that explains how something works, like `raw-comm.md`, carries few. Counting them invites the one repair that makes a document worse: deleting a true warning to hit a number. That repair is cheaper than the real fix, and it was done in this repo the day a warning budget existed. A ⚠️ was dropped from a true statement in `security.md` purely to keep the count flat, and reported as "neutral". Every other budget here is safe to satisfy lazily; that one was not.

**Coin a term only the way ADR-015 does it.** Its Terminology section defines `dominion` and `passage`, names what they replaced, and says not to reintroduce those. A new term MUST be proposed to Larry before use, and MUST arrive with a definition and the rejected alternatives, or it MUST NOT be used at all. Those rejected alternatives are what a `vocabulary` declaration lists (§ *Sentences*).

**A new term is a RENAME, not licence to re-explain the concept.** Once `passage` and `dominion` landed, the sweep applying them amplified them. The passage-is-not-dominion point ended up stated five times in one document, and three of those were cut in consecutive turns. Precise words need *fewer* repetitions than the vague phrasing they replace, which is the whole reason for coining them.

## Duplication — the reader decides it

**Across files, a little repetition is expected and wanted.** One or two sentences restating a sibling's reasoning, so the reader need not open it, is correct here. This does NOT license restating what rots silently in another file: its counts, dates, inventories or verbatim wording. `workflow.md` § *Referring to things across files* owns that separate rule.

**Within an ADR or a vision doc, direction decides it.** One reader passes every section in one sitting. So a forward-looking summary is fine, because it tells them what is coming. A backward restatement is a sentence read twice: a point made in Decision MUST NOT be made again in Consequences.

**Within a task file the phases have a DIFFERENT reader, so the same repeat is licensed.** Larry reads the Pass-1 sections, as the top of this file says. The implementer transcribing at `/build-task` reads the phases, usually in a fresh session. A Pass-1 point reappearing in a phase is therefore the across-files case above rather than the backward one. What separates a good copy from a bad one is which half of the sentence travels:

- **The phase carries the INSTRUCTION**, and MUST stand alone for someone transcribing it. `tasks/archive/nebula-galaxy-collapse-and-chat.md` § *Phase 3* restates the container drive sequence — `destroy()` → `start()` → readiness probe → build → `destroy()` — which § *Decisions locked* already pins. Both earn their place; keep them.
- **Pass 1 carries the RATIONALE**, and a phase re-deriving it MUST cite the section by name instead. In the same file, § *Phase 2* re-argued why ADR-013's `profileId` stamp is immutable: write-time-pinned, never re-keyed, display-only. § *Preserved* already argues that under *Name resolution*. That copy was cut to a pointer. It is the one that drifts, and nobody needs it to do the work the phase describes.

**The check lists candidates and does NOT fail on them**, because it cannot tell a lazy repeat from a deliberate one. It finds four in Larry's own hand-written invite prose, and at least some of those earn their place. It marks a phase target `[phase]`, so you know which of the tests above to apply. It does not hide those, because a rationale dumped into a phase is what caught one file stating a single fact in five places. Read what it prints and judge each one.

## Not for the reader

**Notes to the next editor go in frontmatter**, as `auth.md`'s `working_agreement` block already does. ADR-016 carries *"That wording is deliberate — it cannot go stale…"* in its body, which the reader has no use for.

**Dated build status goes in the task file.** ADR-016's *"✅ Resources is conformant as of 2026-08-20"* is what `docs/adr/README.md` § *Forward-facing discipline* already forbids: an ADR reads as if written fresh for the current design.

## The budgets

Every number below is set at what the hand-written reference for that genre actually measures, so a file within budget is no worse than Larry's own. Every reference passes. This is why STE's caps were set aside (§ *Sentences*).

| Budget | Gate | Where the number comes from |
|---|---|---|
| Longest bullet | ≤ 150 (ADR, vision) · ≤ 185 (task, rule) | `auth.md` 112, ADR-015 145, invite pass-1 178. ADR-016 has four above 150, longest 230. |
| Average sentence | ≤ 22 (ADR, vision) · ≤ 27 (task, rule) | `auth.md` 20.0, ADR-015 19.3, invite pass-1 25.5 · ADR-016 24.6. |
| Sentences with 4+ commas | ≤ 5% in every genre, gated once a file has 4 such sentences | `auth.md` 2.9%, ADR-015 3.3%, invite pass-1 4.1% · the master plan § *Sentences* quotes, 9.6% in its proposal and 14.0% in its phases. Measured 2026-12-02. |
| Bare abstract subjects | < 4, or ≤ 0.30/KB | **The one that matters most.** It measures the defect directly, and the cheap way to satisfy it (name the concrete thing) *is* the repair. Holds in every genre: ADR-015 0.09/KB, `auth.md` 0.12, invite pass-1 0.24 · ADR-016 0.57, ADR-019 0.87. Target 0.15. ⓘ It counts a *mention* as a use, so a file quoting these phrases as counter-examples — this one does, above — reads high for a fair reason. |
| Rejected names | none in prose, and each one in a table row, in a file that declares a `vocabulary` | The file's own declaration (§ *Sentences*). |
| ADR body | ≤ 13KB | `docs/adr/README.md` says "about one page"; 13KB is ADR-015's size. |

The ⚠️ count is **reported but never gated**. Read it as a description of what a file is about, not as a score. Header fields (`**Date**`, `**Status**`, `**Deciders**`, `**Evidence**`) are excluded from every measurement and reported separately.

## Registers are consulted, not read

**A file that is appended to and read ONE ROW AT A TIME is not governed by these budgets, and declares so in its own frontmatter:**

```markdown
---
reading_mode: register
---
```

`tasks/roadmap-backlog.md` is the one that exists. Its metrics are still computed and printed, and the table marks it `[register]`. They just do not gate.

**Why it is exempt rather than merely over budget.** Everything above is calibrated on the reader described at the top of this file: one person, closely, usually once. A register has a different reader, and the mismatch is not a matter of degree. The longest-bullet budget prices a long bullet against a reader's pass *through the document*. In a register each row IS the unit. It is read alone, often months after it was written and with nothing around it. So a row that carries its own context is doing its job, and trimming it to hit a number makes it worse. That is the one repair this file already refuses to invite for the ⚠️ count, for the same reason.

⚠️ **A task file MUST NOT claim it.** A task file is read start to finish, which is the whole premise of Pass 1. Declaring `register` there dodges the gate rather than describing the reader. The bar is narrow: appended to over time, consulted per row, and never read whole.

**Declared per file, never listed in the checker.** A filename list in `check-prose.mjs` would be an enumeration, wrong the first time a second register appears: the defect `calibration.md` § 2 keeps naming. The file says what it is, and the script reads the declaration. A `vocabulary` is declared the same way, for the same reason.

⚠️ **`tasks/roadmap-backlog.md` cannot be moved into an exempt DIRECTORY, so do not propose it** (raised and rejected 2026-08-21). It carries ~70 inbound links, **49 of them inside `tasks/archive/`**, which `workflow.md` freezes: *"an archived file MUST NOT be updated (no link fixups…)"*. Relocating it would either break those 49 or require editing frozen files. The declaration is what is available.

```sh
node scripts/check-prose.mjs <file>...    # gate: exits non-zero over budget, and lists the sentences to repair
node scripts/check-prose.mjs --regression <file>   # fails only where the working copy is worse than HEAD
npm run audit:prose                       # whole-tree report
```

**The gate picks a file's budgets from its path in the repo, so measure the file where it lives.** A copy of `docs/vision/auth.md` measured in a scratchpad is plain prose to the gate, with no size budget, and passed the 80KB budget the real file failed (2026-12-04). To compare against HEAD, use `--regression`, which reads HEAD's copy itself.

**You MUST run the gate on the prose files your own diff touches, MUST bring what you wrote within budget, and MUST leave each file no further over budget than you found it, before reporting the work done.** It is diff-scoped on purpose. Most of the repo predates this file: 50 of 97 governed files were over budget on 2026-08-20, and 25 of 120 on 2026-12-02, the day the comma gate arrived. A whole-tree gate would fail on day one and be switched off. You cannot make a file worse without the gate catching you, and what you write, you fix. A file's older sentences are reworded only when someone asks. Read as "bring the whole file within budget", this rule once had a verifier fail a build over an accepted ADR's original prose, which the build had only added to (2026-10-14).

## What the budgets cannot see

They count symptoms. They cannot tell whether an example is a good one, or whether the opening claim survives its own paragraph. They cannot tell whether a pronoun has one thing to point to, or whether a reader is being led somewhere. A file inside every budget can still be abstract and hard to follow. Read your draft against a section of the reference for its genre before you call it done.
