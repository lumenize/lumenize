# Nebula: On Demand

**What this file is.** The items we mean to build, each when something calls for it. [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) holds what is next, and comes before this file. Each item here has a goal, and something that starts it. An item gets a task file of its own, drafted with `/write-task`, when it goes active. When it is built it leaves this file, and its archived task file records it.

**On demand or backlog.** An item belongs here when we mean to build it and can say what would start it. A small task, or an idea we may never build, belongs in [roadmap-backlog.md](roadmap-backlog.md).

**Where the items came from.** On 2026-12-28 this file replaced `roadmap-agent-generalization.md` and `roadmap-after-agent-generalization.md` (Larry), which archived files still name. The core that Studio's agent and an app's agent share had shipped with RM29 and RM401, so neither name described an order any more. Fast-follow's items that wait for a user to ask came here the same day.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number.

## The items, and what starts each

The order below is by subject. Only a *needs* says that one item comes before another.

| Subject | Item | What starts it |
|---|---|---|
| Code that runs on a Star | RM30 The agent writes code that runs in a Dynamic Worker | RM3, or the first backfill on a tenant Star, which RM4 of fast-follow leaves to it |
| | RM3 An app's server code runs on its Star. Needs RM30 | The first of RM367 to RM370 that a user asks for |
| | RM367 An app calls an outside API with a key it keeps. Needs RM3 | A user asks for `fetch` |
| | RM368 An app takes webhooks and inbound email at a stable URL. Needs RM3 | An app has to hear from an outside service |
| | RM369 An app runs work on a schedule. Needs RM3 | A user asks for scheduled work |
| | RM370 An app sends and receives email through its own account. Needs RM367 and RM368 | A user asks for email |
| | RM377 Studio reads a private repo. Needs RM367 | A user-developer whose spec cannot be public |
| Chat, and the agents in it | RM6 Mid-generation chat UX | People trip over one turn at a time in a shared chat |
| | RM16 Studio replies to a message, and never edits one | Pre-alpha threads get hard to follow, as for RM56 |
| | RM56 A reply UI like Discord's | Pre-alpha threads get hard to follow |
| | RM396 An app's agent speaks at a time it chose | An app has a reason to, such as Gigi Kaizen's seasons |
| | RM402 Studio's agent speaks first in its own chat | Nothing holds it back |
| | RM405 The chat draws charts and richer layouts of data | People ask for a view the agent can only describe, after RM397 of fast-follow |
| | RM26 A long chat is compacted | A chat nears the model's context |
| Checking an app | RM25 The build checks templates | A preview breaks on a template mistake |
| | RM427 A user-developer works on their app's code with their own agent | A user-developer wants to, Jennifer being the likely first |
| | RM403 An app's own code has unit and component tests | A change breaks something that worked, and a person finds it |
| | RM428 An app has end-to-end tests, run on a Star of their own. Gains from RM427 | The same, for a break that needs real data or two people to show |
| The platform and its data | RM27 Retiring the code that writes an old platform shape | A platform type must drop, rename or retype a field |
| | RM14 A change travels as a merge patch, not a full value | A full resend costs something a user notices |
| | RM28 Charts of how things changed over time | The toolchain bump that brings Temporal, then the port of `Timeline` |
| What people pay and carry | RM322 One wallet pays for what a person uses in any app | An app charges someone, or the agents' bill is one we no longer want to carry |
| | RM424 A person puts an app's icon on their phone | A user-developer wants their app on people's phones |

## RM30: The agent writes code that runs in a Dynamic Worker

**Goal:** The model writes a script that runs in a sandboxed Dynamic Worker, instead of calling a purpose-built tool per operation. Cloudflare calls this code mode.

**Where it sits (Larry, 2026-12-19):** It moved to pre-alpha with RM29 and came back out the same day. The `experiments/freehand-studio` run found code mode gains little on DeepSeek V4.1 Flash, Studio's default model. That run's results are not in this checkout. Pre-alpha's RM29 gives the app's agent a tool per operation, and what this section decides about whose claims a call carries holds for those tools too.

**Why (Larry, 2026-12-05):** It is for the app's agent, RM29. On the AIA project, moving from tool calls to code mode made the agent both better and cheaper. Larry first raised it on 2026-10-09 as work for after pre-alpha, with tool-call limits as its trigger, which he expected to bite before cost did.

**Where it pays most (Larry, 2026-12-14):** the agents a user-developer builds into their own app. Most of their work is to query resources, manipulate the results, and query again from what the manipulation showed. Much of that is deterministic, more so once the time-series calculator and the other aggregation capabilities exist. A script can pass those results along without the model reading them, which is close to the AIA case.

**Decided (Larry, 2026-12-05):**

- The agent can do everything the person who prompted it can do, and nothing more. There is no narrower tier and no approval step, because its actions are reversible and attributed.
- Generated code gets no subscriptions. It gets a subset of the resources surface.
- A script is short and does not sleep. It awaits its calls.
- **Between mesh nodes, a Client included, the surface is `call` and `callAsync` only, and everything else is sugar on top.** Every call a script makes goes in the same way, a call to its own mesh node included, and `at` only picks the address. No mesh node is special, the one hosting a Client's WebSocket included. Passage and dominion refuse what they refuse. So a script reaches other mesh nodes from the start.

**Where the safety rests:**

- **The code runs with the permissions of the person the model is answering.** Every call it makes carries that person's `callContext` on every hop, so downstream guards check the human and ADR-016 records them.
- **The caller's identity comes from the host's call context, never from anything the sandbox supplies.** `asPersona` is a public export, so code bundled into the sandbox could build claims of its own.
- **A sandbox has no second path to the host's data.** Cloudflare's docs say a facet's SQLite database is its own, and it cannot read or modify the parent's (Dynamic Workers, *Durable Object Facets* § *Isolate storage*, read 2026-11-26). So handing the sandbox one proxied call surface is enough.

**What exists:**

- **The loader plumbing.** `packages/ts-runtime-parser-validator/src/facet-helper.ts` does `ctx.facets.get` and then `loader.get` with `globalOutbound: null`. `apps/nebula/wrangler.jsonc` binds `worker_loaders`. The helper's JSDoc notes that both gets are cache lookups once a `bundleId` is warm.
- **An object a facet calls back on, whose calls the Star checks as a Client's** ([nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)). It is `packages/resources/src/new-ontology-version-context.ts`, and it is the skeleton for this work. Every call the hook's object makes goes through one method, `Calls.run`, which runs it as the Star's system principal. Code written in chat needs the asking person's claims on that object instead. Its tree calls are real. Its `read`, `query` and `transaction` throw until migrations are built, and `at` for any other mesh node refuses.

**What it needs:**

