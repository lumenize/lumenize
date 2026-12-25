# Nebula: Studio's Agent and an App's Agent Share One Core

**What this file is.** The work that makes the agent in Studio and the agent in every user-developer's app two uses of one core. It is a list of items, as [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) is, and it was split out of that file on 2026-12-05 (Larry). An item gets a task file of its own, drafted with `/write-task`, when it goes active.

**Where it sits.** It has a branch and a pull request of its own. It follows fast-follow's, and [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md) follows it. [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) comes after them all.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number. Fast-follow's § *Items in other files* says where each item split from it went.


**What the items are about.** Studio has an agent today, and every app a user-developer builds gets one of its own (RM29). The items here are about the two together: what they share, and what stays Studio's alone. Larry set the direction on 2026-12-04 and 2026-12-05. RM29 built the app's half.

**What the two may share (Larry, 2026-12-05):**

- **Components.** The chat's UI may become components that Studio and an app both use.
- **The chat's data model.** RM29 made a post and a round platform types, `_ChatMessage` and `_ChatRound`, and RM401 moves Studio's chat onto them.
- **The agent loop.** RM29 wrote one that both agents can run on, and RM401 moves Studio's agent onto it, for as long as sharing holds. DI9 of [rm401-studios-chat-moves-onto-the-app-chats-parts.md](rm401-studios-chat-moves-onto-the-app-chats-parts.md) says what Studio hands in, and when a part is split (Larry, 2026-12-23).
- **Docs for each piece of the surface, and not the standing guidance whole.** Studio's agent is told how to build an app, and an app's agent has no use for that. The docs for one piece of the surface are shared by every agent that has that piece. Both agents work with resources and make calls, so both read the same docs for those. Both must also know how and when to write code instead of calling a tool (RM30).

