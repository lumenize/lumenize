# Studio's chat moves onto the parts an app's chat is built from

**Status:** Pass 1, written on 2026-12-23. It began as DI25 of [rm2-rm29-every-app-includes-an-agent.md](rm2-rm29-every-app-includes-an-agent.md), and Larry moved it out that day. No question is open, and it has no phases yet. RM29 is being built now, so what this file says of RM29's code comes from RM29's task file. It builds row RM401 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It is built right after RM29, and before the wipe (RM50).

## Conventions

Each list item carries an ID: `G` for a goal, `B` for something in today's code that stands in the way, `DI` for an item of design intent, `C` for a claim that can be checked and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed. These are this file's own series. RM29's file has a D2 of its own.

## Objective

**Studio's chat is built from the parts that RM29 builds for an app's chat, and the parts it has of its own are deleted.**

This is what the task is for:

- **G8. Both chats use one set of parts:** the types of a post and a round, the code that runs a turn, and the components that draw the page. So a fix is made once. Say a turn that a deploy cut off starts again from the wrong step. The fix then reaches Jennifer's chat with Studio's agent, and Sally's chat with Basil, the agent in Jennifer's grocery app. A new feature comes to both the same way, such as replying to one post (RM16). Where a part of the turn code can't be shared, Studio keeps its own (DI9).

The move also changes Studio's chat itself:

- **G1. Nobody can change or delete a post.** Jennifer invites Austen to help build her app. Today Austen could rewrite Jennifer's post, or the agent's reply, with a call from the browser's console. After this the Galaxy refuses it.
- **G2. The chat loads far less.** A page that opens it is sent what people and the agent said, and nothing of how the agent got there.
- **G7. A post shows as Markdown,** as it does in an app's chat, and Studio's agent is told to write it.
- **G3. What the model thought is still kept, and so is why a turn stopped.** We read both to learn where the model went wrong.
- **G4. What a person sees is otherwise the same.** The bylines, the pictures, the thought process and the line that shows a turn at work all look as they do today. The thought process loads when someone opens it.

## Context

RM29 gives every app a chat with an agent in it, and leaves Studio's chat as it is. So once RM29 lands, we have two of each part of a chat: the types of a post and a round, the code that runs a turn, and the page. This task moves Studio onto the ones RM29 built, and deletes its own.

A few things in today's code are the reason:

- **B1. Studio's posts and rounds are types of the Galaxy's own,** `Message` and `Round`. The code RM29 writes stores `_ChatMessage` and `_ChatRound`, so Studio can't run on that code until its chat stores them too.
- **B2. Anyone who can post in Studio's chat can also overwrite another person's message there.** Only the lack of an edit button stands in the way.
- **B3. An agent's `Message` holds everything the turn did, in one string named `thought`.** Every page that opens the chat is sent it for every reply, and the Galaxy reads it into memory at every turn.
- **B4. Some code exists only because a post can change while a turn works on it.** The shared code has none of it, since a `_ChatMessage` never changes.

It comes right after RM29, because until then each fix to one agent's turns may be needed in the other's. It comes before the wipe, because it changes how the chat is stored. The design begins with the types and where each field of today's goes. Then come what the page loads, the code that is no longer needed, the turn code, and the page.

## Relationships

- **RM29, an agent in every app,** is built first, in [rm2-rm29-every-app-includes-an-agent.md](rm2-rm29-every-app-includes-an-agent.md). Its DI8 has the two types, its DI22 the turn code, and its DI18, DI19 and DI31 the parts of the page.
- **RM50, the wipe,** waits for this one. Both are in [roadmap-pre-alpha.md](roadmap-pre-alpha.md).
- **RM360, stages for a big build,** is done for now (Larry, 2026-12-23). It is in the same file's § *Shipped*, and its experiments on Studio's agent have stopped. If they start again, this lands between two rounds of them. It changes nothing the agent is told, except to write Markdown (C4). A script of theirs that reads a turn's summary has to read it from its new type.
- **RM47, reading turns back from production,** is in the same file. Its tool, `prod.ts turns`, reads a turn by the types this replaces, so it changes with them.
- **RM57** in [roadmap-agent-generalization.md](roadmap-agent-generalization.md) asks that nobody can change another person's message in Studio's chat. This does that. The row keeps `ServedBuild`, the record of a build that `.dev` serves, which anyone who can post can still overwrite.
- **RM16** in the same file lets a person reply to one post. That will be an optional field on `_ChatMessage`, so both chats can have it.
- **RM398** in [roadmap-backlog.md](roadmap-backlog.md) lets any type in an ontology say which ops a page may send for it. `ServedBuild` and `TurnSummary` could then have such a list.

