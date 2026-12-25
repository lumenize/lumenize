# Studio's chat moves onto the parts an app's chat is built from

**Status:** Pass 1. It was written and had its Stage 1 review on 2026-12-23, and Larry read it through and had no comments. RM29 was built later that day. On 2026-12-25 this file was checked against RM29's code and corrected, so Stage 1 runs again before any phase is written. No question is open. It began as DI25 of [rm2-rm29-every-app-includes-an-agent.md](archive/rm2-rm29-every-app-includes-an-agent.md), and Larry moved it out on 2026-12-23. It builds row RM401 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), which comes before the wipe (RM50).

## Conventions

Each list item carries an ID: `G` for a goal, `B` for something in today's code that stands in the way, `DI` for an item of design intent, `C` for a claim that can be checked and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed. These are this file's own series. RM29's file has a D2 of its own.

## Objective

**Studio's chat is built from the parts that RM29 built for an app's chat, and the parts it has of its own are deleted.**

This is what the task is for:

- **G8. Both chats use one set of parts:** the types of a post and a round, the code that runs a turn, and the components that draw the page. So a fix is made once. Say a turn that a deploy cut off goes on from the wrong round. The fix then reaches Jennifer's chat with Studio's agent, and Sally's chat with Basil, the agent in Jennifer's grocery app. A new feature comes to both the same way, such as replying to one post (RM16). Where a part of the turn code can't be shared, Studio keeps its own (DI9).

What changes in Studio's chat:

- **G1. Nobody can change or delete a post.** Jennifer invites Austen to help build her app. Today Austen could rewrite Jennifer's post, or the agent's reply, with a call from the browser's console. After this the Galaxy refuses it.
- **G2. The chat loads far less.** A page that opens it is sent what people and the agent said, and one short record of each turn. For a reply to a turn that built an app, that is about 3,000 characters in place of more than 400,000 (DI5).
- **G7. A post shows as Markdown,** as it does in an app's chat, and Studio's agent is told to write it.

What stays as it is:

- **G3. What the model thought is still kept, and so is why a turn stopped.** We read both to learn where the model went wrong.
- **G4. What a person sees is otherwise the same.** The bylines, the pictures, the thought process and the line that shows a turn at work all look as they do today. The thought process loads when someone opens it. A post that a restart left waiting now gets its turn, where today it waits until someone posts again (C5).

## Context

RM29 gave every app a chat with an agent in it, and left Studio's chat as it was. So we now have two of each part of a chat. A few things in today's code keep Studio off the shared ones:

- **B1. Studio's posts and rounds are types of the Galaxy's own,** `Message` and `Round`. The shared code stores `_ChatMessage` and `_ChatRound`, so Studio can't run on that code until its chat stores them too (DI1).
- **B2. Anyone who can post in Studio's chat can also overwrite another person's message there.** Only the lack of an edit button stands in the way (DI2).
- **B3. An agent's `Message` holds everything the turn did, in one string named `thought`.** Every page that opens the chat is sent it for every reply, and the Galaxy reads it into memory at every turn (DI3).
- **B4. Some code exists only because a post can change while a turn works on it.** Today a turn stops when its post is edited, and a reply takes back its answer to a post that changed. The shared code does neither, since a `_ChatMessage` never changes (DI6).

It comes right after RM29, because until it lands each fix to one agent's turns may be needed in the other's. It comes before the wipe, because it changes how the chat is stored. The design begins with the types and where each field of today's goes. Then come what the page loads, the code that is no longer needed, the turn code, the page, and the order to build it all in.

## Relationships

