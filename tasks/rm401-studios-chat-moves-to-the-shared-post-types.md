# Studio's chat moves to the shared post types

**Status:** Pass 1, written on 2026-12-23. It was DI25 of [rm2-rm29-every-app-includes-an-agent.md](rm2-rm29-every-app-includes-an-agent.md) until Larry moved it out that day. It has had no review of its own, and no question is open. It has no phases yet. It builds row RM401 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It lands before the wipe (RM50) and before RM29.

## Conventions

Each list item carries an ID: `G` for a goal, `B` for something in today's code that stands in the way, `DI` for an item of design intent, `C` for a claim that can be checked and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D3 is the third decision made, wherever its row sits, and a gap is an item removed. These are this file's own series. RM29's file has a D3 of its own.

## Objective

**A post in Studio's chat, and each step of the agent's work on it, is stored as a type that an app's chat can use too.**

In Studio's chat:

- **G1. Nobody can change or delete a post.** Jennifer invites Austen to help build her app. Today Austen could rewrite Jennifer's post, or the agent's reply, with a call from the browser's console. After this the Galaxy refuses it.
- **G2. The chat loads far less.** A page that opens it is sent what people and the agent said, and nothing of how the agent got there.
- **G3. What the model thought is still kept, and so is why a turn stopped.** We read both to learn where the model went wrong.
- **G4. What a person sees is otherwise the same.** The bylines, the pictures and the thought process all look as they do today. The thought process loads when someone opens it.

For what comes next:

- **G5. RM29 can give an app's chat the same two types,** with no change to either.

## Context

RM29 gives every app a chat with an agent in it. That chat holds the same things as Studio's: posts, and the steps an agent took to answer one. RM29 needs types for both. Studio has some, written when Studio's chat was the only one.

A few things in today's code stand in the way:

- **B1. Studio's posts and rounds are types of the Galaxy's own,** `Message` and `Round`. With an app's chat on other types, the turn code that both agents are to share would write two types for one thing.
- **B2. Anyone who can post in Studio's chat can also overwrite another person's message there.** Only the lack of an edit button stands in the way.
- **B3. An agent's `Message` holds everything the turn did, in one string named `thought`.** Every page that opens the chat is sent it for every reply, and the Galaxy reads it into memory at every turn.
- **B4. Some code exists only because a post can change while a turn works on it.** It would have to move into the shared turn code with everything else.

This has to land before the wipe, because it changes how the chat is stored. The rest of RM29 only adds. So this is a task of its own, and the wipe doesn't have to wait for an app's agent. The design begins with the two types, then says where each field of today's goes, and ends with the code that is no longer needed.

## Relationships

- **RM29, an agent in every app,** is built on this. Its DI8 has an app's chat use the two types, and its DI22 shares the turn code between the two agents.
- **RM50, the wipe,** waits for this one. Both are in [roadmap-pre-alpha.md](roadmap-pre-alpha.md).
- **RM360, stages for a big build,** in the same file, has experiments running on Studio's agent. So this lands between two rounds of them. It changes nothing the agent is told or does (C3). A script of theirs that reads a turn's summary has to read it from its new type.
- **RM47, reading turns back from production,** is in the same file. Its tool, `prod.ts turns`, reads a turn by the types this replaces, so it changes with them.
- **RM57** in [roadmap-agent-generalization.md](roadmap-agent-generalization.md) asks that nobody can change another person's message in Studio's chat. This does that. The row keeps `ServedBuild`, the record of a build that `.dev` serves, which anyone who can post can still overwrite.
- **RM16** in the same file lets a person reply to one post. That will be an optional field on `_ChatMessage`, so an app's chat can have it too.
- **RM398** in [roadmap-backlog.md](roadmap-backlog.md) lets any type in an ontology say which ops a page may send for it. DI2 uses the list that our platform types have today.

## Current state

What this task starts from, and what becomes of each part:

| Part | Where | What becomes of it |
|---|---|---|
| The types | `CHAT_MESSAGE_TYPES`, in `chat-constants.ts` | **Replaced:** `Message` by `_ChatMessage` and `TurnSummary`, and `Round` by `_ChatRound`. `Chat` and `ServedBuild` are **carried over**. |
| The platform's list of types, and the check it drives | `PLATFORM_RESOURCE_TYPES`, in `packages/resources/src/platform-types.ts`, and `#refusePlatformTypes` | **Carried over.** The list gains the two types, and the check is unchanged. |
| The commit of a reply | `#commitTurn`, `#commitAnswering`, `commitAgentMessage` and `agentMessageValue` | **Adapted.** It writes the reply and its `TurnSummary` together, and no longer looks for an edited post (DI6). |
| What the model is sent of the chat so far | `#historyBundle`, in `galaxy.ts` | **Adapted.** It reads each turn's summary from its `TurnSummary`, and writes the same text (C3). |
| The thought process on the page | `App.vue`, in `apps/nebula-studio-ui` | **Adapted.** It is put together from the turn's rounds as someone opens it (DI5). |
| The queries for posts and rounds | `messagesOf` and `roundsOf`, in `participants.ts` | **Adapted** to the new names. |
| The tools that read a turn back | `prod.ts turns`, `turn-corpus.ts` and `turn-calls.ts`, in `apps/nebula/harness` | **Adapted** to the new names. |
| The tests and the scenarios | about 75 files | **Adapted.** Most need only the new name. `post-edited-mid-turn` is **deleted**. |

## Design intent

### The types

**DI1. A post and a round are platform types, so every ontology has them.**

```ts
/** One post in a chat, a person's or the agent's. The chat is the node it sits on. */
interface _ChatMessage {
  content: string;
  attachments?: _File[];       // a photo of a receipt
  answers?: _ChatMessage[];    // on the agent's, each post it answers
}
```

```ts
/** One step of a turn: what the model said, and each tool call with what came back. */
interface _ChatRound {
  /** @index */
  message: _ChatMessage;   // the post this turn will write, whose id is chosen first
  index: number;           // 1, 2, 3, … within the turn
  text: string;
  reasoning?: string;
  calls: Array<{ /* as today's Round has them */ }>;
  closing?: Array<{ id: string; validFrom: string }>;  // posts read as the turn ended
}
```

- **A `_ChatRound` has the fields of today's `Round`,** by the same names, without `chat`.
- **Who wrote a post is read from the claims the server recorded with it,** as today.
- **An app's Star has both types from its next build,** since every ontology takes in the platform's. Nothing there uses them until RM29.

**DI2. A page may create a post, and may do nothing else to one.** Each platform type lists the ops a page may send for it. The mesh node refuses any other, whatever grant or dominion the caller has. For a `_ChatMessage` that list is `create` alone, and for a `_ChatRound` it is empty.

- **So a page can't write a `_ChatRound` at all.** Today a collaborator can write a `Round` on the `messages` node, though no turn reads it.
- **C1. Nothing changes or deletes a post in Studio's chat.** A page may only create one, and the Galaxy writes each reply once. If someone deletes the `messages` node, the posts on it stay as they were, and the Galaxy brings the node back.

### What becomes of a `Message`

**DI3. An agent's `Message` also holds what its turn came to, and that part moves out.** This is where each field goes:

| On a `Message` today | After the move |
|---|---|
| `content`, `attachments`, `answers` | the same fields of a `_ChatMessage` |
| `chat` | nowhere: the posts sit on the `messages` node, and a query names that node |
| `replyTo`, the post the turn took up | nowhere: it is already the first post in `answers` |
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
- **C3. The model is sent the same text about the chat so far.** For each earlier reply that text gives how the turn ended, how many rounds it took and which files it wrote. The Galaxy reads those from `TurnSummary` in one query as a turn starts.

### What the page loads

**DI5. The thought process is put together from the turn's rounds, as someone opens it.** The page then reads that turn's rounds and its `TurnSummary`, once, since neither ever changes. It shows what it shows today: the model's reasoning and the files it wrote, whose authority each tool call ran under, and how the turn ended.

- **Which posts have one:** each post of the agent's that answers a post. The others tell the chat what came of something, such as an invite, and belong to no turn.
- **Today the page reads every turn's rounds as the chat opens,** to show whose authority each call used. That line sits inside the thought process, so nobody sees it until they open it.
- **How much smaller that makes the chat.** One scenario that builds an app has 30 finished runs on disk since Studio's default model last changed (measured 2026-12-23). For the median reply, a page that opens the chat today is sent about 291,000 characters of `thought`. It is also sent the turn's rounds, which repeat most of that reasoning and add about 118,000 characters of tool calls. The reply itself is about 2,500 characters, and after the move the page is sent little else.
- **What the model thought is kept in more detail than `thought` has it.** Each round holds the reasoning at that step, what the model wrote, and every tool call with its arguments and its result. `thought` runs the reasoning of every step together, and keeps only the last version of each file. `prod.ts turns` already saves a turn's rounds from production, for Claude Code to read. The `shared-lists-turn` scenario saves a turn's calls and not its reasoning, so it changes to save the rounds whole.