## Current state

What this task starts from, and what becomes of each part:

| Part | Where | What becomes of it |
|---|---|---|
| The types | `CHAT_MESSAGE_TYPES`, in `chat-constants.ts` | **Replaced:** `Message` by `_ChatMessage` and `TurnSummary`, and `Round` by `_ChatRound`. `Chat` and `ServedBuild` are **carried over**. |
| The code that starts, runs and ends a turn | `runCodegenLoop` in `codegen-loop.ts`, and `#takeUpPosts`, `#wake`, `#endTurn` and their neighbours in `galaxy.ts` | **Left behind,** for the code RM29 wrote, wherever sharing holds (DI9). What is Studio's alone stays, and the Galaxy hands it in. |
| The commit of a reply | `#commitTurn`, `#commitAnswering`, `commitAgentMessage` and `agentMessageValue` | **Adapted** to what the shared code hands it. It writes the reply and its `TurnSummary` together, and no longer looks for an edited post (DI6). |
| What the model is sent of the chat so far | `#historyBundle`, in `galaxy.ts` | **Adapted.** It reads each turn's summary from its `TurnSummary`, and writes the same text (C3). |
| The thought process on the page | `App.vue`, in `apps/nebula-studio-ui` | **Adapted.** It is put together from the turn's rounds as someone opens it (DI5). |
| The line that shows a turn at work | the strip in `App.vue`, `turn-heartbeat.ts`, and `turn-liveness.ts`, which RM29 moves to `packages/resources` | **Adapted.** A component in `@lumenize/ui` draws the line, and what it says stays Studio's (DI10). |
| The rest of the chat page | `App.vue` | **Adapted.** It draws each post with the components in `@lumenize/ui` (DI10). |
| Who wrote a post, and the queries for posts and rounds | `participants.ts` | **Left behind,** for the version RM29 wrote in `packages/resources`. |
| The tools that read a turn back | `prod.ts turns`, `turn-corpus.ts` and `turn-calls.ts`, in `apps/nebula/harness` | **Adapted** to the new names. |
| The tests and the scenarios | about 75 files | **Adapted.** Most need only the new name. `post-edited-mid-turn` is **deleted**. |

## Design intent

### The types

**DI1. Studio's posts and rounds are stored as `_ChatMessage` and `_ChatRound`.** RM29 made both platform types, so the Galaxy has them already. The fields of each are in DI8 of [rm2-rm29-every-app-includes-an-agent.md](rm2-rm29-every-app-includes-an-agent.md). A `_ChatRound` has the fields of today's `Round`, by the same names, without `chat`.

**DI2. A page may create a post in Studio's chat, and may do nothing else to one.** That comes with the types. The Galaxy refuses any other op on a post, and any op at all on a round, whatever grant or dominion the caller has. Today a collaborator can even write a `Round` on the `messages` node, though no turn reads it.

- **C1. Nothing changes or deletes a post in Studio's chat.** A page may only create one, and the Galaxy writes each reply once. If someone deletes the `messages` node, the posts on it stay as they were, and the Galaxy brings the node back.

### What becomes of a `Message`

**DI3. An agent's `Message` also holds what its turn came to, and that part moves out.** This is where each field goes:

| On a `Message` today | After the move |
|---|---|
| `content`, `attachments`, `answers` | the same fields of a `_ChatMessage` |
| `chat` | nowhere: the posts sit on the `messages` node, and a query names that node |
| `replyTo`, the post the turn took up | nowhere: it is already the first post in `answers`. A reply with no `TurnSummary` came from no turn, and had no `replyTo`. |
| `codegen`, what the turn came to | a `TurnSummary`, which gains `detail` |
| `thought`, what the page shows under "thought process" | nowhere: the page puts it together from the turn's rounds and its `TurnSummary` (DI5) |
| `status` | nowhere: it always says `complete`, and only one scenario reads it |

**DI4. What a turn came to is a `TurnSummary`.**

```ts
/** What one turn of Studio's agent came to. The Galaxy writes it with the reply. */
interface TurnSummary {
  /** @index */
  message: _ChatMessage;    // the reply
  model: string;
  scaffold?: string;        // nothing writes it yet
  sourceCommit?: string;    // the commit the turn started from
  rounds: number;           // how many it took
  stop: string;             // 'complete', 'loop-detected', …
  detail?: string;          // why, such as 'repeated tool call edit_file'
  appliedPaths: string[];   // ['src/App.vue', …], the files it wrote
  build?: { checked: string[]; findings: string[]; refusals?: string[] };
}
```

- **It is in the Galaxy's own ontology,** beside `ServedBuild`, since only Studio's agent builds an app. A platform type would be in every app's ontology.
- **It sits on the `rounds` node,** which a collaborator can read and not write to. A collaborator could still create a `TurnSummary` of their own on the `messages` node. So every reader names the `rounds` node in its query, as it does for a round.
- **C2. A reply and its `TurnSummary` commit in one transaction.** So a turn that a restart cuts off leaves both or neither.
- **`detail` says why a turn stopped.** Today a reason such as `repeated tool call edit_file` is only in `thought`. The model service's own error text is the exception. It stays in the Galaxy's log, as today, since it can name our Cloudflare account and everyone in the chat could read it here. The `stop` still says that the call failed.
- **C3. The model is sent the same text about the chat so far.** For each earlier reply that text gives how the turn ended, how many rounds it took and which files it wrote. It also gives the commit the turn started from, and what its last build found. The Galaxy reads those from `TurnSummary` in one query as a turn starts. The text puts a turn's reply right after the post it took up, and leaves a reply that came from no turn where it was posted. Whether the reply has a `TurnSummary` tells the two apart.

### What the page loads

**DI5. The thought process is put together from the turn's rounds, as someone opens it.** The page then reads that turn's rounds and its `TurnSummary`, once, since neither ever changes. It shows what it shows today: the model's reasoning and the files it wrote, whose authority each tool call ran under, and how the turn ended.

- **Which posts have one:** each post of the agent's that answers a post. The others tell the chat what came of something, such as an invite, and belong to no turn.
- **The agent answers some posts without a turn.** After each turn the model picks the next post from those waiting, and it may answer some of them then and there. "Thanks!" from Austen might get "You're welcome." There is nothing to show for such a reply, and its thought process says so when it is opened. Today it has none to open.
- **Today the page reads every turn's rounds as the chat opens,** to show whose authority each call used. That line sits inside the thought process, so nobody sees it until they open it.
- **How much smaller that makes the chat.** One scenario that builds an app has 30 finished runs on disk since Studio's default model last changed (measured 2026-12-23). For the median reply, a page that opens the chat today is sent about 291,000 characters of `thought`. It is also sent the turn's rounds, which repeat most of that reasoning and add about 118,000 characters of tool calls. The reply itself is about 2,500 characters, and after the move the page is sent little else.
- **What the model thought is kept in more detail than `thought` has it.** Each round holds the reasoning at that step, what the model wrote, and every tool call with its arguments and its result. `thought` runs the reasoning of every step together, and keeps only the last version of each file. `prod.ts turns` already saves a turn's rounds from production, for Claude Code to read. The `shared-lists-turn` scenario saves a turn's calls and not its reasoning, so it changes to save the rounds whole.