- **A `callAsync` for a node that holds a sandbox, working name `callFromDW`.** The host takes the script's awaited call over Workers RPC. It sends an ordinary `lmz.call` under `Resources.actUnderClaimsOf` for the post the script's tool call names, so identity never comes from the sandbox. It keeps the Promise under a `callId` and settles it from the call's result handler, as `MeshClient`'s `#callAsync` does. A call to the host's own name is delivered in place by `isForThisNode` in `packages/mesh/src/lmz-api.ts`, so nothing special-cases it. The name is undecided. If generated code sees only the resources sugar, it never spells the call, and the name is the host's alone. The same awaitable would remove `apps/nebula/src/first-calls.ts`, so decide it together with RM400 of [roadmap-backlog.md](roadmap-backlog.md).
- **A look at whether every Durable Object gets the awaitable.** Since 2026-12-25 `mesh.md` lets one wait in memory for a quick answer, through its result handler, and keeps `callAsync` on the Client (Larry). The script is a safe case for an awaitable, since the script and its Promise die in the same eviction. The risk is in the rest of our code. An LLM's habit is to `await`, and the code after an `await` is lost when the object restarts, where a handler still runs. No local test shows that unless it forces a restart. Before July 2026 nodes had an awaitable, `callRaw`, and `dev-studio.ts` used it to await a container's boot.
- **The plane's door admits a chain a node started.** `#caller()` in `packages/resources/src/resources.ts` throws unless a Client started the chain, and `transaction` calls it for the address it leaves out of the fan-out. The subscribes stay for Clients only.

**For Studio's own loop (Larry, 2026-12-14):**

- **Code mode is also for the loop that builds an app, and Studio's guidance does not ask for it yet.** Today the loop's model calls one tool for each operation, such as `write_file`, `build` and `run_in_tab`. On 2026-12-14 a `shared-lists-turn` build took 26 to 64 rounds that way. `run_in_tab` is code the model writes, but it runs in a persona's tab to test the app. It replaces none of the loop's tools.
- **The script runs in a facet on the Galaxy, and the Galaxy hands it a handle to the loop's tools.** The loop's tools already run inside the Galaxy. So a call on that handle goes from the facet to its own host, with no hop to another mesh node.
- **The Galaxy still waits on the facet.** It awaits the script's run in memory, so the amendment to ADR-003 in *What it needs* is needed here too.
- **The other needs listed in *What it needs* stand for this loop.** A tool the script calls runs under the claims of the post that the script's own tool call names, as each of the loop's tools does today. Identity never comes from the script.
- **`@cloudflare/codemode` is not required.** Larry's reason not to use it is the handle above: our own facet gets the loop's tools with no network hop. The package stays unchecked below.

**What the Freehand paper measured (read 2026-12-17):** Zeng et al., *Freehand: The Bitter Lesson Comes to Agent Harnesses* (arXiv 2612.02442, code at `github.com/microsoft/FreeHand`), tests a harness that makes almost no decisions for the model. Its thesis is the one Larry has held for six months: decisions a harness makes before the model sees the task help weaker models and hold back frontier ones. What follows comes from the README and about half of the paper's text. The rest of the paper was not read.

- **What Freehand gives the model.** A prompt of about 200 words describes only how the loop works. One tool, `bash(command, timeout_s)`, takes a timeout the model picks, up to 24 hours. The model edits its own `transcript.json`, kept in the provider's message format. After each turn it gets a one-line meter: turn number, context size, tokens, cost and minutes elapsed.
- **Frontier models scored higher and cost less.** Across 11 settings, Freehand scored 5.1 percentage points higher than each model's own vendor harness, at 45% less cost. On Terminal-Bench 4, Opus 5.5 scored 61.9 in Freehand and 54.9 in Claude Code.
- **Predefined tools cost score and money.** Codex's prompt and tools, put back into Freehand's loop, lowered GPT-6-astra's score from 67.5 to 63.7 on Agents' Last Exam and from 57.1 to 54.6 on Terminal-Bench 4. They raised the cost by 52% to 67%.
- **Editing the transcript saved cost, not score.** Compaction at 90% of the window in its place kept the score and raised the cost by 5% to 18%. The paper credits most of the gain to the short prompt and the single tool.
- **Weaker models scored lower than in their vendors' harnesses.** This was measured on Terminal-Bench 4 only. DeepSeek V4.1 Flash scored 23.8 in Freehand and 28.9 in DeepSeek's own harness, and Sonnet 5.5 and GPT-6 Sol lost by similar margins. Each comparison is with the vendor's tuned harness, so it says nothing about how DeepSeek does in ours. The paper leaves the crossover point as future work.

**What the paper means here (2026-12-17):**

- **Code mode is our bash (Larry).** The model already knows TypeScript, as it knows bash. It learns our surface by reading types (ADR-001), and the Galaxy already writes the platform's types into the workspace before each build. `@cloudflare/computer` is not needed for this.
- **A script keeps bulky reads out of the model's context.** In the paper, Freehand turned a 78-page PDF into text on disk and grepped it. That cost $2.66, against $13.09 for a harness that loaded the PDF whole. On 2026-12-07, about 80% of an Opus build turn's cost was cache writes of files and docs the model read. So code mode should save the most on Opus. DeepSeek reads its cache at $0.006 per million tokens, so it gains less.
- **The model Larry would like to run (Larry).** He would like Lumenize on Opus 5.5 or on the newest OpenAI model, which costs less than Opus. On 2026-12-14 one `shared-lists-turn` app cost $0.19 on DeepSeek and $1.30 on Opus, and the Opus run built no cast. Freehand's saving and OpenAI's lower price together might close most of that gap.
- **The model decides how long to wait.** In the paper, a harness with a fixed 30-second timeout polled 334 times for $71.45. Freehand waited in one call for $2.47. Our loop has a fixed limit of the same kind: `run_in_tab` gives up after 30 s (`TAB_STAYED_SILENT` in `galaxy.ts`). Under ADR-003 the fix is not a longer wait. Proposed: a script that has to wait ends, and leaves a continuation that wakes the turn. The loop's depth cap and its 14-minute backstop stay, as ceilings on cost.
- **The meter is cheap.** The loop's ledger already has its numbers. The paper did not measure the meter on its own.
- **The guidance keeps its knowledge and drops its decisions.** What a Lumenize app is and how its surface works stay, as files the model reads when it needs them. The files under `.platform/skills/` already work that way. A step chosen for the model goes. An example is `run_in_tab`'s instruction to read `define-the-cast/SKILL.md` before its first run in a turn.
- **The order, proposed.** Code mode, the short prompt and the meter come first, because they are what the paper measured. Then `shared-lists-turn` runs on Opus and on an OpenAI model, each against today's loop. Memory comes after.