- **RM29, an agent in every app,** is [rm2-rm29-every-app-includes-an-agent.md](archive/rm2-rm29-every-app-includes-an-agent.md). Its DI8 has the two types, its DI22 the turn code, and its DI18, DI19 and DI31 the parts of the page.
- **RM50, the wipe,** is in [roadmap-pre-alpha.md](roadmap-pre-alpha.md). DI11 says which part of this it has to wait for.
- **RM360, stages for a big build,** is done for now (Larry, 2026-12-23). It is in the same file's § *Shipped*, and its experiments on Studio's agent have stopped. If they start again, this lands between two rounds of them. This task changes nothing the agent is told, except to write Markdown (C4). A script of theirs that reads a turn's summary has to read it from its new type.
- **RM47, reading turns back from production,** is in the same file. Its tool, `prod.ts turns`, reads a turn by the types this replaces, so it changes with them.
- **RM57** in [roadmap-agent-generalization.md](roadmap-agent-generalization.md) asks that nobody can change another person's message in Studio's chat. This does that. The row keeps `ServedBuild`, the record of a build that `.dev` serves, which anyone who can post can still overwrite.
- **RM16** in the same file lets a person reply to one post. That will be an optional field on `_ChatMessage`, so both chats can have it.
- **RM15** in the same file would have the Galaxy look, as it starts, for a post that was left waiting. After this a restart leaves none behind (D13). The row keeps the rest, such as a build box that outlived its build.
- **RM402** in the same file has Studio's agent speak first in its own chat. It waits for this task, and needs the shared code's turn with no post to answer. Nothing here uses such a turn.
- **RM58** in the same file says the page hears nothing while the model picks the next post. An app's agent has no such pick, so that row stays open.
- **RM6** in the same file lets a person say whom a post is for, with a tag such as `@luminize`. Until then every post in Studio's chat goes to its agent (D17).
- **RM407** in [roadmap-pre-alpha.md](roadmap-pre-alpha.md) fixes what a keyboard or a screen reader can't do with our components. After this, Studio's page gets each of those fixes too.
- **RM22** in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) records what misled the model. Its field was to go on the agent's `Message`, and goes on `TurnSummary` instead.
- **RM398** in [roadmap-backlog.md](roadmap-backlog.md) lets any type in an ontology say which ops a page may send for it. `ServedBuild` and `TurnSummary` could then have such a list.

## Current state

What this task starts from, and what becomes of each part:

| Part | Where | What becomes of it |
|---|---|---|
| The types | `CHAT_MESSAGE_TYPES`, in `chat-constants.ts` | **Replaced:** `Message` by `_ChatMessage` and `TurnSummary`, and `Round` by `_ChatRound`. `ServedBuild` is **carried over** without its `chat` (D14). `Chat` is **carried over** for the tests and the scenarios, which are all that write one. |
| The code that starts, runs and ends a turn | `runCodegenLoop` in `codegen-loop.ts`, and `#takeUpPosts`, `#wake`, `#endTurn` and their neighbours in `galaxy.ts` | **Left behind,** for `AgentTurns` in `agent-turn.ts`, wherever sharing holds. What is Studio's alone stays, and the Galaxy hands it in (DI9). |
| The commit of a reply | `#commitTurn`, `#commitAnswering`, `commitAgentMessage` and `agentMessageValue` | **Adapted** to what the shared code hands it. It writes the reply and its `TurnSummary` together, and no longer looks for an edited post (DI6). |
| What the model is sent of the chat so far | `#historyBundle`, in `galaxy.ts` | **Adapted.** It reads each turn's summary from its `TurnSummary`, and writes the same text (C3). |
| The thought process on the page | `App.vue`, in `apps/nebula-studio-ui` | **Adapted.** It is put together from the turn's rounds as someone opens it (DI5). |
| The line that shows a turn at work | the strip in `App.vue`, `turn-heartbeat.ts`, and `turn-liveness.ts` in `packages/resources` | **Adapted.** A component in `@lumenize/ui` draws the line, and what it says stays Studio's (DI10). |
| The rest of the chat page | `App.vue` | **Adapted.** It draws each post with the components in `@lumenize/ui` (DI10). |
| The query for the posts | `messagesOf`, in `participants.ts` | **Left behind,** for `postsOf` in `packages/resources`, which an app's chat uses. |
| The query for a turn's rounds, the bylines, and whose authority each tool call used | `roundsOf`, `messageByline`, `turnCalls` and `toolCallMarks`, in the same file | **Carried over,** reading a `_ChatRound`. |
| What puts the agent's grant back when an admin takes it away | `#writeAgentGrantBack`, in `galaxy.ts` | **Left behind,** for `restoreHostNode` of the Resources plane, which does it for an app's chats (D19). |
| The tools that read a turn back | `prod.ts turns`, `turn-corpus.ts` and `turn-calls.ts`, in `apps/nebula/harness` | **Adapted** to the new names. |
| The tests and the scenarios | what the command below finds, and a few files it misses | **Adapted.** Most of them also name `chat`, `codegen`, `replyTo` or `thought`, so a query or a check changes too. `post-edited-mid-turn` is **deleted**. |