### What is no longer needed

**DI6. The code for a post that was edited goes.** Today a turn ends when its post is edited while it runs. As its reply commits, the Galaxy also compares each post the reply answers with what the model read, and takes back an answer to one that changed. No post can change after this. So that code goes, with its tests and its scenario.

- **One check stays.** A turn acts for Jennifer under the claims on her post, and `Resources.actUnderClaimsOf` still refuses if that post has moved on.

**DI7. No stored chat is carried over,** because this lands before the wipe (D5). A `Message` that is already stored stays where it is, and nothing reads it.

### The turn code

**DI9. Studio's turns move onto the code that RM29 wrote for the app's agent, for as long as sharing holds.** That code takes what differs between the two as arguments. This is what the Galaxy hands in, and where each part is today:

| Part | In Studio's code today | The Galaxy hands in |
|---|---|---|
| The build | `buildReportFeedback`, `lastBuild`, the stop `build-unavailable`, the build box in `#asRun`, `heldBackLine` | what the model is told after a build, one more reason to stop, what to do as a turn starts and ends, a line for the reply |
| The tools | `CODEGEN_TOOLS`, `TOOL_CONTRACT`, `LOOP_DETECTOR_EXEMPT`, `dispatch`, the tool names in `rebuildTurn` | Studio's tools, and the resource tools RM29 gave its agent |
| Checking a call's arguments | `TOOL_ARGS_TYPES`, `TOOL_ARG_TYPE` and the validator made from them | the same, with the resource tools RM29 added |
| What the model is sent first | `#guidanceBundles`, `#historyBundle` | Studio's guidance, the app's files, the chat |
| The next post | `#decisionFor` | the model picks one of those waiting |
| Whether to answer it | nothing, since Studio answers every post | always yes, until RM6 |
| Who the agent is | `agent:lumenize` | the same |
| The orgTree nodes of a chat | `MESSAGES_NODE_ID`, `ROUNDS_NODE_ID` | the same |
| The turn in progress | `TURN_ROW_KEY`, `#turnInFlight` | one record |
| An answer that comes later | `onTabAnswer`, `onInstallAnswer`, `#waitingOn` | a tab's, and an install's |
| What a tool read | `writeBlob`, `readBlob` | a blob in the Workspace's git store |
| The reply | `#commitTurn` | a `TurnSummary`, to commit beside the `_ChatMessage` |
| The call to the model | the key for its cache, `x-session-affinity`, and no limit on how long it may send nothing | the same, until RM60 decides on a limit |
| What the page is sent while a turn runs | `#chatProgress`, and the timer in `turn-heartbeat.ts` | the model's text and its reasoning, a line for each step, and a signal on a timer, since a build sends nothing until it ends |

- **The build is the hard part.** A Star has none, so RM29 has no argument for it, and this task adds one.
- **A part is split when sharing it costs more than it saves.** One sign is a line such as `if (sub === 'agent:lumenize')` in the shared code. Another is a fix for one agent that breaks the other. Studio then keeps its own copy of that part, and the rest is shared. Whoever builds this decides it, at any point up to the last test, and records which part and why.
- **C4. The model is sent what it is sent today,** the same tools included, with one line added that asks for Markdown. So a round of RM360's experiments from before this can be compared with one from after.

### The page

**DI10. Studio's page draws its chat with the components in `@lumenize/ui`.** They are a post with its picture and byline, the Markdown view, and the line that shows a turn at work. `MessageInput` is one as well, and Studio has it already. Studio's page puts them together its own way, and keeps what only it has, such as the thought process and the preview.

- **Studio's line says more than an app's does.** It reads "Lumenize is working", with a clock, a count of the steps so far, and the last words the model wrote. A click opens everything the model has written in the turn, its reasoning included. The line in an app's chat shows none of that reasoning, which could tell Sam what the agent read for Sally. In Studio, everyone who can read the chat can read the rounds too. So the component draws the line, and each page hands it what to say and what a click does.