**Memory (Larry, 2026-12-17):** The chat's history is context, not memory. The paper's transcript editing is context too, and the paper measures nothing that outlives a session. Larry estimates the memory work at about a week. Where it lives, proposed:

- **Within a turn: the facet's own SQLite.** It is scratch space, as Freehand's disk is. Each turn gets a facet named by its turn, deleted when the turn ends.
- **Across turns for Studio: files under `.agents/`.** `assertModelPath` in `galaxy.ts` already lets the model write there, and the workspace keeps their history in git.
- **Across turns for an app's agent: resources in the Star.** They get history (ADR-004), attribution (ADR-016) and the orgTree's check (ADR-025). A delete is a tombstone. An app's agent remembers tenant data, so its memory stays where that data lives.

**Open:**

- **What a woken turn does with a script that was cut off after it wrote.** Proposed: each call is recorded on the turn's `_ChatRound`, the model is told what ran, and the script is never run again.
- **Whether the `onNewOntologyVersion` hook moves to the same call path in this work.**
- **Whether Studio's own loop moves to code mode in this work or in a later one.** Its tools are in-process today, which makes it the larger move.
- **Which of the needs above a handle with no hop removes for Studio's own loop.** The `callAsync` for a node that holds a sandbox carries a call to another mesh node, and the loop's tools make none.
- **Whether Studio's script calls the loop's tools on the Galaxy's handle or with `lmz.call`.** On the handle, they need no `@mesh()`, and `LOOP_TOOL_ENTRIES`'s JSDoc in `galaxy.ts` says `buildForTurn`, `invite` and `runInTab` have none. With `lmz.call` they would need it. The person's own browser could then call them too, because the script runs with that person's claims.
- **Whether the facet's memory and the turn's `_ChatRound`s are enough for a woken turn, or memory has to be written before each call.**

**Checked 2026-12-05:**

- **A Client already has one path.** In `packages/resources/src/client-resources.ts` each `MeshNodeResources` holds one address, and every call is `lmz.call` or `lmz.callAsync` to it. `#handleClientCall` in the Gateway decides whether a call runs in place or is sent on.
- **The callee enforces the version rule** (`#gateClientOp`, ADR-024). A call that carries a version runs only if the callee has that version installed. A call that carries none reaches only the platform's types. So a script at another mesh node reaches the tree and the platform's types, as a page does.
- **One transport.** A facet's stub and a Dynamic Worker's entrypoint are both Workers RPC. The hook's object goes in as an argument to `run`, and a script's can too. A loaded Worker's `env` takes only clonable values and service bindings.
- **Cost: $0.002 for each unique Dynamic Worker in a day, past 1,000 a month** (`developers.cloudflare.com/dynamic-workers/pricing/`, billed since 2026-05-26). A Worker is unique by its ID and its code, so each run of new code is one. An ID made from a hash of the code makes a second run of the same script free that day.
- **`tasks/rm3-an-app-reaches-the-outside-world.md`'s claim that ADR-003 is not in play** holds only while a facet's calls end in its host.

**Not checked:**