```sh
grep -rlE "'Message'|'Round'|messagesOf\(|roundsOf\(" apps/nebula/test apps/nebula/harness --include='*.ts'
```

## Design intent

### The types

**DI1. Studio's posts and rounds are stored as `_ChatMessage` and `_ChatRound`.** RM29 made both platform types, so the Galaxy has them already. The fields of each are in DI8 of [rm2-rm29-every-app-includes-an-agent.md](archive/rm2-rm29-every-app-includes-an-agent.md). A `_ChatRound` has the fields of today's `Round`, by the same names, without `chat`.

They stay where they are. This is the chat's part of the Galaxy's orgTree after the move. Each line is an orgTree node, with its grants and what is stored on it:

```text
chat                  read: each collaborator    write: Studio's agent
├── messages          write: each collaborator   _ChatMessage, ServedBuild
│   └── agents-files  read: anyone               what the app's agent is told
└── rounds                                       _ChatRound, TurnSummary
```

**DI2. A page may create a post in Studio's chat, and may do nothing else to one.** That comes with the types. The Galaxy refuses any other op on a post, and any op at all on a round, whatever grant or dominion the caller has. Today a collaborator can even write a `Round` on the `messages` orgTree node, though no turn reads it.

- **A collaborator could still take the id of a reply before it is stored,** as today (D16). Each round names the id that its turn's reply will have. If Austen creates a post under that id while the turn runs, the agent's reply is never stored. The post in its place carries Austen's name, and the turn ends all the same.
- **C1. Nothing changes or deletes a post in Studio's chat.** The Galaxy writes each reply once. If someone deletes the `messages` orgTree node, the posts on it stay as they were, and the Galaxy brings it back.

### What becomes of a `Message`

The agent posts in a few ways, and only a turn's reply has a turn to tell about:

| The agent's post | An example | Its `answers` | A `TurnSummary` |
|---|---|---|---|
| A turn's reply | "Added the list page." | the post the turn took up, then any others it answers | one |
| A reply with no turn. After each turn the model picks the next post from those waiting, and may answer some of them then and there. | "You're welcome." | the posts it answers | none |
| What came of something, such as an invite | "I could not invite austen@example.com: …" | none | none |

**DI3. A turn's reply also holds what its turn came to, and that part moves out.** This is where each field goes:

| On a `Message` today | After the move |
|---|---|
| `content`, `attachments`, `answers` | the same fields of a `_ChatMessage` |
| `chat` | nowhere: the posts sit on the `messages` orgTree node, and a query names that |
| `replyTo`, the post the turn took up | nowhere: it is already the first post in `answers` |
| `codegen`, what the turn came to | a `TurnSummary`, which gains `detail` and loses `scaffold`, a field nothing writes |
| `thought`, what the page shows under "thought process" | nowhere: the page puts it together from the turn's rounds and its `TurnSummary` (DI5) |
| `status` | nowhere: it always says `complete`, and only one scenario reads it |

**DI4. What a turn came to is a `TurnSummary`.**

```ts
/** What one turn of Studio's agent came to. The Galaxy writes it with the reply. */
interface TurnSummary {
  message: _ChatMessage;    // the reply
  model: string;
  sourceCommit?: string;    // the commit the turn started from
  rounds: number;           // how many it took
  stop: string;             // 'complete', 'loop-detected', …
  detail?: string;          // why, such as 'repeated tool call edit_file'
  appliedPaths: string[];   // ['src/App.vue', …], the files it wrote
  build?: { checked: string[]; findings: string[]; refusals?: string[] };
}
```