**RM29 moved to [roadmap-pre-alpha.md](roadmap-pre-alpha.md) on 2026-12-19** (Larry). The reason then was Jennifer's Gigi Kaizen, whose agent was also to be its search. Since 2026-12-23 its search is the page's own, and the agent is something a person chooses ([roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *What Gigi Kaizen waits for*). What stays here is RM30 and what the two agents share beyond that.

**Order.** How the rest breaks down is open. RM2 shipped with RM29. RM6, RM15, RM16 and RM26 were written for Studio's chat and keep their own triggers. Each now has a second question to answer, which is whether an app's chat gets the same thing from the shared core.

## RM30: The agent writes code that runs in a Dynamic Worker

**Goal:** The model writes a script that runs in a sandboxed Dynamic Worker, instead of calling a purpose-built tool per operation. Cloudflare calls this code mode.

**Where it sits (Larry, 2026-12-19):** It moved to pre-alpha with RM29 and came back here the same day. The `experiments/freehand-studio` run found code mode gains little on DeepSeek V4.1 Flash, Studio's default model. That run's results are not in this checkout. Pre-alpha's RM29 gives the app's agent a tool per operation, and what this section decides about whose claims a call carries holds for those tools too.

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

- **A `callAsync` for a node that holds a sandbox, working name `callFromDW`.** The host takes the script's awaited call over Workers RPC. It sends an ordinary `lmz.call` under `Resources.actUnderClaimsOf` for the post the turn took up, so identity never comes from the sandbox. It keeps the Promise under a `callId` and settles it from the call's result handler, as `MeshClient`'s `#callAsync` does. A call to the host's own name is delivered in place by `isForThisNode` in `packages/mesh/src/lmz-api.ts`, so nothing special-cases it. The name is undecided. If generated code sees only the resources sugar, it never spells the call, and the name is the host's alone. The same awaitable would remove `apps/nebula/src/first-calls.ts`, so decide it together with RM400 of [roadmap-backlog.md](roadmap-backlog.md).
- **A look at whether every Durable Object gets the awaitable.** Since 2026-12-25 `mesh.md` lets one wait in memory for a quick answer, through its result handler, and keeps `callAsync` on the Client (Larry). The script is a safe case for an awaitable, since the script and its Promise die in the same eviction. The risk is in the rest of our code. An LLM's habit is to `await`, and the code after an `await` is lost when the object restarts, where a handler still runs. No local test shows that unless it forces a restart. Before July 2026 nodes had an awaitable, `callRaw`, and `dev-studio.ts` used it to await a container's boot.
- **The plane's door admits a chain a node started.** `#caller()` in `packages/resources/src/resources.ts` throws unless a Client started the chain, and `transaction` calls it for the address it leaves out of the fan-out. The subscribes stay for Clients only.

**For Studio's own loop (Larry, 2026-12-14):**

- **Code mode is also for the loop that builds an app, and Studio's guidance does not ask for it yet.** Today the loop's model calls one tool for each operation, such as `write_file`, `build` and `run_in_tab`. On 2026-12-14 a `shared-lists-turn` build took 26 to 64 rounds that way. `run_in_tab` is code the model writes, but it runs in a persona's tab to test the app. It replaces none of the loop's tools.
- **The script runs in a facet on the Galaxy, and the Galaxy hands it a handle to the loop's tools.** The loop's tools already run inside the Galaxy. So a call on that handle goes from the facet to its own host, with no hop to another mesh node.
- **The Galaxy still waits on the facet.** It awaits the script's run in memory, so the amendment to ADR-003 in *What it needs* is needed here too.
- **The other needs listed in *What it needs* stand for this loop.** A tool the script calls runs under the claims of the post the turn took up, as each of the loop's tools does today. Identity never comes from the script.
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

- **What a woken turn does with a script that was cut off after it wrote.** Proposed: each call is recorded on the turn's `Round`, the model is told what ran, and the script is never run again.
- **Whether the `onNewOntologyVersion` hook moves to the same call path in this work.**
- **Whether Studio's own loop moves to code mode in this work or in a later one.** Its tools are in-process today, which makes it the larger move.
- **Which of the needs above a handle with no hop removes for Studio's own loop.** The `callAsync` for a node that holds a sandbox carries a call to another mesh node, and the loop's tools make none.
- **Whether Studio's script calls the loop's tools on the Galaxy's handle or with `lmz.call`.** On the handle, they need no `@mesh()`, and `LOOP_TOOL_ENTRIES`'s JSDoc in `galaxy.ts` says `buildForTurn`, `invite` and `runInTab` have none. With `lmz.call` they would need it. The person's own browser could then call them too, because the script runs with that person's claims.
- **Whether the facet's memory and the turn's `Round`s are enough for a woken turn, or memory has to be written before each call.**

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

## RM6: Mid-generation chat UX — the two-stage arrival pipeline

**Goal:** a person can steer a turn while it generates, and the agent answers only the messages meant for it.

**Trigger:** the first multi-user session that hits single-flight in anger.

**Today a turn is single-flight.** A post that arrives mid-turn starts no turn of its own. The running turn's closing step, or the decision after it, answers it under the claims recorded on the post ([nebula-agent-posts-as-itself.md](archive/nebula-agent-posts-as-itself.md)). Larry judges that unacceptable beyond pre-alpha. Every human post also gets a turn, which costs more and is affordable with pre-alpha's few users.

**Larry's direction (2026-10-10): the agent hands long work to sub-agents and stays the chat's supervisor.** Its own turns then stay short, so a post during one waits seconds rather than minutes. A sub-agent acts under the permissions of whoever said yes to its work.

**The target is a pipeline with two stages:**

1. **Every message runs a fast classifier as it arrives**, cheap enough to block on, or in a short queue of its own. The old discriminator call was deleted on 2026-09-06, so this one is new.
2. **Only a "respond" verdict enters the codegen queue.** If the queue is empty the turn runs. If it is busy, the author is asked whether to interrupt the running turn or queue this one after it. Cancel lives on the streaming response, and must follow the container's teardown order: let the sync bracket resolve, `destroy()`, tolerate the 1006.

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

**RM29 built all of this for an app's agent (2026-12-23).** `apps/nebula/src/app-agent.ts` reads the tags, and asks Clef 2 when nobody is tagged and others are in the chat. Clef 2 is told the app's slug and the names of its types. A post it passes over leaves nothing on the page. An app's chat has a list of the people in it, so case 3 there reads that list and not a roster. What is left here is Studio's chat, and the two-stage pipeline for both.
- **ADR-001 is not in play.** The questions say what to ask about one state, never the shape of our data.
- **Measure the calibration before trusting a threshold.** "Calibrated" is the vendor's word, and `calibration.md` §8 says a measurement outlasts a label.

## RM15: The wake check — a post no turn took up is answered on wake

**Goal:** when a Galaxy wakes and finds a person's post that no agent message answers, it schedules a turn that reads the thread and takes the post up, without waiting for someone to post again. The turn can do the work, because a post is stored with the claims its write carried and a turn runs under them ([nebula-agent-acts-on-a-posts-record.md](archive/nebula-agent-acts-on-a-posts-record.md)). [nebula-agent-posts-as-itself.md](archive/nebula-agent-posts-as-itself.md) specifies it as its item 6; the question that bounds it, that file's Q3, is the list below, and it moved here on 2026-11-11 (that file's D19).

**Trigger:** evictions that leave posts waiting long enough for someone to notice during pre-alpha. Larry, 2026-11-11: if it proves a problem, it moves to the top of this list.

**Until then:** an evicted turn's post shows as waiting in Studio, and the decision after the next post's turn can take it up and work it.

**What the turn-stored build settled, for a turn that has a row** ([archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md)). The Galaxy's `onStart` continues a turn an eviction cut off, whatever runs its constructor: a Studio reconnecting, a page load, an alarm, a teardown. A turn that cannot go on ends in a line of ours. Our own code writes the post that ends a turn whose run passed the deadline or threw, and ends a turn whose model call was cut off twice at one round. The deadline frees the latch by ending the turn and deleting its row.

**An app's chat has this check from the start (RM29, 2026-12-23).** A post's turn is written to the chat's record on the Star in the same synchronous step as the post's commit, and the next one's in the step that ends the turn before it. So the Star's `onStart` finds every turn that is due. RM401 does the same for Studio's chat.

**What is left, for Studio's chat:**

- **A post no turn had taken up** when the Galaxy went away, a decision an eviction cut off between turns among them. It waits until someone posts again.
- **A cut-off turn on a Galaxy nothing reaches** waits until something runs its constructor; an alarm could continue it sooner.
- **What reconciles on wake.** An eviction skips the run's `finally`, so a build box can outlive its build. On wake, destroy any running container no build owns, and name the Workspace's uncommitted changes against the last commit, so the next turn, or the person, starts from something named.

**A restart does nothing for a half-finished Workspace** (Larry, 2026-09-06). What makes one survivable is that the commits in the Galaxy's git and the messages in the chat are both durable, so the person can say "fix it" and the model sees what landed and what did not.

## RM16: Studio replies to a message, and never edits one

**Goal:** a person who wants to correct or build on an earlier chat message replies to it, and Studio shows the reply with the message it answers. Studio offers no way to edit a message, its author's own included (Larry, 2026-11-12).

**Why not editing.** Any chat member may `put` any message, since a `put` needs only `write` on `chat`. An edit of an agent message makes it the editor's post by its record: it stops answering what it named, so that post waits again, and the edited message starts a turn under the editor's claims ([nebula-agent-posts-as-itself.md](archive/nebula-agent-posts-as-itself.md) § *Build notes*, and `waitingPosts` in `apps/nebula/src/participants.ts`). That is traceable and gives nobody claims they lack, but a typo fix re-runs work.

**Today:** Studio has no edit control, so an edit comes only from code calling the client API. A message already carries `replyTo`, which the agent's messages set.

**Also fixes:** the original poster's page hanging on *Studio is thinking…* after such an edit. `postAnswered` turns false again when the answer's snapshot stops recording the agent, and `App.vue`'s watch handles only the change to true.

**Open:** whether the affordance is a reply, which sets `replyTo` on the new post, or a quote, which copies the earlier message's text into it. Larry leaned toward the reply.

**Not this item:** refusing the edit below Studio. RM57 has that, and RM401 builds it (Larry, 2026-12-23).

**Once RM401 lands,** no message can be edited. So what *Why not editing* and *Also fixes* describe can no longer happen. A message is then a `_ChatMessage`, which has no `replyTo`. This item adds one to it as an optional field, so an app's chat can have replies too.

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

**Trigger:** RM401 has landed. Studio's turns then run on code that can take a turn with no post to answer.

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

- **What a turn does today when the thread passes the model's context.** `codegen-loop.ts` has no history budget, and what the model call answers then has not been checked (2026-11-24).
- **What it retires.** `#thread()` reads a page at a time once the summary stands in for older posts, and the exception goes.
- **Whether Studio's thread still holds every post,** or shows the summary with older posts read on request.

## Rows moved from the backlog

Each of these is smaller than an item, and is about the chat or the agent loop the two agents may share. They moved here on 2026-12-05.

- **RM55. Nebula as permission broker in chat** (Larry, 2026-08-26 — the model that replaced the withdrawn ADR-019). When a participant's ask needs reads their `sub` lacks, Nebula is refused AS them (run-as-the-subject), then asks a permission holder: *"answer on your behalf and post it here, or upgrade {person}?"* — and acts on the reply. The loop itself lands in `tasks/archive/nebula-agent-posts-as-itself.md`: held claims, a yes acted on under its poster's claims, and the first refusal it brokers, an invite. **Still open here:** a tool that reads a tenant Star, so the questions in `docs/vision/agent-first-ui.md` § *Austen joins* can be answered, and offering to upgrade the person instead of answering for them. RM29 built both for an app's agent (2026-12-23): it asks a person who can say yes in a chat it shares with them, and acts under the claims of that person's yes. What is left here is Studio's.
- **RM56. A reply UI like Discord's, in Studio's chat and in generated apps' (Larry, 2026-11-11).** A post quotes the post it replies to, and a click jumps to it. Today nothing writes `replyTo` on a person's post, and an agent message's byline stands in, *Lumenize, re: {author}* (`tasks/archive/nebula-agent-posts-as-itself.md`'s D23). It adds a reply affordance to the composer, a person's post naming the post it replies to, and the agent reading that in a decision. That file also defers a structured yes to the first call that discloses tenant data. Larry dropped it on 2026-12-22, since a plain yes in the chat is enough. Jumping to a post rides the URL ([ADR-017](../docs/adr/017-the-url-is-the-view-state.md)). **Trigger:** pre-alpha threads with three or more people getting hard to follow. **RM29 leaves this open for both chats (2026-12-23).** A person's post in an app's chat names no post it replies to, and `AppChat` draws the agent's byline as Studio does.
- **RM57. Only a message's author, or nobody, can change it — refused by Resources, not by Studio (Larry, 2026-11-12).** Every chat message lives at the one `chat` node, where a `put` needs only `write`, so any member can rewrite any message, the agent's included. A `ServedBuild` sits there too, and is as open. An agent turn's `Round`s sit at a node of their own where members cannot write ([archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md) D14). An edited agent message becomes the editor's post, the post it answered waits again, and the edit starts a turn under the editor's claims. Refusing it in the orgTree means each message, or each author's messages, sits at a node of its own with its own grant, so the chat's content moves down the tree. That is a large change and not soon. Until then Studio offers no edit control, which is RM16. **RM401 closes this for messages and rounds (Larry, 2026-12-23).** A platform type lists the ops a page may send for it, and Resources refuses any other. An app's chat has had this since RM29 (2026-12-23): a page may create a `_ChatMessage` and do nothing else to one, and may write no `_ChatRound`. RM401 stores Studio's messages as that same type ([rm401-studios-chat-moves-onto-the-app-chats-parts.md](rm401-studios-chat-moves-onto-the-app-chats-parts.md) § *The types*). Nothing moves in the tree. **What is left once RM401 lands** is `ServedBuild`, which is in the Galaxy's own ontology. Row RM398 of [roadmap-backlog.md](roadmap-backlog.md) would let it have such a list there.
- **RM58. A decision's model call sends no heartbeat (2026-11-12, the agent-loop build's verifier panel).** `#decisionFor` in `apps/nebula/src/galaxy.ts` calls the model outside `withHeartbeat`, so a waiting post hears nothing from the end of the previous turn until the decision posts or its turn's first keepalive, 22.5 s in. A slow decision can then paint `failed` on a post about to be taken up. A heartbeat needs a message id and a post to name, and a decision has neither yet.
- **RM60. `callModel` has no timeout — a hung model call runs to the 14-minute generation deadline.** The call in `apps/nebula/src/model-call.ts` takes a limit on silence (`silentMs`), and Studio passes none, and the deadline that eventually releases the single-flight latch never aborts the call. Today the client's idle window is the only thing that notices, and the turn heartbeat (`turn-heartbeat.ts`, 2026-09-03) is BOUNDED by that deadline precisely so it cannot mask this. A per-call `AbortSignal.timeout` would fail a dead model call in seconds rather than minutes — but it changes model-lane failure semantics (a slow-but-alive generation would be cut off), so it is a decision about the codegen loop, not a patch. Token streaming, which changes the same call, landed 2026-09-03 (`model-stream.ts`) without deciding this: a stalled stream still runs to the generation deadline exactly as a stalled whole response did, so the question is unchanged — and a per-call bound could now also be a per-idle-gap bound on the stream, which is the kinder form.
  - **RM29 built the limit, for an app's agent alone** (2026-12-23). Both agents import the module that makes the call. The Star passes a limit of a minute on how long the model may send nothing. Studio passes none, so this row is still open for Studio. A limit on silence cuts off no reply that is still arriving.
  - **Workers AI gives up after a minute itself** (seen 2026-12-23). It then answers `499`, which `model-call.ts` now tries again. So a Studio turn whose call gets no reply at all no longer waits for the deadline, as long as the service answers.