- `@cloudflare/codemode`, whose runtime now lives in a facet and takes `execute(code, fns)`. It is not required (§ *For Studio's own loop*).
- Whether a plain Dynamic Worker can be stopped as `facets.delete` stops a facet.
- Whether `facets.delete` also removes the facet's SQLite, which the per-turn scratch space depends on.
- The rest of the Freehand paper, including its full prompt and its appendices on statistics and runtime.
- Whether the per-ID charge also falls on the validator facet, one ID per tenant, and on each hook run.

## RM3: An app's server code runs on its Star

**Goal:** an app has server code of its own. Its Star loads that code as a Dynamic Worker facet and hands it a capability `env`, so it can answer a request or run work with no page open. RM367 to RM370 each run on it. Until 2026-12-19 this row was all of an app's outside-world connectivity. Larry split it that day.

**Trigger:** the first of RM367 to RM370 that a user asks for. Larry expects the first pre-alpha users to ask, one for `fetch` and one for email.

**Needs:** RM30, whose sandbox and call surface this extends. RM30 runs a short script the agent writes for one turn. This runs code from the app's source, loaded for as long as the Star serves requests.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 2 — App-server facet runtime*, written in June, before RM30. Each of RM3 and RM367 to RM370 lands the guidance for its own piece, which that file gathered as § *Phase 7 — Studio-agent docs*.

## RM367: An app calls an outside API with a key it keeps

**Goal:** an app's server code calls an outside API with `fetch`, using a key its user-developer stored. Every request leaves through one broker Nebula controls, which holds the allow-list and refuses private addresses. A web search is one such call.

**Trigger:** a user asks for `fetch`.

**Needs:** RM3.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 1 — Two-level secrets vault* and § *Phase 3 — Egress broker*.

## RM368: An app takes webhooks and inbound email at a stable URL

**Goal:** a webhook or a forwarded email reaches an app's server code as a request, at a URL that does not change. The app checks the sender's signature with a helper we ship.

**Trigger:** a user's app needs to hear from an outside service, such as a payment provider or an inbound email.

**Needs:** RM3, and the inbound spike the design file names, which is not written.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 4 — Ingress router*, and `verifyWebhook` in § *Phase 6 — Security stdlib*. [roadmap-backlog.md](roadmap-backlog.md), row RM70, would have that helper speak Standard Webhooks, so an app takes MCP Events with no new mechanism.

## RM369: An app runs work on a schedule

**Goal:** an app's server code runs on a schedule, such as a daily pull or a reminder.

**Trigger:** a user asks for scheduled work.

**Needs:** RM3.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 5 — Scheduler*.

## RM370: An app sends and receives email through its own account

**Goal:** Studio's agent wires an app to send through the user-developer's own email provider and to receive the mail it forwards. The account, its domain and its reputation are the user-developer's, so Nebula owns none of the deliverability.

**Trigger:** a user asks for email.

**Needs:** RM367 and RM368.

**Starting point:** [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) § *Phase 8 — Email recipe end-to-end*, and its § *Open forks* on the provider and the domain.

## RM377: Studio reads a private repo

**Goal:** a user-developer adds a private git repo as a reference, with a read-only token for that one repo. The Galaxy keeps the token encrypted and sends it only to the repo's host. It reaches no model, post, log line or file.

**Trigger:** a user-developer whose spec cannot be public. Until then a reference is a public repo (Larry, 2026-12-21).

**Needs:** RM367's vault, and a place in Studio to type a secret.

**Starting point:** [archive/rm376-studio-clones-and-pulls-an-external-git-repo.md](archive/rm376-studio-clones-and-pulls-an-external-git-repo.md) § *Beyond this task*, which says why a token belongs to its address. A clone with a token is unchecked (`git show d759b0e:experiments/experiment-git-clone-in-do/RESULTS.md`).

## What Studio's agent and an app's agent share

Studio has an agent, and so does every app a user-developer builds (RM29). Each chat item below has to answer whether an app's chat gets the same thing from the shared core.

**What the two may share (Larry, 2026-12-05):**

- **Components.** The chat's UI may become components that Studio and an app both use.
- **The chat's data model.** RM29 made a post and a round platform types, `_ChatMessage` and `_ChatRound`, and RM401 moved Studio's chat onto them.
- **The agent loop.** RM29 wrote one that both agents can run on, and RM401 moved Studio's agent onto it. [rm401-studios-chat-moves-onto-the-app-chats-parts.md](archive/rm401-studios-chat-moves-onto-the-app-chats-parts.md) says in its DI12 what Studio hands in. No part had to be split.
- **Docs for each piece of the surface, and not the standing guidance whole.** Studio's agent is told how to build an app, and an app's agent has no use for that. The docs for one piece of the surface are shared by every agent that has that piece. Both agents work with resources and make calls, so both read the same docs for those. Both must also know how and when to write code instead of calling a tool (RM30).

## RM6: Mid-generation chat UX

**Goal:** a person can steer a turn while it generates, and the agent answers only the messages meant for it.

**Trigger:** the first multi-user session that hits single-flight in anger.

**Today a turn is single-flight, and takes in each post that arrives while it runs.** The model is shown the post before its next call, and one reply answers every post (RM401). So a post waits for the call that is running, and no longer for the turn to end. Before RM401 it waited for the turn, and Larry judged that unacceptable beyond pre-alpha. Every human post also gets a turn, which costs more and is affordable with pre-alpha's few users.

**Larry's direction (2026-10-10): the agent hands long work to sub-agents and stays the chat's supervisor.** Its own turns then stay short, so a post during one waits seconds rather than minutes. A sub-agent acts under the permissions of whoever said yes to its work.

**The target: every message runs a fast classifier as it arrives**, cheap enough to block on. The old discriminator call was deleted on 2026-09-06, so this one is new. A message the agent should answer starts a turn, or joins the turn that is running.

**There is no queue, and nobody is asked whether to interrupt a turn** (Larry, 2026-12-25): *"I don't want to think of what the agent processes as a queue to be managed. I want each post to be more context... including the time each hit."* This item had both until then, and RM401 and RM413 built what he asked for instead.

**What is open:**

- **The page never says that a running turn has read a post.** Jennifer posts a correction, and the line under it goes on saying how long the turn has run. Each `_ChatRound` lists in `posts` the posts that its call was the first to show the model, so the page could say so. RM401's review raised this as a new feature, and nobody has designed it.
- **Stopping a call to the model that is already running.** A post that says "stop" is read only before the next call. Stopping sooner would act on the streaming response. It must follow the container's teardown order: let the sync bracket resolve, `destroy()`, tolerate the 1006.

**Whether the agent responds — decided 2026-09-04 (Larry), deterministic first:**

1. **The agent is tagged → respond.** A tag is `@` and a participant's display name, matched case-insensitively against the chat's participants; no mention syntax exists yet. The agent's display name stays "Lumenize", and for the agent alone the matcher also accepts `luminize`, the common misspelling, and `agent` (Larry, 2026-10-07). It accepts `nebula` too, the agent's old name (Larry, 2026-12-23). The display name is configuration the app supplies, so it is Nebula's choice, not Mesh's.
2. **Someone else is tagged and the agent is not → do not respond.**
3. **Only the poster is present and nothing is tagged → respond.** "Present" is the chat query's live subscriber roster, which the Galaxy already holds, keyed by `sub` so a person with two tabs counts once. It keeps a page that has gone until a send to it fails, which RM399 of [roadmap-backlog.md](roadmap-backlog.md) fixes and this rule needs. Personas never appear: they sign in to the preview, not to Studio's chat.
4. **Others are present and nothing is tagged → a cheap model decides**, from the roster and the last six or so messages with their bylines. It fails open to respond, since an unanswered request is the worse error in a building session.

**The classifier for case 4: Cloudflare's Clef 2** (Larry, 2026-12-22). It is the successor to Clef, which he picked over Jev on 2026-10-10 as faster, more local and cheaper. It was measured for RM29 in `experiments/experiment-clef-in-a-chat/RESULTS.md`, whose wording did better than the one below. The shape below was written for Jev, `typesafe/jev` (Larry, 2026-09-20), which answers typed questions about one state with a calibrated probability. It comes from [the model page](https://developers.cloudflare.com/ai/models/typesafe/jev/). Clef 2 takes the same question, and answers under `answers.respond.noul`:

```ts
const { respond } = await env.AI.run('typesafe/jev', {
  state,  // the live subscriber roster + the last ~6 messages with bylines
  questions: {
    respond: {
      type: 'noul',
      instructions: 'A group chat in an app-building workspace. Nebula is the assistant.',
      criteria: {
        true: 'the newest message asks Nebula for something, or continues an exchange with it',
        false: 'the newest message is addressed to another person',
      },
    },
  },
})
// respond.noul is P(the message is for Nebula), 0-1 - branch on a threshold
```

- **Failing open becomes a threshold:** respond unless the probability is decisively low.
- **No dependency:** `env.AI` is bound already and carries the codegen model.

**RM29 built all of this for an app's agent (2026-12-23).** `apps/nebula/src/app-agent.ts` reads the tags, and asks Clef 2 when nobody is tagged and others are in the chat. Clef 2 is told the app's slug and the names of its types. A post it passes over leaves nothing on the page. An app's chat has a list of the people in it, so case 3 there reads that list and not a roster. What is left here is Studio's chat, and, for both chats, the sub-agents and what is open above.
- **ADR-001 is not in play.** The questions say what to ask about one state, never the shape of our data.
- **Measure the calibration before trusting a threshold.** "Calibrated" is the vendor's word, and `calibration.md` §8 says a measurement outlasts a label.

## RM16: Studio replies to a message, and never edits one

**Goal:** a person who wants to correct or build on an earlier chat message replies to it, and Studio shows the reply with the message it answers. Studio offers no way to edit a message, its author's own included (Larry, 2026-11-12).

**No message can be edited** (RM401). A message is a `_ChatMessage`, and a page may only create one. It has no `replyTo`. This item adds one as an optional field, so an app's chat can have replies too.

**Today:** the agent's posts say in `answers` which posts they answer. A person's post names none.

**Open:** whether the affordance is a reply, which sets `replyTo` on the new post, or a quote, which copies the earlier message's text into it. Larry leaned toward the reply.

**Not this item:** refusing the edit below Studio. RM401 did that, and RM57 of [roadmap-backlog.md](roadmap-backlog.md) has what is left.

## RM56: A reply UI like Discord's, in Studio's chat and in generated apps'

**Goal** (Larry, 2026-11-11)**:** a post quotes the post it replies to, and a click jumps to it. Today a person's post names no post it replies to, and an agent message's byline stands in, *Lumenize, re: {author}* (`tasks/archive/nebula-agent-posts-as-itself.md`'s D23). It adds a reply affordance to the composer, a person's post naming the post it replies to, and the agent being shown that. That file also defers a structured yes to the first call that discloses tenant data. Larry dropped it on 2026-12-22, since a plain yes in the chat is enough. Jumping to a post rides the URL ([ADR-017](../docs/adr/017-the-url-is-the-view-state.md)).

**Trigger:** pre-alpha threads with three or more people getting hard to follow.

**RM29 leaves this open for both chats (2026-12-23).** A person's post in an app's chat names no post it replies to, and `AppChat` draws the agent's byline as Studio does.

## RM396: An app's agent speaks at a time it chose

**Goal:** an app's agent starts a conversation at a time it chose, such as when a memory's season comes round (Larry, 2026-12-22). The person finds the post when they next open the page.

**What RM29 does first.** An alarm wakes each Star once a day, and the agent speaks first in a chat that has gone quiet, where the user-developer asked for that ([rm2-rm29-every-app-includes-an-agent.md](archive/rm2-rm29-every-app-includes-an-agent.md), D72).

**What is open:**

- **What it can see.** The agent can read a chat and post in it as itself. It holds no grant on the person's data, and with no post there are no claims to read it under. So it can say that spring is here, and cannot bring back last spring's memory until the person answers.
- **What decides that the time has come.** RM29's daily alarm can wake it. A season is for the model to judge, and asking it about every chat every day would cost a call each time.
- **What hour it is for the person.** RM29 picks a minute of the day at random, since its post only waits. Once a post sends a notification, the hour matters.
- **How often is too often.** Jennifer's values for her app include "never interruptive", so the user-developer decides, as in RM29.
- **What the agent is told instead of a post.** RM29's text, `SPEAK_FIRST` in `apps/nebula/src/app-agent.ts`, says that the chat has gone quiet, which is its only reason for such a turn. With a second reason, whoever starts the turn hands it the text, and the turn's record keeps it.

**Trigger:** an app that includes the agent has a reason to speak at a time of its own, other than a chat gone quiet. Gigi Kaizen's seasons are the likely first.

## RM402: Studio's agent speaks first in its own chat

**Goal:** when Studio's chat has gone quiet, Studio's agent posts a suggestion there, as an app's agent does in an app (Larry, 2026-12-23). What it suggests is about the app's own agent: "Basil has been suggesting the same two things for a month. Want to add another?"

**What RM29 does first.** Studio's agent offers such an idea at the end of a reply, when the app has gained something new ([rm2-rm29-every-app-includes-an-agent.md](archive/rm2-rm29-every-app-includes-an-agent.md), D80). That takes guidance alone.

**Trigger:** none left. Studio's turns run on code that can take a turn with no post to answer (RM401).

**What is open:**

- **Whom it speaks to.** An app's agent speaks first only where one person is in the chat. Everyone who builds an app shares Studio's one chat.
- **What it can see.** With no post it has no claims, so it can read the chat and the app's guidance, and not how the suggestions went in `.dev`.
- **What wakes it.** RM29 gives each Star a daily alarm, and the Galaxy would need one.

## RM405: The chat draws charts and richer layouts of data

**Goal:** a person asks for a view, and it appears in the chat (Larry, 2026-12-23). Sally asks "how much have we spent on groceries each month?", and the reply holds a chart. Today a chart has a fixed place in an app, and Studio's agent builds it there. Larry expects that charts and read-only layouts will mostly be put into the chat as they are asked for. That takes `docs/vision/agent-first-ui.md`'s chat over components further, and leaves an app with fewer views still (RM397).

**It is feasible on what RM29 built.** A post is Markdown, and `marked` hands over each fenced block with the label on its fence. A block labelled `chart` could hold a few lines of JSON, and a component of ours would draw them. A block labelled `mermaid` would be drawn by Mermaid, for a sequence diagram. RM29 left a place to add such a label, and shows one it does not know as code ([rm2-rm29-every-app-includes-an-agent.md](archive/rm2-rm29-every-app-includes-an-agent.md), DI19).

**HTML is allowed in Markdown, and is not the way here** (Claude). RM29 shows it as text. Put into the page, HTML that a model or another person wrote would sit beside the reader's own session. An app's `Content-Security-Policy` would also refuse its inline scripts and styles.

**Trigger:** people ask an app's agent for a view it can only describe in words. RM397 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) comes first and builds a slice of this: a list with a checkbox that works, pinned in the chat.

**What it has to answer:**

- **What the block holds: the numbers, or the query that finds them.** Numbers stay as they were, and everyone in the chat reads them. A query stays live, and each reader's page runs it under their own claims. So Sam would see only what he may read.
- **Which layouts are ours to draw.** A chart, a table with pictures and a set of cards might cover most requests. Anything freer would be HTML in a frame that has no session. That frame needs a page and a policy of its own, since one written into the app's page takes the app's policy.
- **Which chart library.** [rm28-time-series-cube.md](rm28-time-series-cube.md) weighs amCharts, whose licence is not settled for our case. A library is also code that every page with the chat would load.
- **How a view someone wants to keep gets a place in the app.** When a person asks for the same one again and again, Studio's agent could offer to build it in.

## RM26: A long chat is compacted

**Goal:** older posts of a chat become a summary the model reads in their place, so a chat of any length fits the model's context and the Galaxy's memory. Split out of [nebula-query-upgrade.md](archive/nebula-query-upgrade.md) on 2026-11-24, whose D8 and D10 wait on it.

**Trigger:** a chat nears the model's context. GLM-5.3's 1,048,576 tokens, shared with the guidance, the source and the tool results, fill at about 4 MB of English, roughly two thousand posts of 2 KB.

**What it builds on.** After the query upgrade the whole chat reaches the agent, where today a chat past 1,000 messages stops reaching it. The Galaxy's `#thread()` then reads the whole chat into memory, the query upgrade's one named exception to its bound on what a host holds, and Studio's tab holds the whole chat too.

**What it has to answer:**

- **What a turn does today when the thread passes the model's context.** `studioMessages` in `studio-agent.ts` has no history budget, and what the model call answers then has not been checked (2026-11-24).
- **What it retires.** `#thread()` reads a page at a time once the summary stands in for older posts, and the exception goes.
- **Whether Studio's thread still holds every post,** or shows the summary with older posts read on request.

## RM25: The build checks templates

**Goal:** the build's type check catches a mistake in a generated app's template, and in the props one component passes another, the way `vue-tsc` does. Today `checkVueSfc` (`apps/nebula/container/compiler/sfc-check.ts`) runs tsc over each `.vue` file's `<script setup>` and nothing else, and types every imported `.vue` as `any`.

On 2026-11-20 a copy of the scaffold got these mistakes: `{{ name.toUpperCas() }}`, a click handler handed the event where it takes options, a string bound to a `number` prop, and a required prop left out. `checkVueSfc` reported none of them, though it did report a type error put in the script block. `vue-tsc` 3.3.14 reported every one. Studio's own `.vue` files are checked with `vue-tsc` in `npm run type-check` since `71f9912`.

**Trigger:** a preview breaks on a template mistake the build's check let through. It is designed on what pre-alpha's RM54 shipped 2026-12-20: the build compiles every template as Vapor, and its `sourceCheck` step is a check of its own.

**What it has to answer:**

- **Only the app's own files report.** On the unchanged scaffold, `vue-tsc` reports 190 errors, every one in Mesh's or Resources' server source, because the build box has no Workers types. Today's check keeps to the model's file with `reportFor`, and the new one needs the same.
- **A false finding holds back a correct app.** A build with type findings stays off `.dev` unless the model passes `{ "preview": true }`, so what the docs and the platform skills teach the model to write goes through the new check before it lands.
- **It replaces Pass 2 rather than running beside it.** What Pass 1's template compile is still for, once `vue-tsc` reads templates, is part of the work.
- **It changes the image.** The tooling goes in `apps/nebula/container/compiler/package.json`, which the image installs, so the change ends with a deployed pass (`live.md`).

## RM427: A user-developer works on their app's code with their own agent

**Goal** (Larry, 2026-12-28)**:** a user-developer clones their app to their own computer, works on it with a coding agent they already have, and pushes the result back. Jennifer would use Claude. She runs the app's unit tests there (RM403) and its end-to-end tests (RM428).

**Trigger:** the first user-developer who wants their own agent on their app's code. Jennifer is the likely one. RM403 and RM428 each gain from it, so it comes first of the three.

**What exists.** The Galaxy's Workspace is a git repo, with every build's commits in it. Cloudflare Artifacts serves a repo to an ordinary git client, with a token that covers one repo and expires. It left beta on 2026-12-10 ([changelog](https://developers.cloudflare.com/artifacts/platform/changelog/)). [reference/dev-flows.md](reference/dev-flows.md) § *Findings — Cloudflare Artifacts* has how the Galaxy would push to one.

**What it has to answer:**

- **How a clone gets our packages.** An app imports `@lumenize/resources` and `@lumenize/ui`, which are private and not on npm. The build box's image carries a copy of each, and of the packages they import. So `npm install` in a clone fails today. The clone could carry them, or we publish them.
- **How it gets the build's own config.** The image owns `vite.config.ts` and the versions of the libraries an app may use. A clone that builds with others passes tests on code the build box would build differently.
- **What a push does.** A push changes the source that Studio's agent works on. If a turn is running, two agents are changing the same files. Whether a push starts a build is open too.
- **Why a clone alone is not enough.** A test that stays on Jennifer's laptop is one Studio's agent never sees, so its next change can break it.
- **Who gets a token,** and how it is taken back when a collaborator leaves.

## RM403: An app's own code has unit and component tests

**Goal:** a change that breaks a function or a component is caught before a person meets it (Larry, 2026-12-23, narrowed 2026-12-28). Jennifer asks for a pantry, and the build that adds it breaks how a list totals its prices. A test of that function fails. Studio's agent reads the failure and fixes it in the same turn.

**What it covers:** the pure functions in an app's page code, its components, and the pure functions in its server code. The server code is only the `onNewOntologyVersion` hook until RM3.

**What it leaves to RM428:** a component that reads live data. A fake store would pass where the real one fails.

**Trigger:** a change to an app breaks something that worked, and a person finds it. It could also come with the publish path (RM4 and RM5 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md)), since that is where a break starts to cost a tenant.

**The direction, proposed 2026-12-28 (Claude):**

- **The tests are ordinary Vitest files in the app's Workspace.** So Jennifer's Claude runs the same ones on her computer (RM427).
- **The build box runs them too.** It is a container that lives for one build, so a run never touches the `.dev` Star. Studio's agent gets the result with the build's, and a user-developer with no agent of their own gets tests as well.

**What it has to answer:**

- **What the run costs a build.** Vitest goes into the image, and every build then waits for the tests. Nobody has measured either.
- **What a component test runs in.** A browser is the faithful choice, and the image has none.
- **Who writes them, and what the user-developer sees.** Most are not coders. "A list's total leaves out what is checked off" is what Jennifer would read and agree to.
- **What a failure does.** A build with type findings stays off `.dev` unless the model asks for a preview. A failing test could do the same.

## RM428: An app has end-to-end tests, run on a Star of their own

**Goal** (Larry, 2026-12-28)**:** a test uses the real app as its people do. It shares a list as Sally, looks for it as Sam, and fails when the build that added a pantry also broke sharing.

**Trigger:** the same as RM403's, for a break that only shows with real data or more than one person. It gains from RM427, since the first runs start on the user-developer's computer.

**What exists.** Studio's agent already checks its work by hand. `run_in_tab` runs code in a persona's page of the preview, and each persona is a real member of the `.dev` Star. RM29 has it post to an app's own agent as a persona, and read what that agent did. Nothing keeps what it tried, so the next build starts from nothing. RM336 of [roadmap-backlog.md](roadmap-backlog.md), a run-through shown in a persona's tab, would store its steps, and calls replaying them most of a regression check.

**The direction:**

- **The tests run on a Star that nobody else is using** (Larry). On `.dev` they would share data with whoever is trying the app.
- **Each app keeps one test Star, wiped before each run** (proposed, Claude). The name `test` is reserved in every app already. A new Star for each run would add its sign-ups to the Registry every time, which is a singleton ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)). One Star means one run at a time.
- **The first runs are driven from the user-developer's own computer** (Larry), with Playwright. A browser hosted on Cloudflare could run the same files later, so that Studio's agent can start a run (proposed, Claude).

**What it has to answer:**

- **How a test signs in as each persona.** Studio opens a persona's page from the person's own session, in a browser. A test run on Jennifer's computer needs a way to do that which leaves no lasting credential in the repo.
- **How the test Star is made and wiped.** Only `.dev` is created today, and `resetDevData` refuses every other Star.
- **Which build it serves.** `.dev` serves the build last previewed. A test of a build that is held back needs that build served somewhere, which RM230 of [roadmap-backlog.md](roadmap-backlog.md) proposes a `.draft` Star for. One Star might serve both items.
- **How the app's agent is tested.** Its words differ from run to run. So a test looks at what it did, such as bananas being on the list.

## RM27: Retiring the code that writes an old platform shape

**Goal:** the plane stops writing a platform type's old shape once no Star runs a version that declares it, and knows that no Star does.

**Trigger:** the first change after pre-alpha's wipe that removes, renames or retypes a field of a platform type, `_OrgNode` or `_InviteStatus`, which a version some Star runs declares. A field added as optional needs none of this, and until the wipe a wipe resets every Star instead.

**Why there is code to retire.** The platform's types are part of each app's ontology version, so an app keeps the shapes it was built against until its next build ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md) § *The ontology version decides whether a data-op runs*). The plane's code that writes them is ours and changes at each deploy, so it writes into each Star the shape that Star's version declares. A platform type changes by expand and contract, and nothing migrates (Larry, 2026-12-05). To rename `_OrgNode.label` to `title`, `title` is added as optional, and the plane writes both into every Star whose version declares `label`. Our own code gives each stored `_OrgNode` a `title`. The branch that writes `label` can go only once no Star anywhere runs a version that declares it, and that is the contract step this item times. Larry, 2026-11-28: past four or five such changes, the branching gets messy.