- **It is in the Galaxy's own ontology,** beside `ServedBuild`, since only Studio's agent builds an app. A platform type would be in every app's ontology.
- **It sits on the `rounds` orgTree node,** which a collaborator can read and not write to. A collaborator could still create a `TurnSummary` of their own on `messages`. So every reader names `rounds` in its query, as it does for a round.
- **C2. A reply and its `TurnSummary` commit in one transaction.** So a turn that a restart cuts off leaves both or neither.
- **`detail` says why a turn stopped.** Today a reason such as `repeated tool call edit_file` is only in `thought`. The model service's own error text is the exception. It stays in the Galaxy's log, as today, since it can name our Cloudflare account and everyone in the chat could read it here. The `stop` still says that the call failed.
- **C3. The model is sent the same text about the chat so far.** A turn's reply is one line of it, such as this:

  ```text
  - agent (answers 41bc…): Added the list page. [stop=complete rounds=6 applied=src/App.vue sourceCommit=9f3c…]
  ```

  - **What is in the brackets comes from the `TurnSummary`s,** which the Galaxy reads in one query as a turn starts. They also give what the last build found, when it found something.
  - **A reply with a `TurnSummary` goes right after the post its turn took up.** One without stays where it was posted.

### What the page loads

**DI5. The thought process is put together from the turn's rounds, as someone opens it.** The page then reads that turn's rounds, once, since they never change. It shows what it shows today: the model's reasoning and the files it wrote, whose authority each tool call ran under, and how the turn ended.

- **The page loads every `TurnSummary` with the chat** (D11). Each reply that has one can be opened, so the same posts have a thought process as today.
- **Today the page reads every turn's rounds as the chat opens,** to show whose authority each call used. That line sits inside the thought process, so nobody sees it until they open it.
- **How much smaller that makes the chat.** One scenario that builds an app, `shared-lists-turn`, has 30 finished runs on disk since Studio's default model last changed (measured 2026-12-23). For the median reply, a page that opens the chat today is sent about 291,000 characters of `thought`. It is also sent the turn's rounds, which repeat most of that reasoning and add about 118,000 characters of tool calls. After the move it is sent the reply, which is about 2,500 characters, and a `TurnSummary` of about 600.
- **What the model thought is kept in more detail than `thought` has it.** Each round holds its own reasoning, what the model wrote, and every tool call with its arguments and its result. `thought` runs the reasoning of every round together, and keeps only the last version of each file. `prod.ts turns` already saves a turn's rounds from production, for Claude Code to read. The `shared-lists-turn` scenario saves a turn's calls and not its reasoning, so it changes to save the rounds whole.

### What is no longer needed

**DI6. The code for a post that was edited goes,** with its tests and its scenario. No post can change after this. What goes is:

- **The stop `post-moved`,** and the line it puts in the chat. A turn ends that way today when its post is edited while it runs.
- **The comparing in `#commitAnswering`.** As a reply commits, the Galaxy compares each post it answers with what the model read, and takes back an answer to one that changed.

One check like these stays. A turn acts for Jennifer under the claims on her post, and `Resources.actUnderClaimsOf` refuses if that post has moved on. It is part of the plane, which serves every type, and in Studio's chat it has nothing left to refuse.

**DI7. No stored chat is carried over,** because this lands before the wipe (D5). A `Message` that is already stored stays where it is, and nothing reads it.

### The turn code

**DI9. Studio's turns run on the code that an app's agent runs on, for as long as sharing holds.** That code is the class `AgentTurns`, in `apps/nebula/src/agent-turn.ts`. A Star makes one, and hands it what is its own agent's. The Galaxy makes one too, which looks roughly like this:

