---
status: rough draft
status_dated: 2026-12-05
working_agreement: |
  Rewritten whole on 2026-12-05, when the product took the one name Lumenize.
  "Nebula" is a code name and appears here only inside a path or an identifier.
  The MIT packages are "Lumenize Mesh". "Studio" describes the app a
  user-developer builds in. It is not a second brand.

  The prose states the TARGET in present tense. Anything true only of today's
  code goes in a blockquote opening with "**Today's code differs.**", as
  auth.md does, so every gap is listed by one command:

      grep -n '^> \*\*Today' docs/vision/strategy.md

  This doc, enterprise.md and self-improving-platform.md are dual-purpose: a
  pitch leave-behind AND the /review-task product-vision lens. Files prefixed
  `_` are internal-only and feed the lens, not the pitch. deck-workplan.md is
  the internal pitch-process gap list.

  Pitch-process and evidence-confidence notes belong in deck-workplan.md.
  Here, state the position. Where a position rests on thin evidence, attach a
  "TODO: CONSIDER" with the evidence in [square brackets], never an inline
  hedge. Claim-boundary notes (how a claim must be worded) stay here.

  The strategic checks are cited by number from other files. Their numbers
  are append-only: never renumber or reuse one.
---

# Lumenize Product Strategy

> **Lumenize is where domain experts build secure SaaS apps — and get paid.**

The macro thesis is that AI is the earthquake creating fissures that the traditional software development factory and roles are collapsing into, and at the same time creating new higher ground for the rise of the solopreneur/intrapreneur.

This document is internal. It covers Lumenize the platform. Lumenize Mesh, the MIT-licensed packages underneath it, is the substrate here and not the subject. `/review-task` also reads this document as its product-vision lens, and flags a task that works against the checks near the end.

The document opens with the positioning and why the timing is right. It then covers who buys and when, and how a domain expert gets to a shipped app. It ends with what protects the business, how the money moves, the checks and the open questions.

---

## The positioning, in one line

**Lumenize is where domain experts build secure SaaS apps and get paid.**

Each of these words carries weight:

- **Secure.** Security is the default, not a feature someone remembers to turn on. The same access control governs the agent in the chat, so it answers only from data the asking person may already see. This is the wedge (§ *Why now*).
- **SaaS apps.** Real products with real end users, not toys or demos. The unit of value is a deployed, multi-tenant app that can earn revenue.
- **Get paid.** The builder can charge their customers. This motive outlasts novelty, and it makes Lumenize a business platform and not a hobby gallery.

**The persona is the user-developer.** A user-developer is a solopreneur or intrapreneur who is a domain expert and may not be an experienced coder. We never say "vibe-coder".

**The design center is one visionary, not one person in the room.** The user-developer is whoever has the idea and drives it: one decision-maker and one buyer. They are not assumed to work alone. So "bring in whoever you need" is part of the pitch to the visionary, and inviting a collaborator is a normal thing a user-developer does. We still do not sell to teams, and the product must be worth paying for before anyone else is invited.

**TODO: CONSIDER** *[Three of the four builders we can observe brought in a second person. That is strong on direction and thin on magnitude. `deck-workplan.md` item 2 has the sample and the metric that would settle it.]*

**Each part of the pitch has one job:**

- **Get paid, with agentic speed, is the acquisition hook.** A builder shows up for it, because solopreneurs choose tools on outcome and not on fear of liability.
- **Secure is the trust moat.** It is why they stay, why their end users pay, and the whole of the enterprise expansion.
- **The coach loop is the conversion layer between them.** It is how a domain expert who came for the outcome gets to a shipped, paying app (§ *The coach in the loop*).

Do not pitch security as the reason to sign up. Pitch it as the reason a builder can charge money on day one and never look back.

---

## Why now

The agentic-build space is a red ocean. Replit and Lovable lead a field that includes Cursor, v0, Bolt and Claude, and all of them are converging on integrated deployment. "An agent builds your app" is a feature war against better-funded incumbents, and we would lose it.