**What must be true before a branch is deleted:**

- **Someone knows which versions the Stars run, across every Galaxy.** A Star knows its own, and nothing knows them all. A sweep that asks every Star wakes each one, including Stars nobody has opened in months. A Star could instead tell its Galaxy each time it installs a version, so each Galaxy holds a count per version and the sweep asks only Galaxies. Either is an occasional sweep, never a path a request takes ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)).
- **No Star runs a version that declares the old shape.** A Star moves only when its app publishes, so an app nobody rebuilds holds the branch open for as long as it lives.
- **Every current resource of the type carries the new shape,** written there by our own backfill. Older snapshots keep the shape they were written in.

**Open:**

- **What happens to an app that never rebuilds.** The branch can stay; the platform could rebuild and publish the app, acting on it without its user-developer's testing; or its owner could be told it must move by a date.
- **Fewer breaking changes.** Several breaking changes batched into one deploy ride one backfill and one branch, and a platform type designed so that it grows by optional fields rarely needs this item at all.
- **Where a branch lives.** One place per platform type, choosing the shape from the field the Star's installed row declares, rather than a check at each site that writes.

## RM14: A change travels as a merge patch, not a full value

**Goal:** a resource's reads send a patch from the version the client holds, where today they send the whole value. The org tree's push is a live query's patch since [archive/nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md) (its D2), so this item no longer patches the tree. The stored format it needs was built on 2026-10-14 ([archive/structured-clone-patches-small-and-exact.md](archive/structured-clone-patches-small-and-exact.md)): Larry made the format a pre-alpha must-have and sending patches fast-follow. The plan, the version chain it keys on and its open questions are in [on-hold/wire-merge-patch-sync.md](on-hold/wire-merge-patch-sync.md), which becomes this item's task file when it goes active.