- **RM61. `this.svc.ai` capability — wrap the hand-rolled Workers-AI REST call (Mesh product feedback from Nebula).** `callModel` in `apps/nebula/src/model-call.ts` hand-rolls a `fetch()` to Workers AI (token-authed REST, `unwrapWorkersAiRest`) because the `env.AI` binding can't authenticate in the secret-less hosted lane (`tasks/archive/nebula-in-ci.md` Phase 2). Per ADR-007, the durable form is a **per-node `this.svc.ai` capability** composed in like `this.svc.sql`/`this.svc.email`. The wrap should NOT merely relocate the REST call — it should **move the blocking AI `fetch()` off the DO's wall-clock** (two-one-way to a Worker), so it isn't mistaken for a pure refactor (`mesh.md` § two-one-way + `durable-objects.md` § wall-clock). Deferred to its first real consumer; until then Nebula keeps the in-`callModel` REST seam.
  - **RM29 brought the second caller** (2026-12-23). An app's Star calls the model too, through `apps/nebula/src/model-call.ts`, which it shares with the Galaxy. This row stays open, because moving the wait off the mesh node changes how a turn runs.
- **RM62. `NebulaWorker` — put Dynamic Worker calls on the mesh instead of raw RPC.** The validator wrapper uses raw Workers RPC (`using worker = loader.load(...)`), which is fine for riding Cloudflare's announcement but is the one place Nebula talks to a Worker outside `this.lmz.call`. A `NebulaWorker` base (the `LumenizeWorker` analogue) would wrap load/dispose, support `this.lmz.call('VALIDATOR', instanceName, ctn().validate(...))`, and handle the `using` lifecycle so a held stub cannot bill wall-clock. Worth building for code organization regardless; whether it also solves the memory constraint depends on whether Dynamic Workers get their own memory budget.