**The wedge is that those apps aren't secure.** The tools reliably generate a working UI and ship it wide open. The failure compounds at every layer:

- **Authentication.** Independent scans find that most vulnerabilities in vibe-coded apps can be reached with no authentication at all. ([Escape.tech](https://escape.tech/blog/methodology-how-we-discovered-vulnerabilities-apps-built-with-vibe-coding/), 5,600+ apps, 2025.)
- **Access control.** Missing row-level security is endemic. Lovable's [`CVE-2025-48757`](https://nvd.nist.gov/vuln/detail/CVE-2025-48757) (CVSS 9.3) let anyone read and write arbitrary tables. One [scan](https://mattpalmer.io/posts/cve-2025-48757/) found **170 live projects** leaking emails, phone numbers, payment data and API keys.
- **The agentic layer.** Nobody has a reliable way to stop an AI assistant from answering with data the asking user shouldn't see. [OWASP's LLM Top 10](https://genai.owasp.org/llmrisk/llm01-prompt-injection/) states there is *no fool-proof prevention* for prompt injection. It has already shipped: [`CVE-2025-32711`](https://msrc.microsoft.com/update-guide/vulnerability/CVE-2025-32711) ("EchoLeak") was a **zero-click** leak from Microsoft 365 Copilot.

If Microsoft can't bolt this on safely, a domain expert on Replit can't either. The entire field is insecure by default, and nobody else is structurally attempting the agentic layer.

**The industry's answer is pointed at the wrong place.** The obvious counter is to run a scanner over the generated code. That assumes the pipeline "shift left" was built for: a human writes code, opens a pull request, and a scanner reads what came out. Generated code never arrives that way. It arrives from an agent taking hundreds of actions nobody reads, already installed, wired, and often deployed. So the scanner finds what is already broken and already live. Building the platform so the default is not broken is the only control that acts before that. *(Framing from Chris Hughes, Resilient Cyber, 2026-09-10.)*

**The cost of that insecurity just went up.** These shifts turn an insecure app from an embarrassment into an existential risk for its builder:

1. **The liability regime is turning against the shipper.** The EU Product Liability Directive (2024/2853) extends strict product liability to software, and member states must transpose it by 9 December 2026. The Cyber Resilience Act adds security-by-design obligations, and NIS2 adds personal executive liability. How far each reaches into pure SaaS is still being tested. The direction is one-way: "reasonable and customary practice" is eroding as a shield.
2. **Attacks run at machine speed.** Autonomous exploitation agents now work the application, API and auth layer, which is what these generated apps leave open. Their speed and cost make every exposed app worth probing.

*(Deck discipline: state the liability claims as direction of travel only. Any attack success rate used externally must carry a citation, because the widely repeated ones don't survive sourcing.)*

A domain expert building their own SaaS app cannot personally secure it, and the law no longer forgives them for failing to. **Lumenize's answer is that they don't have to.** The platform makes the default app a secure app. Our competitors cannot make that claim, because they let you deploy anywhere and write arbitrary server code.

### The substrate, in plain English

- **One tenant cannot reach another.** Every account, app and tenant has its own address, such as `tenant1.crm.acme.lumenize.dev`, and its own storage. A call made from one tenant's page is refused at another tenant's door, before any app code runs.
- **Inside a tenant, every piece of data knows who may see it.** Access control is a graph of relationships, not a list of roles. A shared shopping list is one node: its creator holds `admin`, and each person it is shared with holds `write`. The same graph gates what a person may do as well as what they may read, and there is no second permission store to drift from it.
- **Nothing is silently destroyed.** Every change is a new version. When a mistake marks 400 invoices paid instead of one, the old values are still there to write back. The same history answers how something changed over time.
- **Every change names who made it.** When the agent acts, the record names the person it acted for and the agent as well. Nobody has to remember to add an audit log.
- **Concurrent edits can't silently overwrite each other, and a retried request can't apply twice.**
- **Data survives the wire intact.** No lossy translation sits between client, network and storage. Those seams are where type confusion, a classic source of vulnerabilities, creeps in.
- **Every node speaks through one guarded core.** One implementation receives a call, verifies who is calling and enforces what they may do. A new capability composes it, and nobody hand-rolls a security check.

Each of these is written down as an Architecture Decision Record, a short commitment that our automated review checks every piece of work against. So the guarantees can't erode one convenient exception at a time. *(Internally: ADR-002 · 004 · 005 · 007 · 015 · 016 · 025 in `docs/adr/`.)*

### Secure and agentic are one claim

**An agent on Lumenize can never read what the asking user can't read.** The agent has no login and no access of its own to an app's data. It works under the permissions of the person whose message it is answering. Where it isn't obvious whose those are, it says so in the chat: *"I'm going to proceed under Austen's authority because she asked."* Everyone else bolts AI on afterward, and the model sees more than the user should.

The agent runs in a pair of places, under the same rule. In Studio it builds the app with the user-developer. In a finished app it answers that app's end users from their own data.

> **Today's code differs.** An app can't be published yet (`tasks/roadmap-pre-alpha-fast-follow.md`, row RM5). So its agent answers only the people who try the app while it is being built, and no end user.

**State the claim exactly that way.** It is the bounded, defensible one. Prompt injection can still misuse data inside the user's legitimate reach. What the platform guarantees is that the damage from any such attack stops at what that user could already see. "An AI that can't leak", unqualified, is an absolute that a CISO-grade reviewer will break.

**We do not make the agent safe by making it weak.** The usual advice is to give an agent as little power as possible and put a person in front of each action. People approve nearly every prompt, and the friction sends them to tools that ask less. We rank an action by whether it can be undone, not by how much it can do. Almost everything on Lumenize can be undone and traced to a person, so the agent is free to act. Approval is kept for the few actions that cannot be undone, such as a payment taken or an email sent. The [Manifesto for AI Agency](manifesto.md) states this as seven lines, and [`_ai-security.md`](_ai-security.md) argues it.

### A refusal names who can say yes

The obvious objection is that an agent which sees only what the user may see gives worse answers than one which sees everything. These answer it:

- **The user's legitimate reach is precise, not coarse.** A graph of relationships gives a person everything their relationships entitle them to. So the agent rarely lacks data it should have had.
- **A refusal is a junction, not a dead end.** Every member can see who holds which grant. So when Sam asks a shopping app's agent for a list he can't read, the agent knows whom to ask. The owner's yes shares that one answer, and grants no access to the data behind it. The owner can also agree to add Sam to the list for good.

Secure-by-default and best-answer stop being a tradeoff. Competitors with no real access model can't follow.

> **Today's code differs.** Where nobody holds the grant that would allow it, neither the agent nor a page of the app can name whom to ask. `tasks/on-hold/request-access.md` holds that question.

### Independent corroboration: YC's Fall 2026 RFS

Y Combinator's [Fall 2026 Requests for Startups](https://www.ycombinator.com/rfs) names **A Cloud for Small Software** (Pete Koomen) as a category it wants funded. Its framing is ours: this software is now easy to build and still hard to deploy and share, because the incumbent clouds were designed for software that scales to many users.

The part that matters to us is the hard problems it names. One is that *"auth & permissions are hard"*. Another is that letting nontechnical users share arbitrary code securely is hard. Both are what our substrate exists to solve. A third is every company wanting to customize the environment its software runs in. That is our garden's ceiling, stated by someone with no stake in our answer (§ *Honest about the ceiling*).

Hold to this discipline before using it externally:

1. **It corroborates the infrastructure thesis, not the positioning.** YC's small software is bespoke tools with a handful of users. Our unit of value is a multi-tenant app that earns revenue. Never let the RFS pull the product toward internal tools for one team.
2. **Security is not that RFS's headline.** It appears as a hard sub-problem beneath deployment simplicity. That confirms our own ordering: builders show up for the outcome and the speed, and secure is why they can charge money and stay.

---

## Chat over components

**An app's first draft can be read-only views and a chat.** Most of what a form or a button does, a person can ask an agent for in a sentence. So a domain expert reaches a useful app before any screen design exists. A control earns its place when a person does the same thing many times a session, like checking off a grocery item.

This matters to the strategy in a specific way. The form builders and low-code tools we will be compared with sell precise control over screens. We sell the outcome, and the chat is the fastest path to it. [`agent-first-ui.md`](agent-first-ui.md) carries the argument.

---

## Segments & sequencing — one wedge, two buyers

Lumenize is **one product with one wedge, sold to two buyers in sequence**. It is not a pair of strategies.

- **Now: the self-serve wedge.** Solopreneurs and intrapreneurs adopt Lumenize bottom-up to build a secure app, ship it and get paid. An intrapreneur is a solopreneur with an employer.
- **Later: the enterprise expansion.** Once the model is proven, the enterprise buys, to govern, secure and scale what its people are already doing on Lumenize.

This is the dominant enterprise-SaaS pattern of the last 15 years, and Slack, Dropbox, Figma and GitHub all grew by it. Individuals adopt, then the org buys to govern what they adopted. The bottom-up motion is the enterprise land motion, and we run no separate enterprise play.

**The expansion eventually dwarfs the wedge.** Enterprises already know their domain experts are building on insecure tools, and that enforcement fails because the best people route around a ban. The resolution is never a better ban. It is a sanctioned, secure way to do what they are already doing, which is the arc that turned shadow IT into cloud-native and DevSecOps. [`enterprise.md`](enterprise.md) has the full thesis, the buyer and the timing gates.

**The enterprise-governance surface is gated behind a proven self-serve wedge.** It means SSO, audit logs, admin and org controls, and compliance. Building it early is the same error as shipping features that need density before density exists.

---

## The coach in the loop — how a domain expert actually ships

Every citizen-development thesis has the same credibility hole: most non-coders stall, and templates, docs and forums don't unstall them. Our answer is structural. **The chat where the user-developer builds is multi-participant by construction.**

**What is built is an open invitation.** The builder invites whoever they need into the thread: a coach, a designer, a subject-matter peer, a teammate. Everyone invited can post, follow the thread and ask the agent to act. Permissions above that floor vary by person, and participation does not. A coach is one use of the invitation. Describing it as "a coach can join your chat" undersells it, because it names one case and makes a general capability sound like a support service.

**The coach is our go-to-market motion on top of it.** A human coach joins a builder's chat, sees exactly what they are struggling with, and unblocks them in place. Coaching is success-enablement, and it is also the highest-bandwidth product feedback loop available. Every intervention yields one of these:

- **A workaround**, which is a change proposal for Lumenize. The coach just proved the gap and the fix in a live session.
- **A discoverability gap.** The capability existed and the builder couldn't find it.

Every product Larry has shipped has had this loop. It has been hard to sell in advance and decisive in practice every time.

**The market now has reference points for the shared chat:**

- **A vendor shipped it.** [Anthropic's Claude Tag](https://www.anthropic.com/news/introducing-claude-tag), announced June 2026, is one shared agentic chat with several humans, where anyone can pick up the work where the last person left off. Anthropic reports that about 65% of its product team's code now comes that way. It targets small teams, so it carries over directly to the intrapreneur inside an enterprise team ([`enterprise.md`](enterprise.md)).
- **An investor is asking to fund it.** YC's Fall 2026 RFS asks for **Multiplayer AI** (Aaron Epstein): anyone on a team can drop into the same live agent session, watch it work, redirect it and hand it off. That is our participation floor, described by someone who has never seen Lumenize. The match is to the general invitation and not to coaching.

**Coaching is a scale question, and that is fine at wedge stage.** Human touch doesn't scale like software. The coach loop is how the wedge converts and compounds while the platform is young. Over time the same feedback trains the platform's own agents, docs and defaults ([`self-improving-platform.md`](self-improving-platform.md)).

---

## The walled garden is the moat (and its own ceiling)

Lumenize is intentionally constrained:

- **You deploy to Lumenize.** Full stop.
- **An app's server-side code is small and sandboxed.** It is the app's data types and a few hooks that run inside the app's own tenant.
- **The outside world is reached through one governed door.** Email, webhooks, scheduled work and other services' APIs go through a secrets vault and an egress broker that the platform owns.
- **The creative surface is the client side and the chat.**

> **Today's code differs.** The governed door is designed in `tasks/rm3-an-app-reaches-the-outside-world.md` and not built. A generated app cannot yet reach an outside service.

**The constraint is an asset because it makes every app the same underneath.** Fragmented competitors cannot cleanly do what follows from that:

1. **Real one-click remix-and-run.** There is no "works on my infrastructure". Anyone can deploy any app.
2. **Remix without inheriting risk.** Fork a stranger's app on another platform and you inherit their access-control mistakes. Here the platform keeps a fork secure even if the original author was careless.

> **Today's code differs.** Remix is not built.

### Honest about the ceiling

The garden caps what can be built. The most valuable apps often need the server-side flexibility we sandbox, and "you deploy to Lumenize, full stop" is the platform-risk story competitors will tell. We accept this trade deliberately. Our bet is that secure-by-default plus get-paid outweighs the lock-in objection for this persona.

### Why the platform beneath us won't just do this

**The moat is the substrate, not the deploy target.** It is years of opinionated engineering that exists because we refuse arbitrary server code. The agentic-builder incumbents can't follow without first abandoning deploy-anywhere and arbitrary server code. That would break their core promise to their existing base.

**Assume Cloudflare keeps building up-stack wherever it drives consumption.** [Cloudflare OS](https://blog.cloudflare.com/cloudflare-os/) is an open-source agentic build-and-automate platform aimed at non-developers. A pitch that leans on "they sell primitives, we sell a platform" will get caught. The distinction that survives is narrower, and they drew it:

- **They protect the org from the agent. We protect an app's end users from each other and from the agent.** Their control point is the Gatekeeper, a Worker per external service that the adopting organization writes by hand. That is the right design for their customer. It has no access control inside an app, because everyone using it is an employee behind Cloudflare Access. Ours is a default you inherit, not a policy you must get right per service.
- **They have no external end users, so no "get paid".** The business in § *Three flywheels* needs many tenants per app, payments and payouts, discovery, and trust and safety. Cloudflare monetizes consumption, and none of that is on their path.
- **Theirs is a kit you operate, not a product you buy.** It is self-hosted into your own Cloudflare account. [`enterprise.md`](enterprise.md) § *The newer objection* has the depth.

Cloudflare Workers is our infrastructure and not our competitor on this ground: they win when we win.

---

## Three flywheels — know which one is the business

A recurring strategic error is to conflate these. They are different network effects, and the first does not spin the second.

| Flywheel | Mechanic | Role for Lumenize |
|---|---|---|
| **Builder → builder** | fork, remix, shared components, lineage | Acquisition and inspiration. Real, but not the business: most artifacts are never forked. |
| **Builder → user** | a builder's app reaches paying end users | **This is the business.** A two-sided marketplace: payments, payouts, trust, discovery, distribution. |
| **User → user** | the apps themselves are social | Matters only for apps that happen to be social. Not a platform-level effect. |

The crown jewel is **builder → user**: a domain expert builds a SaaS app and reaches paying customers on a secure substrate. These mechanics attach to it:

- **Commerce enforces security.** The moment an app charges real customers, its security stops being optional. Paying end users demand it, and processors like Stripe suspend merchants who get breached. A solopreneur cannot pass that bar alone, and the platform passes it for them. So "get paid" and "secure" are one product, not a pair of features.
- **Every deployed app is distribution.** A builder's app reaches end users who are themselves potential builders. They can see it runs on Lumenize and remix it into their own. This is the Shopify and Calendly loop, and it does not make the product a social network.

### How the money moves: one wallet, spent in any app

*Proposed 2026-12-05. Not yet decided. [roadmap-pre-alpha-fast-follow.md](../../tasks/roadmap-pre-alpha-fast-follow.md), row RM322, first has Lumenize sell only its own usage from the wallet. The rest is decided after that has run (Larry, 2026-12-29).*

**An end user buys usage from Lumenize once and spends it in any app on the platform.** Lumenize then pays each user-developer for what was spent in their app.

Dana buys a $50 usage pack. This month she spends $12 in a bookkeeping app and $3 in a scheduling app, at the prices each user-developer set. Lumenize keeps its cut of the $15 and pays the rest to those user-developers. The other $35 stays with Dana for next month, or for an app she has not found yet.

The proposal uses these terms:

- **Wallet.** The dollar balance one person holds with Lumenize. It belongs to the person and not to an app, because a person already has one session and one profile across the platform.
- **Usage pack.** A one-time purchase that adds to the wallet. A $50 pack adds $50.
- **Allowance.** The usage an app includes each month in its own price or its free tier. An app spends its allowance first and draws on the wallet after that.

The wallet does these things for the business:

- **The user-developer never sets up payments.** Lumenize is the merchant of record. It takes the card, handles tax, refunds and chargebacks, and sends the payout. A domain expert sets prices and does nothing else to get paid.
- **The user-developer never fronts the cost of the model.** Under a flat subscription, one heavy user of an AI feature can cost more than they pay. Here the wallet pays for each use as it happens, at a price that covers the model and the user-developer's margin.
- **The second app has no checkout.** A person with a balance can pay a stranger's app the first time they use it. This is the one benefit that needs many apps, and it costs nothing to carry until they exist, because the wallet already does the other jobs for a single app.

These choices shape it:

- **Each app sets its own prices, and the wallet is never a pool.** A pool charges one fee and divides it among apps by share of usage. Usage is not value: a payroll app opened twice a month is worth far more than its share of minutes. A pool also pays for farmed usage, which is the anti-slop problem with money attached.
- **The wallet is counted in dollars.** An app shows its prices in dollars, such as `$0.40 per report` or `$20 a month`. A unit of our own would leave a buyer unable to say what a $50 pack buys.
- **A subscription is a monthly draw on the wallet.** An app that charges `$20 a month` takes $20 from the wallet each month. So the wallet is the only way to pay from the first paid app, and no per-app billing exists to replace later.
- **Each billable action carries two identities, and every call already holds both** (Larry, 2026-12-09). The token's `sub` names who did it, and so whose wallet pays. The Star the call ran on names the app, and so the user-developer Lumenize pays. The person is the unit of spending and the Star is the unit of income. Neither is the unit of price: a Star nobody opens costs us only its storage, because Cloudflare charges an idle Durable Object nothing else. So a Star per person, as a personal app such as Gigi Kaizen wants, is cheap to carry.
- **An anonymous visitor's read is paid by whoever made it public** (Larry, 2026-12-09). An anonymous visitor reads with no login and holds no wallet ([roadmap-pre-alpha-fast-follow.md](../../tasks/roadmap-pre-alpha-fast-follow.md), row RM24). A grant to `anyone` on a node is what lets the read through. The person who wrote that grant chose to make the data public, so their wallet pays. Billing therefore needs each grant's author, which [ADR-016](../adr/016-record-the-acting-principal.md)'s record of a change of authority carries.

These questions are open:

- **Who holds the wallet when a business buys.** A firm wants an invoice and a balance its staff share. That assumes an org buying, which strategic check 3 holds back until single-player value exists. The wallet starts as one person's.
- **Whether a balance expires.** An expiry limits how long unspent money sits on our books. The law on expiring prepaid credit differs by country and by US state.
- **What the law calls a wallet.** Holding a balance and paying it out to third parties can fall under stored-value and money-transmission rules. This needs a lawyer before launch.
- **Lumenize's cut, and whether the end user sees it.**
- **App stores.** An app wrapped for Apple's or Google's store sells credit under their rules and their cut.
- **Who pays for a grant to `anyone` that no person wrote.** Every Star's `about` node is readable by anyone through a grant the platform makes. An app's `onNewOntologyVersion` hook can also grant `anyone` on the app's own nodes. A visitor's read through either has no grant author to charge. The payer could be Lumenize, the Star's owner, or the app's allowance.

**TODO: CONSIDER** *[The evidence is one launch. In November 2026 Apple began selling a one-time $49.99 usage pack in Logic Pro, with its other Creator Studio apps expected to follow. The pack is drawn on after a monthly allowance, rolls over, and expires 12 months after purchase. Apple did not publish what $50 buys. Only Apple's own apps draw on the pack, so it shows nothing about paying third parties.]*

### Sequencing: single-player value first

Community and discovery are an outcome of density and never a shortcut to it. They accrue once the platform is full of apps worth finding. These disciplines follow:

- **Single-player value first.** Lumenize must be the best place to build a secure, paying SaaS app even if you are the only user-developer on it.
- **Features that need density ship late.** Leaderboards, trending, collections and hackathons are worthless when empty, and they signal failure when empty.
- **Anti-slop is a day-one constraint.** Agentic generation drives the cost of creating an app to about zero. So discovery is a spam-filtering problem from the first week, and any ranking or reputation signal must be hard to game.

---

## What we are NOT

- **Not a deployment-flexibility play.** "Deploy anywhere" is the opposite of our moat.
- **Not a social-network play.** Remix and discovery are an acquisition funnel. Forks and "trending" are not success metrics. Retained user-developers with money-making apps are.
- **Not sold to teams.** We have no per-seat plans, no team procurement and no org-chart UI. The buyer is one person and the workspace is multiplayer, so the shared chat is core and a user-developer inviting a collaborator is the persona working as intended.
- **Not a toy gallery.** The unit of value is a deployable SaaS app that can earn revenue.
- **Not an agent kept on a short leash.** We do not sell approval prompts as safety (§ *Secure and agentic are one claim*).

---

## Strategic checks (the `/review-task` lens)

Flag a task that:

1. **Weakens a default the substrate enforces**, for flexibility, speed or AI answer quality. When an agent needs data the asking person cannot read, it asks someone who can, and it never reads past them. A footgun is a strategy violation, not just a bug.
2. **Optimizes a vanity metric** (forks, trending, stars) as if it were the business, or builds features that need density before single-player value exists.
3. **Sells to teams, or builds business surface that needs density, before single-player value exists.** That means per-seat or team billing, seat management, team procurement and org-chart UI. The test is whether the task assumes an org buying, not whether more than one person is in the room. Shared chat, invited collaborators and presence are substrate and never trip this check.
4. **Weakens the get-paid path.** Anything that makes it harder for a user-developer to reach or charge end users undercuts the business.
5. **Erodes homogeneity.** Special-casing, an escape hatch to deploy elsewhere, or infrastructure that differs per app dissolves the moat.
6. **Treats discovery as a someday problem**, by adding publishable artifacts without an anti-slop story.
7. **Builds enterprise-governance surface before the wedge is proven** (SSO, audit, admin and org controls, compliance). See [`enterprise.md`](enterprise.md).
8. **Puts a gate in front of an action that can be undone and traced.** A confirm step, a staging area or a cap on what the agent may do is friction against the wedge unless the action cannot be undone. [`_review-lens.md`](_review-lens.md) has the companion check for security friction in general.

---

## Open questions

- **Monetization.** § *How the money moves* proposes the wallet. Still open are its own questions and discovery: getting end users to find and pay for a stranger's agentic app. A sibling doc, `monetization.md`, is where this grows.
- **Anti-slop and durable reputation.** What makes a ranking or reputation signal meaningful when output is machine-generated and nearly free to produce?
- **The garden ceiling.** Where is the line between a secure sandbox and one too constrained to build anything valuable? The governed door to the outside world is the current answer, and its limits define which apps can be built here.
- **How far chat goes.** § *Chat over components* bets that a first draft can be views and a chat. We do not yet know which apps that fails for.

---

*Add sibling vision docs under `docs/vision/` as the strategy decomposes (for example `monetization.md` and `discovery-and-trust.md`). Each becomes another `/review-task` lens.*