```ts
const turns = new AgentTurns<Galaxy>({
  agent: () => 'agent:lumenize',
  roundsOn: ROUNDS_NODE_ID,
  tools: STUDIO_TOOLS,             // write_file, build, invite, run_in_tab, …
  host: this,                      // what each tool is handed to work with
  firstMessages: (turn) => …,      // Studio's guidance, the app's files, the chat so far
  shouldAnswer: async () => true,  // every post, until RM6
  sendsWords: () => true,          // the page is sent what the model writes
  model: () => …,                  // Studio's models, today's key for their cache, and no limit on silence until RM60
  maxRounds: 256,
  deadlineMs: 840_000,             // 14 minutes, for each run
  // and what the table below adds
});
turns.start(MESSAGES_NODE_ID);     // after a post commits: its turn begins, unless one is in progress
turns.resume();                    // as the Galaxy starts: a turn that a restart cut off goes on
```

A Star hands in each of those today. Studio's agent also does some things that an app's agent doesn't. This task adds them to `AgentTurns` as more that a mesh node may hand in, and an app's agent goes on as it does now:

| | An app's agent | Studio's agent |
|---|---|---|
| **The next post** | is the oldest that has had no turn | starts its turn at once when none is in progress. As a turn ends, the model picks from the posts then waiting. It may also answer some of them then and there, with no turn. |
| **A post that comes while a turn runs** | waits for its own turn | does too. But the model is shown it once more before the turn's reply, and that reply may answer it. |
| **What ends a turn** | text with no tool call | that, or a call to `mark_complete`. The Galaxy also stops a turn that repeats a call or its own words, or whose build box failed twice. |
| **What the model is sent of the rounds so far** | each call and its result | the same, with the content of each file it read, since a round holds only the id of that. After a failed build it is also told to fix it. |
| **What commits with the reply** | nothing | a `TurnSummary` (C2). The reply may also end in a line of ours, such as one that says the last build did not land. |
| **An answer that comes later** | is the call's result | may not be. A tab that ran nothing is passed over for the person's next one. A build's report is stored first, and what `.dev` says of its install joins it later. |
| **Around each run** | nothing | the build box, which starts at the run's first write and is destroyed however the run ends. A signal also goes to the page on a timer, since a build sends nothing until it ends. |
| **When the chat's orgTree node is deleted** | the turn is dropped | the Galaxy brings the `messages` node back (C1), and the turn goes on. |
| **What the page is sent** | a fixed line for each step | a line that can name the file, and the model's reasoning as it comes |

- **What ends a turn, and what the model is sent, are each worked out from the rounds in storage.** So a run that goes on after a restart comes to the same answer as the run that was cut off.
- **The model's pick is recorded before the model is asked** (D13). `AgentTurns` keeps a record of each chat in the mesh node's storage, and the record says which turn is in progress. It writes a post's turn there in the same synchronous step as the post's commit, and the next turn in the same step as the end of the last. So a restart finds every turn that is due. Studio's pick has to wait for a call to the model. So the record says that a pick is in progress, and which posts the model was shown. A restart in the middle of a pick then asks the model again. A post that comes during a pick was not shown, so it gets the next one.
- **C5. A post waits until someone posts again only where the model passed it over, or where the call that asks it failed.** Today a few other things leave a post waiting that way. The Galaxy restarts before the post's turn is stored. The post comes while the model picks, and the model takes none up. Or the turn before it runs out of time. A restart with no turn and no pick in progress makes no call to the model.
- **The agent's grant is put back in that same step** (D19). An admin may take away the agent's `write` on the `chat` orgTree node, and without it the agent can't read a post. Today the Galaxy puts it back with a call that it awaits, before it reads the posts.
- **The heart of the code has to end up shared** (D15): starting a turn, storing each round, going on after a restart, the deadline, and storing the reply once. Those are the parts that are hard to get right twice. If one of them can't be shared, the build stops and asks Larry.
- **Any other part is split when handing it in doesn't work.** That is when the shared code would have to ask which agent it is running, as in `if (sub === 'agent:lumenize')`, or when a fix for one agent breaks the other. Studio then keeps its own copy of that part. Whoever builds this decides it, at any point up to the last test. They record which part and why, and tell Larry when the build is done.
- **C4. This task leaves Studio's guidance, its tools and what the model is sent of the chat as they are, except one line that asks for Markdown.** An error that either agent's model can meet may take the shared code's words, such as the one for a tool that doesn't exist. RM29 did change what Studio's model is sent. So a round of RM360's experiments from before RM29 can't be compared with one from after.
- **A turn whose reply is empty ends as one that failed** (D18), as an app's agent's does. Today Studio's chat then shows "See the thought process."
- **A few small things move with it.** The Galaxy has several methods that say how a call to a model leaves the Worker, and gets one in their place, as a Star has. `ChatMessage` and the types of a picture move from `codegen-loop.ts` to `model-reply.ts`, since both agents use them.