**Trigger:** a full resend that costs something a user notices, such as a resource read that usually comes back unchanged. A third consumer is the MCP Events prototype on [roadmap-backlog.md](roadmap-backlog.md)'s MCP Events row, which would deliver a resource change as one patch.

**The protocol carries `diff`'s answers** ([archive/structured-clone-patches-small-and-exact.md](archive/structured-clone-patches-small-and-exact.md) § *Design intent*, rule 8): nothing changed, a list of patches applied in order, or the full value, which goes out as the existing full-snapshot message. A patch does not keep a plain object's key order, so a patched copy and a fresh read can order its keys differently.

**A stored value can travel without being decoded and re-encoded (Larry, 2026-10-14).** Today a read decodes `Snapshots.value`, wraps it with the snapshot's `meta`, and Mesh re-encodes the whole message, once per subscriber on a broadcast. Measured in Node on a 41 KB value: 0.12 ms to decode and 0.18 ms to re-encode per message, against about 0.001 ms to splice the stored text in. The direction is a structured-clone tag marking a nested encoding whose `$ref` pointers are rooted at itself, which the format task made true of every stored value. The server then passes the stored text through, and only the client decodes it. `JSON.rawJSON` cannot do the splice, since it accepts only primitive JSON text. The same stored text is what an MCP Events payload would carry as an opaque value.

