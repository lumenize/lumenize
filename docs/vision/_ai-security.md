---
status: rough draft
status_dated: 2026-08-07
---

# AI Security — Reversibility, Attribution, and the Feedback Loop

> **You cannot inspect your way to a secure agent.** Behaviour that is generated fresh at runtime cannot be
> pre-approved, so the control that works is not a gate in front of the agent — it is a substrate where
> nothing important breaks when the model gets fooled, plus the ability to know within seconds what went
> wrong and exactly who did it. **Rank the permanence of an action, not its power.**

| | |
|---|---|
| **Status** | Draft as of 2026-08-07, from a source artifact of 2026-08-06 (§ *Appendix*). ⚠️ **Unlike [`auth.md`](auth.md), most of this describes work NOT YET BUILT.** Per-claim build status is in § *What backs the position, and what does not yet* — read that table before citing anything here as a property of the system. |
| **Audience** | **Internal — `_`-prefixed per [`_review-lens.md`](_review-lens.md), so the pitch/leave-behind process ignores this file** (decided 2026-08-07). It still feeds the `/review-task` product lens — as every `docs/vision/*.md` with a `status:` field now does ([`_review-lens.md`](_review-lens.md) § *Status convention*) — which is its main job: use it on any task touching Studio's agent loop, chat/Message Resources, attribution records, or the AI surface generated apps ship. ⚠️ At `rough draft` it is **never a blocker**: a conflict between this file and a task means *this file* needs to catch up. ⚠️ The argument here **does** have an external expression — the interview in § *Appendix* and the blog draft cited in § *This argument was settled twice already* — but those are the surfaces that go out, written for it. Nothing in this file is pitch-ready as written; see § *Claim discipline* for which lines break on contact. |
| **Relationship** | Sibling of [`strategy.md`](strategy.md), which owns the security **wedge** and its claim discipline; where the two conflict, `strategy.md` wins. Depends on [`auth.md`](auth.md) for who-may-do-what, and joins [`self-improving-platform.md`](self-improving-platform.md) at attribution — the same primitive both need (§ *One primitive, two payoffs*). |

---

## Three places AI runs, and why they are one problem

AI shows up in Nebula at three levels, and it is worth being precise about which one any given claim is about,
because the mechanisms differ and the vocabulary does not.

**1. We build Nebula with it.** Every convention that governs this repo — `CLAUDE.md`, `.claude/rules/`,
`.claude/skills/`, the ADRs — exists because standing guidance is how you get useful work out of an agent that
starts every session with no memory. The retro at the end of a piece of work is where that guidance changes.
This level is **not the subject of this document**, but it is the *input* to the next one, and that is the
whole reason it is named here.

**2. User-developers build their apps with it, in Studio.** A domain expert is not an expert in agentic
development — we became one by writing several hundred pages of standing guidance and iterating on it for
months. The product bet is that they should not have to repeat that: they get a version of ours as a starting
point, and Studio's system prompt pushes them into the same recursive-self-improvement loop rather than leaving
them to discover it. Guidance lives at three levels with three owners — platform (ours), Universe (one
organization's), Galaxy (one app's) — read upward by anyone designing an app, editable only where that
person's `admin` sits. That hierarchy is the named consumer of upward scope reach; the mechanism is
[`auth.md`](auth.md) § *Why upward exists*.

**3. Their apps ship an AI interface to their own end users.** Every Nebula app carries a chat that lets end
users query their own data in natural language, governed by the same substrate that governs the app. This is
the rung `strategy.md` § *Why now* says nobody else is structurally attempting, and its bounded claim is
stated there: an AI that can never read what the asking user cannot read — never "an AI that can't leak."

**What is shared across levels 2 and 3 is the substrate, and that is the important part.** A Studio chat
message and an end-user chat message are both Resources. So both inherit full non-destructive history, both
carry `recordedClaims` naming who wrote them, and both would inherit an observation record naming what an answer
read. Neither level needs its own attribution story, and neither should get one — the level-specific sections
below therefore point at § *Attribution* rather than restating it.

---

## The position

Captured from an interview on the 2026 OWASP Top 10 for LLM Applications (§ *Appendix*, verbatim and frozen).
This section is the argument; § *What backs the position* is the honest accounting of how much of it we have
actually built.

### Feedback over guardrails

The best advice on that list is to build systems where nothing important breaks when the model gets fooled.
The industry will hear it backwards, because security people hear "contain the damage" and reach for another
gate, another approval step, another policy engine in front of the agent.

That reflex fails for a structural reason. Traditional software's behaviour is a fixed artifact — reviewable,
scannable, signable. An agent's behaviour is generated fresh at runtime and is never quite the same twice, so
pre-approval is being asked to approve something that does not exist yet. What works instead is sensing
failures fast, attributing them precisely, and letting the system change itself so they do not recur. **Agent
security looks more like SRE than like AppSec.**

#### This argument was settled twice already, in two other disciplines

The analogy is worth more than a sentence, because the fight it points at is one the industry has already
had — twice — and the losing side both times looked exactly like what is now being proposed for agents.

**Quality engineering, 1950s.** Deming's third point was *cease dependence on mass inspection*; Crosby's
slogan was *prevention, not appraisal*; Juran framed quality as continuous improvement of a process. They
converged from different directions on one finding: inspection acts late, scales linearly with volume, and —
the damning part — **does nothing to the process that produced the defect**, so the defects keep arriving and
you keep catching them forever at rising cost. What beat it was the feedback loop: instrument the process,
watch for drift, change the process so it stops producing the defect. ⇒ **A per-action gate is final
inspection wearing a security costume.** It evaluates each action in turn, acts late, scales with volume, and
leaves the agent that proposed the action exactly as likely to propose the next one.

**Operations, 2000s.** The instrument was ITIL change management's **Change Advisory Board** — a standing
committee that pre-approved changes. Every argument now made for agent approval gates was made for the CAB
first, and made well. **It lost on safety, not just on speed**, which is the part that gets forgotten: DORA's
delivery-performance research found external change-approval boards slowed throughput *without* improving
change-failure rates. The review was not catching what it existed to catch. What improved both was the
opposite move — smaller changes, continuously, with fast detection and automated recovery.

⇒ A pre-approval board could not keep pace with human-authored change deploying a few times a day. The
proposal is to point that same instrument at machine-generated behaviour that changes every single run. If it
could not hold then, the case that it holds now has to be made rather than assumed — and nobody is making it.

*(Fuller treatment, with the quality-engineering lineage developed properly:
[`inspection-cannot-secure-agents`](../../website/blog/2026-06-02-inspection-cannot-secure-agents.md),
drafted 2026-06-02, unpublished.)*

#### What the SRE analogy actually buys

Reliability engineering used to mean preventing failures. It became a real discipline when it stopped
promising that and started measuring, budgeting, and recovering instead. Four of its moves transfer — as
**framings that tell us what to instrument**, not as a commitment to build an SLO apparatus.

- **Optimize detection and recovery, not prevention.** SRE's founding move was shifting from mean-time-
  *between*-failures to mean-time-to-*detect* and mean-time-to-*recover*. Prevention has a ceiling and
  injection sits above it (§ *Prompt injection is a permanent weather condition*); detection and recovery do
  not. **What it changes:** the detect-and-attribute path gets built before the next filter, because it is the
  one with headroom.