### What is no longer needed

**DI6. The code for a post that was edited goes.** Today a turn ends when its post is edited while it runs. As its reply commits, the Galaxy also compares each post the reply answers with what the model read, and takes back an answer to one that changed. No post can change after this. So that code goes, with its tests and its scenario.

- **One check stays.** A turn acts for Jennifer under the claims on her post, and `Resources.actUnderClaimsOf` still refuses if that post has moved on.

**DI7. No stored chat is carried over,** because this lands before the wipe (D5). A `Message` that is already stored stays where it is, and nothing reads it.

**DI8. A page of the app can still post in Studio's chat, as whoever has it open.** A call written by hand can do that today. The person needs a grant of `write` on `messages`. The app's founder has none, since they post there by dominion, which a page of the app doesn't have over the Galaxy. The post shows in the chat like any other, and its record names the Star it came from.

## Constraints

- **ADR-001:** each type is a TypeScript declaration, and the Galaxy checks every write against it.
- **ADR-016:** a round keeps the claims each call ran under, whole, as today.
- **ADR-024:** once an app is built with a platform type, that type gains a field only as an optional one. So the two types have to suit an app's chat now (G5).
- **ADR-025:** who may read a post or a round is still the orgTree's to say. DI2's list decides only which ops exist for a page.
- **What this changes elsewhere:**
  - **`docs/vision/_ai-security.md`:** what it says is recorded of a turn names `Message` and its `codegen`.
  - **`security.md`:** the places that name a `Message` create as what admits a post.
  - **`website/docs/nebula`:** `coding-your-ui.md` says a page can write no platform type but `_About`.

## Beyond this task

- **An app's chat,** which is RM29.
- **Editing your own post.** The list in DI2 would gain `update`. The mesh node would then also have to check that the post is the caller's own, since everyone in the chat holds `write` at its node.
- **The same list for `ServedBuild` and `TurnSummary`,** which are in the Galaxy's own ontology. RM398 would let them have one.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **Studio's chat and an app's chat store posts and rounds as the same types, `_ChatMessage` and `_ChatRound`** (Larry, 2026-12-23). That they are platform types is Claude's (2026-12-22). | Studio keeps `Message` and `Round` (Claude) — there would be two types for one thing for good, and the code for an edited post would stay. The two types in each app's ontology — an app may well have a `Message` of its own, and a model that writes the ontology could change ours. |
| D2 | **What a turn came to is a type of its own, `TurnSummary`** (Claude, 2026-12-23). Larry agreed to the name the same day. | A build's fields on `_ChatMessage` (Claude) — every app's posts would have them, and no app's agent builds. |
| D3 | **A page may create a post, and never change or delete one, because the post's type lists `create` alone** (Claude, 2026-12-23). `PLATFORM_RESOURCE_TYPES` already holds such a list for each platform type, and the plane already checks it. | A `write-once` permission in the orgTree (Larry) — people may want to edit their own posts some day. A node for each post, as row RM57 had it — the tree that every page loads would grow with every post. The list that RM398 would let any type have, on today's `Message` (Claude) — it would refuse the edit, and leave the two types. |
| D4 | **`thought` is not stored** (Claude, 2026-12-23). The rounds hold the same reasoning, always and in more detail. | A setting for whether it is kept, on for now (Larry, if losing it would cost us the analysis) — it doesn't. |
| D5 | **The row's Gate is `data`, and no stored chat is migrated** (Claude, 2026-12-23). | A migration of the stored chats (Claude) — until the first invite, production holds only Larry's test data. |
| D6 | **This is a task of its own, built before RM29** (Larry, 2026-12-23). Studio's own tests and scenarios check it, while nothing else depends on it. | The first part of RM29's build (Claude) — the wipe would wait for all of RM29, and that task does enough already. The shared turn code in here too (Claude) — whether sharing holds shows only once a Star uses it, so it stays in RM29. |
| D7 | **The page reads a turn's rounds as someone opens its thought process** (Claude, 2026-12-23). | As the chat opens, as today — they hold the reasoning too, so most of what G2 saves would still be sent. |
| D8 | **The model service's own error stays in the log** (Claude, 2026-12-23). A test holds that today: nobody in the chat reads it. | In `detail`, as RM29's draft had it — a collaborator could read our account's id. |