**A broadcast is encoded once, and every subscriber gets the same frame (Larry, 2026-10-14).** Resources already sends every reader of a resource one continuation (`#broadcast` in `packages/resources/src/resources.ts`). Mesh's `broadcastShared` then makes one `lmz.call` per target, and each call runs `preprocess` on its own chain, so the same snapshot is encoded once per subscriber. Encoding the chain once and handing every target the result is a Mesh change. A subscription assumes its client is current: a client whose version does not match the base of what arrives sends a read with its last version, and gets back a patch bridging the versions it missed. Every write is a snapshot, so the base a lagging client names is stored while it is in hot storage.

**Retired: an order column, so the org tree rebuilds in creation order** (2026-11-27). It weighed keeping a whole-tree `diff` small, and the tree now reaches a tab as a live query, keyed by node id, with no whole-tree `diff` ([archive/nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md)'s D2).

**Consider: a page opens the tree query when it first reads the tree** (Larry, 2026-11-20, deferred until the tree's size gets noticed; recast 2026-11-27). Every page `createNebulaClient` builds opens the tree's live query of `_OrgNode` on connect, and one node per list per person makes the tree grow with an app's users. Most pages never read it: a page that queries a node its source names and shows a refusal needs none of it. Opening the query on the first read of `store.resources._OrgNode`, as a read of `store.resources` subscribes a resource, spares those pages and changes nothing a generated app writes. `experiments/org-tree-server-view/RESULTS.md` § *Serving the tree to a tab* has what a first read costs. It waited on a denied subscription learning of a new grant from the tree, and since 2026-12-02 nothing asks again ([nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md) § *Decisions*, D35). The Client still reads the tree to end a query the tree shuts out, which the host also tells it ([nebula-query-upgrade.md](archive/nebula-query-upgrade.md)), and that check does nothing while no tree is held.

**Answered: SQLite's `json_patch` against our `applyMergePatch`** where the server applies a patch it receives (asked by Larry 2026-10-14, measured deployed 2026-11-15). `json_patch` applies a narrow patch about twice as cheaply, but the lead is gone once the write needs the merged value back in JavaScript to validate or broadcast it, and a wide patch is far slower in SQLite. `diff` stays in JavaScript. [on-hold/wire-merge-patch-sync.md](on-hold/wire-merge-patch-sync.md) § *Applying and building a patch* has the conclusions, and `experiments/merge-patch-sql/RESULTS.md` the tables.

## RM28: Charts of how things changed over time

**Goal.** A page asks for a chart by naming what to count or measure, a node of the orgTree, and the moments it wants. It gets one aggregate per moment over every resource under that node in today's tree, so a unit that moved between divisions brings its history with it. This is the old Lumenize's `TimeSeriesCalculator` on Nebula's snapshots.

**Where it stands.** Larry placed it here on 2026-11-29, the day its design intent was written and went through `/review-task` Stage 1. [rm28-time-series-cube.md](rm28-time-series-cube.md) is the task file. Its phases wait on the build then running in another session.

**What comes first.** The toolchain bump that makes Temporal available, which Larry will do right before the wipe. Then a port of [tzTime's `Timeline`](https://github.com/lmaccherone/tzTime) to Temporal, which turns a granularity, a timezone, work days and holidays into the moments a chart asks for. The port has no task file yet and gets one when it starts. Then the cube.

## RM322: One wallet pays for what a person uses in any app

**Goal:** an end user tops up one dollar wallet with Lumenize and spends it in any app on the platform. Each billable action debits the wallet of the person who did it. It credits the user-developer whose app ran it. Lumenize keeps its cut and pays the rest out. [strategy.md](../docs/vision/strategy.md) § *How the money moves* proposes the model and holds its open questions, which this item does not copy. Building it starts once that section is decided.

**Trigger:** the first app that charges anyone, or a bill for the agents in people's apps that we no longer want to carry, whichever comes first. It was RM29's agent in every app until that moved ahead of the first invite (2026-12-22). Under a flat subscription one heavy user of an AI feature can cost an app more than they pay, and the wallet charges for each model call as it happens. Strategy also makes the wallet the only way to pay, so no paid app can ship before it.

**What every call already carries.** A billable action names two parties, and a call holds both (Larry, 2026-12-09). The token's `sub` names the person whose wallet pays. The Star the call ran on names the app, and so the user-developer Lumenize pays. An anonymous visitor's read through a grant to `anyone` is paid by whoever wrote the grant, so RM24 keeps each such grant's author.

**What does not exist yet:**

- **A record of what each action cost.** The Galaxy logs each model call's token counts in its `reply` line and stores nothing. AI Gateway reports a call's cost only as an estimate, so the record of what a call cost has to be our own.
- **Prices an app declares.** Nothing in an app's source says `$0.40 per report` or `$20 a month`, and nothing reads such a declaration.
- **A home for the balance.** Any Star a person uses can debit their wallet, so the balance cannot sit in one Star. A singleton cannot hold it either ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)). One Durable Object per person puts a hop on every billable action. Debits a Star batches and settles later avoid the hop, at the price of a small overdraft.

**The payment processor needs a fresh analysis.** Stripe was the plan. It was chosen for an app charging its own customers, before the wallet existed, and strategy.md cites it only for suspending a breached merchant. The wallet asks a processor for more:

- **Lumenize sells the usage packs.** As merchant of record it owes sales tax or VAT on each pack, and handles refunds and chargebacks.
- **Lumenize pays many user-developers.** Each one is paid for what was spent in their app. That is a marketplace payout, with an identity check and tax forms for each payee.
- **Lumenize holds a balance it later pays to others.** That may fall under stored-value and money-transmission law. A processor that holds the funds and makes the payouts under its own licenses may carry that for us.
- **Metering and prepaid credit** come from the processor or from a billing layer above it.

The analysis compares Stripe with the processors that act as merchant of record, such as Paddle. It also compares the billing layers built for prepaid credit and metering, such as Orb, Metronome and Lago, on top of whichever processor they need. For each, it says how each need above is met, and what a pack, a debit and a payout cost.

## RM424: A person puts an app's icon on their phone

**Goal:** a person who uses an app puts its icon on their iPhone or Android phone. The icon opens the app full screen, with no address bar, and they stay signed in as they do in a browser. The layout at phone width is the app's own CSS, which RM365 lets a user-developer preview.

**Trigger:** the first user-developer who wants their app on people's phones. Gigi Kaizen is the likely one.

**The first step is a test on a real iPhone, because its answers decide how sign-in is built.** An iPhone keeps an installed web app's cookies apart from Safari's ([WebKit](https://webkit.org/tracking-prevention/)). Our emailed link opens in the browser, so it signs in the browser and not the installed app. The test runs against the deployed test target and answers these:

- **Does the app start signed in?** iOS is reported to copy Safari's cookies into the app when it is installed ([firt.dev](https://firt.dev/notes/pwa-ios/)). Our refresh cookies belong to `platform.lumenize.dev` and not to the app's host, such as `tenant1.crm.acme.lumenize.dev`. So the copy may leave them out.
- **Does a sign-in on our login page reach the app?** That page is on another host, so iOS opens it in a sheet over the app. Nobody has checked whether the sheet shares the app's cookies.

**What it needs:**

- **A sign-in that finishes inside the installed app.** A session lasts 30 days, so even an app that starts signed in needs this a month later. The likely shape is a short code in the login email, typed where the person asked for it. If the sheet shares the app's cookies, our login page can take the code. If it does not, a page on the app's own host has to, which is RM347 of [roadmap-backlog.md](roadmap-backlog.md).
- **A manifest and an icon for each app.** The manifest gives the icon its name and picture. The Worker could write one for each Star's host. The scaffold has neither today, and its page title is "Nebula preview". `serveApp` answers a missing file with `index.html`, so a request for a manifest gets a page.
- **An "Install this app" component.** On Android, Chrome lets a page offer a real button once the manifest is there, and may also ask for a small service worker. No page can offer one on an iPhone, so there the component shows the steps: Share, then Add to Home Screen. Since iOS 26 any site added that way opens as a web app ([WebKit](https://webkit.org/blog/17333/)).
- **Guidance for Studio's agent** on when to add the component, and on asking the user-developer for an icon.

**Not this item:**

- **An app of its own in a store for each user-developer.** Rule 4.2 of [Apple's guidelines](https://developer.apple.com/app-store/review/guidelines/) refuses a repackaged website. Rule 4.2.6 has the user-developer submit the app, not us.
- **One Lumenize app in the stores that opens everyone's apps.** Rule 4.2.6 allows that shape. It would mean one review and one sign-in, and we would answer for what every app inside it shows. It is the next step if people ask to find us in a store.
- **Notifications.** An installed web app can receive them on an iPhone since iOS 16.4. No item sends one yet. RM396, an agent that speaks at a time it chose, is the likely first use.