### Other pages

**DI8. A page of the app can still post in Studio's chat, as whoever has it open.** A call written by hand can do that today. The person needs a grant of `write` on `messages`. The app's founder has none, since they post there by dominion, which a page of the app doesn't have over the Galaxy. The post shows in the chat like any other, and its record names the Star it came from.

## Constraints

- **ADR-001:** each type is a TypeScript declaration, and the Galaxy checks every write against it.
- **ADR-016:** a round keeps the claims each call ran under, whole, as today.
- **ADR-024:** apps are built with the two types by then, so either gains a field only as an optional one.
- **ADR-025:** who may read a post or a round is still the orgTree's to say. The type's own list decides only which ops exist for a page.
- **What this changes elsewhere:**
  - **`docs/vision/_ai-security.md`:** what it says is recorded of a turn names `Message` and its `codegen`.
  - **`security.md`:** the places that name a `Message` create as what admits a post.
  - **`studio-guidance.md`:** where Studio's agent is told to write Markdown.

## Beyond this task

- **Editing your own post,** in both chats. DI8 of RM29's file says what it would take.
- **A list of ops for `ServedBuild` and `TurnSummary`,** which are in the Galaxy's own ontology. RM398 would let them have one.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **Studio's chat stores posts and rounds as the types an app's chat uses** (Larry, 2026-12-23). | Studio keeps `Message` and `Round` (Claude) — there would be two types for one thing for good, and the code for an edited post would stay. The list of ops that RM398 would let any type have, on today's `Message` (Claude) — it would refuse the edit, and leave the two types. |
| D2 | **What a turn came to is a type of its own, `TurnSummary`** (Claude, 2026-12-23). Larry agreed to the name the same day. | A build's fields on `_ChatMessage` (Claude) — every app's posts would have them, and no app's agent builds. |
| D4 | **`thought` is not stored** (Claude, 2026-12-23). The rounds hold the same reasoning, always and in more detail. | A setting for whether it is kept, on for now (Larry, if losing it would cost us the analysis) — it doesn't. |
| D5 | **The row's Gate is `data`, and no stored chat is migrated** (Claude, 2026-12-23). | A migration of the stored chats (Claude) — until the first invite, production holds only Larry's test data. |
| D6 | **This is built right after RM29, and holds all of Studio's move onto the shared parts** (Larry, 2026-12-23). RM29 then changes none of the code that runs Studio's turns. What sharing asks for also shows only once a Star runs on it. | Ahead of RM29, with only the types in it (Claude, earlier that day) — RM29 would still have rebuilt Studio's turn code and page, while RM360's experiments run on them. A part of RM29 (Claude, 2026-12-22) — that task does enough already. Never (Claude) — each fix to a restart or a deadline would be made twice for good. |
| D7 | **The page reads a turn's rounds as someone opens its thought process** (Claude, 2026-12-23). | As the chat opens, as today — they hold the reasoning too, so most of what G2 saves would still be sent. |
| D8 | **The model service's own error stays in the log** (Claude, 2026-12-23). A test holds that today: nobody in the chat reads it. | In `detail`, as RM29's draft had it — a collaborator could read our account's id. |
| D10 | **The line that shows a turn at work is one component, and Studio's still shows what the model is thinking** (Claude, 2026-12-23). | The app's line as it is — a build takes minutes, and Jennifer would no longer see what the agent is doing. Studio's own strip, kept beside the shared one — there would be two of them to fix. |
| D11 | **A reply that came from no turn has a thought process that says there is nothing to show** (Claude, 2026-12-23). | None to open, as today — the page would have to load every `TurnSummary` with the chat to know which replies those are. |
| D9 | **A part of the turn code is split wherever sharing does not hold** (Larry, 2026-12-22). The build is a fundamental part of Studio's agent, and an app's agent has none. So he expects that some of it may have to split, in the build, in testing or later. | Sharing at any cost (Claude) — the shared code would fill with tests for which agent it is running. |