### The page

**DI10. Studio's page draws its chat with the components in `@lumenize/ui`.** `ChatPost` draws a post, with its picture, its byline, its Markdown and its files. `TurnLine` shows a turn at work. The package keeps both to itself today, so this task exports them. `MessageInput` is one as well, and Studio has it already. Studio's page puts them together its own way, and keeps what only it has, such as the thought process and the preview.

- **The page hands each post its byline and its faces.** A byline of Studio's can read "Lumenize, re: Jennifer and Austen", and a post can show two faces, one behind the other. Studio also shows a person's full name when the pointer is over the byline or a face. `ChatPost` takes one face and no full name, so this task adds both.
- **Studio's line says more than an app's does** (D10). It reads "Lumenize is working", with a clock, the number of steps so far, and the last words the model wrote. A step is one thing the agent did, such as writing a file. A click opens everything the model has written in the turn, its reasoning included. The line in an app's chat shows none of that reasoning, which could tell Sam what the agent read for Sally. In Studio, everyone who can read the chat can read the rounds too. So each page hands `TurnLine` what to say, as an app's page does now. This task adds what a click does.
- **Studio does not draw a reply as it streams,** as an app's page does with a `ChatPost`. Its line and the click already show those words.
- **Which line shows is still decided by `deriveTurnDisplay`.** Studio has a case that an app's page lacks, a post waiting behind another person's turn, and it locks the preview while a turn runs. An app's line says "This is taking longer than usual" after 10 seconds with no signal. Studio's signals can be 22.5 seconds apart, as they are during a build, so its page doesn't use that rule.
- **One function reads what a stream says, for both pages.** A stream is text, and a mark at the start of a line says what the line is, such as `▸ building…` for a step. Today `streamSteps` reads it for Studio and `deriveTurnLine` for an app, and each knows a mark that the other doesn't.
- **The page follows a turn by the post it answers** (D12). The shared code gives the stream a new id for each run of a turn. A turn of Studio's has several runs when it waits for a tab or an install. The stream also names the post. So the clock, the number of steps, the text so far and `?transcript=` in the page's URL all go by the post's id, and last the whole turn.

### The order of the build

**DI11. What is stored changes first.**

1. **The types, the `TurnSummary`, what the page loads, and the code for an edited post** (DI1 to DI6, D14). Studio's own turn code runs on the new types at this point.
2. **The components of the page** (DI10).
3. **The turn code** (DI9). Each row of its table is added to `AgentTurns` first and tested there. Studio's turns then move over in one step, and its own code is deleted (D20).

Only the first of these changes what is stored, so it is the only one the wipe has to wait for. All of it is meant to land before the wipe (D6). If the turn code takes longer than we think, Larry can choose to go ahead without it, since Studio's own code already runs on the new types. The order also makes a split cheap for the same reason.

## Constraints