- **Budget the failures you have decided to tolerate — but only where they are fungible.** Error budgets are
  how SRE resolved the velocity-versus-reliability fight, which is the same fight as capability-versus-
  security, and they resolved it by *spending* a measured failure rate rather than pretending to eliminate it.
  ⚠️ **The mapping has a hard limit, and stating it is what keeps it from becoming a footgun:** an SLO works
  because requests are interchangeable and security failures are not — one catastrophic leak is not a
  thousand trivial ones, so a flat "error budget for security" is wrong. **A budget can only exist over
  reversible actions**, because reversibility is what turns unbounded risk into something measurable. That is
  the analogy's precondition rather than a caveat on it, and it is why ranking by permanence
  (§ *Reversibility, not agency, is the risk variable*) comes first.
- **Postmortems are blameless because their output is a system change.** SRE insists on this for a practical
  reason, not a cultural one: the moment the output is fault assignment, the inputs stop arriving. Worth
  naming here because "attribution" reads like blame-hunting and is not — it is the feedback loop's input.
  Its deterrent is aimed only at malicious intent or reckless disregard for an action's implications. A
  careless act gets the review, whose output makes the careless act harder (§ *Attribution deters the person,
  never the model*). **What it changes:** what the record is *for*, which is also the discipline that keeps § *Where
  reversibility stops*'s advisory record on the right side of the line.
- **Toil is a defect, so automate the response.** SRE treats recurring manual remediation as a bug in the
  system rather than the job. That is the interview's "more agency, pointed at the right thing" with a decade
  of prior art behind it: the remediation loop is agent work, not a runbook a human executes.

**The hard part is the same one SRE had: deciding what to measure.** Latency and availability are trivially
measurable, and the agent-security equivalents are not obvious — which is exactly why this is worth naming
rather than gesturing at. The candidate signals are the ones the substrate already produces or is designed to:
**refused-as-subject asks** (the consent loop's brokered escalations; formerly the withdrawn ADR-019's
denied-observation events) as the leak-attempt proxy, **permission-denial rates** from the data plane, **egress-broker denials** against the
per-tenant allow-list, and **codegen gate failures** as the secure-default regression signal. None is a
complete measure of "was this safe." Together they are a great deal better than the nothing most systems have,
and each is a byproduct of a mechanism we need anyway rather than a bespoke security telemetry project.

#### Tripwires over human in the loop

**A tripwire is what turns those signals into a change to the process.** It stays silent while things go normally and fires on one specific anomaly. Firing it commits us, decided in advance, to an incident review. The review's output is a change to the process that let the incident happen, never just a verdict on the one action.

Say an end user asks an app's chat to mark one invoice paid, and the agent marks all 400 of their invoices paid. Nothing stopped it, and nothing should have: the user may write their own invoices, and a Resource write can be undone, so it sits below the gate line. A tripwire on writes per turn fires, and two things follow.

- **Contain.** Find the turn's 400 writes through attribution and write the prior values back (§ *Two gaps to close at the center, and two we accept*).
- **Learn.** Ask why the agent read "this invoice" as "all of them". If the app's tool description was ambiguous, the fix is a line in the Galaxy's guidance, and the next turn is less likely to do it again.

An approval prompt, even one the user read carefully, would have changed nothing about the next turn. That is Deming's point about inspection, one level down.

**What a tripwire is not.** Each neighbouring term gets one thing wrong:

- **Human in the loop** puts a person in front of every action. Hughes's 93% (§ *The strongest version of the other view*) is what that buys. The human-era version measured the same: in 2019, change advisory boards approved over 90% of the major changes they reviewed, and some firms' boards rejected none ([FCA, *Implementing technology change*, 2021](https://www.fca.org.uk/publications/multi-firm-reviews/implementing-technology-change)).
- **Human on the loop** still has someone watching. With a tripwire, nobody has to watch.
- **A gate** gives a yes or no on each action and is done. A tripwire's work starts when it fires. On the irreversible tail it may also stop the action, and that is the gate § *The classifier is the real artifact* keeps.
- **An alert** informs and obligates nothing. A tripwire's review was decided before the incident.

**So the human moves rather than leaves.** A human in the loop spends attention on every action, nearly all of which never needed it. A tripwire spends it on the one that did, and on the work human judgment is actually good for: changing the process. The agent can run the review and draft the fix, per the SRE section's point about toil, while the human steers.

**Tripwires are what the candidate signals above become, instead of SLOs.** An error budget tolerates a measured number of failures, and the SRE section's hard limit says security failures are not interchangeable. A tripwire fires on the first one, so it needs no budget.

**Place a tripwire where a failure would otherwise go unnoticed.** A loud failure is its own tripwire. The ones worth building watch for what leaves everything green, or for what fails only where nobody runs it. A review's output is often a new tripwire for the class of failure it found.

**This repo already runs the loop.** The Worker startup CPU limit (error 10021) once shipped behind weeks of green tests. The compilers moved out of the Worker, and `check-worker-graph.mjs` was added: it stays silent on every test run until a module reachable from the Worker imports a compiler. `/nightly-pass` opens with a tripwire preamble. `calibration.md` is the same loop in prose, each entry a dated incident and the change to standing guidance it produced. That is level 1 of § *Three places AI runs*, and Studio's job at level 2 is to hand user-developers the same practice.

**The word comes with a security pedigree that makes our case for us.** Gene Kim wrote Tripwire at Purdue with Gene Spafford in 1992. It established file-integrity monitoring, which detects an unauthorized change after the fact rather than preventing it. Kim co-founded Tripwire, Inc. and was its CTO for thirteen years. He then co-authored *Accelerate* with Nicole Forsgren and Jez Humble, the book-length account of the DORA research cited above for change advisory boards. The person who built the detect-don't-prevent tool also measured the pre-approval board failing.

⚠️ **Two loops, one machinery — do not merge them.** [`self-improving-platform.md`](self-improving-platform.md)
owns the loop that improves generation scaffolds and defaults from *outcome* signal, with its own claim
discipline and timing gates. This document's loop improves security posture from *incident* signal. They share
the substrate and the credit-assignment problem (§ *One primitive, two payoffs*) and nothing else; keep the
argument for each in its own file.

⚠️ **Vocabulary note, deliberate:** the source artifact says *"stop building guardrails"* — using the word in
order to reject the frame. That is consistent with our standing preference to never describe security as
guardrails (use rails, track, checks). Do not propagate "guardrails" as our own vocabulary on the strength of
that line.

### The strongest version of the other view — and why it still loses

The weak version of the opposing position is "keep a human in the loop," and it is not worth arguing with,
because **the people making the strongest case against us have already abandoned it.** Chris Hughes's
[*The Human-in-the-Loop Illusion*](https://www.resilientcyber.io/p/the-human-in-the-loop-illusion) (2026)
concludes that HITL is *"not functioning as a meaningful safety control. It is a formality that users power
through"* — citing Anthropic's own [*Measuring AI Agent Autonomy in Practice*](https://www.anthropic.com/research/measuring-agent-autonomy) (millions of interactions across Claude Code and the API), where users approve **93%** of permission prompts and
experienced users' use of full auto-approve climbs past **40%** by their 750th session.

⭐ **Take that as a gift rather than a rebuttal.** § *The part nobody wants to say out loud* predicts consent
prompts decay into a checkbox nobody reads within about three years. Hughes has the measurement showing it
already happened, in roughly eighteen months. **Cite it; do not argue with it.**

What we value over a human in the loop is § *Tripwires over human in the loop*.

**So here is the real opposing view, at full strength.** Having rejected human approval, the serious position
pushes the control down into the architecture — and its standards expression is the Cloud Security Alliance's
**[AARM](https://aarm.dev)** (Autonomous Action Runtime Management), a specification for what an agent
security system must provide to govern what an agent may do at runtime: **pre-execution interception through
identity binding**, six MUST requirements at Core, three more at Extended (semantic drift tracking, telemetry
export, least-privilege enforcement), against eleven named threat classes. Alongside it sits the governance
half — CSA's [AI Controls Matrix](https://cloudsecurityalliance.org/artifacts/ai-controls-matrix-v1-1) v1.1,
247 control objectives across 18 domains mapped to the EU AI Act, NIST AI RMF and ISO 42001. Hughes and CSA
research fellow Ken Huang co-authored *Securing AI Agents* (Springer, 2026). **This is serious work by
serious people, and it is where enterprise budgets are going.**

**We agree with more of it than the disagreement suggests, and the agreement is the interesting part.** AARM
puts the boundary in the right place — actions, not model outputs — and insists enforcement live beneath the
model rather than in front of it. That is our substrate's entire thesis. Structural trust boundaries are
ADR-007. A deterministic per-tenant allow-list on outbound traffic is literally our egress broker. **We are
not arguing that controls are wrong, and a task that reads this as licence to skip one has misread it.** The
disagreement is narrow, and sharper for being narrow: **not whether to gate, but what to gate, in what order
you build it, and what happens between the gates.**

#### The control point moved — which is agreement, and it is where the disagreement gets sharp

Shift-left assumed a human typed code into an IDE, opened a pull request, and a pipeline scanned what came
out. A coding agent is something else: a process on a developer workstation holding a shell, a package
manager, environment variables, credentials, and whatever MCP servers it was given, taking hundreds of
actions per task that nobody reads. Each of those actions is a place a supply-chain compromise, a leaked
secret, or a destructive command can land, **and all of it happens before there is a pull request for
anything to scan.** The scanner still runs. It runs on the far side of the event.

Attackers moved first, which is usually how you find out a control point has shifted:

- **Nx "s1ngularity"** (August 2025) shipped malicious packages whose payload, per the maintainers' own
  postmortem, *"attempted to use local AI tools (like Claude and Gemini)"* to hunt for secrets on the
  victim's machine. The agent was not the target; it was the instrument.
- **Shai-Hulud** followed by finding other packages maintained by a compromised developer, injecting itself,
  and republishing them — roughly 700 npm packages in its second wave, through preinstall hooks.
- **Package hallucination** hands an attacker a name to register before anyone else does. USENIX Security
  2025 measured invented-package rates of at least 5.2% for commercial models and 21.7% for open-source
  ones, across 205,474 unique names an agent might confidently `npm install`.

⇒ **So AARM is right that the boundary belongs at the agent, and we should say so.** Where a control has to
sit, it sits at the workstation and the agent's action loop now, not at the pull request. What does not
follow is that a verdict per action is the thing to put there — and one detail of the new location is what
decides it. **There is no human in the middle any more.** At hundreds of unread actions per task, whatever
sits at that boundary is talking to the agent, never to a person, so the loop is agent-to-agent whether or
not anyone designed it that way. That is § *Feedback over guardrails* arriving through somebody else's
premise, which makes it the version of our argument least easy to dismiss as self-serving.

*(Framing from Chris Hughes, Resilient Cyber, 2026-09-10 — the same author as the human-in-the-loop
measurement above. He took the human out of the approval step and out of the loop in the same year, and the
two halves are one argument.)*

**Where it loses, in four parts:**

1. **Inspection does not change the producer.** The 1950s finding, applied: a verdict on one action leaves
   the agent that proposed it exactly as likely to propose the next one. AARM's own R1–R9 specify what the
   runtime must *check*; nothing in them specifies how the thing being checked gets better. **Conformance is
   a state you attain and drift from; a loop is one you continuously re-enter.**
2. **Gate everything and the friction tax comes due before it ever protects the tail.** A control that fires
   constantly gets rubber-stamped or switched off — and Hughes's own 93% is the proof, one layer up. Alert
   fatigue is what you get when the one critical approval drowns in a thousand trivial ones, so **the gated
   set has to be small for the gate to work at all.**
3. ⚠️ **The organizational failure mode is the likeliest one, and it is not a technical objection.** A
   security standard gets implemented by the security organization. Developers give it lip service while they
   have a roadmap to ship, defaults land conservative because nobody is punished for over-blocking, and the
   thing over-blocks, and then it gets turned off — or exempted into irrelevance. Every prior control regime
   in this shape ended there. **Predicting this is not cynicism about the spec; it is the same friction
   argument arriving through the org chart instead of the UX.**
4. **It versions at committee speed.** Hughes's
   [own critique](https://www.resilientcyber.io/p/the-agentic-ai-governance-blind-spot) is that NIST's AI RMF,
   ISO 42001 and the EU AI Act do not even acknowledge agents — *"the most dangerous thing in enterprise AI
   right now isn't an ungoverned agent, it's an organization that believes its agents are governed."* He is
   right, and a control catalog whose value proposition is *mapping onto those three* inherits their clock:
   revisions in quarters, against model releases in weeks.

#### The classifier is the real artifact — and the loop de-risks rather than re-sorts

What resolves the tension is neither "gate everything" nor "gate nothing." Two pressures point opposite ways:
every gate is friction and friction is lost utility, so gate as little as possible; and some actions are
irreversible, where "flag it for review" is no strategy because the only way to get the signal is to incur
the harm. **The artifact that resolves them is a classifier** — route the reversible, low-blast-radius,
high-volume majority to the improvement loop at zero friction; keep a mechanical gate on the irreversible
tail. The gate is affordable *precisely because the tail is small*, and shrinking the gated set is what
**restores** meaningful human oversight rather than removing it.

**The classifier has to sort on permanence.** Talks at the 2026 Supply Chain Security Summit came at this from opposite sides, and a measurement of Anthropic's own classifier says why the axis matters more than the accuracy.

- **Sorting on sensitivity is the common wrong turn.** A talk on MCP server safeguards weighed whether the data a tool touches is sensitive, and capped how many characters a tool may return. Neither asks what the action can do. Reading a sensitive record the asker could already read discloses nothing new. Deleting a trivial record that keeps no history is permanent.
- **Asking about consequences is right, and permanence is the consequence to ask about first.** Yining Hong (CMU) argues that an approval should ask about an action's consequences, not the action, because people are bad at connecting the two. The aims are fewer approvals and easier ones. We agree, and go a step further: an action whose consequences can be undone needs no question at all.
- **Even a good classifier misses, and reversibility is what makes a miss affordable.** Anthropic's auto mode classifier catches about 83% of real overeager actions before they run, so about 17% get through ([*How we built Claude Code auto mode*](https://www.anthropic.com/engineering/claude-code-auto-mode)). That still beats a person approving 93% of prompts. A missed reversible action costs an undo, and a missed irreversible one is the harm. So the classifier only has to be right about the small tail, and shrinking the tail matters more than sharpening the classifier.

⭐ **And the loop does not only re-sort actions — it changes what makes them dangerous.** When something sits
in the gated bucket *only* because it cannot be undone, the better move is not to reclassify it but to
**de-risk** it: give it a rollback, and it moves into the bucket needing no gate at all.

**That is what [ADR-004](../adr/004-snodgrass-temporal-resources.md) already did, permanently, for the
highest-volume action class in the system.** Every Resource write is de-risked by construction, so the entire
class sits below the gate line and stays there — not by policy, and not one action at a time. Most platforms
have to run the loop for years to move actions across that line individually. We start with the largest
category already across it. § *Where reversibility stops* is then exactly the honest statement of which
actions have **not** been de-risked yet, and therefore what the small gated tail is actually made of.

⇒ **Build order is the sharpest disagreement, and it is actionable:** get the loop running *before* the
control plane, not alongside it. Stand the gate up first, over everything, and it is rubber-stamped or
switched off long before it protects anything — and you will have learned nothing about where the
reversibility line actually belongs. Let the loop earn the gate, then point the loop at the gate.

⚠️ **Where the steel man genuinely beats us today, stated plainly because pretending otherwise is how you
lose the argument in the room.** A regulator, an auditor, or an enterprise security review will accept
conformance to a named spec as evidence. None will currently accept "we run a feedback loop." Our position
has to eventually produce evidence in a form somebody can audit, and it does not yet — which is
[`enterprise.md`](enterprise.md)'s clock, not a reason to adopt the catalog. Conformance to AARM's Core is
plausibly something we could claim cheaply, since the substrate already does most of what it asks; that is a
positioning question, not an architectural one. **Being right and being auditable are different problems, and
we have only solved the first.**

### Reversibility, not agency, is the risk variable

Excessive agency ranking third on that list will age badly, for an ironic reason: the only way to get a system
that repairs itself is to give the AI enough agency to repair itself. Clip agency in the name of safety and
you also clip the system's ability to detect and close its own holes — less capable *and* less safe, with a
checklist filled out. **The cure for excessive agency is more agency, pointed at the right thing.**

Agency was never the right variable anyway. An agent that can take ten thousand actions you can undo is
dramatically safer than one that can take three you cannot. Nobody's blast radius grew because an agent could
do *more* things; it grew because the agent could do one *permanent* thing.

This is the claim Nebula is best positioned to make good on, and it is not rhetoric — see § *Reversibility*.

### Prompt injection is a permanent weather condition

The interesting question is not why it is still ranked first; it is why four years of very smart people have
failed to kill it. The answer is that it is not a defect. Instructions and data ride the same channel — that
is the architecture, not a bug in it. You do not cure weather; you build a roof and you check the roof.

It stays at number one because we keep treating it as a vulnerability with a patch coming. Every dollar spent
on a better injection filter is a dollar not spent on making the *consequences* of a successful injection
boring. Our version of making them boring is the substrate: the blast radius of an injection is capped at what
the asking user could already see (`strategy.md`), and at what can be undone (§ *Reversibility*).

### A control in the model's disposition is one the attacker opts out of

**Whatever a model refuses to do, an attacker gets from a model that does not refuse.** Open weights, a jailbreak or a fine-tune each remove the refusal, and an attacker has every reason to use one. A defender usually runs a commercial model as shipped. So a refusal to write an exploit lands mostly on the defender writing a proof of concept for their own bug. A talk at the 2026 Supply Chain Security Summit made this point about agents doing security work: the refusals are on for defenders and off for attackers.

**Guidance has the same weakness, for a different reason.** An `AGENTS.md`, a skill or a system prompt is non-binding. A model follows it most of the time, and nothing makes it follow every time. The same summit noted how fast such guidance is multiplying, and that safeguards written as guidance get skipped.

- **Non-binding guidance is the right home for judgment.** It is where the feedback loop's lessons go, as in the *Learn* bullet of § *Tripwires over human in the loop*. Following it most of the time is exactly what improving the producer means.
- **It is the wrong home for a boundary.** Studio's agent runs on an open-weight model, DeepSeek V4.1 Flash (`apps/nebula/src/studio-model.ts`), and no claim in this document depends on what it refuses. Austen's question fails at the data-plane check, which never consults the model (§ *A worked scenario*).
- **This repo works the same way at level 1.** A rule that has to hold gets a script that checks it, as `check-worker-graph.mjs` does for the Worker's startup limit. The rule's prose explains, and the script enforces.

### Attribution is what is actually missing

When something goes wrong across nine agents, four tools, and three model providers, almost nobody can tell
you which component caused it. That will never appear on a top-ten list, because it is not a vulnerability
class. It is the reason all ten of the others are hard: **you cannot run a feedback loop on a system you
cannot attribute.** Without it, agent security is vibes and hope.

### Attribution deters the person, never the model

**A record of who did something works before the action as well as after it.** Someone who knows a malicious or reckless action will be traced to them is less likely to take it. That is deterrence, and it is how a detective control prevents. Criminology has measured which half of a deterrent does the work: the certainty of being caught deters far more than the severity of the punishment ([Nagin, *Deterrence in the Twenty-First Century*, 2013](https://kilthub.cmu.edu/articles/Deterrence_in_the_Twenty-first_Century_A_Review_of_the_Evidence/6471200/1)). Attribution raises the certainty. Every Resource write names its author in `recordedClaims`, and every guidance edit names its author in `git log`, so for anything recorded the chance of being caught is close to one.

**Deterrence is for malicious intent or reckless disregard for an action's implications, never for carelessness.** It is the line criminal law draws between recklessness, which consciously disregards a known risk, and negligence, which fails to see it (Model Penal Code § 2.02).

- **Carelessness gets sensors and a blameless review.** Someone taking a valid action that proves disruptive did not see what it would do. The fix is to make the careless act impossible, and failing that, less likely. Often it is enough to show the action's implications at the moment it is taken, the way a car's sensors inform a driver who still makes the call. Deterring a valid action would be the wrong goal.
- **Recklessness is going ahead with the implications in view.** [ADR-015](../adr/015-passage-and-dominion.md) lets an admin delete a scope others are using, with a UI warning as the only thing in the way, one that carries what they need to decide, such as who is attached and when they last logged in. That warning is the sensor. An admin who reads it and deletes anyway has taken the implications in, and that is where the record's deterrent applies.
- **The sensor is what moves an act across the line.** Once the implications have been shown, "I didn't know" is no longer available. So showing them both prevents the careless act and puts the reckless one within reach of the record.

**A model cannot be deterred, and here it never needs to be.** It has nothing to lose. But Studio's agent never acts on claims of its own. It acts under the claims of the person whose post its turn took up, with itself recorded as the actor ([`auth.md`](auth.md) § *When the agent acts*). So the deterrent reaches every agent action through the person who asked for it. The agent also says in its reply whose authority it used, which moves the certainty to the moment of asking: Austen knows before anything happens that the record will name her.

What deterrence covers, and what it leaves to the substrate:

- **It covers an insider steering the agent.** A collaborator who plants a line in `AGENTS.md` to steer the owner's next turn is named by `git log` on that line. That is why the agent needs no confirm step against it.
- **It leaves out an outsider with nothing to lose.** An injection in a fetched page or an inbound email has no person behind it for the record to name. The read cap at the asking user and reversibility do the work there (§ *Prompt injection is a permanent weather condition*).
- **It leaves out carelessness**, which gets the sensors above and the blameless review of § *What the SRE analogy actually buys*.

**Hong's proposal shows people consequences so that their approval means something (§ *The classifier is the real artifact*).** A sensor shows the same consequences without asking for an approval, and the record makes going ahead anyway an act the person owns. That second half is what an approval-centred proposal leaves out. An approval works on the one action in front of it. A record works on every action its author takes afterward, because they know it is there.

### On practitioner data disagreeing with incident data

Not a methodology flaw — the most informative thing in such a report. Practitioners report what they fear;
incident data reports what got caught and was embarrassing enough to write down. The gap between them maps the
blind spots. Unbounded consumption is the clean example: it shows up in a cloud bill three weeks late and gets
filed under finance, not security. That is a risk we finally started noticing, not one that grew.

### The part nobody wants to say out loud

There is an assumption that we get to choose between powerful AI and safe AI. Nobody in the history of
computing has chosen security over capability, and they will not start now. Users do not want an AI that
suggests an itinerary; they want it to book the flight, reserve the hotel, and buy the museum tickets — which
means credentials, payment methods, and irreversible actions. Vendors ship exactly that, because the vendor
who does not ship it loses.

Agent permission prompts are on the same curve as Facebook's 2010 privacy settings panel: a pressure-release
valve that survives about three years and then becomes a checkbox in onboarding nobody reads. So the plan
cannot be to hold the line on agency. **Assume the agency, obsess over what is reversible, and get very good
at knowing within seconds when something has gone sideways and exactly who did it.**

---

## What backs the position, and what does not yet

| Claim | Mechanism | Status |
|---|---|---|
| No Resource write destroys anything | [ADR-004](../adr/004-snodgrass-temporal-resources.md) snapshot sequences; soft delete is a snapshot transition | **Built** |
| Deleting a Star or Galaxy can be undone during a grace window | a tombstone, then a reaper's automatic permanent delete | **Not built** — teardown deletes at once (§ *Two gaps to close at the center, and two we accept*) |
| A bad turn's writes can be undone without losing later ones | an agent that restores prior values from history | **Not built**; nothing reads a past snapshot yet (same section) |
| A signal fires a tripwire, and the tripwire opens a review | none for Nebula; `check-worker-graph.mjs` and `/nightly-pass` run it for this repo | **Not built** (§ *Tripwires over human in the loop*) |
| An injection's read blast radius is capped at the asking user | ReBAC/DAG substrate ([`auth.md`](auth.md) § *The data plane*) | **Built** |
| Every resource change names who made it | `Snapshots.recordedClaims` | **Built** — the full ADR-016 record |
| A record names the agent that acted for a human | server-composed actor, [ADR-016](../adr/016-record-the-acting-principal.md) | **Designed, not built** |
| Destructive and authority-changing acts record the caller's full claims | one shared projection, ADR-016 | **Partially built**: an org tree's changes ride their node's snapshot; the Registry's records have no durable sink |
| A shared answer is the permission-holder's disclosure decision | the consent loop (§ *A worked scenario*); ADR-019 withdrawn 2026-08-26 | **Model settled; brokered ask planned** (`tasks/archive/nebula-agent-posts-as-itself.md`) |
| The inference layer is recorded, not just the message | the agent `Message`'s `codegen` value object, and its turn's `Round`s | **Built**, but for the scaffold's id |
| Every outbound call is recorded and cannot be bypassed | the egress broker as `globalOutbound` | **Designed**; the record itself unspecified |
| The system changes itself from outcome signal | [`self-improving-platform.md`](self-improving-platform.md) | **Direction committed, timing gated** |
| A user-developer's agent has no workstation to compromise | Studio's agent runs in an ephemeral container, not on a laptop (§ *Level 2*) | **Built** |
| A model-chosen dependency cannot reach an unvetted package | none | **Not addressed** — open egress, no container lockfile (§ *Level 2*) |

### Reversibility

This is the one we can already stand behind, and it is unusually strong. Under ADR-004 history *is* the
substrate rather than a feature bolted onto it: every write closes the current snapshot and opens a new one,
committed history is immutable, and delete is itself a snapshot transition. An agent operating on Resources
therefore cannot take a permanent action on user data — not because it is gated from doing so, but because the
storage model has no destructive operation to reach for.

That converts the interview's central prescription from an aspiration into a property. "Rank the permanence,
not the power" is advice most platforms cannot follow, because they would first have to make their actions
rankable. Ours are mostly one rank — and per § *The classifier is the real artifact*, this is the de-risking
move already made for the highest-volume action class, rather than a classification we maintain.

#### Two gaps to close at the center, and two we accept

The edge argument below describes the design. Today two gaps sit at the center, and both are rows in [`roadmap-backlog.md`](../../tasks/roadmap-backlog.md) § *Nebula*.

- **Deleting a Star or Galaxy is permanent today.** `ScopedMeshDO.teardownScope` runs `ctx.storage.deleteAll()` the moment a deletion lands. The fix is soft delete: the scope is tombstoned and stops answering, an admin can undelete it during a grace window, and a reaper then deletes it for good. The permanent delete is automatic on purpose. A deleted scope's storage is cost nobody can be billed for, unlike a live Star's Resource history, which its owner pays for. It also softens a cost [ADR-015](../adr/015-passage-and-dominion.md) accepts, where a careless admin can destroy a scope others are using with only a UI warning in the way.
- **History is kept, but nothing restores from it.** ADR-004 says restoring means re-addressing a prior snapshot, and no operation does that yet. Undo will be agentic, not a deterministic merge of the kind a CRDT does. When a tripwire fires, an agent finds the bad turn's writes through attribution, writes the prior values back as new snapshots, and leaves alone what others have written since. Where someone has since edited the same Resource, the agent can read both edits and ask in chat, which no merge rule can. This undo is what makes pulling a tripwire cheap.

Two other outcomes at the center are permanent, and we accept them rather than engineer them away:

- **A disclosure cannot be taken back.** Authorization caps it at what the asker could already read, and sharing beyond that is a permission holder's decision in the consent loop (§ *A worked scenario*). A wrong disclosure inside those bounds is moderately bad, and we live with it.
- **A data migration on a tenant Star cannot be undone.** [ADR-024](../adr/024-two-versions-keep-an-app-in-step.md) moves a published app only forward. When a migration gets something wrong, the recovery is to roll forward: publish a version that fixes it.

#### Where reversibility stops — and why the gap is at the edge rather than the center

Reversibility covers Resource state. It does not cover an action that leaves the system — an email sent, a
payment taken, a third-party webhook fired — and the outside world is exactly where the interview's "book the
flight" pressure lands. That is a real limit, and stating it precisely is what makes the surrounding claim
credible. But **the comparison is the point, and it runs strongly our way.**

**Every other system doing this has the same gap at its center.** An agent reaching a business system through
an MCP wrapper or an API is operating on data held by something that has no attribution and no reversibility
of its own — so the *primary* data is the unattributed, destructible part. Here the primary data is meant to
live as Resources, where attribution and reversibility are structural. Same word, different blast radius: our
exposure is a rim around an attributed core; theirs is the core.

**Most outside-world traffic is inbound, and it splits cleanly.**

- **Pulled into Resources** — the common case, and there is no gap at all: the moment external data lands as a
  Resource it inherits full history and `recordedClaims`, exactly as if a person had typed it.
- **Used ephemerally** — never persisted, so there is nothing to version. What we keep is the **who and when**
  of the call, plus some of the **what** (the URL, the address) — deliberately not the full content, which
  would mean warehousing third-party data we chose not to keep. ⏳ *Designed, not built:* the hook is the
  egress broker in [`rm3-an-app-reaches-the-outside-world.md`](../../tasks/rm3-an-app-reaches-the-outside-world.md) § *Egress broker*, which
  already has to be an unbypassable choke point for every outbound `fetch` from generated code and already
  carries a metering hook. **A record there is an addition to machinery that must exist anyway, and one the
  generated app cannot evade** — which is what makes this a design property rather than a good intention.

**The genuinely permanent outbound action is the residue, and the answer is advice, not a gate.** When the
permanence lives in someone else's system, no substrate of ours can give it back. What we can do is make sure
the user-developer meets the tradeoff at the moment they wire the action, from something that understands it
better than they do: Studio's system prompt carries these concepts, so a user-developer taking reservations
gets told to build the cancellation path. ⏳ *Designed, not built.* It stays their call — it is their app —
and this is the established shape for governance here: advisory practice with documented-exception override,
never a hard gate. Refusing to let them ship it would be the control reflex the whole position argues against.

⚠️ **The advice is recorded, and how that is framed decides whether it reads as a service or as surveillance.**
The record needs no new mechanism — the advice arrives as a Message in the user-developer's own chat, a
Resource in their own Galaxy under their own grants, with history, exactly like everything else Nebula says.
**So do not describe it as us keeping a record that we told them.** It is *their* history, which they own, and
given the liability shift `strategy.md` § *Why now* documents — strict product liability reaching software,
"reasonable and customary practice" eroding as a shield — a durable record that they weighed the tradeoff is
evidence that serves **them**. It turns into surveillance the moment it becomes something we would report on
or cite back at them, and that is the line to hold: a byproduct they own, never a file we keep.

### Attribution

Attribution is one question asked in four parts, and we have clean answers to two of them.

**Who acted.** `originAuth` on the mesh call context carries the verified claims of whoever originated the
call, propagated automatically across every hop. Resources project it into `Snapshots.recordedClaims` on every
write, so "what changed, when, and by whom" is a lookup rather than a reconstruction. Under impersonation the
record names both parties — the subject and the full actor chain — which is [`auth.md`](auth.md) §
*Impersonation*'s second rule, and ADR-016's whole reason for existing.

**Through what path.** `lmz.callContext.callChain` is the immutable `[origin, …, caller]` list of mesh nodes a
call travelled, extended automatically at every hop and reset only by an explicit `newChain`. It is the
tracing mechanism — provenance is not something a caller threads by hand.

⭐ **Identity rides the whole way, not just at the origin.** The two halves travel together on the same
context: `callChain` is the topology, and `originAuth` — the verified `sub` plus the full JWT payload,
including the `act` chain — is the identity, inherited **unchanged at every hop** and never re-derived. So
any node, however many hops deep, can answer *who is this on behalf of* without a lookup and without anyone
threading it by hand; that is what lets Resources build the `recordedClaims` record from context alone. At a client origin the
identity is even present in the topology element, since a client's id begins with its `sub` and the
Worker checks that against the verified JWT before routing the socket to its host node. **Attribution needs both halves, and
both are already present** — what is missing is somewhere to put them (below), not the data itself.

**Every `callChain` entry is framework-built.** The client's server-side half builds `callChain[0]` from
verified sources, and a client's frame carries no chain at all, so nothing a client sends lands in it;
everything appended downstream is framework-stamped. `originAuth` carries no such caveat — it is replaced wholesale from the verified
attachment. Neither is an authorization input.

⚠️ **Neither of these is persisted anywhere durable except the `recordedClaims` column.** `callChain` lives for the duration of
a call. That column now covers an org tree's changes too, since each node is a resource. The claims ADR-016
requires of the Registry's actions, a membership invited or a session established, still go to the debug
log and nowhere durable ([`auth.md`](auth.md) § *Attribution*). So for those the "know within seconds
exactly who did it" half of the position is, right now, a design and a log line — not a capability. **That gap is the single largest distance
between this document and the system.**

**What the agent read.** ADR-019 committed the read-side mirror — record what an artifact read, re-check
every later reader — and was **withdrawn 2026-08-26**: the level-3 sharing case it guarded (an answer produced
under one participant's authority, persisted as a Message, re-rendered to another) is now the
permission-holder's **disclosure decision**, made in the consent loop (§ *A worked scenario*). Every read runs under
the claims of someone who asked or said yes, and a read of a tenant's data under the claims of the post its
turn took up ([`auth.md`](auth.md) § *When the agent acts*), so a posted answer is still a disclosure
decision — nothing is left to capture.

**What the model actually did.** The three above concern the application layer. The inference layer is a
fourth part, and Studio's chat is where it gets recorded: the agent `Message` carries a `codegen` value object
holding the model id, the self-correction round count, the stop reason, the last build's result and the source
commit the turn read, and each round of the turn is a `Round` Resource holding the model's reply, the reasoning
that never surfaced in the message, and each tool call actually dispatched with what it came to and the claims it
ran under. That is the "nine agents, four tools, three providers" problem answered inside one turn. It is built,
all but the scaffold's id.

### One primitive, two payoffs

Attribution is not only a security primitive. [`self-improving-platform.md`](self-improving-platform.md) names
**credit assignment** as its core research risk — attributing a real-world outcome back to the scaffold
version that produced it. That is the same question this document asks, aimed at a different consumer: *which
component caused this* for security, *which scaffold caused this* for improvement.

The designed shape makes the connection concrete rather than rhetorical. The agent `Message`'s `codegen`
object references its scaffold **by id**, not by embedding the prompt text — which is precisely what turns
credit assignment into a join instead of a diff. Build attribution once and both loops get their input. That
is a strong argument for treating the durable sink as foundational work rather than as observability polish,
and it is worth weighing when the outside-world and observability efforts contend for the same slot.

### Feedback

The loop the interview prescribes — sense, attribute, change the system so it does not recur — is
`self-improving-platform.md`, with its bounded claim, its Goodhart guard, and its timing gates. Two of its
gates are attribution-shaped, which is the same point as above. Nothing here loosens its claim discipline:
the defensible statement remains that scaffolds and secure defaults improve from aggregate outcome signal
against a fixed eval harness, never "self-improving AI."

---

## Level 2 — user-developers in Studio

What the platform owes a domain expert who is not an agentic-development expert:

- **A working starting point for standing guidance,** derived from ours, rather than a blank `AGENTS.md`.
- **A system prompt that pushes toward the loop,** so improving the guidance is the default motion at the end
  of a piece of work rather than a practice they would have to invent.
- **Guidance as files in the app's own git repo,** beside the source it describes, with the agent Message and
  its turn's `Round`s as the record: a guidance edit is a commit whose git author is the person whose authority
  it used, and the turn that made it stores, on each tool call of its rounds, the claims it ran under, beside
  the chat that shows who asked and which paths it wrote — so "who loosened this rule and when" is in
  `git log`, and in full a join through the Message's rounds, and reverting is a git revert. Guidance as
  Resources was the earlier draft, rejected 2026-09-02: it would split the guidance from the tree it describes
  and buy nothing git and the turn's record do not already record.
- **Chat history as Resources,** so the record of how an app came to be is durable, attributable, subscribable,
  and governed by the same grants as everything else in the Galaxy.
- **Chat participation is a uniform floor; permissions above it vary.** Anyone whose message lands in the
  thread may trigger the agent — the DAG `write` check on that durable commit is the only door, and there is
  deliberately no separate invoke-the-agent entry to gate. An owner, a coach, and an invited collaborator with
  one `write` grant all trigger the same way; what differs above the floor is what each may otherwise touch.
- **No workstation to compromise.** § *The control point moved* describes an attack surface a Nebula
  user-developer simply does not have. Studio's agent runs in an ephemeral container on our infrastructure:
  no laptop shell, no local credential store, no personal environment variables, no MCP servers of the
  user's choosing, and nothing that survives the turn. What the Nx payload went looking for is not there to
  find. ⭐ Worth stating plainly, because it is one of the few security properties in this document that is
  **true today** rather than designed — and it is the answer to "your user-developers are running coding
  agents too, so you inherit that whole problem." We inherit the dependency half of it, below, and not the
  rest.

⚠️ **The dependency half is NOT absent, and it is live.** The build box runs `npm install` over the open
network against dependencies a model chose, so an invented package name is a real path into a generated app
— the third bullet of § *The control point moved*, pointed at us. `apps/nebula/container/app/` also ships no
committed lockfile, so the baked versions re-resolve at every image build. `tasks/roadmap-backlog.md` § *Nebula*
already carries both pieces, filed as build hygiene and as a security pass on widening the build box.
**Neither is filed as this problem**, and § *What backs the position* now says so rather than leaving the
gap where a reader would assume coverage.

Governance here is advisory practice with documented-exception override, never a hard gate — consistent with
how we treat guidance in this repo, and with the anti-friction half of the security wedge
([`_review-lens.md`](_review-lens.md)).

## Level 3 — the AI inside a generated app

The claim is `strategy.md`'s and is stated there exactly; do not restate it loosely here. What this document
adds is the two commitments that keep it true *after* an answer exists:

- **Attribution** — an agent answer is written as a Resource by a principal, so who produced it is recorded
  rather than inferred.
- **Disclosure is a decision, not a leak** — sharing an answer beyond the asker is the permission-holder's
  call, made in the consent loop that [`agent-first-ui.md`](agent-first-ui.md) § *Austen joins* walks. (ADR-019's stored-observations re-check was
  withdrawn 2026-08-26 in its favor: no system re-authorizes a pasted answer against source ACLs, and
  neither do we.)

Both are level-agnostic. A generated app's chat and Studio's chat get them from the same substrate.

## A worked scenario — why the refusal is structural

The scene is [agent-first-ui.md](agent-first-ui.md) § *Austen joins*. Jennifer, Universe admin, has built a shopping list app, and households have signed up as its tenants. Austen is a UX designer she invited: `scopeAdmin` over the app's `.dev` Star, with no authority over any tenant Star. Austen asks Studio's agent a question only the tenants' data can answer. The agent can't answer from her access, and asks Jennifer, who picks (a): answer here in the chat. Her other choices were (b) making Austen an admin of the app permanently, (c) the same grant with an expiry, and (d) none of these.

Had Jennifer picked (b) or (c), the answer would have been identical — Austen could simply have kept asking.
And option (a) is a **disclosure decision**: the answer lands in a chat whose readers include Austen, exactly
as if Jennifer had run the query and pasted the result — the act that replaced ADR-019's stored-observation
re-check (withdrawn 2026-08-26).

**The refusal is not a policy the model could be talked out of.** Studio's agent holds no authority of its
own over tenant data; it acts as the person who prompted it, and the query carries *that person's* reach
([`auth.md`](auth.md) § *When the agent acts*). There is no phrasing, no jailbreak and no
system-prompt edit that makes Austen's token reach a tenant Star, because the check never consults
the model at all. Standing guidance that merely *discourages* the answer would be a lock a
sufficiently clever prompt picks; this is a lock with no keyhole on the model's side. What the model does
choose is which waiting post to take up, and so whose claims run: a steered choice could act on Austen's
request in Jennifer's turn, but only by answering Jennifer, on the record as hers.

**The escalation is the same primitive, pointed up the tree.** Studio's agent does not invent an approval
flow: it fires the ordinary request-access climb to the nearest ancestor holding `admin`
(`tasks/on-hold/request-access.md`), which is resolvable client-side precisely because the org tree
and its grants are universally visible ([ADR-008](../adr/008-full-org-tree-visibility.md)). Nothing
is auto-granted. A human with the authority decides, and options (b) and (c) are grants like any
other — with (c) time-boxed, which is the option most reviewers forget exists.

**This is not a Studio feature.** Every app built on Nebula ships an AI chat by default, over the
same substrate, so a tenant's own end user asking their own too-broad question meets the identical
wall and the identical offer to route it upward. Level 2 and level 3 differ in who is asking, not
in what stops them (§ *Three places AI runs*).

⇒ **The security boundary is a junction, not a dead end** — a refusal that arrives with the name of
the person who can lift it, and a one-click path to asking them. `strategy.md` § *A refusal names
who can say yes* is where this claim is made in the abstract; this is what it looks like
from inside. The reason it can be laid quickly is that the track and the switch are the same
mechanism the app already runs on: a grant on a DAG node, requested by a climb the client computes
locally.

> ⏳ **Designed, not built.** The *refusal* is real today — Austen's query fails the data-plane check
> because her token cannot reach those Stars. Everything after it is design: the request-access
> notify/approve transport is unspecced, AI-initiated elevation is explicitly post-demo in its own
> task file, the time-boxed grant in option (c) has no mechanism yet, and Studio's agent does not yet appear
> as an actor on the resulting records (`auth.md` § *When the agent acts*). Read this as the
> target, not a demo script.

---
---

## Claim discipline

Read alongside `strategy.md` § *Why now*'s claim discipline and the withdrawn ADR-019's ceiling paragraph (kept in its body; the claim-discipline point outlives the withdrawal). Both apply here
without amendment; these are the additions specific to this document's argument.

1. **"Assume the agency" is not "deprioritize security."** It reads that way out of context, and this document
   contains several lines that do. The argument is that control-at-the-gate does not work on generated
   behaviour and that the effort belongs in reversibility, attribution, and feedback — a *reallocation*, not a
   reduction. Never let it be quoted as an argument against the non-overridable secure-by-default substrate,
   which stays non-overridable.
2. **Provenance caps blast radius; it is not a proof of non-leakage.** Once text is generated, provenance is a
   claim *about* the text, not a property of it — a model can paraphrase a resource's content into a sentence
   that survives redacting that resource. Say "every reader is re-authorized against what produced this."
3. **Do not describe unbuilt mechanisms in the present tense.** The table in § *What backs the position* is the
   authority; the durable attribution sink in particular does not exist. A reader — human or a fresh session —
   who takes this document for a description of the system will build against a sink that is not there.
4. **Represent the opposing position as its authors actually hold it.** The single fastest way to lose this
   argument is to attribute "keep a human in the loop" to people who have published careful evidence against
   it. § *The strongest version of the other view* is written to be quotable *by* Hughes without complaint;
   keep it that way. Our disagreement is narrow, specific, and stronger for being narrow: not that controls
   are wrong, but that a catalog has no feedback term.
5. **"The cure for excessive agency is more agency" is a claim about *our* substrate.** It holds because
   reversibility is structural here. It is not a general-purpose defence of unbounded agency, and it should
   not be offered as one to anyone whose platform destroys data on write.
6. **Write "tripwire" as a practice, never as a product name.** Tripwire is also a commercial file-integrity product and a trademark, and a security audience may hear the product first. In our copy the word names what we do, and no Nebula feature should be called that.

---

## Open questions

- ~~**Should this file be `_`-prefixed?**~~ **Resolved 2026-08-07 — yes.** The criterion in
  [`_review-lens.md`](_review-lens.md) is content that is correct but misread out of context, and this is the
  clearest case in the directory: § *The part nobody wants to say out loud* reads as "we deprioritize
  control," and § *The strongest version of the other view*'s honest concession — that we have solved being
  right and not being auditable — is precisely the sentence you do not want an enterprise buyer meeting cold.
  Prefixing costs nothing functionally, since the review lens still loads `_` files.
- **Does the client-supplied tail of `callChain` need hardening?** It is provenance and never an authz input,
  so nothing is currently exploitable through it — but an attribution record built from a partly
  client-supplied path is a record that can be shaped by the client, which is precisely the trust boundary
  ADR-016 draws (server-stamped vs client-supplied). Narrow by construction — it touches the topology half
  only, since `originAuth` is replaced wholesale from the verified attachment — but decide it before any
  durable sink consumes `callChain`.
- **Does the inference-layer record deserve its own commitment?** (Its former candidate home, ADR-019, was
  withdrawn 2026-08-26.) Which model, which scaffold, which tool calls is its own axis, currently pinned only
  in task files. It may deserve its own ADR once the chat work lands and gives it contact.
- **What exactly does the egress record hold?** § *Where reversibility stops* commits to the who and the when,
  and to *some* of the what — the URL, the address — while deliberately declining the full content of an
  ephemeral call. Where that line falls per connector is unpinned, and it is the one place where recording
  more could itself become a liability (warehousing third-party data we chose not to keep).
- **Does the advisory path need any teeth at all?** The current answer is no — advice plus the user-developer's
  own record, no gate. Worth re-deriving once real money moves through a generated app, since that is the
  point at which "we told them" stops feeling sufficient to everyone but us.
- **Who owns the codegen loop's own dependency surface?** § *Level 2* names what is exposed: the build box
  installs model-chosen packages over open egress against no lockfile, into apps that then ship to real
  tenants. `tasks/roadmap-backlog.md` § *Nebula* holds both pieces as hygiene, which is why nobody has had to decide
  whether the answer is the egress broker, a registry allow-list, a committed lockfile, or advice to the
  user-developer. It is also the one place this document's own argument cuts against us: a hallucinated
  package is installed *once* and is permanent in the built image, so it lands on the irreversible side of
  § *The classifier is the real artifact* and is exactly the small tail a gate is supposed to be for.
  - **Checking a package's provenance attestation at install is a further candidate.** It catches a version published with a stolen token, which carries no attestation from the package's own CI. It does not catch a package that was malicious from its first version, which is the invented-name case.
- **What is the durable sink, and when?** ADR-016 deliberately leaves the destination open (log stream, or a
  table the action writes itself) and imposes no schema obligation. § *One primitive, two payoffs* argues this
  is foundational rather than observability polish — but it is currently owned by neither track.

---

## Appendix — source artifact, 2026-08-06

⚠️ **Frozen. Do not edit, sync, or correct for code drift.** This is the interview as sent, and its value is
that it is what was actually said. Everything above is the evolving reading of it. Recipient's name removed;
otherwise verbatim.

> **Subject: Re: OWASP Top 10 for LLM Applications 2026**
>
> Email is easier than a call today, so here you go. I'm going to answer about half your questions and reframe
> the rest, because I think the premise underneath most of them is wrong. Use whatever's useful. Fair warning
> that this will probably contradict everyone else you talk to.
>
> **START HERE: THE ONE PIECE OF GOOD ADVICE, AND WHY EVERYONE WILL MISREAD IT**
>
> The project leads telling you to build systems where nothing important breaks when the model gets fooled is
> the single best thing on that list. It's also the thing the industry will hear backwards. Security people
> hear "contain the damage" and immediately reach for a control. Another gate. Another approval step. Another
> policy engine sitting in front of the agent asking mother-may-I.
>
> That reflex is going to fail, and it's going to fail for a boring reason: you cannot inspect your way to a
> secure agent. With traditional software, the behavior is a fixed artifact. You can review it, scan it, sign
> it. With an agent, the behavior gets generated fresh at runtime, every run, and it's never quite the same
> twice. You are trying to pre-approve something that doesn't exist yet. Good luck.
>
> The answer is feedback, not control. Sense failures fast, attribute them precisely, and then let the system
> change itself so it doesn't happen again. Security for agents is going to look a lot more like SRE than like
> AppSec. Stop building guardrails. Build a nervous system.
>
> **EXCESSIVE AGENCY AT NUMBER THREE IS THE MOST WRONG-HEADED THING ON THAT LIST**
>
> This is where I'll lose people. Excessive agency jumping to number three is going to age like milk.
>
> Here's the irony. The only way you ever get a system that repairs itself is to give the AI enough agency to
> repair itself. Recursive self-improvement, with humans steering at high altitude and the machine doing the
> actual fixing. Every time you clip agency in the name of safety, you also clip the system's ability to
> detect and close its own holes. You end up with something less capable AND less safe, and you feel terrific
> about it because a checklist got filled out.
>
> The cure for excessive agency is more agency, pointed at the right thing.
>
> And I'd argue agency was never the right risk variable in the first place. Reversibility is. An agent that
> can take ten thousand actions you can undo is dramatically safer than one that can take three you can't.
> Nobody's blast radius got bigger because the agent could do more things. It got bigger because the agent
> could do one permanent thing. Rank the permanence, not the power.
>
> **PROMPT INJECTION AT NUMBER ONE: THE BETTER QUESTION IS WHY NOBODY HAS FIXED IT**
>
> You asked why it's still number one. The more interesting question is why four years of very smart people
> have failed to kill it. The answer is that it isn't a defect. Instructions and data ride the same channel.
> That's the architecture, not a bug in it.
>
> Prompt injection is a permanent weather condition. You don't cure weather. You build a roof and you check
> the roof.
>
> The reason it stays at number one is that we keep treating it like a vulnerability that has a patch coming.
> It doesn't. Every dollar spent on a better injection filter is a dollar not spent on making the consequences
> of a successful injection boring.
>
> **ON THE PRACTITIONER DATA DISAGREEING WITH THE INCIDENT DATA**
>
> Don't treat that as a flaw in the methodology. It's the most informative thing in the whole report.
> Practitioners tell you what they're afraid of. Incident data tells you what got caught and was embarrassing
> enough that somebody wrote it down. The gap between those two numbers is a map of our blind spots.
>
> Unbounded consumption is the clean example. It doesn't show up in a breach report. It shows up in a cloud
> bill, three weeks late, and it gets filed under "finance" instead of "security." That's not a risk that
> grew. That's a risk we finally started noticing.
>
> **WHAT'S MISSING**
>
> Attribution. When something goes wrong across nine agents, four tools, and three model providers, almost
> nobody can tell you which component actually caused it. That will never make a top ten list because it isn't
> a vulnerability class. But it's the reason all ten of the others are hard, because you cannot run a feedback
> loop on a system you can't attribute. Without it, agent security is vibes and hope.
>
> I'd also note that the containment advice is real work, not paperwork. Deterministic, per-user data access
> enforced beneath the model is the kind of thing that makes the feedback loop safe to run at all, and it's a
> fraction of the market's attention compared to injection detection.
>
> **THE PART NOBODY WANTS TO SAY OUT LOUD**
>
> There's an assumption running through this whole conversation that we get to choose between powerful AI and
> safe AI. We don't. Nobody in the history of computing has ever chosen security over capability, and they
> aren't going to start now.
>
> Users do not want an AI that suggests an itinerary. They want it to book the flight, reserve the hotel, get
> the dinner table, and buy the museum tickets. That means credentials, payment methods, and irreversible
> actions. Vendors are going to ship exactly that, with or without our blessing, because the vendor who
> doesn't ship it loses.
>
> Remember when Facebook came out and everybody said it had destroyed privacy? They took a public beating, and
> they responded by shipping a beautiful granular privacy settings panel. That panel was a pressure release
> valve. The product still required people to move their entire lives onto the platform, and that is precisely
> what happened. Today we post things that would have looked insane to share in 2006 and nobody blinks.
>
> Agent permissions are on the same curve. The consent prompts we're building right now are the 2010 Facebook
> privacy settings. They'll survive about three years, and then they'll be a checkbox in onboarding that
> nobody reads.
>
> So the plan can't be "hold the line on agency." The line will not hold. The plan has to be: assume the
> agency, obsess over what's reversible, and get very good at knowing within seconds when something has gone
> sideways and exactly who did it.
>
> **LAST THING**
>
> The 2026 list is a fine artifact for what it is. Being scared of the right things is a decent start. My
> worry is that it gets handed to a compliance team, converted into ten checkboxes and a quarterly review, and
> we spend the next three years building agent systems that are audited to death and still can't tell you why
> they did what they did.
>
> Happy to do a quick call before your 6 p.m. if you want to push back on any of this. Let me know how you
> want the title and affiliation.
>
> Larry