- **ADR-001:** each type is a TypeScript declaration, and the Galaxy checks every write against it.
- **ADR-016:** a round keeps the claims each call ran under, whole, as today.
- **ADR-024:** apps are built with the two types already, so either gains a field only as an optional one.
- **ADR-025:** who may read a post or a round is still the orgTree's to say. The type's own list decides only which ops exist for a page.
- **What this changes elsewhere:**
  - **`docs/vision/auth.md`** § *When the agent acts*: a post no longer changes under its turn, and a post left waiting by a restart is taken up.
  - **`docs/vision/_ai-security.md`:** what it says is recorded of a turn names `Message` and its `codegen`. It also says the record names a scaffold, which nothing does.
  - **ADR-006:** its example of a reference by id alone is `Message.chat`, and its reason for naming a version is an edit to a message. Each needs an example that still exists. `TurnSummary.message` can be the first.
  - **`security.md`:** the places that name a `Message` create as what admits a post, and the one that lists the agent's grant among what `galaxy.ts` writes as the Galaxy's own system principal (D19).
  - **`studio-guidance.md`:** where Studio's agent is told to write Markdown.
  - **The `/live` skill:** its line on the scenario `message-roundtrip`, which writes a `Message`.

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
| D9 | **A part of the turn code is split wherever sharing does not hold** (Larry, 2026-12-22). The build is a fundamental part of Studio's agent, and an app's agent has none. So he expects that some of it may have to split, in the build, in testing or later. | Sharing at any cost (Claude) — the shared code would fill with tests for which agent it is running. |
| D10 | **The line that shows a turn at work is one component, and Studio's still shows what the model is thinking** (Claude, 2026-12-23). | The app's line as it is — a build takes minutes, and Jennifer would no longer see what the agent is doing. Studio's own strip, kept beside the shared one — there would be two of them to fix. |
| D11 | **The page loads every `TurnSummary` with the chat** (Claude, 2026-12-23). It then knows which replies have a thought process, for about 600 characters each. | Load it with the rounds, and let every reply be opened — a reply with no turn would open on nothing. |
| D12 | **Studio's page follows a turn by the post it answers** (Claude, 2026-12-23). | The id of the stream, as today — each run has a new one, so the clock and the text would start again in the middle of a turn. Stream under the reply's id — the shared code never sends it, so that nobody can take it. |
| D13 | **The model's pick of the next post is recorded before the model is asked** (Claude, 2026-12-25). A restart then finds the pick, so no post is left behind by one. | A look at each start for a post that was left waiting, with the moment of the newest post the model was last shown kept beside it (Claude, 2026-12-23) — it works out again what a record can say, and is one more thing to keep right. Only a turn that was cut off, as today, with RM15 left as it is — a post would still wait until someone posts again. |
| D14 | **`ServedBuild` loses its `chat`** (Claude, 2026-12-23). Its orgTree node says which chat it is in, as for a post. | Keep it — dropping it is free now, and takes a migration once there is data to keep. |
| D15 | **The heart of the turn code has to be shared, and a split there goes to Larry** (Claude, 2026-12-23). | Let the build split any part — it could then finish with little shared, and G8 is what the task is for. |
| D16 | **A collaborator can still take a reply's id before the reply is stored** (Claude, 2026-12-23). It costs one reply, and shows who did it. | Keep the id off the rounds — a turn that goes on after a restart finds its rounds by it. |
| D17 | **The names `@luminize` and `@nebula` wait for RM6** (Claude, 2026-12-25). Studio's agent says that it answers to both. It does, since every post goes to it, and RM6 lists both names. | Set them here — nothing in Studio's chat would read them. |
| D18 | **A turn whose reply is empty ends as one that failed** (Claude, 2026-12-25). It says that something went wrong and to post again, and it raises an issue for us to look at. | "See the thought process.", as today — it reads like an answer, and nothing tells us of it. |
| D19 | **The Resources plane puts back the agent's grant on `chat`, as it does for an app's chats** (Claude, 2026-12-25). | The Galaxy's own code, as today — it awaits a call, so a restart could come between a post and the record of its turn. |
| D20 | **Studio's turns move to the shared code in one step, once that code has every row of DI9's table** (Claude, 2026-12-25). | A row at a time (Claude, 2026-12-23) — a turn runs either on Studio's code or on the shared code, so there is no half of it to move. |
