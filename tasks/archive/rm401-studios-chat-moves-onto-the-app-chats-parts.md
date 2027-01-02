# Studio's chat moves onto the parts an app's chat is built from

**Status:** Built on 2026-12-26 and archived on 2026-12-27, once Larry had read the hand-off. § *Build notes* has what each phase found, and § *Phase Retro* what the build taught. It built row RM401 of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md), which comes before the wipe (RM50).

**Where the code departs from the text below (2026-12-27).** Studio's agent is told the names people chose, such as `"Austen"`. The examples in § *Design intent* and § *Build notes* still show `human 1` and `human 2`, which is what it was told until D53.

## Conventions

Each list item carries an ID: `G` for a goal, `B` for something in today's code that stands in the way, `DI` for an item of design intent, `C` for a claim that can be checked and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed. These are this file's own series. RM29's file has a D2 of its own.

## Objective

**Studio's chat is built from the parts that RM29 built for an app's chat, and each part of its own that one of them replaces is deleted.**

This is what the task is for:

- **G8. Both chats use one set of parts:** the types of a post and a round, the code that runs a turn, and the components that draw the page. A round is one call to the model, with each tool call it made and what came back. With one set, a fix is made once. Say a turn that a deploy cut off goes on from the wrong round. The fix then reaches Jennifer's chat with Studio's agent, and Sally's chat with Basil, the agent in Jennifer's grocery app. A new feature comes to both the same way, such as replying to one post (RM16). Where a part of the turn code can't be shared, Studio keeps its own (DI9).

What changes in Studio's chat:

- **G1. Nobody can change or delete a post.** Jennifer invites Austen to help build her app. Today Austen could rewrite Jennifer's post, or the agent's reply, with a call from the browser's console. After this the Galaxy refuses it.
- **G2. The chat loads far less.** A page that opens it is sent what people and the agent said, and a short summary of each turn. For a reply to a turn that built an app, that is about 3,000 characters in place of more than 400,000 (DI5).
- **G7. A post shows as Markdown,** as it does in an app's chat, and Studio's agent is told to write it.
- **G9. A post that a restart left waiting gets its turn.** Say Austen posts while we deploy. Today nothing answers that post until someone posts again (DI14).
- **G10. A turn whose reply came back empty says that it failed.** Today the chat then shows "See the thought process." (D18).
- **G12. Studio's agent knows when each post was written.** Say Jennifer writes "Sure" a moment before a turn's reply comes, and the reply ends "Shall I add photos?" Today the agent is shown that "Sure" after its question, as if it were a yes. It will be told that Jennifer has written nothing since (C3).
- **G13. One turn of Studio's agent takes in what is asked while it runs.** Jennifer asks for a list page. While the agent writes it, she adds "Sort it by name", and Austen asks for prices in euros. The agent is shown each of these before its next call to the model, puts them all in one build, and answers them all. Today what comes meanwhile waits for a turn of its own, and so for a second build (DI13).

What stays as it is:

- **G3. What the model thought is still kept, and so is why a turn stopped.** We read both to learn where the model went wrong.
- **G4. What a person sees is otherwise the same.** The bylines, the profile pictures, the thought process and the line that shows a turn at work all look as they do today. The thought process loads when someone opens it. A turn that stops early says why in the words it uses today, and now says it every time (D32). The line that says a message is waiting goes (D30).

## Context

RM29 gave every app a chat with an agent in it, and left Studio's chat as it was. So we now have two of each part of a chat. A few things in today's code keep Studio off the shared ones:

- **B1. Studio's posts and rounds are types of the Galaxy's own,** `Message` and `Round`. The shared code stores `_ChatMessage` and `_ChatRound`, so Studio can't run on that code until its chat stores them too (DI1).
- **B2. Anyone who can post in Studio's chat can also overwrite another person's message there.** Only the lack of an edit button stands in the way (DI2).
- **B3. An agent's `Message` holds everything the turn did, in one string named `thought`.** Every page that opens the chat is sent it for every reply, and the Galaxy reads it into memory at every turn (DI3).
- **B4. Some code exists only because a post can change while a turn works on it.** Today a turn stops when its post is edited, and a reply takes back its answer to a post that changed. The shared code does neither, since a `_ChatMessage` never changes (DI6).

It comes right after RM29, because until it lands each fix to one agent's turns may be needed in the other's. It comes before the wipe, because it changes how the chat is stored. The design begins with the types and where each field of today's goes. Then come what the page loads, the code that is no longer needed, the turn code, the page, and the order to build it all in.

## Relationships

- **RM29, an agent in every app,** is [rm2-rm29-every-app-includes-an-agent.md](rm2-rm29-every-app-includes-an-agent.md). Its DI8 has the two types, its DI22 the turn code, and its DI18, DI19 and DI31 the parts of the page.
- **RM413** in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md) came first and is done, as § *Shipped* there says. One turn of an app's agent takes in every post that waits, and each tool call names the post it is for. This task brings the same to Studio's agent (DI13).
- **RM50, the wipe,** is in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md). DI11 says which part of this it has to wait for.
- **RM360, stages for a big build,** is done for now (Larry, 2026-12-23). It is in the same file's § *Shipped*, and its experiments on Studio's agent have stopped. If they start again, this lands between two rounds of them, since it changes a little of what the model is sent (C4). A script of theirs that reads a turn's summary has to read it from its new type.
- **RM47, reading turns back from production,** is in the same file. Its tool, `prod.ts turns`, reads a turn by the types this replaces, so it changes with them.
- **RM57** in [roadmap-agent-generalization.md](../roadmap-agent-generalization.md) asks that nobody can change another person's message in Studio's chat. This does that. The row keeps `ServedBuild`, the record of a build that `.dev` serves, which anyone who can post can still overwrite.
- **RM16** in the same file lets a person reply to one post. That will be an optional field on `_ChatMessage`, so both chats can have it.
- **RM15** in the same file would have the Galaxy look, as it starts, for a post that was left waiting. After this a restart leaves none behind (DI14). The row keeps the rest, such as a build box that outlived its build.
- **RM402** in the same file has Studio's agent speak first in its own chat. It waits for this task, and needs the shared code's turn with no post to answer. Nothing here uses such a turn.
- **RM58** in the same file says the page hears nothing while the model picks the next post. That call goes (DI13), so the row is done.
- **RM6** in the same file lets a person say whom a post is for, with a tag such as `@lumenize`. Until then every post in Studio's chat goes to its agent (D17). It also puts a model in front of the turns, which decides as each post arrives whether the agent answers it. Its other question, whether a post interrupts the running turn or waits for it, is answered here: the turn takes the post in (DI13).
- **RM407** in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md) fixes what a keyboard or a screen reader can't do with our components. After this, Studio's page gets each of those fixes too.
- **RM22** in [roadmap-pre-alpha-fast-follow.md](../roadmap-pre-alpha-fast-follow.md) records what misled the model. Its field was to go on the agent's `Message`, and goes on `TurnSummary` instead.
- **RM293** in [roadmap-backlog.md](../roadmap-backlog.md) has Studio's agent keep notes about "the person whose post it took up". After this a turn can have posts of several people. So a note is about the person whose post the call names.
- **RM30 and RM56** in [roadmap-agent-generalization.md](../roadmap-agent-generalization.md) speak of the one post a turn took up, and of the call that picks it. Their words change in the same way.
- **RM385** in [roadmap-backlog.md](../roadmap-backlog.md) says that a post which came during a turn is shown to the model without its files. Here its files come with it, so that line of the row is done.
- **RM398** in [roadmap-backlog.md](../roadmap-backlog.md) lets any type in an ontology say which ops a page may send for it. `ServedBuild` and `TurnSummary` could then have such a list.
- **RM392** in the same file asks for one check, for all of Studio's source tools, that the person may post in the chat. The tools become one list here (DI9), and the check is made in one place for all of them. So this task does that line of the row and leaves the rest.
- **RM394** in the same file changes how a local Studio calls its model. It names `Galaxy.modelLane()`, which this task replaces, so the row's words change.
- **RM411** in the same file has harness scenarios share the steps they write out. Its scenarios move when they are edited for another reason. This task edits a few of them, `shared-lists-turn` among them, and moves those.
- **RM354** in the same file is a test in `ui-smoke` that builds an app and gives up too soon. It failed in each run it had on 2026-12-18. Phases 2 and 4 run that suite, so each says how to tell that failure from one of its own.
- **RM110, RM111, RM112, RM274, RM352, RM356 and RM391** in the same file each name a function, a test or a scenario that this rewrites or deletes. Phase 5 puts their words right.
- **T10** in [tweaks-from-driving.md](../tweaks-from-driving.md) has the model asked once more when its reply is empty. After this it is one change for both agents (D18).

## Current state

What this task starts from, and what becomes of each part:

| Part | Where | What becomes of it |
|---|---|---|
| The types | `CHAT_MESSAGE_TYPES`, in `chat-constants.ts` | **Replaced:** `Message` by `_ChatMessage` and `TurnSummary`, and `Round` by `_ChatRound`. `ServedBuild` is **carried over** without its `chat` (D14). `Chat` is **carried over** for the tests and the scenarios, which are all that write one (D23). |
| The code that starts, runs and ends a turn | `runCodegenLoop` in `codegen-loop.ts`, and `#takeUpPosts`, `#wake`, `#endTurn` and their neighbours in `galaxy.ts` | **Left behind,** for `AgentTurns` in `agent-turn.ts` (DI9). What is only Studio's is **adapted,** and the Galaxy hands it in (DI12). |
| The call in which the model picks the next post, and the extra call at a turn's end that shows it what came meanwhile | `#decisionFor` and `#closingStep` in `galaxy.ts`, and the tool `take_up` | **Left behind,** since the shared code shows the model each new post as the turn runs (DI13). |
| The commit of a reply | `#commitTurn`, `#commitAnswering`, `commitAgentMessage` and `agentMessageValue` | **Adapted** to what the shared code hands it. It writes the reply and its `TurnSummary` together, and no longer looks for an edited post (DI6). |
| What the model is sent of the chat so far | `#historyBundle`, in `galaxy.ts` | **Adapted.** It gives each post in the order it was written, with its time, and reads each turn's summary from its `TurnSummary` (C3). |
| The thought process on the page | `App.vue`, in `apps/nebula-studio-ui` | **Adapted.** It is put together from the turn's rounds as someone opens it (DI5). |
| The line that shows a turn at work | the strip in `App.vue`, `turn-heartbeat.ts`, and `turn-liveness.ts` in `packages/resources` | **Adapted.** A component in `@lumenize/ui` draws the line, and what it says stays Studio's (DI10). |
| The rest of the chat page | `App.vue` | **Adapted.** It draws each post with the components in `@lumenize/ui` (DI10). |
| The query for the posts | `messagesOf`, in `participants.ts` | **Left behind,** for `postsOf` in `packages/resources`, which an app's chat uses. |
| The query for a turn's rounds, the bylines, and whose authority each tool call used | `roundsOf`, `messageByline`, `turnCalls` and `toolCallMarks`, in the same file | **Carried over,** reading a `_ChatRound`. |
| What puts the agent's grant back when an admin takes it away | `#writeAgentGrantBack`, in `galaxy.ts` | **Left behind,** for `restoreHostNode` of the Resources plane, which does it for an app's chats (D19). |
| What creates the chat's orgTree nodes, and brings back one that was deleted | `OWN_NODES`, `#buildTree` and `#restoreOwnNode`, in `galaxy.ts` | **Carried over** for `messages`, `rounds` and `agents-files`. The plane does it for `chat` (D19). |
| The tools that read a turn back | `prod.ts turns`, `turn-corpus.ts` and `turn-calls.ts`, in `apps/nebula/harness` | **Adapted** to the new names. |
| The tests and the scenarios | what the command below finds | **Adapted.** Many also name `chat`, `codegen`, `replyTo` or `thought`, so a query or a check changes too. `post-edited-mid-turn` is **deleted**. `closing-step` becomes the scenario for C6, under a name that says so. `waiting-posts-answered` and `waiting-posts.test.ts` are **rewritten**, since most of what they test is the pick. |

```sh
grep -rlE "'Message'|'Round'|messagesOf\(|roundsOf\(|replyTo|post-moved|value\.chat|\.codegen\b|codegen\?|codegen:" \
  apps/nebula/test apps/nebula/harness --include='*.ts'
```

## Design intent

### The types

**DI1. Studio's posts and rounds are stored as `_ChatMessage` and `_ChatRound`.** RM29 made both platform types, so the Galaxy has them already. They are in `packages/resources/src/platform-types.ts`, and look like this:

```ts
interface _ChatMessage {
  content: string;           // 'Add a list page.'
  attachments?: _File[];
  answers?: _ChatMessage[];  // on an agent's post, the ids of the posts it answers: ['41bc…']
}
interface _ChatRound {
  message: _ChatMessage;     // the id its turn's reply will have
  index: number;             // 1 for the first round of the turn
  text: string;              // what the model said
  reasoning?: string;        // what it thought
  calls: […];                // each tool call, what came back, and whose claims it ran under
  posts?: […];               // each new post the model was shown just before this round (DI13)
}
```

A `_ChatRound` has the fields of today's `Round`, without `chat`. They have the same names, but for `posts`, which is `closing` in a `Round`.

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

The agent posts for one of these reasons, and only a turn's reply has a turn to tell about:

| The agent's post | An example | Its `answers` | A `TurnSummary` |
|---|---|---|---|
| A turn's reply | "Added the list page, and prices are in euros." | every post the turn was to answer (DI13) | one |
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
  build?: { checked: string[]; findings: string[]; refusals: string[] };
}
```

- **It is in the Galaxy's own ontology,** beside `ServedBuild`, since only Studio's agent builds an app. A platform type would be in every app's ontology.
- **It sits on the `rounds` orgTree node,** which a collaborator can read and not write to. A collaborator could still create a `TurnSummary` of their own on `messages`. So every reader names `rounds` in its query, as it does for a round.
- **C2. A turn's reply and its `TurnSummary` commit in one transaction,** and a turn that failed has both too. So a restart leaves both or neither. If someone took the reply's id (D16), neither is stored, and the Galaxy logs what the summary would have said.
- **`detail` says why a turn stopped, and only in words that our own code wrote** (D38). Today a reason such as `repeated tool call edit_file` is only in `thought`. The text of an Error that our code caught stays in the Galaxy's log. Everyone in the chat can read a `TurnSummary`, and the model service's error text can name our Cloudflare account. The `detail` then says only that the call to the model failed, or that the turn stopped on an error.
- **`stop` has today's values, less a few and plus one** (D36). A turn that did its work ends `complete` or `no-tool-calls`. The others are `loop-detected`, `max-depth`, `build-unavailable`, `model-refused`, `interrupted`, `deadline`, `error`, and `empty-reply`, which is new (D18). `post-moved` goes with the code for an edited post. `conflict` goes with the old turn code, since nobody can write over a round any more (DI2).
- **C3. The model is sent every post of the chat, in the order they were written, each with its time** (D26). It looks like this:

  ```text
  - 2026-12-25T18:02:10.114Z human 1 (post 41bc…): Add a list page.
  - 2026-12-25T18:04:31.870Z human 2 (post 88fa…): Show prices in euros.
  - 2026-12-25T18:06:01.902Z human 1 (post 5d02…): Sure.
  - 2026-12-25T18:06:02.395Z agent (answers 41bc…, 88fa…): Added the list page, with prices in euros. Shall I add photos? [stop=complete rounds=6 applied=src/App.vue sourceCommit=9f3c…]
  Answer these posts: 5d02…
  ```

  - **This "Sure" came before the agent's question, and the model is told so in words** (D33). Today it is sent no times, and each reply is moved up to sit under the post it answers. The "Sure" would then come right after "Shall I add photos?". Here it came during the turn's last call to the model, so the next turn answers it (DI13).
  - **Times and order alone are not enough.** RM413's live check found that the model still took such a "sure" for a yes. So an app's agent is sent one more part, and Studio's agent gets the same. It quotes the agent's newest posts. Under each, it says what each person this turn answers has written since, and which post to answer came before it (D49):

    ```text
    # What has been written since your posts

    You posted this:

    "Added the list page, with prices in euros. Shall I add photos?"

    - human 1 wrote "Sure.", in the post `5d02…`, before you posted that. It is no answer to it, so do not take it for one.
    - human 1 has written nothing since, so has not answered it.
    ```

  - **The last line names the posts that the turn is to answer.** Today the prompt ends with the one request instead, set apart from the rest. A post's files still come with it.
  - **A post that comes while a turn runs is sent in the same form,** with its time and its files, and is one more to answer.
  - **What is in the brackets is the same as today.** It comes from the `TurnSummary`s, which the Galaxy reads in one query as a turn starts (D35). They also give what the last build found, when it found something.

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

One check like these stays. A tool call runs under the claims on the post it names, and `Resources.actUnderClaimsOf` refuses if that post has moved on. It is part of the plane, which serves every type, and in Studio's chat it has nothing left to refuse.

**DI7. No stored chat is carried over,** because this lands before the wipe (D5). A `Message` that is already stored stays where it is, and nothing reads it.

### The turn code

**DI9. The turns of both agents run on one class, `AgentTurns`.** It is in `apps/nebula/src/agent-turn.ts`. A Star makes one, and hands it what is its own agent's, in an object of the type `TurnParts`. The Galaxy makes one too, which looks roughly like this:

```ts
const turns = new AgentTurns<StudioHost>({
  agent: () => 'agent:lumenize',
  roundsOn: ROUNDS_NODE_ID,
  tools: STUDIO_TOOLS,             // write_file, build, invite, run_in_tab, …
  host: { … },                     // the Galaxy's methods that a tool may call, and nothing else (D40)
  firstMessages: (turn) => …,      // Studio's guidance, the app's files, the chat so far
  laterMessages: (turn) => …,      // the posts that came while it runs, in the same form
  postsForAgent: async ({ posts }) => posts,  // every one of them, until RM6
  sendsWords: () => true,          // the page is sent what the model writes
  model: () => …,                  // Studio's models, today's key for their cache, and no limit on silence until RM60
  maxRounds: 256,
  deadlineMs: 840_000,             // 14 minutes, for each run
  // and a field for each row of DI12's table
});
turns.start(MESSAGES_NODE_ID);     // as a post commits: its turn begins, unless one is in progress
turns.resume();                    // as the Galaxy starts: a turn that a restart cut off goes on
```

- **A post is stored even when its turn can't begin.** The Galaxy calls `turns.start` in the same step that stores the post. An Error thrown there would tell Jennifer that her post failed, though everyone can read it. So the Galaxy catches it and logs it at `error`, as a Star does. The post then waits until the next one comes.
- **The heart of the code has to end up shared** (D15): starting a turn, storing each round, going on after a restart, the deadline, and storing the reply once. Those are the parts that are hard to get right twice. If one of them can't be shared, or Studio would need a loop of its own, the build stops and asks Larry.
- **Any other part is split when handing it in doesn't work** (D9). That is when the shared code would have to ask which agent it is running, as in `if (sub === 'agent:lumenize')`, or when a fix for one agent breaks the other. Studio then keeps its own copy of that part. Whoever builds this decides it, at any point up to the last test. They record which part and why, and tell Larry when the build is done.
- **C4. This task leaves Studio's guidance, its tools and what its model is sent as they are, except for these** (D22):
  - What lets one turn take in several posts: the argument `post` on every tool but `mark_complete`, with the words an app's agent reads there, and new words on whose claims a call runs under (DI13). `take_up` goes, and so does the `answers` of `mark_complete`.
  - What `invite`, `run_in_tab`, `set_agent_profile` and `read_attachment` say of themselves, or say when they refuse. Each speaks of the one post a turn took up, or of the person who wrote it. That becomes the posts to answer, or the post the call names.
  - The guidance gains one line, which asks for Markdown.
  - Each post has its time, and the posts are in the order they were written. A part says what has been written since the agent's own posts, and the last line names the ones to answer (C3). The posts before the first one to answer end the system message, and the rest are in the user message.
  - Every line of a post after its first is set in by two spaces (D48).
  - An app's agent is also told who reads its reply, and Studio's isn't (D45). That part is headed `# Who reads your reply`. It stops the agent from telling Sally what is on someone else's private list.
  - The model is sent its own reasoning back, with each round it belongs to (D34). Today it is sent only what it said and called. That is so for the model Studio uses by default. A boot that sets `STUDIO_ALT_MODEL_EFFORT` uses another one, which goes on being sent no reasoning.
  - For a picture it opened, the model reads which file it is in the shared code's form, `{ file, shown }`. Today `read_file` gives it a `path` there, and `read_attachment` gives it an `id` and a `name`.
  - A call that names no post gets the shared code's refusal, even when the turn has only one to answer (D46). So does one that names a post the turn isn't there to answer.
  - Two errors take the shared code's words. One is for a tool that doesn't exist, and the other for a tool call that a restart cut off. Studio keeps the claims on such a call, since it may have taken effect. The shared code keeps only the call and the error, so this task has it keep the claims too, for both agents.
  - When a restart cuts off a call to the model, the call is made again and the model isn't told. Today it is told.
- **A few small things move with it.** The Galaxy has several methods that say how a call to a model leaves the Worker, and gets one in their place, as a Star has. `ChatMessage` and the types of an image that the model is sent move from `codegen-loop.ts` to `model-reply.ts`, since both agents use them.

**DI12. What only Studio's agent does is added to `AgentTurns`, as more that a mesh node may hand in.** Each row below is a new optional field of `TurnParts`, or a few. A Star leaves them out, so an app's agent goes on as it does now (D21). A run is one stretch of a turn. A turn that waits for a tab ends its run there, and the tab's answer begins the next.

| | An app's agent | Studio's agent |
|---|---|---|
| **What is kept with a turn's prompt** | what the model is sent first | the same, with the commit the app's code was at when the prompt was made |
| **How the model is called** | the same way each time | with a lower temperature right after a round in which a call was refused or failed, a build did not come out clean, or `.dev` did not install one |
| **What the model is sent of the rounds so far** | each call and its result | the same, with the content of each file it opened, since a round holds only an id for that. Only `read_file` and `read_attachment` say that their result has such an id. `write_file` has one in its result too, and the model wrote that content itself. After a build that failed, or that `.dev` did not install, the model is also told to fix it and build again. After one whose box did not run, it is told not to build again in this turn. |
| **What ends a turn** | text with no tool call | that, or a call to `mark_complete`. The Galaxy also stops a turn whose build box failed twice, or that repeats a call or its own words. A call repeats another when the tool, the arguments and the post are all the same. Only what it repeats since it was last shown a post counts (D29), and a call that a restart cut off doesn't. Neither does a call of a tool that may repeat, such as `read_file` or `build`. The calls after the one that ends a turn don't run (D37). |
| **When a call's arguments aren't JSON** | the error says so | it also says that a reply which was cut off ran too long, and to write a smaller file (D42) |
| **A turn that can't finish** | posts one of two fixed lines | posts what the model last wrote, then always a line that says why it stopped (D32). Its `TurnSummary` has that `stop`, and each way of ending badly raises an issue of its own. The shared code says which of its own limits a turn met: its time, its number of rounds, or a second cut at one call to the model. |
| **What commits with the reply** | nothing | a `TurnSummary` (C2). The reply may also end in a line of ours, such as one that says the last build did not land. A last build that found type errors or was refused raises an issue, as today, even when the turn ended well. |
| **An answer that comes later** | is the call's result | may be only a part of it. A `build` call stores its report at once, and what `.dev` says of the install is added later. Or say Jennifer has two tabs open, and the first answers `run_in_tab` that it ran nothing. The Galaxy then asks the second, and the wait begins again. |
| **Around each run** | nothing | the build box, which starts at the run's first write and is destroyed however the run ends. A signal also goes to the page on a timer, since a build sends nothing until it ends. |
| **What the page is sent** | a fixed line for each step | a line that can name the file, once the call has run, and the model's reasoning as it comes |

- **What ends a turn, and what the model is sent, are each worked out from the rounds in storage.** So a run that goes on after a restart comes to the same answer as the run that was cut off.
- **The first part of an answer is stored before the rest is asked for.** The round comes first, with the build's report on its call. The record comes next, and says which call the turn waits on. Only then does the Galaxy ask `.dev` to install the build. So an answer always finds the wait it belongs to, however soon it comes. It is added to that call, even when the round has calls after it that have not run.
- **A run of Studio's ends before the next one begins.** Today's shared code begins the next turn inside the run that just replied, and an app's agent has nothing to clean up between them. Studio has one build box, and the end of a run destroys it. If that came after the next run had started, it would destroy the next run's box.
- **A wait for `.dev` ends even if the Galaxy restarts meanwhile.** The shared code counts a wait's time in memory. When the Galaxy is evicted, nothing counts it until something wakes the Galaxy. For a build, the Galaxy keeps the alarm it sets today, 60 seconds out. The alarm wakes it, and gives the turn the same words as today if `.dev` stayed silent (D39).
- **The chat floor is checked in one place** (D41). It is the check that a person may post in this chat, made just before a tool runs, under the claims on the post that the call names. It stands ahead of every call that names a post, so no tool is exempt. `invite` and `set_agent_profile` also check that the person is an admin, who always passes this check. `mark_complete` names no post, and calls no method of the Galaxy's.
- **A tool may say that its calls name no post.** `mark_complete` is the only one, and an app's agent has none. In the shared code, every tool of a turn that has a post requires the argument `post`, and a call that leaves it out is refused. So `AgentTool` gains an optional field for this, and the model is sent such a tool without the argument. A call of it runs as the agent, and its round holds no person's claims for it. The field `withoutPost`, which is there now, says something else: that a turn which answers no post has the tool too.

**DI13. One turn takes in every post that waits, and can do what several people asked for** (D27). An app's agent works this way since RM413, and Studio's agent gets it with the shared code. Say Austen helps Jennifer build her app:

1. Jennifer posts "Add a list page." Its turn is written to the chat's record in the same synchronous step that stores the post.
2. While the agent writes the page, Austen posts "Show prices in euros." The agent is shown that before its next call to the model.
3. It makes Austen's change under the claims on Austen's post. One build then holds both changes.
4. Its reply answers both posts. The byline reads "Lumenize, re: Jennifer and Austen".

In storage, that turn looks like this. The record also comes to hold the messages the model is sent besides the rounds: the prompt, and then the one with Austen's post.

```ts
// the chat's record, as the turn starts
{ takenThrough: { id: '41bc…', validFrom: '2026-12-25T18:02:10.114Z' },   // a post after this one is new
  turn: { message: '7c0e…', posts: [{ id: '41bc…', validFrom: '2026-12-25T18:02:10.114Z' }] } }

// its fourth round, the first one after Austen's post
{ message: '7c0e…', index: 4, posts: [{ id: '88fa…', validFrom: '2026-12-25T18:04:31.870Z' }],
  calls: [ /* edit_file on src/App.vue, for the post 88fa…, and the claims on that post */ ] }
```

Most of Studio's chats have one person in them, and a turn works the same way there. When Jennifer adds "Sort it by name", the turn that is running takes that in.

- **Each tool call names the post it is for, and runs under the claims on it.** So every check is made for the person who asked. A write or a build needs that person to be allowed to post in the chat, and an invite needs them to be an admin of the app. `run_in_tab` runs its code in a tab of theirs, and if that tab ran nothing, it asks another tab of theirs. Each write is a commit in the app's git, which names them as its author.
- **A call that names no post is refused, even when the turn has only one to answer** (D46). The refusal lists the posts it may name. Say Austen asked for something in an earlier turn, and Jennifer's post is the only one this turn has to answer. A call for what Austen asked could otherwise run under Jennifer's claims, though the model never named Jennifer's post.
- **One write or one build can hold what several people asked for, and names any one of their posts** (D28). The model often writes a file whole, with both changes in it.
- **`mark_complete` names no post.** It ends the turn, and the reply answers every post the turn was to answer. Those are the ones that waited as it began, and the ones it was shown since.
- **A post that comes during the turn's last call to the model gets the next turn,** which begins as this one ends. Today, when a turn ends well, the model is called once more for the posts that came while it ran, and can do nothing for them but reply. If a post still waits, it is called again to pick one with `take_up`. Neither call is made any more.
- **C6. One turn does what two people asked for while it ran.** Austen posts while Jennifer's turn is at work. That turn's one reply answers both posts, and no second turn starts. On its rounds, each call has the claims on the post it names.
- **The model's own suggestion needs a person's yes.** Its last reply may have ended "Shall I add photos next?" Jennifer's "yes, do that" is one, if it came after the question. The photos are then added under the claims on that post.
- **What Studio's agent is told changes with it.** In `TOOL_CONTRACT`, the lines under "Several people may post in one chat" become:

  > - You post as yourself. Everything else you do is for one post, and runs under the claims of the person who wrote it. Name the post that asked for it.
  > - Do only what that person asked for or said yes to, and say in your reply whose authority you used. Ask before acting on what nobody asked for.
  > - One write or one build is the exception. It can hold what several people asked for, and names any one of their posts.
  > - Each post has the time it was written. A yes answers only what you had asked before it.
  > - A tool is refused when that person lacks the permission it needs, and the refusal says which. Say so in your reply, and ask someone who holds it.
  > - New posts can come while you work. A reply with no tool call ends your turn, so when a new post only asks a question, finish the work first.
  > - The message that ends your turn answers every post you had to answer, the new ones too. So do what each one asks, or say that you have not. Never promise to do it later, because your next turn starts only when someone posts.

**DI14. Every post gets an answer without anyone posting again.** A turn in progress goes on after a restart, and reads the chat for new posts before its next call to the model.

- **C5. A restart leaves no post waiting, and neither does a turn that fails.** Today each of these leaves one:
  - The Galaxy restarts before the post's turn is stored, as the turn before it ends, or while the model picks.
  - The model picks none, or the call that asks it to pick fails.
  - The turn before it runs out of time, or stops on an error in our code.
- **A turn that fails answers every post it took in,** the late ones too (D31). Its reply says why it stopped, and to ask again. A new post gives a turn no more rounds and no more time.
- **The agent's grant is put back in the same synchronous step as the post's commit, before the agent reads the chat** (D19). An admin may take away the agent's `write` on the `chat` orgTree node, and without it the agent can't read a post. Today the Galaxy puts it back with a call that it awaits, before it reads the posts.
- **The `chat` orgTree node comes back at once when someone deletes it,** as `messages` and `rounds` do today (D44). The grant is also checked at each start of the Galaxy. So a turn that is running goes on, and a collaborator can go on reading the chat, though nobody has posted.
- **One case is left.** Someone who can post may take a reply's id before it is stored (D16). No post of that turn is then answered.

### The page

**DI10. Studio's page draws its chat with the components in `@lumenize/ui`.** `ChatPost` draws a post, with a profile picture, its byline, its Markdown and its files. `TurnLine` shows a turn at work. The package keeps both to itself today, so this task exports them. `MessageInput` is one as well, and Studio has it already. Studio's page puts them together its own way, and keeps what only it has, such as the thought process and the preview.

- **The page hands each post its byline and its profile pictures.** A byline of Studio's can read "Lumenize, re: Jennifer and Austen", and a post can show two profile pictures, one behind the other. Studio also shows a person's full name when the pointer is over the byline or a picture. `ChatPost` takes one picture, as its prop `face`, and no full name, so this task adds both.
- **Studio's line says more than an app's does** (D10). It reads "Lumenize is working", with a clock, the number of steps so far, and the last words the model wrote. A step is one thing the agent did, such as writing a file. A click opens everything the model has written in the turn, its reasoning included. The line in an app's chat shows none of that reasoning, which could tell Sam what the agent read for Sally. In Studio, everyone who can read the chat can read the rounds too. So each page hands `TurnLine` what to say, as an app's page does now. This task adds what a click does.
- **Studio does not draw a reply as it streams,** as an app's page does with a `ChatPost`. Its line and the click already show those words.
- **Which line shows is still decided by `deriveTurnDisplay`.** Studio's page also locks the preview while a turn runs. An app's line says "This is taking longer than usual" after 10 seconds with no signal. Studio's signals can be 22.5 seconds apart, as they are during a build, so its page doesn't use that rule.
- **Whoever posts while a turn runs sees that turn at work** (D30). Today they read "Your message is waiting. Lumenize is finishing another request first." until the turn has written something, and again between that turn and the next. The first would no longer be true, since the turn takes the post in. For a post that came during the last call, the next turn starts at once, and the page says "Lumenize is thinking…" until it writes. The page's state for a waiting post then has no use, and goes. This changes with the turn code, in the last step of DI11.
- **One function reads what a stream says, for both pages.** A stream is text, and a mark at the start of a line says what the line is, such as `▸ building…` for a step. Today `streamSteps` reads it for Studio and `deriveTurnLine` for an app, and each knows a mark that the other doesn't.
- **The page follows a turn by the first post it answers** (D12). The shared code gives the stream a new id for each run of a turn, and a turn of Studio's can have several (DI12). The stream also names the turn's first post, and that stays the same however many come after it. So the clock, the number of steps, the text so far and `?transcript=` in the page's URL all go by that post's id, and last the whole turn.

### The order of the build

**DI11. What is stored changes first.**

1. **The types, the `TurnSummary`, what the page loads, and the code for an edited post** (DI1 to DI6, D14). Studio's own turn code runs on the new types at this point. It still picks one post for each turn, and stores as `posts` what it stored as `closing`.
2. **The components of the page** (DI10).
3. **The turn code** (DI9, DI12 to DI14), with the line that goes from the page (D30) and what the guidance says of how a turn takes in posts. Each row of DI12's table that can be shared is added to `AgentTurns` first and tested there. Studio's turns then move over at once, and its own code is deleted (D20).

Only the first of these changes how the chat is stored, so it is the only one the wipe has to wait for. The third changes the record of a turn in progress. If it landed after the wipe, a turn that its own deploy cut off would not go on, and its posts would wait until someone posts again. All of it is meant to land before the wipe (D6). If the turn code takes longer than we think, Larry can choose to go ahead without it, since Studio's own code already runs on the new types. The order also makes a split cheap for the same reason.

## Constraints

- **ADR-001:** each type is a TypeScript declaration, and the Galaxy checks every write against it.
- **ADR-016:** a round keeps the claims each call ran under, whole, as today.
- **ADR-024:** apps are built with the two types already, so either gains a field only as an optional one.
- **ADR-025:** who may read a post or a round is still the orgTree's to say. The type's own list decides only which ops exist for a page.

### The words for our guidance

This task makes sentences of an ADR, a few vision docs, a few rules and a skill untrue. The build puts in the words below, in the phase named. Larry approved those marked so, and the rest need no word from him (2026-12-26). It asks him only about a further edit that `/review-task` § *Gate* says to raise.

- **ADR-006** (phase 1). Larry has approved these words (2026-12-26). Its examples are `Message.chat`, and an edit to a message. From "`Message.chat` names its chat" to "the call says it acted on." becomes:

  > `TurnSummary.message` names the agent's reply by id, since a summary belongs to its reply whatever happens to either. A turn's tool call names the person's post it acted for as `messageSnapshot: { id, validFrom }`, since the claims it ran under are the ones stored with that version.

- **`docs/vision/_ai-security.md`,** on what is recorded of a turn (phase 1). Larry has approved these words (2026-12-26):
  - In the table: "a turn's `TurnSummary` and its `_ChatRound`s" takes the place of "the agent `Message`'s `codegen` value object, and its turn's `Round`s".
  - In the header table's *Audience* row: "chat/Message Resources" becomes "its chat's Resources".
  - Under "What the model actually did", from "the agent `Message` carries" to "the claims it ran under." becomes the words below, and the colon before it a full stop:

    > Each turn has a `TurnSummary` Resource. It holds the model id, how many rounds the turn took, why it stopped, what its last build found and the source commit the turn started from. Each round of the turn is a `_ChatRound` Resource. It holds the model's reply, the reasoning that never surfaced in the message, and each tool call actually dispatched. Each call keeps what it came to and the claims it ran under.

  - § *One primitive, two payoffs*: "The agent `Message`'s `codegen` object references its scaffold by id" becomes "A turn's `TurnSummary` would name its scaffold by id". Nothing names a scaffold today.
  - On guidance as files: "with the agent's post and its turn's `_ChatRound`s as the record", and "in full a join through the turn's rounds".
  - "the advice arrives as a Message" becomes "the advice arrives as a post".
  - "persisted as a Message" becomes "persisted as a post".
- **`security.md`,** on what admits a post (phase 1). Larry has approved these words (2026-12-26): "the check a Message create passes at the door" becomes "the check that creating a post passes at the door". "The Message create's check admits a post." becomes "The check on creating a `_ChatMessage` admits a post."
- **The `/live` skill,** its line on `message-roundtrip` (phase 1). Larry has approved these words (2026-12-26). The scenario signs in for real, though the line says that it mints a token. From "API driver" to "(transaction + read + subscribe)" becomes:

  > API driver: a real login → store a marker in a `_ChatMessage` and get it back (transaction + read + subscribe)

- **`security.md`,** on the `chat` orgTree node (phase 3). Larry has approved these words (2026-12-26):
  - "as a Star names `chats`" becomes "as a Star names `chats` and a Galaxy names `chat`".
  - The list for `galaxy.ts` loses "the agent's grant it writes back,".
  - "which the Galaxy restores at each start and before a post" becomes "which the plane restores at each start and in the step that stores a post".
- **`mesh.md`** § *Nebula reaches its resources the way an app does* (phase 3). "A Galaxy creates its nodes in `onStart` through `ensureNode`, at every start and before any call." becomes:

  > The plane creates the one node a host names, `chat` or `chats`, wherever it builds a tree. A Galaxy creates the nodes beneath `chat` in `onStart` through `ensureNode`, at every start and before any call.

- **`docs/vision/auth.md`** § *When the agent acts* (phase 4). Larry has approved deleting the sentence that begins "If a post changes under the turn working on it", and what RM413 added to the "Today's code differs" note about Studio's agent (2026-12-25). The rest of that note goes too. It says that a post waits when a restart comes before its turn, and C5 ends that.
- **`auth.md`,** on work in a person's own tab (phase 4): "Its turn runs on the Galaxy under the claims of whoever posted" becomes "Each call of its turn runs on the Galaxy under the claims on the post it is for". "So it asks that person's Studio" becomes "So it asks the Studio of the person who wrote that post".
- **`_ai-security.md` and `security.md`,** on the one post a turn took up (phase 4). Larry has approved these words (2026-12-25), and the rest of each sentence stays:
  - `_ai-security.md`, on deterrence: "the person whose post its turn took up" becomes "the person whose post it is working on".
  - `_ai-security.md` § *A worked scenario*, the sentence that begins "What the model does choose" becomes: "What the model does choose is which post a call names, and so whose claims it runs under: a steered choice could do what Austen asked under Jennifer's claims. But it can name only a post the turn is there to answer, and the record shows it."
  - `security.md`, on source writes: "the claims recorded on the post its turn took up" becomes "the claims recorded on the post the call is for".
  - `security.md`, on `Galaxy.runInTab`: "the claims its turn acts under" becomes "the claims the tool call runs under", and "the claims of the post the turn took up" becomes "the claims of the post the call is for".
- **`security.md`,** on where the chat floor is checked (phase 4), since one check takes the place of each tool's own (D41). Every call that names a post meets it, so the MUST gains no exception:
  - "so each source tool calls `requireChatFloor` itself," becomes "so the Galaxy calls `requireChatFloor` ahead of each tool call,". The approved words follow it.
  - "The loop's `build` tool reaches `buildForTurn` in-process and calls `requireChatFloor` itself, as each source tool does." becomes "A turn's `build` tool calls `buildForTurn` in-process, behind the same check as every other tool."
  - "and the loop MUST check the chat floor before it" becomes "and the Galaxy MUST check the chat floor before it".
- **`mesh.md`,** on a Durable Object that waits (phase 4): "The answer reaches `onTabAnswer`, which writes it on the turn's round and continues the turn from storage." becomes "The answer reaches `onTabAnswer`, which hands it to the turn, and the turn goes on from storage."
- **`docs/vision/agent-first-ui.md`** § *Two people, one goal* (phase 4). Austen's post waits there, and gets a turn of its own. From "*Austen's post shows as waiting its turn*" to the end of the scene becomes:

  > *Austen's post joins the turn that is running.*
  >
  > **Studio's agent:** *(codegen...)* Done, Jennifer: the lists page opens with a "Shared with me" section. Austen, each list there now shows who shared it, with their picture. I made that change under your authority.
  >
  > Austen's post doesn't interrupt the turn, and nobody has to repeat it. The agent reads it before its next step, sees one goal, and builds both changes at once. Its one reply answers both of them, and says whose authority it used.

- **`studio-guidance.md`,** in its table (phase 4):
  - The row "What is waiting right now" names two requests to the model that go. It becomes: the posts that the turn is to answer, and what each person has written since the agent's own posts. Their home is `firstMessages` and `laterMessages` of each agent, in `galaxy.ts` and `app-agent.ts`.
  - "Cross-turn harness policy" gains "a reply is Markdown".
  - A new row, "Which post a call is for". Its home is the description of the argument `post`, in `agent-turn.ts`. RM413 left that row out.
  - Its `paths:` gain `apps/nebula/src/agent-turn.ts`, so that the rule loads for whoever edits those words.
- **`live-scenarios.md`** (phase 4): `closing-step` becomes `studio-takes-in-new-posts`. "`waiting-posts-answered` counts distinct `at` values" names `deploy-cuts-a-turn` instead, since only that one still counts them.

## Non-goals

- **Editing your own post,** in both chats. DI8 of RM29's file says what it would take.
- **Carrying over a stored chat** (D5).
- **Tags such as `@lumenize`,** and a post that isn't for the agent (D17). RM6 has both.
- **Asking the model once more when its reply is empty** (D18). T10 has it, for both agents.
- **Giving an app's agent any of what DI12 adds** (D21).
- **Deleting `Chat`** from the Galaxy's ontology (D23).
- **A page for reading turns across apps.** `prod.ts turns` stays the way to do that.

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
| D11 | **The page loads every `TurnSummary` with the chat** (Claude, 2026-12-23). It then knows which replies have a thought process, for about 600 characters each. | Load it with the rounds, and let every post of the agent's be opened — one with no turn, such as what came of an invite, would open on nothing. |
| D12 | **Studio's page follows a turn by the first post it answers** (Claude, 2026-12-23). | The id of the stream, as today — each run has a new one, so the clock and the text would start again in the middle of a turn. Stream under the reply's id — an app's chat must not send it, since someone there could then take it, so the two chats would stream in different ways. |
| D14 | **`ServedBuild` loses its `chat`** (Claude, 2026-12-23). Its orgTree node says which chat it is in, as for a post. | Keep it — dropping it is free now, and takes a migration once there is data to keep. |
| D15 | **The heart of the turn code has to be shared, and a split there goes to Larry** (Claude, 2026-12-23). | Let the build split any part — it could then finish with little shared, and G8 is what the task is for. |
| D16 | **A collaborator can still take a reply's id before the reply is stored** (Claude, 2026-12-23). It costs one reply and what that reply would have answered, and shows who did it. | Keep the id off the rounds — a turn that goes on after a restart finds its rounds by it. |
| D17 | **Tags wait for RM6** (Claude, 2026-12-25). Studio's agent says that it also answers to `@luminize`, a common misspelling, and `@nebula`, its old name. It does, since every post goes to it, and RM6 lists both. | Read them here — nothing in Studio's chat would act on one. |
| D18 | **A turn whose reply is empty ends as one that failed,** with the `stop` `empty-reply` (Claude, 2026-12-25). It says that something went wrong and to post again, and it raises an issue for us to look at. | "See the thought process.", as today — it reads like an answer, and nothing tells us of it. Ask the model once more first, as T10 has it — a good fix, and one change for both agents once this has landed. |
| D19 | **The Resources plane creates the `chat` orgTree node and puts back the agent's grant on it, as it does for an app's chats** (Claude, 2026-12-25). The Galaxy still looks after the nodes beneath it. | The Galaxy's own code, as today — it awaits a call, so a restart could come after a post commits and before the record has its turn. |
| D20 | **Studio's turns move to the shared code at once, when that code has every row of DI12's table that can be shared** (Claude, 2026-12-25). | A row at a time (Claude, 2026-12-23) — a turn runs either on Studio's code or on the shared code, so there is no half of it to move. |
| D21 | **An app's agent uses none of what DI12 adds, for now** (Claude, 2026-12-25). | Turn on what would suit it too, such as the stop on a repeated call — it was built and tested without, so each is a change of its own. |
| D22 | **After a restart, Studio's model reads the shared code's words** (Claude, 2026-12-25). | Hand in Studio's own — they say much the same, and the turn would have to keep a list of the calls that were cut off. |
| D23 | **`Chat` stays in the Galaxy's ontology for now** (Claude, 2026-12-25). | Delete it, since only tests and scenarios write one — each would need another record to edit. Production stores none, so it can go at any time. |
| D26 | **Each post is context for the model, with the time it was written** (Larry, 2026-12-25). | Each reply under the post it answers, with no times, as today — it was done so that the model could tell which post a reply answers, and each reply now names those. |
| D27 | **One turn takes in every post that waits, as an app's agent's does** (Larry, 2026-12-25). | One post for each turn, with the model picking which comes next, as today — whatever is asked while a turn runs, Jennifer's own second thought included, takes a second turn and a second build. |
| D28 | **One write or one build can hold what several people asked for, and its call names any one of their posts** (Claude, 2026-12-25). Anyone who can post in the chat may write and build, so the call is allowed whichever it names. The app's git then has one of them as the author, and the reply says what each asked for. | A write for each person's part — the model would write the same file twice. A build for each person — the app's files are one tree, so the second build would hold the first's changes too. A list of posts on a call — it runs under one person's claims. |
| D29 | **What the model repeats is counted from the last post it was shown** (Claude, 2026-12-25). | Over the whole turn, as today — Jennifer may write "put it back as it was", and the call that does so can be one the turn has already made. The turn would then stop. |
| D30 | **Whoever posts while a turn runs sees that turn at work** (Claude, 2026-12-25). | A line that says the post is waiting, as today — the turn takes the post in, so it would be wrong nearly every time. |
| D31 | **A turn that fails answers every post it took in** (Claude, 2026-12-25). It is what an app's agent does, and everyone is told to ask again. | Leave the posts that came late for the next turn, which would start by itself — what stopped one turn, such as a model service that is down, may stop the next. The chat would then get one such reply after another. |
| D32 | **A turn that stops early always ends its reply with the line that says why** (Claude, 2026-12-25). | Only when the model wrote nothing, as today for a turn that repeats itself, runs out of rounds or has no build box — its reply can then be "Now let me fix the header", and each person it answers would think their part is done. |
| D33 | **Studio's agent is told what each person has written since its own posts, in the shared code's words** (Claude, 2026-12-26). | Times and order alone, as this file had it — in RM413's live check the model still took a "sure" for the yes to a question that came after it. Words of Studio's own — the two agents would then need the same fix twice. |
| D34 | **Studio's model is sent its own reasoning back within a turn, as an app's agent's is** (Claude, 2026-12-26). DeepSeek asks for it in a request that offers tools, and RM413 found that the model does some of its work over again without it. In the four newest runs of `shared-lists-turn` that built an app, a whole turn's reasoning is 110,000 to 227,000 characters. It is sent again with each later call to the model, mostly from the cache. The build measures what a turn costs before and after. | Leave it out for Studio, as today — the shared code would need a setting for it. If a turn that builds an app costs over a quarter more, and is no better for it, that setting is the fix, and Larry is told. |
| D35 | **No type gains an index** (Claude, 2026-12-26). The page and a turn's prompt each read every `TurnSummary` on the `rounds` orgTree node. The index that finds a type's resources on an orgTree node already serves that. `_ChatRound` has one on `message`, for a turn's rounds. | An index on `TurnSummary.message` — nothing asks for one reply's summary, and every write of one would cost another row. |
| D36 | **`stop` gains `empty-reply`, and loses `post-moved` and `conflict`** (Claude, 2026-12-26). | Keep the two — nothing writes either once a post and a round can't be written over. Put an empty reply under `error` — we could not tell the two apart when we read turns back. |
| D37 | **When a turn stops, the calls after that one in the round don't run** (Claude, 2026-12-26). It is so today, for `mark_complete`, for a repeated call and for a second build whose box failed. | Run them all, as the shared code does for an app's agent — a turn that stopped because it repeats itself would go on writing files. |
| D38 | **`detail` holds only words that our own code wrote** (Claude, 2026-12-26). | The message of an Error that our code caught — everyone in the chat can read a `TurnSummary`, and such a message can hold what the model service said (D8). |
| D39 | **The Galaxy keeps its alarm for an install that `.dev` never answers** (Claude, 2026-12-26). The shared code's own limit on a wait stays in memory. | An alarm for every wait — RM29 has none for an app's chat, whose next post wakes the Star. No alarm for an install either — after a restart, a turn that built would wait until something called the Galaxy. |
| D40 | **A tool is handed an object with only those methods of the Galaxy that it may call** (Claude, 2026-12-26). | The Galaxy itself, as this file had it — each tool could then call any of its methods, and no test would say which it may. |
| D41 | **The chat floor is checked in one place, ahead of every tool call that names a post** (Claude, 2026-12-26). | A check in each tool, as today — a new tool could leave it out, and nothing would show that. Or one place with exempt tools: `invite`, `set_agent_profile` and `run_in_tab` — an admin passes the check anyway, someone who may no longer post needs no code run for them, and `security.md` would need an exception to a MUST. |
| D42 | **Studio hands in its own words for a call whose arguments aren't JSON** (Claude, 2026-12-26). They say that the reply may have been cut off for its length, and to write a smaller file. | The shared code's, which say only what is wrong with the JSON — a file too long for one reply is the usual cause in Studio, and a model that isn't told sends the same file again. |
| D43 | **Each test of the old turn code is kept, or goes because another test holds the same thing** (Claude, 2026-12-26). Phase 4 has the table. | Delete them with the code — whose claims an invite runs under, and who a commit's author is, would then have no test. Move them all over — much of it is already tested on the shared code. |
| D44 | **The `chat` orgTree node comes back as soon as someone deletes it, and the agent's grant is checked at each start too** (Claude, 2026-12-26). Both are so today. | Only as a post comes, as in an app's Star — a turn in progress would lose its chat, and end with no reply. |
| D45 | **Studio's agent is not told who reads its reply** (Larry, 2026-12-26). Whoever can read Studio's chat can read each turn's rounds too, so a reply tells them nothing they couldn't already read. | Send Studio's agent that part too, as an app's agent is sent it — it guards what one person's private list says, and Studio's chat keeps nothing from one of its readers. |
| D46 | **Every tool call of Studio's names its post, even when the turn has only one to answer** (Larry, 2026-12-26). He decided it for the shared code, which now refuses a call that names none. `mark_complete` is the exception (DI13). | Take the one post there is to answer, as the shared code did until then — a call for what someone else had asked would run under that post's claims, though the model never named it. |
| D47 | **A scenario or a test that only needs a post stored puts it on an orgTree node other than `messages`** (Claude, 2026-12-26). Today such a post is in a chat of its own, so it starts no turn. A `_ChatMessage` has no `chat`, and the query for Studio's posts names the `messages` orgTree node alone. | Post on `messages` — each such post would start a real turn, with a call to the model and a reply that the scenario doesn't expect. |
| D48 | **Every line of a post after its first is set in by two spaces in what Studio's model is sent** (Claude, 2026-12-26). Each post there is a line that names its time, its writer and its id. | Send a post as it was typed — Austen could end a post with a line that looks like one of Jennifer's, and the model could name her post for what only he had asked. |
| D49 | **What has been written since names each post to answer that came before one of the agent's own, and says not to take it for an answer** (Claude, 2026-12-26). The words are in the shared code, so both agents get them. | The words as RM413 left them (D33) — with a "Sure." as its one post to answer, Studio's agent took it for the yes in 43 turns of 60. With these it did in none of 160, and acted on a real yes in 80 of 80. |
| D50 | **A page can create a post only under a v4 UUID, and a name or a file's name is one line in what a model is sent** (Claude, 2026-12-26). The rule on ids holds for each platform type that a page may create, as one already did for the id of an orgTree node. | Clean the id where it is printed — a call names its post by that id, so a cleaned one names nothing. Each new place that prints an id would also have to remember to. |
| D51 | **Studio's agent is told never to write out a post's id in a reply** (Claude, 2026-12-26). An app's agent has had the same rule. | Leave it — told to name the post in each call, the model also named it to the person: "Nothing was changed for post 4bfb7586". Nobody in the chat can see an id. |
| D52 | **Whatever text a person chose goes into a prompt through `prompt-text.ts`, in an app's chat as in Studio's, and `studio-guidance.md` says so** (Larry, 2026-12-26). A post in an app's chat goes in as JSON with every line break escaped. The app's own source, and the agent's notes about a person, each go in a block that the text can't close. | Leave the rule to the comments in that file — only someone who already looks there reads them, and a case that is missed shows no error. |
| D53 | **Studio's agent knows people by the names they chose, and a name or a file's name stands in quotes in a line of ours, in an app's chat too** (Larry asked for the names, and the quotes are Claude's, 2026-12-27). The Galaxy asks each poster's Profile as a turn starts. Whoever comes after another of the same name is `"Austen" (person 2)`. What Clef 2 is sent has the quotes too, and it does as well with them as without. What a failed build says of the app is in a block that the app can't close. This was RM415. The lines this file shows with "human 1" are what the build first shipped. | One line and no quotes, as D50 had it — a name has no limit to its length, so Sam could go by a whole sentence that says Sally answered yes. |

## Phases

The order is DI11's. Its third step is phases 3 and 4 here, since the shared code has every row before Studio's turns move (D20). Each phase ends with its own tests green and a commit. A `/live` scenario is the default tier (`live.md`), and a test in a lane says why it needed no running system.

- **Where a result turns on what the model chooses, a lane that scripts the model's output holds the criterion.** The scene still runs in `/live`. There it gates on what holds whatever the model does, and prints the rest.
- **"The baseline lane" is `apps/nebula/test/test-apps/baseline`.** Its `GalaxyTest` and its `StarTest` each replay a scripted model through the real loop. `StarTest.turnParts()` lets a test hand in more than a Star does.
- **A limb marked "guidance" can be answered only by the real model.** The scenario prints what the model did and never fails on it. The phase is done once three runs in a row have passed the limb, and § *Build notes* records every run.
- **A tool whose arguments change needs its validator written again.** `gen-validator-seeds.ts` in `apps/nebula` does that, and the bundle's id goes up. Under the old id, the Worker goes on using the old validator.
- **`KEPT_GENERATION` stays as it is.** A deployed run resets the Galaxy of each kept app that it leases. The one shared app is not reset, and a `Message` stored there is left unread (DI7).
- **No handle from this file ships in source.** Each phase ends with this over the source files it changed, and a look at each hit: `grep -nE '\b(DI|[SDQCBG])([1-9][0-9]*)\b|\bPhase[ -][0-9]+\b|\bChild [0-9]+\b'`.

- **The commands below were run on 2026-12-26, before phase 1,** on the commit that added these phases. A command said to print nothing after its phase prints something today, so it can fail:

  | Phase | Command | Lines today |
  |---|---|---|
  | 1 | the old names of the types | 42 |
  | 1 | the files that § *Current state* finds | 91 files |
  | 2 | `STEP_MARK`, `streamSteps` and `deriveTurnLine` | two readers, `streamSteps` and `deriveTurnLine` |
  | 2 | what `App.vue` draws itself | 3 |
  | 2 | the old markup in the tests and the harness | 23 |
  | 3 | which agent the shared code runs | none, and it has to stay so |
  | 4 | the old turn code, in `apps/nebula/src` | 82, in `codegen-loop.ts`, `galaxy.ts`, `index.ts`, `validator-seeds.ts` and `tool-args-constants.ts` |
  | 4 | the same names in the tests and the harness | 154, in 15 files |
  | 4 | the old log lines in the tests and the harness | 45, in 17 files |
  | 4 | the line about a waiting message | 13 |

  The scenarios and suites are not run here. Two of the scenarios are new, `studio-posts-never-change` and `studio-takes-in-new-posts`.

1. **Studio's chat stores the types an app's chat stores, and its page loads far less.** *Builds DI1 to DI7 · D2 · D4 · D7 · D8 · D11 · D14 · D35 · D36 · D38 · D47. Proves C1 and C2, and does G1, G2 and G3.* Studio's own turn code stays, and writes a `_ChatMessage`, a `_ChatRound` and a `TurnSummary` in place of today's two types. It still picks one post for each turn. What it stored as `closing` it stores as `posts`, so `rebuildTurn` tells the closing step's round by that field. The form in which the model is sent the chat stays as it is until phase 4, and reads each turn's summary from its `TurnSummary`.
   - **What goes:** the code for an edited post, with `post-edited-mid-turn` and each test of it. Those are in `waiting-posts.test.ts`, and two in `tab-call.test.ts`. The tests in which a person writes a round go too, in `turn-stored.test.ts` and `tab-call.test.ts`, since only the agent can write one now (D43).
   - **The tools that read a turn back** change here, since the types do: `prod.ts turns`, `turn-corpus.ts` and `turn-calls.ts`. `shared-lists-turn` then saves a turn's rounds whole.
   - **A post that must start no turn goes on another orgTree node** (D47). That is so in the scenarios `message-roundtrip`, `claim-lifecycle`, `scope-teardown` and `broadcast-120-subscribers`, and in the baseline tests `child2-query-e2e` and `devstudio-resources-e2e`. Where one of them reads a field that names another resource by id, it reads `answers`. Where one tells posts apart by their chat, it tells them apart by their orgTree node.
   - **Success criteria (capable of failing):**
     - A container-free `/live` scenario, `studio-posts-never-change`, with two real logins. Jennifer owns the app, and Austen is a collaborator. Once the agent has replied, Austen's `update` and `delete` are refused for Jennifer's post, for the agent's reply and for her own. So are Jennifer's, though she holds dominion. Every op on a `_ChatRound` is refused to both. Austen's `create` of a `TurnSummary` at `rounds` is refused for want of `write` there.
     - In the same scenario, Austen creates a `TurnSummary` on `messages` that names the agent's reply. The query that Studio's page makes holds nothing of it. Nor does the next turn's prompt, which `history-bundle.test.ts` reads in the baseline lane, since nothing outside the Galaxy can read a prompt. She then deletes the `messages` orgTree node. The Galaxy brings it back, and each post has the `validFrom` it had.
     - A reply and its `TurnSummary` have one `validFrom`, in every scenario that waits for a turn. The helper that waits for a reply checks it for each reply that has a round. Until phase 4, the model can answer in words where it is asked to pick a post, and such a reply came from no turn. In the baseline lane, someone has taken the reply's id. No `TurnSummary` is then stored, and one log line holds what it would have said.
     - In `studio-chat-reload`, the page is loaded again after a turn. None of the frames its socket receives holds the first round's reasoning, until the thought process is opened. The page then shows that reasoning, and whose authority each call used. The post asks the agent to read a file, and the scenario reads the stored round first. If it has no reasoning or no call, the run says that it proved nothing, and fails. The scenario prints how many characters the page was sent before that.
     - In the baseline lane, a turn that repeats a call has `detail` `repeated tool call edit_file`. `chat-trigger.test.ts` has a model service that fails with our account's id in its error, one that refuses, and a throw in our own code. Each time, neither the reply nor the `TurnSummary` holds any of the Error's text, and the log does. The model is scripted, since the real one can't be made to do any of these.
     - A tenant's app still builds, and `ServedBuild` has no `chat`: `drive.ts first-app-built build-reaches-every-studio`.
     - `prod.ts turns` and `shared-lists-turn` each write a file with the reasoning of every round.
     - No scenario named above posts on `messages`. This prints nothing: `(cd apps/nebula/harness/scenarios && grep -l MESSAGES_NODE_ID message-roundtrip.ts claim-lifecycle.ts scope-teardown.ts broadcast-120-subscribers.ts)`.
     - The old names are gone. This prints nothing: `grep -rnE "['\"](Message|Round)['\"]|interface (Message|Round) |\.Message\b|post-moved|POST_MOVED|postMoved|#unmoved" apps/nebula/src apps/nebula-studio-ui/src packages/*/src --include='*.ts' --include='*.vue'`. `App.vue` reads `.Message` through a cast, so the type check can't find those.
     - No comment speaks of the old types. The builder runs `grep -rnwE "Message|Round"` over the same folders and reads each line, since a few of them name something else. The JSDoc of `Galaxy.writeResources` and the one in `packages/resources/src/query-hash.ts` do name them. The tests and the harness are clean by the command in § *Current state*, once its hits are read: `codegen` also names a few files.
     - `npm run type-check` and `npm test` pass, and so does each scenario that the command in § *Current state* names. `deploy-cuts-a-turn` runs only deployed, so it waits for phase 5.
   - **Mutation note:** adding `update` to the ops of `_ChatMessage` lets Austen's edit through. Taking `detail` from the Error that was caught reds the account's id. Reading `TurnSummary` with no `nodeId` shows Austen's own. Writing the `TurnSummary` in a transaction of its own gives it another `validFrom`. A query for the rounds as the chat opens reds the page's limb.
   - **Standing guidance, changed here because no later phase changes these types:** ADR-006, what `_ai-security.md` says is recorded of a turn, the lines of `security.md` that name a `Message` create, and the `/live` skill's line on `message-roundtrip`. § *The words for our guidance* has them.

2. **Studio's page draws its chat with the components an app's chat has.** *Builds DI10, but for the page's part of D12 and D30. Does G7 and the page's half of G8.* `ChatPost` and `TurnLine` are exported from `@lumenize/ui`. `ChatPost` can show two pictures, and a full name when the pointer is over a picture or the byline. `TurnLine` can be clicked. One function reads the marks in a stream for both pages. `TOOL_CONTRACT` asks for Markdown.
   - **Success criteria (capable of failing):**
     - In `studio-chat-reload`, Jennifer posts "Make the title **bold**" and the page shows `bold` in a `strong` element. The reply's byline reads "Lumenize, re: " and her nickname. It has two pictures, one behind the other, and each shows a full name when the pointer is over it.
     - The line shows a clock, the number of steps and the last words written, while the turn runs. A click opens the whole text, and the page's URL then has `?transcript=`. A reload with that URL opens it again, or says that this page did not see the message being written.
     - `app-chat-page` and `test/chromium/app-chat.test.ts` pass unchanged, so an app's chat looks as it did.
     - A test in the chromium lane mounts `ChatPost` with one picture and with two. It needs no running system, since it is a component drawn from its props.
     - `packages/resources/test/turn-liveness.test.ts` gives the one reader a stream with every mark that either page knows, and gets the steps and the last words for each. It is a pure function of a string.
     - Nothing else reads a mark. `grep -rnE "STEP_MARK|streamSteps|deriveTurnLine" apps/nebula-studio-ui/src packages/ui/src packages/resources/src` names the one function and its callers. The builder pastes the output.
     - `App.vue` draws no post and no line of its own. This prints nothing: `grep -nE "chat-bubble-primary|stream-strip|turn-thinking" apps/nebula-studio-ui/src/App.vue`. Its own notices, such as "Connected. Describe the app you want to build.", stay.
     - The scenarios find the new components. This prints nothing: `grep -rnE "party-avatar|'byline'|post-(picture|file)|turn-thinking|stream-(tail|steps|elapsed|strip|transcript)|div\.chat" apps/nebula/harness apps/nebula/test --include='*.ts'`. Then `drive.ts first-app-built signup-to-first-app chat-takes-files escape-closes-dialogs studio-overlays-by-url waiting-posts-answered` passes. A check that something is absent, such as `first-app-built`'s for a clock that stands still, first shows that it finds the thing on a turn at work.
     - `npm run audit:classes`, `audit:urls` and `audit:drawn` pass in `apps/nebula-studio-ui`. So do `npm run type-check` and `npm test`.
     - `npx vitest --run --project chromium --project ui-smoke` passes in `apps/nebula`, with no test skipped. `ui-smoke` skips itself where Docker isn't running, and `npm test` runs neither. `prompt → Galaxy chat codegen loop` fails today, since it waits too short a time for a build (RM354). If it is the one failure, the builder gives it `first-app-built`'s time and runs it again.
     - Guidance: the reply in `studio-guidance-loop` holds Markdown when it lists what it did.
   - **Mutation note:** dropping the second picture reds the limb on the reply. Drawing a post's text without `MarkdownView` reds the `strong` element. Teaching the reader one page's marks alone reds the unit test.
   - **Standing guidance:** none here. The line in `studio-guidance.md` on where Markdown is asked for waits for phase 4, the last one that changes that file.

3. **`AgentTurns` can do all that Studio's turns need, and an app's agent goes on as before.** *Builds DI12 · D19 · D21 · D37 · D42 · D44, and the parts of C4 that are for both agents.* Each row of DI12's table is an optional field, or a few, of `TurnParts` or `AgentTool`. No mesh node of ours hands one in yet, so `StarTest` does. The part that says what has been written since the agent's posts moves to a module that both agents import. The Galaxy hands the plane its `chat` orgTree node, as a Star hands it `chats`. It calls `restoreHostNode()` as it starts, ahead of `#buildTree`, and in the step that stores a post, ahead of its read of the posts. It calls it too when the orgTree node just deleted is `chat`. A throw from it is caught and logged, since one from `onStart` would fail every call to the Galaxy.
   - **Success criteria (capable of failing).** Those on the rows are in the baseline lane, with a scripted model. Nothing that runs has these fields yet, and phase 4 runs them for real.

     | Row | What the test holds |
     |---|---|
     | What is kept with a turn's prompt | The commit is in the record with the prompt. Another commit then lands, and a restart comes. The record still has the first one. |
     | How the model is called | The request after each of these has the lower temperature: a refused call, a build that did not come out clean, and one that `.dev` did not install. The request after a clean round, which follows, has not. |
     | What the model is sent of the rounds | The result of a tool that says so is sent back with the content of the file it names. A result of `write_file` has an `oid` too, and is sent back as it is. A picture is sent as a picture. A failed build adds the line that asks for a fix, and so does a failed install, in its own words. A build whose box did not run adds the line that says not to build again, and no line that asks for a fix. |
     | What ends a turn: `mark_complete` | The model is sent it without the argument `post`, which every other tool requires. It ends a turn that has two posts, and its call isn't refused. When its message is blank it is refused, and the turn goes on. |
     | What ends a turn: a repeat | A call made a second time ends the turn, and so it does when a restart comes between the two. It doesn't when it names another post, when a post came between them, when a restart cut the first one off, or when the tool is one that may repeat. The same words from the model twice end it. |
     | What ends a turn: the box | A second build whose box failed ends it. |
     | What ends a turn: the rest of the round | Each way of ending is followed by another call in the same round. That call has no outcome, and its tool did not run. So it is when a restart comes after the stop is stored and before the reply is. |
     | When a call's arguments aren't JSON | The model reads the words handed in, after what is wrong with the arguments. Without the field it reads today's. |
     | A turn that can't finish | For each `stop` that is not `complete` or `no-tool-calls`, the reply is what the model last wrote and then the line for that `stop`. The log has one line at `error`, and its message names the `stop`. |
     | What commits with the reply | An op handed in has the reply's `validFrom`. When that op is refused, no reply is stored either. When someone else has taken the reply's id, the op isn't stored, and the turn ends. When a restart comes just after the commit, the turn finds its own reply stored. It then ends, and writes and logs nothing more. |
     | An answer that comes later: in parts | The first part of an answer is stored at once and the turn still waits. A restart then comes, and the rest. The model reads both on one call. The same answer given twice changes nothing the second time. |
     | An answer that comes later: beside other calls | The call that waits is followed by another in its round. The answer lands on the one that waited, and the other then runs. A restart later in the turn doesn't end it. |
     | An answer that comes later: at once | The answer is given inside the step that asks for it. The turn goes on with it, and nothing is lost. |
     | An answer that comes later: the wait | The host can ask whether a turn still waits on a call, and for which post. A part that sends the question on starts the wait's time again. |
     | Around each run | The end is called once for each start: after a reply, a throw, a deadline, a call that waits, and a chat that was deleted. When one turn's reply begins the next turn, the log has the first run's end before the second run's start. A tool holds a run longer than the timer's interval, and a subscriber hears a signal meanwhile. After the run's end it hears none. |
     | What the page is sent | A tool's line can name the file, and is sent once the call has run. The reasoning is sent only with the field. |

     - An app's agent is unchanged. `app-agent*.test.ts` in the baseline lane pass, and the diff of those files holds one change: a call that a restart cut off keeps its claims. `drive.ts app-agent-answers app-agent-in-company app-agent-sees-and-invites app-agent-takes-no-early-yes app-agent-remembers` passes.
     - The shared code never asks which agent it runs. This prints nothing: `grep -nE "agent:lumenize|[sS]tudio" apps/nebula/src/agent-turn.ts`.
     - A tool call that a restart cut off has the claims on the post it names, read again from that post as the turn goes on. A cut-off call that names no post it may be for has the error alone.
     - `galaxy-builds-its-tree` holds each of these on a real Galaxy:
       - Jennifer revokes the agent's grant on `chat`, and then posts once. The grant is back, its one snapshot is written by `system:` and the app's name, and that post gets its turn with no second post.
       - She revokes it, the Galaxy restarts, and nobody posts. The grant is back.
       - She deletes `chat` while a turn runs, and nobody posts. It is back with the agent's grant, Austen can still read the chat, and the turn replies.
     - Nothing is awaited between a post's commit and the grant's return. In the baseline lane, `GalaxyTest` overrides the method that hears each commit, which becomes `protected` for this. It calls the Galaxy's own, and reads the grant from storage as that returns, before anything is awaited. Nothing outside the Galaxy can look at that moment.
     - `galaxy-builds-its-tree` and the baseline test of that name read the restore from the plane's log line, in `nebula.Resources.tree`. The plane writes the first grant with the node and logs nothing, so the first limb reads who wrote it from the node.
     - `#writeAgentGrantBack` is gone from `galaxy.ts`, and `CHAT_NODE_ID` from `OWN_NODES`.
     - The comment above `TurnStream` in `agent-turn.ts` says that the model's reasoning is never sent, and the ones in `galaxy.ts` say that the Galaxy writes the agent's grant back. Each says what is true now.
     - `npm run type-check` and `npm test` pass.
   - **Mutation note:** counting repeats in memory reds the restart. Counting them over the whole turn reds the post that came between. Leaving the post out of the comparison ends a turn whose second call was for someone else. Committing the op by itself reds the shared `validFrom`. Taking a result's `oid` for a file to send back, whatever the tool, reds the `write_file` case. Leaving out the end of a run when it throws reds its row. Ending a run after the next has begun reds the order. Asking for an answer before the record says that the turn waits loses the one that comes at once. An `await` ahead of the restore reds the read made as the commit is heard, and restoring the grant after the agent has read the chat leaves the post waiting.
   - **When a row can't be shared,** D9 says who decides and D15 which rows go to Larry. The row then leaves this table, and § *Build notes* says why.
   - **Standing guidance, changed here because no later phase changes who writes the `chat` node:** the lines of `security.md` on the agent's grant and on what the plane writes for its host, and the line of `mesh.md` § *Nebula reaches its resources the way an app does*. § *The words for our guidance* has them.

4. **Studio's turns run on `AgentTurns`, and one turn answers every post that came.** *Builds DI9 · DI13 · DI14 · C3 · C4 · D12 · D18 · D22 · D26 to D34 · D36 · D37 · D39 to D43 · D45 · D46. Proves C3 to C6, and does G4, G8, G9, G10, G12 and G13.* The Galaxy hands in Studio's tools and each row of DI12's table. All of Studio's turns move over at once, and `runCodegenLoop`, the pick, the closing step and their helpers are deleted. `TOOL_CONTRACT` and the tools' definitions stay in `codegen-loop.ts`. The page follows a turn by the first post it answers. The line about a waiting message goes, with `signalOtherTurn` in `turn-liveness.ts` and the state it sets.
   - **Success criteria (capable of failing):**
     - C6: a container-free `/live` scenario, `studio-takes-in-new-posts`, takes the place of `closing-step`. Jennifer asks for three small files, each in a call of its own. Austen posts a request a few seconds into the turn, once her own page counts it. One reply answers both posts, and no second turn starts. The log says that the turn took in Austen's post, and a later round has it in `posts`. Each call on the rounds has the claims on the post that it names, with the agent as `act`. Austen's page is open, and from her post on it shows the turn at work, with the time it has run so far. If her post came during the turn's last call to the model, the run says that it proved nothing, and fails.
     - Guidance, in the same scenario: a call for Austen's change names Austen's post, and the reply says what was done for each of them. When no call names her post, the run prints that.
     - **Whose claims a call runs under** is held in the baseline lane, since the real model may name Jennifer's post for everything. One scripted turn has a post of Jennifer's and one of Austen's, and Austen is no admin:
       - A `write_file` for Austen's post makes a commit whose author is Austen and whose committer is the agent. Its call on the round has her claims, with the agent in `act`.
       - An `invite` for Austen's post is refused, and the same one for Jennifer's lands.
       - A `run_in_tab` for Austen's post runs in Austen's Studio, and not in Jennifer's.
     - **The chat floor** (D41). In `source-chat-floor.test.ts`, a poster who has lost `write` at `messages` is refused by every tool in Studio's list but `mark_complete`. The test goes through the list itself, so a new tool is in it.
     - **What a tool is handed** (D40). `galaxy-resource-surface.test.ts` holds, as a written list, the methods of the object that a tool gets. It still holds which of the Galaxy's methods have no `@mesh()`.
     - C5: `waiting-posts.test.ts` in the baseline lane is written again. A restart comes after a post commits and before the model is called, and as the turn before it ends. A turn fails with two posts taken in. Someone deletes `messages`, then `rounds` and then `chat` while a turn runs. Each time, every post ends up in the `answers` of one agent's post, and nobody posts again. The model is scripted, since a real one can't be cut off at those points. `deploy-cuts-a-turn` is the scene with a real restart, in phase 5.
     - A post is stored even when `turns.start` throws. In the baseline lane, a test makes it throw, and the client's post resolves. The log has one line at `error`.
     - C3: a test in the baseline lane reads what the model is sent. The posts are in the order they were written, each with its time. A "Sure" from before the agent's question has the line that says nobody has answered it. The last line names the posts to answer. A post that comes later is sent in the same form, with its files.
     - C4: every request of one scripted turn is saved, on the commit before this phase and after it, with ids and times replaced by fixed ones. The turn reads a file, writes one, has a build that fails and a call that is refused, goes on after a restart, and replies. The diff, and the diff of the tools, hold only what C4 lists. The builder pastes both into § *Build notes*.
     - G10: a scripted reply with no text and no tool call ends with the failure line, a `TurnSummary` whose `stop` is `empty-reply`, and one error in the log. A turn that repeats a call after it wrote something ends with that text and the line for `loop-detected` (D32). A model service that fails, one that refuses, and a throw in our own code each leave none of the Error's text in the reply or the `TurnSummary` (D38). `chat-trigger.test.ts` holds that.
     - Every agent's post that ends a turn has a `TurnSummary` with its `validFrom`. The helper that waits for a reply no longer lets one through without it.
     - `run_in_tab`: `tab-call.test.ts` and `run-in-tab.test.ts` pass on the shared code.
       - The Galaxy asks the next tab only while the turn still waits on that call. An answer that comes after the wait has ended sends no code anywhere.
       - A wait is longer than the 30 seconds that a tab has to answer, and starts again for each tab asked.
       - Austen posts while a turn waits on Jennifer's tab. The next request holds the tab's answer and Austen's post, and one reply answers both.
       - In `cast-from-a-tab`, the page's clock and its number of steps go on across the run that ends for the tab.
     - `build`: `install-answer.test.ts` passes on the shared code.
       - When the Galaxy restarts between a build that landed and `.dev`'s answer, the model still reads the build's report and what `.dev` said.
       - When `.dev` never answers and nothing else calls the Galaxy after a restart, its alarm ends the wait, and the model reads that `.dev` stayed silent (D39).
       - Each run that writes starts the build box once and destroys it once, and lets go of the validators first, as `tab-call.test.ts` checks today.
     - The old turn code is gone. This prints nothing over `apps/nebula/src`, and nothing over `apps/nebula/test` and `apps/nebula/harness`: `grep -rnE "runCodegenLoop|runCodegenTurn|runTriggeredTurn|rebuildTurn|stoppedTurn|take_up|TAKE_UP|TakeUpArgs|decisionFor|closingStep|renderDecisionRequest|renderClosingRequest|TURN_ROW_KEY|INTERRUPTED_CALL_ERROR|LOOP_TOOL_ENTRIES|memoryRoundStore|loopToolDep|roundStore|commitAnswering|waitingPostIds" <folder> --include='*.ts'`. Neither does `grep -rnE "Your message is waiting|signalOtherTurn|turn-waiting" apps/nebula-studio-ui/src packages/resources apps/nebula/harness --include='*.ts' --include='*.vue' --exclude-dir=node_modules`.
     - No test or scenario waits for a log line that the code no longer writes. The builder runs `grep -rnE "nebula\.Galaxy\.(rounds|wake|stream|chat|turn|trigger|thread|agentGrant)" apps/nebula/harness apps/nebula/test --include='*.ts'`, and finds each line it names in `galaxy.ts` or `agent-turn.ts`. A turn's own lines are now `turn started`, `turn took in new posts`, `turn taken up again` and `turn replied`.
     - Each test of the old code has gone where the table below says (D43).
     - D34: three runs of `shared-lists-turn` with this phase's code, and three with the part of `messagesOf` that sends the reasoning taken out. So the reasoning is all that differs between them. Each run adds up `promptTokens`, `cachedTokens` and `completionTokens` from the turn's `reply` lines in the log. § *Build notes* has the table, and the median cost of each three. If the first median is over a quarter higher, and its three apps are no better, the reasoning becomes a setting of `TurnParts` that Studio leaves off, and Larry is told. A run that ends in questions and builds nothing doesn't count, and is run again.
     - Guidance, for G12: once the limbs above are done, Jennifer asks for one more thing and posts "Sure" late in that turn. When the "Sure" came before a question that ends the reply, the next turn doesn't take it for the yes. The run prints whether that came about.
     - `drive.ts studio-takes-in-new-posts studio-guidance-loop four-party-chat first-app-built waiting-posts-answered refusal-reaches-the-model rounds-as-they-land cast-from-a-tab chat-takes-files agent-invites` passes. Then `drive.ts all` passes, since this changes every turn that Studio's agent takes. Any flake is named.
     - `npm run type-check` and `npm test` pass. So does `npx vitest --run --project chromium --project ui-smoke` in `apps/nebula`, with no test skipped, as in phase 2.
   - **What becomes of each test of the old code** (D43). A test that goes is one that the shared code's own tests hold, in `app-agent.test.ts` and its siblings, or that a row of phase 3's table holds. Before deleting one, the builder finds the test that takes its place, and writes it where there is none.

     | Test file | What becomes of it |
     |---|---|
     | `waiting-posts.test.ts` | Written again for C5. The tests of the pick and of the closing step go. Kept: which posts count as waiting, a chat the agent can't read, the author of each commit, a turn cut off, one past its deadline, the invites, and a chat of over a thousand posts. |
     | `turn-wake.test.ts` | Goes, but for two: a file is sent again as the model first read it, and a Galaxy that no Client calls goes on with its turn. |
     | `turn-stored.test.ts` | Goes, but for two: a file read before and after a write, and a turn among a thousand rounds of other turns. |
     | `turn-rounds.test.ts` | Kept, but for the round with a second snapshot from a test's own hand. |
     | `tab-call.test.ts` | Kept. The post that waited for a pick now joins the turn. A restart before the tab answers no longer ends the call, since the late answer is read. |
     | `run-in-tab`, `install-answer`, `chat-trigger`, `history-bundle`, `child3-stream`, `source-refusals`, `served-build`, `recognition`, `attachment-tools` and `source-chat-floor` | Kept, on the shared code and its log lines. |
     | `codegen-loop.test.ts` and `codegen-loop-rounds.test.ts`, in `dev-studio` | The tests of the loop go. The ones of the tools, the build's report, the prompt and the model's reply stay. |
     | `agent-loop.test.ts` | The tests of the pick go. The ones of bylines, of a turn's calls and of `invite` stay. |

   - **The scripted model of `GalaxyTest` adds `post` to a tool call,** where the turn has one post to answer and the tool isn't `mark_complete`. `StarTest`'s does so now, as a real model does. Without it, the shared code refuses each call that a kept test scripts.

   - **What becomes of the scenarios that read the old code:**
     - `waiting-posts-answered` keeps the limbs on who the agent posts as, on whose claims each call has, and on Austen's page never showing a failure. The rest is in `studio-takes-in-new-posts`.
     - `rounds-as-they-land` reads each round's stored versions in place of log lines. Its limb that rebuilds a request by hand goes, since the shared code makes each request after a turn's first from the stored rounds.
     - `deploy-cuts-a-turn` waits for the new log lines. It is written here and run in phase 5.
   - **Mutation note:** passing the turn's first post for every call gives Austen's change Jennifer's claims, and reds the scripted turn. Leaving out `laterMessages` keeps Austen's post from the model, and reds C3. Having the shared code take in no post while a turn runs starts a second turn, and reds C6. Following the stream's own id sets the clock back as a run ends. Dropping the "written since" part reds C3. Handing in no `stop` line reds D32. Letting `run_in_tab` past the check reds the chat floor. Handing a tool the Galaxy itself reds the list of methods, and so does `@mesh()` on `buildForTurn`. Asking the next tab before reading whether the turn still waits sends code after the wait has ended. Leaving out the alarm reds the silent `.dev`.
   - **One limit to know of.** A chat's record is one value in the Galaxy's storage. It holds the prompt, as Studio's turn row does today, and also each message sent since. A turn whose record would pass the limit on one value ends with the failure line.
   - **Comments that speak of the old code** change with it: the header of `resource-tools.ts`, which says that Studio's tools run for the post its turn took up, and each comment that the greps above find.
   - **Standing guidance, changed here because this is the last phase that changes how a turn runs:** both parts of `auth.md`, the sentences on the one post a turn took up in `_ai-security.md` and `security.md`, `agent-first-ui.md` § *Two people, one goal*, `studio-guidance.md`, `mesh.md` on `onTabAnswer`, and the scenarios that `live-scenarios.md` names. § *The words for our guidance* has them. A limb of `studio-guidance-loop`, `four-party-chat` or `first-app-built` that comes out another way gets a dated line in `roadmap-pre-alpha-fast-follow.md` § *RM20: Data-bound generation*.

5. **It works deployed, and the roadmap says what it changed.** *Proves what no local run can: what a Client hears back, a real restart, and a build box's teardown.*
   - **Success criteria (capable of failing):**
     - `deploy-test.sh` ends with `Test worker live and matches HEAD`. The scenarios that phases 1 to 4 wrote or changed then pass deployed, named in one `drive.ts` command so that `--rerun` works. Before it starts, the builder counts the ones without `needsGalaxy = true`, since each of those orders a certificate, and reads the orders line of the last deployed run.
     - `deploy-cuts-a-turn` runs only deployed, and only with `HARNESS_REDEPLOY=1`, so it gets a run of its own. It now also posts as the deploy goes out. That post is answered too, with no call from the scenario.
     - A scenario that fails is run on the commit before this build, before it is called this build's.
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue, or each one is explained.
     - Each row that § *Relationships* names says what is true now, or is gone where this task did all of it. `npm run audit:roadmap-ids` passes.
     - `npm test` passes, with each workspace's count of test files compared with the count before phase 1.

## Build notes

**The counts before phase 1,** taken on 2026-12-26 at `1f7d636` with `npm test`, which exited 0:

| Workspace | Test files | Tests |
|---|---|---|
| `packages/auth` | 11 | 161 |
| `packages/crypto` | 1 | 20 |
| `packages/debug` | 1 | 34 |
| `packages/email` | 2 | 13 |
| `packages/mesh` | 86 | 1185, and 4 skipped |
| `packages/resources` | 26 | 465, and 1 skipped |
| `packages/routing` | 4 | 129 |
| `packages/rpc` | 23 | 335 |
| `packages/sql-migrations` | 2 | 14 |
| `packages/structured-clone` | 64 | 1534, and 6 skipped |
| `packages/testing` | 11 | 215 |
| `packages/ts-runtime-parser-validator` | 21 | 243 |
| `apps/nebula` | 200, and 1 skipped | 2098, and 2 skipped |
| `tooling/email-test` | 4 | 34 |
| `tooling/test-endpoints` | 1 | 3 |

`npm run test:doc` checked 236 code examples.

### Phase 1

**For the human**

- **A list could load nothing, in any app.** Studio's page, loaded afresh, showed no thought process on any reply. The cause was in the store that every generated app uses. When a list read each row's details through a second computed, and that list was already on screen, the details were never subscribed. The store now finds who reads them a moment later. Two tests hold it, one of them in a real browser.
- **`@lumenize/resources` lost a dependency,** `@vue/runtime-core`. The store used it only for a fallback that this fix made unnecessary. Nothing was added.
- **One sentence of `security.md` changed that § *The words for our guidance* does not list.** "The Galaxy then tells `.dev` to install that row" became "The Galaxy then has `.dev` install that row". It brings the bullet back under the length limit and means the same.
- **`mesh.md` names `ensureResources`,** since `ensureResource` became that. It now writes several resources in one transaction, or none of them.
- **A person can now read their app's chat from their account's page.** A post is one of the platform's types, and a call to another mesh node may read those (ADR-024). So a page at `acme.lumenize.dev` can read the posts of `crm.acme.lumenize.dev`, where its person may read them. It could not before, because `Message` was a type of the Galaxy's own. RM18's row in `roadmap-pre-alpha.md` said that it could not, and has a dated line now.

**Retro notes**

- **The fault in the store hid behind the reload.** Every unit test and the first half of `studio-chat-reload` passed, because a page that watches a turn from the start gets each summary as it lands. Only a page loaded after the turn found it.
- **A test for a long chat passed with the code it tests removed.** Its fixture held a thousand short posts, which fit on one page of the query. It now holds more than `QUERY_PAGE_BYTES`, and the mutation reds it.
- **A mutation aimed at the wrong orgTree node survived.** The forged `TurnSummary` sits at `messages`, and the mutation read `chat`.
- **A log line changed shape and one test still read the old one.** `ensureResources` logs `resourceIds`, and `recognition.test.ts` read `resourceId`. Only the whole suite found it, since no narrow run had that file.
- **Three scenarios failed in the first sweep, and in each the scenario was wrong.** Two of them, `superuser-join` and `galaxy-tree-from-a-star`, used a post as an example of a type that is the app's own, which another mesh node must refuse. A post is no longer one, so both now use `Chat`. The third, `first-app-built`, counted the marks of a reply's tool calls while its thought process was shut. The page no longer loads those until someone opens it.
- **A post can still be left waiting, until phase 4.** `studio-chat-reload` once waited out its five minutes. Asked to pick the next post, the model called a tool that named none, and its message then answered nothing. Phase 4 deletes the pick (DI13).
- **Two tests failed under the load of four suites at once** and passed alone, three times in three: the limit on live queries in `query-subscriptions.test.ts`, and the round trip in `browser/smoke.test.ts`.
- **Mutations ran in three copies of the tree at once.** `rsync` refreshed each copy in seconds, and no suite in the main tree had to wait for a mutation.

- **One scenario is a flake: `app-agent-takes-no-early-yes`.** It failed in the rerun and passed with nothing changed. Workers AI had answered 429, `inference request per min rate reached`. The scenario starts fifteen chats at once, and each one calls the model.

**The runs, and the evidence for each criterion**

- **Which scenarios.** The full registry, because `App.vue` changed. On the final tree 122 scenarios pass and none fails. `redeploy-strands-no-client` and `deploy-cuts-a-turn` are parked, since each redeploys the Worker, and phase 5 runs the second.
- **The suites.** `apps/nebula` ran 201 test files with 2090 tests passing, and `packages/resources` ran 26 with 467. `npm run type-check` exits 0. The file gained is `thought-process.test.ts`, and the tests lost are those of an edited post and of a round that a person writes.
- **What the page loads.** `studio-chat-reload` printed "the page was sent 20451 characters before a thought process was opened", and then "opening it brought 9048 more, with 5 call mark(s)".
- **One `validFrom`.** `waitForReply` in `harness/lib/replies.ts` compares a reply with its `TurnSummary` in every scenario that waits for a turn.
- **A turn's rounds saved whole.** `shared-lists-turn` wrote a file of three rounds, each with its reasoning. `prod.ts turns` calls the same two functions. Production and the test target hold the old types until they are deployed again, so phase 5 runs it.
- **The greps.** The two that must print nothing print nothing. The bare words `Message` and `Round` now name only Mesh's own messages and section headings.

**Close-out notes**, each a candidate row for `tasks/roadmap-backlog.md`:

- A type for a post's value, exported from `@lumenize/resources`, would end about forty hand-written casts to `answers?: string[]`.
- The store could warn when a computed read something and nothing in the page holds it.
- Nothing imports `waitingPosts`, `ThreadMessage`, `ParticipantKind` or `ParticipantRef` through `@lumenize/nebula`.
- `isNoOntologyInstalledError` has no caller but the package's own export.
- **Left for phase 2:** `App.vue` and `AppChat.vue` each sort the held posts into a thread.
- **Left for phase 4:** the closing step renders the whole history for the labels alone, and `ToolCall.messageSnapshot` and `claims` are read only by `stepLimitFallback`.

**`/simplify`.** The phase's pass merged `inOrder`, `inWorkspace` and `held` in `App.vue`, `everyPage` between `galaxy.ts` and `agent-turn.ts`, and the harness's helpers for replies into `lib/replies.ts`. The random file was `packages/resources/src/errors.ts`, whose guards now share one helper. A mutation of each guard red a test first.

**The mutations run,** each caught on the assertion's own message:

- **The three scenarios corrected after the sweep.** A Galaxy refuses a call for posts that carries no version. The Client lets a query for an app's own type go to another mesh node, which reds `superuser-join` and `galaxy-tree-from-a-star`. A Galaxy answers a `Chat` read by its id. Studio builds the marks from no rounds.
- **The types.** `_ChatMessage` allows `update`. `_ChatRound` allows `create`, or `update`. A fourth type is declared. `TurnSummary` renames `build`. The validator takes a round's `index` as any value.
- **`ensureResources`.** It writes each resource in a transaction of its own. It writes only the first. With one id held, it says that it created, or it writes the rest.
- **The reply and its `TurnSummary`.** The summary goes in its own transaction. Its `model` is lost. A taken id is not logged, or its summary is stored. The reply names no post that it answers.
- **`detail`.** It is taken from the caught Error, for a failed model call and for a throw of ours. It is left out for a repeated call.
- **Reads.** `TURN_SUMMARIES` asks at `messages`, and at `chat`. The thread is read at `chat`, or only its first page. A post on any orgTree node starts a turn. The agent's own post waits for a reply. A person's post answers another.
- **The thought process.** Its rounds are out of order. It gives a file's first content rather than its last. It names a write that was refused. It leaves out the reasoning. It names the first reason to stop.
- **The store.** A computed's first run inside another's rerun is not queued, in both lanes. A read that no component holds is subscribed anyway. A direct read is held by no scope.
- **Older tests under a new type name.** Each reds: the query's subtree, the send order, the stream before the reply, the second subscriber, the agent's grant, and the relationships that the ontology hands on.
- **Scenarios.** In `studio-posts-never-change`: an `update` of a post is let through, a `create` of a round is, `chat` grants collaborators `write`, the page's query covers `messages`, and a deleted node is not restored. In `studio-chat-reload`, the page asks for the rounds as the chat opens.

### Phase 2

**For the human**

- **What a person sees in Studio's chat.** A post is drawn as an app's chat draws it. Bold text, lists and code in a post show as such, a person's post included. Above a reply stand two pictures, the agent's in front of the person it answers. The byline reads "Lumenize, re: Jennifer", and a pointer over a picture or the byline shows the full name.
- **The line of a running turn is an app's line as well.** It shows the clock, the number of steps and the last words written. A click opens the whole text, as before.
- **A turn's words can still be opened after a reload.** The page's URL names the turn, and a page that never saw its words says so.
- **An app's own chat looks as it did.** `app-chat-page` and `app-chat.test.ts` pass with no change to either.
- **Docker holds about 446 GB on this Mac.** Each local boot of the harness that builds an app leaves one image tag of `cloudflare-dev/galaxy-build-box`, and about 3,450 of them go back weeks. Only the images that this build's own runs made were removed. The rest are not this build's, so they wait for a word from Larry.

**Retro notes**

- **Four suites at once filled the disk.** Free space fell to 1.9 GB, because the Mac was swapping about 26 GB of memory. The suites run two at a time now. They take ten minutes, and never leave less than 7 GB.
- **`studio-chat-reload` failed on its first run through a slip of its own.** `waitForPost` matches the whole text of a post, and the new limb gave it only the tag.
- **Five of the twelve mutations of the chromium lane were first refused, and not caught.** Each reddened its test through something other than the assertion it was aimed at. `scripts/mutate.mjs` says so rather than counting it, and the five were narrowed.
- **`prompt → Galaxy chat codegen loop` passed.** RM354 says that it fails for want of time. It has the same time as before, and Studio's model was quicker that day, so the row stays.

**The runs, and the evidence for each criterion**

- **Which scenarios.** The full registry, because Studio's source changed: 122 scenarios pass and none fails. The same two as in phase 1 wait for a deployed target, `redeploy-strands-no-client` and `deploy-cuts-a-turn`.
- **The suites.** `apps/nebula` ran 201 test files with 2090 tests passing, and `packages/resources` ran 26 with 467. Both counts are phase 1's. `npm run type-check`, `audit:classes`, `audit:urls` and `audit:drawn` exit 0.
- **The two lanes that `npm test` leaves out.** `chromium` and `ui-smoke` ran 24 test files with 94 tests passing and none skipped. `chat-post.test.ts` is new there.
- **One reader.** `streamSteps` is gone. `App.vue` calls `readTurnStream`, which `deriveTurnLine` calls too. The first grep prints:

```
packages/ui/src/running-turn.ts:3:import { deriveTurnLine, formatElapsed, TURN_PULSE_MS, type TurnLine } from '@lumenize/resources/turn-liveness';
packages/ui/src/running-turn.ts:42:    const line = deriveTurnLine({ text, quietMs });
packages/resources/src/turn-liveness.ts:129:const STEP_MARK = '▸ ';
packages/resources/src/turn-liveness.ts:137:export function stepLine(step: string): string { return `\n${STEP_MARK}${step}\n`; }
packages/resources/src/turn-liveness.ts:163:    const mark = [STEP_MARK, PENDING_MARK, WRITING_MARK].find((one) => line.startsWith(one));
packages/resources/src/turn-liveness.ts:165:      if (mark === STEP_MARK) steps++;
packages/resources/src/turn-liveness.ts:204:export function deriveTurnLine({ text, quietMs }: { text: string; quietMs: number }): TurnLine {
```

- **The two greps that must print nothing print nothing.**
- **An absence is checked against a presence.** `first-app-built` fails unless the line said that the turn was thinking and then that it was working, since its checks read what follows those words. It also fails unless it read two values of the clock. `waiting-posts-answered` fails unless Austen's page showed a turn at work before it showed none.
- **Guidance.** `studio-guidance-loop` ran three times, and each time its new limb found Markdown in the reply that lists what was done.

**Close-out notes**, each a candidate row for `tasks/roadmap-backlog.md`:

- In an app's chat, a file that cannot be saved shows nothing. `ChatPost` reports it, and `AppChat` does not listen.
- A harness boot should remove the image tag that it leaves.
- `App.vue` and `AppChat.vue` still each sort the held posts into a thread. Phase 4 changes both sides of it.

**`/simplify`.** The phase's pass removed a second clock from `App.vue` and kept what the stream says apart from the clock's ticks. It left three things alone. The page's names for people differ from the package's on purpose, and sharing them would show full names in an app's chat. `TurnLine` is not given the work of shortening the last words, since each page has its own width. A file that cannot be saved is the row above. The random file was `packages/ui/src/MarkdownTokens.vue`. Nothing in it was worth a change.

**The mutations run,** each caught on the assertion's own message:

- **`chat-post.test.ts`.** The second picture is always drawn, or never. It stands in front. A picture's hover shows the short name, and the byline has none. The text is drawn without `MarkdownView`. A failed file is not reported.
- **The line, in the same file.** It counts a step at zero, or writes "1 steps". It can always be opened, or never. It is never a button.
- **`turn-liveness.test.ts`.** The reader does not know the mark of a step, of a pending call, or of a reply's own words. It counts a pending call as a step. It finds a mark in the middle of a line. It takes one line as the last words where there are more, or takes an empty one.
- **`studio-chat-reload`.** The text is drawn without `MarkdownView`. The reply has one picture. The line shows no steps. A click leaves the URL alone.

### Phase 3

**For the human**

- **Nothing a person sees changed.** An app's agent runs on the same code as before, and Studio's own turns move over in phase 4.
- **The agent's grant comes back sooner.** When an admin revokes the grant of Studio's agent, it is back as soon as the Galaxy starts again. It used to wait for the next post.
- **A chat that an admin deletes while the agent works is back at once,** with everyone's grants, and the agent finishes its turn.

**Retro notes**

- **With a scripted model, a whole turn runs before any timer fires.** A test that resets the Star at a chosen point has to hold the run there on a promise that never resolves. A `setTimeout` of no time fires only once the turn has really waited for something.
- **A test Worker's entry may import nothing that imports `cloudflare:test`.** `more-parts.ts` did, by way of a helper, and the whole lane failed to start.

**The runs, and the evidence for each criterion**

- **DI12's rows.** `agent-turn-parts.test.ts` holds them, with a Star whose turns are handed every part. No row had to leave the table.
- **An app's agent.** `app-agent*.test.ts` pass. The diff of `app-agent.test.ts` holds the one change that the criterion names, a second test for a cut-off call that names no post, and the import of one helper that moved.
- **The scenarios.** `galaxy-builds-its-tree` passes on its first run, and so do the five that the criterion names. The phase changes neither the store nor the page, so no wider run was due. The scenarios of Studio's own turns run in phase 4, which moves them.
- **The suites.** `apps/nebula` ran 202 test files with 2119 tests passing. That is one file and 29 tests more than phase 2, `agent-turn-parts.test.ts` and the new cases beside it. `packages/resources` ran 26 with 467, as before. `npm run type-check` exits 0.
- **The grep for either agent's name in `agent-turn.ts` prints nothing.** `#writeAgentGrantBack` is gone from `galaxy.ts`, and `CHAT_NODE_ID` from `OWN_NODES`.
- **The Galaxy's next start, on a real stack.** `galaxy-builds-its-tree` leaves the Galaxy idle until Cloudflare's runtime drops it from memory, and then reads the grant. It left memory within the first 15 seconds that the scenario waits, on a local stack.

**Close-out notes**

- DI12 said that a waiting turn's record names the round and the call. It names the call, since the call that waits is always in the turn's last round.

**`/simplify`.** What the model is sent of a round is now made once in a run, where each request used to make it again for every round so far. A turn's record no longer holds what its rounds already say. The rule for whether a call names a post is written once. A few things that the reviews raised were left alone:

- **`replyFor` stays optional.** Making it required would hand a Star one of DI12's parts, and D21 says it takes none.
- **The end of a run may still be something to wait for.** Only the test's part makes use of that today. DI12 says that a run ends before the next begins, and this holds whatever its end does.
- **A tool may still send its own question.** An app's `invite` does. Moving it would change how an app's agent hears of an address that is no address.

The second pick was `certificate.ts`. Its decisions had nothing to simplify. Its client of Cloudflare's API joins in headers that no caller passes. No test covers that client, so it was left as it is. The first name drawn, `model-call.ts`, was drawn again, since phase 4 changes that file.

**The mutations run,** each caught on the assertion's own message:

- **What the model is sent, and how it is called.** One temperature for every request. A refused call counts as nothing to fix, or what a tool asks for does, or the lower temperature stays on. A file's content is not sent in place of its id, or is read again for each request. The line that asks for a fix comes ahead of the results. `mark_complete` takes a post.
- **What ends a turn.** Repeats are counted in memory, or over the whole turn, or without the post. A cut-off call counts, or a tool that may repeat does. The calls after the end run. A refused call ends the turn.
- **How a turn ends.** The op that goes with a reply is committed by itself. Every stop is logged as one. The reply has no line for its stop.
- **An answer that comes later.** The first part is lost. A second answer is taken. The question goes out before the record says that the turn waits. A question that throws is not told. The wait does not start again.
- **Around a run.** Its end is left out when it throws, or comes after the next run has begun. The timer outlives it.
- **`galaxy-builds-its-tree`, the test.** The grant is written at every start. It is compared with `chat`'s own grants alone, or asked for as a read. The restore is missing at the start, at a post or at the delete. It comes after the agent's read, or after an `await`. A throw from it escapes `onStart`. The plane logs nothing.
- **`galaxy-builds-its-tree`, the scenario.** The restore is missing at the start, at a post or at the delete, or comes after the agent's read. A post lowers the agent's `admin` to `write`.
- **`app-agent.test.ts`.** A cut-off call loses its claims, or takes the first post's when it names none.

### Phase 4

**For the human**

- **One turn answers everyone who posted.** Austen asks for something while the agent works for Jennifer. The agent takes her post in, and one reply answers both. Each file it writes for Austen has her as its author.
- **The page no longer says "Your message is waiting."** From her post on, Austen sees the turn at work, with its clock and its steps.
- **A turn that stops early always says why,** after whatever the agent last wrote. It then answers each post it had taken in, so nobody is left waiting.
- **D48 is new.** Every line of a post after its first is set in by two spaces in what the model reads. A post could otherwise be written to look like a second one, from someone else.
- **D49 is new too, and it is what makes G12 true.** Told only that Jennifer had written nothing since, the real model still took her early "Sure." for a yes in 43 turns of 60. It is now told which post came first, and not to take it for an answer. It then got that wrong in none of 160 turns, and acted on a real yes in all of 80. An app's agent is sent the line too. RM413's cases came out right with it in all 180 turns.
- **An outage of the model service now raises a Workers Issue.** Studio's old code logged one at `warn`. The shared code logs every turn that stops early at `error`, with the reason in the message.

**Retro notes**

- **The tests of the old loop passed for reasons of their own.** Most scripted a tool by a stub. Moved onto a real Galaxy, several failed at first on what the stub had let through, such as a write with no post named.
- **A page's line can go quiet with every test green.** No test covered "preparing write_file…", so its loss was found by reading the diff (below). `agent-turn-parts.test.ts` holds it now.
- **Words that one agent's cases had proved did not hold for the other.** RM413 measured them on turns that also had another post to answer. In Studio an early "Sure." is mostly the only one, and that case had never been sent. `studio-takes-in-new-posts` showed it on its first run that got that far, in a limb that only records. `experiments/app-agent-early-yes/studio.mjs` measures it.
- **The first request that scenario sent was too small.** The model wrote three one-word files in a single reply, and its turn ended in four seconds, before Austen could post. Jennifer now asks for three short stories.
- **`drive.ts` could not load, and the type-check could not see it.** A scenario imported a constant from the turn code, which only loads in a Worker. The constant is in `model-reply.ts` now, which loads in Node as well.
- **Three baseline tests outside the files being changed still described the old turns.** Only the whole suite showed them.
- **A mutation that makes a turn go on past its own wait never ends,** since a scripted model answers in no time. The run hangs in place of failing. Such an order is held by plain assertions.

**The runs, and the evidence for each criterion**

- **The scenarios.** `drive.ts all` ran on the final tree, with the panel's fixes in it: `122/122 passed, 2 parked in 81.6 min`. None failed, and none was run again. The parked ones run only deployed, in phase 5.
- **The suites.** `apps/nebula` has 200 files passing and 1 skipped (2,042 tests, and 2 skipped). `packages/resources` has 26 files (466 tests, and 1 skipped). The `chromium` and `ui-smoke` projects have 24 files and 94 tests, with none skipped. `npm run type-check` and the audits pass.
  - `apps/nebula` had 202 files after phase 3. `codegen-loop`, `codegen-loop-rounds` and `turn-heartbeat` went with the old turn code, and `studio-tools` is new.
- **What one post for each call changes** (D34). The reasoning stays. Each run asked for the grocery lists app and answered until the agent had built it. The costs use the prices of DeepSeek V4.1 Flash 1214. Each app landed with no type finding.

  | Reasoning sent back | Rounds | Builds | Tokens in | Not from the cache | Tokens out | Minutes | Cost |
  |---|---|---|---|---|---|---|---|
  | yes | 27 | 4 | 2,644,602 | 115,962 | 44,482 | 5.0 | $0.103 |
  | yes | 28 | 2 | 3,485,867 | 141,739 | 44,934 | 4.9 | $0.117 |
  | yes | 35 | 4 | 3,691,882 | 123,754 | 53,486 | 5.9 | $0.123 |
  | no | 23 | 2 | 2,611,002 | 119,674 | 62,077 | 6.3 | $0.125 |
  | no | 34 | 4 | 3,968,971 | 128,587 | 72,915 | 8.3 | $0.149 |
  | no | 29 | 2 | 2,852,554 | 115,594 | 50,014 | 5.4 | $0.111 |

  - The median with it is $0.117, and without it $0.125. A model that can read what it thought writes less the next time.
  - One turn with it and two without wrote a file after their last build. One with it had 3 of 37 `run_in_tab` calls fail.
- **C4's diff.** Every request of two scripted turns was saved on phase 3's commit and on this one. Every line that differs is one that C4 lists, but for the first below, which D51 added later. The block holds each kind of difference once. A long line is cut with `…`, and `<post>` stands for an id.

```diff
  The tools. Every one but `mark_complete` gains this argument, and has it under `required`:
+ "post": { "type": "string", "description": "The id of the post that asks for this call. The call runs with the access of whoever wrote it. A yes asks only for what you had asked its writer before it. When a call is refused, name no other post to get past that." }
  mark_complete
- … Pass answers: the ids of the OTHER posts that message answers, each done, refused or asked back; the post this turn took up is counted without being named.
- "answers": { "type": "array", "items": { "type": "string" }, "description": "Ids of the posts your message answers. Never a post you only promise to get to." }
  read_attachment
- … The post this turn took up already carries its files, so call this for a file of an earlier post.
+ … The posts you are to answer already carry their files, so call this for a file of an earlier post.
  invite
- … Like every tool, it runs under the claims of the person whose post this turn took up: only an admin …
+ … It runs under the claims of whoever wrote the post this call names, as every tool does: only an admin …
  run_in_tab
- … "me" is the own page of the person whose post this turn took up, and each persona …
+ … "me" is the own page of whoever wrote the post this call names, and each persona …

  The system message
- - mark_complete's message is what the people in the chat read; … with a list where it names several things.
+ - mark_complete's message is what the people in the chat read; … with a list where it names several things. Never write out a post's id: say what the post asked for.
- - You post as yourself. Everything else you do in a turn, you do under the claims of the person whose post the turn took up: every tool runs under them, and you cannot choose another's.
- - So do in a turn only what that person asked for or said yes to, and say in your reply whose authority you used. Work another person asked for waits for a turn that takes up their post. Ask before acting on what nobody asked for.
+ - You post as yourself. Everything else you do is for one post, and runs under the claims of the person who wrote it. Name the post that asked for it.
+ - Do only what that person asked for or said yes to, and say in your reply whose authority you used. Ask before acting on what nobody asked for.
+ - One write or one build is the exception. It can hold what several people asked for, and names any one of their posts.
+ - Each post has the time it was written. A yes answers only what you had asked before it.
- - End every turn with a message that answers the post it took up, in mark_complete's message. If that message also answers other posts, name them in mark_complete's answers; …
- - When you are asked to decide what to take up next, call take_up with one waiting post's id, or answer with mark_complete.
+ - New posts can come while you work. A reply with no tool call ends your turn, so when a new post only asks a question, finish the work first.
+ - The message that ends your turn answers every post you had to answer, the new ones too. So do what each one asks, or say that you have not. Never promise to do it later, because your next turn starts only when someone posts.

  The older posts, which end the system message
- Chat history — each post in this thread with the reply it got, oldest first; a post with no reply stands alone. A person's post carries its id, and a reply names the posts it answers. The current request follows separately.
- - human 1 (post <post>): I want an app for the birds I see.
- Plain and quick.
+ The chat so far, oldest first. Each post has the time it was written. A person's post has its id, and yours names the posts it answers. The newest posts follow separately.
+ - <time> human 1 (post <post>): I want an app for the birds I see.
+   Plain and quick.

  The posts to answer, in the user message
- User request (human 1): Yes, start.
+ The newest posts in the chat, oldest first:
+ - <time> human 1 (post <post>): Yes, start.
+
+ # What has been written since your posts
+
+ You posted this:
+
+ "It keeps a list of birds you have seen. Shall I start?"
+
+ - human 1 has written this since: "Yes, start.", in the post `<post>`
+
+ Answer these posts: <post>

  What the model said and called, sent back to it
- { "tool_calls": [{ "function": { "name": "read_file", "arguments": "{\"path\":\"src/App.vue\"}" }, … }] }
+ { "reasoning_content": "First I read it.", "tool_calls": [{ "function": { "name": "read_file", "arguments": "{\"post\":\"<post>\",\"path\":\"src/App.vue\"}" }, … }] }

  After the restart
- The server restarted while your next reply was being written, so it was lost. Continue from here.
```

The saved requests also differ in `"stream": true`, which is no change. Both commits stream each reply. The old code's test saved a request before that was added to it.
- **The greps that must print nothing print nothing,** over the source, the tests and the scenarios.
- **Log lines.** The tests and the scenarios name `nebula.Galaxy.turn` and `nebula.Galaxy.trigger`, and both are in `galaxy.ts` or made by `agent-turn.ts`.
- **What the real model did,** which no limb depends on:
  - It named the right person's post in each call. Austen asked for an invite that only an admin may send. The agent called `invite` for her post, was refused, and told her so.
  - It took an early "Sure." for a yes, until D49.
  - It wrote a post's id into its replies, seven times in one run of `studio-guidance-loop`. With D51's line it wrote none in the next.
  - It still calls people "human 1" and "human 2" in a reply. The old loop gave it those names too.

**Close-out notes**

- A page that watches posts by a plain `NebulaClient`, under the owner's own `sub`, is asked to run code as if it were a Studio tab. It answers that it can't, and the next tab is asked.
- `shared-lists-turn` took a turn that wrote `docs/vision.md` for one that built. `frame-the-app` has had the agent write the vision down and ask first since 2026-12-23. The scenario now answers until a turn builds.
- The scenarios share more of the harness. `first-app-built` and `shared-lists-turn` use `lib/until`, and three others use `lib/limbs`. `lib/studio-turn` has `studioTurn`, which throws when a turn did not do its work, and `anyStudioTurn`, which only reports.
- Studio's agent knows no one's name, and an app's agent does. It could be told the names on people's Profiles in the same way, and would then say "Austen" for "human 2" (a candidate row).
- No test reds when `App.vue` keeps the words of an answered turn. They only take up memory until the tab closes.
- A `CHAT_POSTS` constant would take the place of about 25 calls of `postsOf(MESSAGES_NODE_ID)`.

**`/simplify` on the phase's diff**

- **It found one loss.** Studio's page no longer said "preparing write_file…" while the model wrote a long call. The shared code sends that line now, to the pages that are sent the model's reasoning, so an app's page is as it was.
- **It found a test missing for each of these, and each has one now.** A call whose arguments are not JSON goes back to the model as `{}`, since the service refuses such a request. A tool that only reads, builds or runs may be called again. A send to a page that fails costs the turn nothing.
- **It found limbs that could pass for the wrong reason.** Two absences in `studio-tools.test.ts` named words that no prompt holds. `turnLinesUntil` threw away the looks after a line vanished for good. A limb of `studio-takes-in-new-posts` allowed the clock to go back by less than five seconds.
- **It took away** the second way that `model-stream.ts` batched a reply's text, the second maker of a report for a build that never ran, and the levers of the test Galaxy that no test used.
- **Left as it is:** the methods on the Galaxy that only the agent's tools call, since `galaxy-resource-surface.test.ts` holds by name that no Client can call them; the two `postAsAgent`, which differ in what they open; and the app's page, which keeps the words of a turn's newest run alone (a candidate row).
- **The second pick was `about-display.ts`,** which had nothing to simplify.

**The mutations run,** each caught on the assertion's own message:

- **`agent-turn-parts`, `app-agent`, `app-agent-company`:** the line on an early post left out; that line given for a post already answered; that line given under another person's name; a page's failed send ends the turn; arguments that are not JSON go back as they came; no word of which call has begun, or one for an app's page too; each piece of the reasoning sent alone.
- **`waiting-posts`:** each call has the first post's claims; no post is taken in while a turn runs; anyone's `answers` count; a refused read of the thread reads as an empty one; a throw at the start is thrown on, or logged nowhere; a cut-off turn is not taken up; the next turn starts late; a failed turn answers its first post alone; `messages`, `rounds` or `chat` stays deleted; a cut-off turn says nothing; one page of the thread is read; posts go by id.
- **`tab-call`, `run-in-tab`:** the wait ends at a reset; an answer is taken twice; code is sent after the wait has ended; the box goes late; one deadline for both runs; anyone's tab is asked; a silent tab is passed over; a wait shorter than the tab's 30 seconds; one wait for every tab.
- **`install-answer`:** the turn does not wait, or always does; a failed hook or a refused call is not told; the report is not stored first; a waiting turn is resumed at a reset; no alarm; the Star's Error is spread; a direct build names a call.
- **`chat-trigger`:** two turns at once; the agent's own post waits; no warm-up, two of them, or no teardown; no source in the prompt; the words beside `mark_complete` win; no line that says why; no `detail`; one line for every failure; the Error's own text in `detail`; one log line for every `stop`; the model's name fixed; the held-back line always, or never; a bad ending not logged; a turn started at any orgTree node; only the last round's words kept.
- **`source-chat-floor`, `galaxy-resource-surface`:** no check; `run_in_tab` let past it; a tool handed the Galaxy itself; `buildForTurn` or `onTabAnswer` with `@mesh()`; `writeSource` behind another floor.
- **`history-bundle`, `history-render`:** the line on an early post left out; a post without its id; the posts to answer among the older ones; every post named in the later message; posts by id; the "written since" part left out; no files on a later post; a post's lines not set in; no refusal, or no file, on a line.
- **`studio-tools`:** each tool's own rule; the feedback after each kind of failed build; what goes in the system message; an empty heading; a read that may run once only; the key the model's cache goes by.
- **`turn-wake`, `turn-stored`, `read-record`:** a file read again in place of what was read; a turn not taken up; any second cut ends it; two reads share one text; the text kept on the round.
- **`child3-stream`, `child3-e2e`, `attachment-tools`:** the stream under the reply's id, or its own; no build in the `TurnSummary`; the reply and its `TurnSummary` in two transactions; a document read in silence; a picture kept as text.
- **`model-call`, `model-stream`, `messages-api`:** tried once; a refusal tried again; the service's whole answer logged; the raw reply not asked for; no cache key on either way out; no gateway; an empty envelope let through; a tool named on each piece or on none.
- **`turn-liveness`:** a turn followed by its stream's id; a run's text added on each chunk; another turn's runs kept; the preview not locked while a turn thinks.
- **`studio-takes-in-new-posts`:** no post taken in while a turn runs; one post named by the reply that answers two; every call under the first post's claims; a clock that starts again for each page.
- **`waiting-posts-answered`:** a call with no record of its post; one post named by the reply; a page that never takes a post for answered.
- **`rounds-as-they-land`, `cast-from-a-tab`:** a round stored only at the end; a clock that starts again with each run.

### Phase 5

**For the human**

- **An app or a workspace with more than a hundred tenants could not be deleted.** The deployed run's own cleanup found it, on an old test account. The Registry passed one value for each tenant to a query, and Cloudflare allows 100 to a statement. The fault is older than this build. It is fixed, and in a commit of its own, `25d8969`. The same fault was in ending the sessions of a person who has more than a hundred.

**Retro notes**

- **`client-outcome` is a flake.** It failed once in the closing sweep, before its own code ran, and passed on the rerun with nothing changed. Its local server never started, because Cloudflare's API refused the one call that wrangler makes for it. The servers started seconds before and after it were not refused. We do not know why this one was.
- **`deploy-cuts-a-turn` did not yet do what this phase asks of it.** Phase 4 gave it the new log lines and left out the post made as the deploy goes out. Austen now makes that post while the new code uploads, some seconds before the restart.

**The runs, and the evidence for each criterion**

- **The deploy.** `deploy-test.sh` printed `Test worker live and matches HEAD` for phase 4's commit, and again for `25d8969`.
- **The scenarios.** The 34 that this build wrote or changed ran in one command, two at a time: `34/34 passed in 46.9 min`, with none run again. 19 of them claim an app of their own. The run ordered 23 certificates, and the ones before it had left room.
- **`deploy-cuts-a-turn`, alone.** The Galaxy started twice while the turn ran, and the turn went on both times. One reply answered both posts, with no call from the scenario. `redeploy-strands-no-client` passes too.
- **Workers Issues.** One is new since the pass began: `tree restore failed`. Each one that the pass's own log holds names an app that a run in October left, whose tables have an older shape. Phase 1 added the line, and `scripts/issues.mjs` lists it now with the others of that cause.
- **The tool that reads turns back.** `prod.ts turns` wrote six turns of two apps on the test target, each with how it ended, its rounds and its calls.
- **The roadmap.** Each row that § *Relationships* names says what is true now. RM401's own row has moved to the shipped list. RM58 is gone, since this build did all of it, and RM57 is about a `ServedBuild` alone. RM414 and RM415 are new. `npm run audit:roadmap-ids` passes.
- **The closing suites, on the final code.** `npm test` and `npm run type-check` exit 0. Each workspace has as many test files as before phase 1. `apps/nebula` went from 2,098 tests to 2,042, since the tests of the old turns went with their code. `packages/mesh` has 1,188, up three for the fix in the Registry. `packages/resources` has 466, up one. The other workspaces have the same counts, and 236 code examples pass. The `chromium` and `ui-smoke` projects have 24 files and 94 tests.
- **The closing sweep, on the final code.** 122 scenarios pass, `client-outcome` on its second run. The two that redeploy the Worker are parked, and ran deployed as above.

**The mutations run**

- **`auth-registry`, `identity-mint-point`:** one value bound for each scope of a deletion; one for each session that is ended; one for each claim that is superseded. Each fails on the message the test target gave, `too many SQL variables`.
- **`deploy-cuts-a-turn`:** a turn taken up again forgets the posts still waiting. It fails on Austen's post, which was never answered.

### The hand-off

**For the human**

- **`studio-guidance.md` has the rule on text that a person chose** (D52). The code did not yet do all that it says, so the rule comes with a fix. Each of these could still be written to look like a line of ours:
  - In an app's chat, a post that holds a line separator which JSON leaves as it is.
  - The app's own source, and the agent's notes about a person.
  - In Studio's chat, a file's path or a build's finding, on the line that says what a turn came to.
- **An app's agent now reads its notes about a person in a block of their own.** An ordinary post, path or source file goes in as it did before.

**The mutations run**

- **`app-agent-company`:** a post, a quotation of a person's post, and a quotation of the agent's own, each with plain `JSON.stringify`; one line separator left out of those escaped.
- **`app-agent-notes`, `app-agent-files`:** the notes with no block around them; the app's source in three backticks whatever it holds.
- **`history-render`:** what a turn came to, with its line breaks; one line break left out of those set in.

**The runs**

- **The suites of `apps/nebula`:** 1,067 tests in its baseline lane and 979 in its others, 2 skipped. The new tests are the difference.
- **`app-agent-remembers` passes live,** which has an agent keep, use and drop its notes about a person.
- **The full local sweep passes on this code: 122 of 122.** The scenarios that deploy the test Worker are parked in a local sweep, as always.
- **`app-agent-in-company` and `app-agent-answers` are reported as flakes.** Each failed in the first run and passed in this one with nothing changed. In that first run Docker Desktop hung on the image build, so `wrangler dev` never started and neither scenario ran a step of its own.

### The verifier panel

Four verifiers each read one phase, on phase 4's tree. They passed phase 3, and found something missing in each of the others. A new reader then read the fixes. No finding needs Larry's decision.

**For the human**

- **A post could be passed off as another person's.** Austen could give a file a name with a line break in it, or create a post under an id of her own making. Either could print a line that reads as Jennifer's, with the id of a real post of hers. The model could then act as Jennifer. Both are closed, and D50 has the rule. The same was so of a person's own name in an app's chat, and that is closed too.
- **A build box could be left running.** The agent's `git` asks for the box once its command has answered. Past the turn's deadline, that started a box after the turn had put its own away. Nothing would have stopped it until the next build.

**The findings, and what was done**

- **Phase 1.** One log line holds what a turn came to when somebody else has taken its reply's id. Its test had gone with the old loop, and the one that took its place looked only for the line. It checks what the line holds now.
- **Phase 2.**
  - `studio-chat-reload` named the owner of a leased app on her Profile, and a lease does not put that back. The scenario claims its own app now.
  - Two scenarios looked for the absence of a line that they had never seen. Each has to see it first now.
  - A link to one turn's transcript showed the words of another turn that was running. That is older than this build. The page now says that it did not see the one the link names.
- **Phase 3.** A turn taken up again with its reply already stored could begin the next one before its own end had run. The next one waits now.
- **Phase 4.** The two under *For the human*. The rules on `onTabAnswer` and on a deferred abort spoke of code that has gone.
- **The new reader** found that the first fix had closed the file's name and not the post's id, a lone carriage return, a person's name, or a backtick fence in the app's own files. It also found that the page can stop saying "is thinking" within half a second, so the scenario now watches for it from before the post.
- Several comments and file headers were wrong, and are right now.

**The mutations run,** each caught on the assertion's own message:

- **`history-render`, `history-bundle`:** a file's name or its type as it was given; only "\n" taken for the end of a line; the types or the page in a fence of three backticks.
- **`org-tree`, `app-agent-company`:** a post under any id; a person's name as it was chosen.
- **`tab-call`, `agent-turn-parts`:** a late `git` still finds the run; a run goes on the list after its first step; the log line without what was to be stored, or with the ids alone; no line for a turn stopped by a failed box, or for one that repeats itself.
- **The scenarios:** the line of a running turn not drawn; a link that names one turn shows another's words; the line's words changed.

## Phase Retro

**1. What did we learn?**

- **Words that hold for one agent need not hold for the other.** RM413 had proved the words about an early "Sure." on an app's agent. In Studio the same words failed in 43 turns of 60, since a "Sure." is mostly the only post to answer there (D49).
- **Whatever a person chooses, and a prompt prints on a line, can forge a line.** That was a file's name, a post's id, a person's name, and a fence in the app's own source. The first fix closed the file's name alone. The next reader found others (D50), and more turned up when the rule was written (D52).
- **The model applies an instruction about its calls to its replies as well.** Told to name the post in each call, it wrote post ids to people (D51).
- **Sending the reasoning back costs nothing more** with today's default model (D34).
- **A deployed run's cleanup is a check too.** It found that a large app could not be deleted, which no scenario had asked.

**2. What did we struggle with?**

- **The machine.** Docker Desktop held 446 GB of images that old local stacks had left, and four suites at once drove free space to 1.9 GB. RM414 has the images.
- **A scenario that has to post while a turn runs.** The first request was so small that the turn had ended before the second person could post.
- **Moving a suite of old tests.** Many passed by way of a stub, and failed for good reasons on a real Galaxy.

**3. Did any tests fail unexpectedly?**

- **`app-agent-takes-no-early-yes` is a flake.** It failed once in phase 1, when the model service refused fifteen chats at once, and has passed since with nothing changed.
- **`client-outcome` is a flake as well.** Cloudflare's API refused one call as its local server started.
- **Three scenarios failed in phase 1's sweep, and each was wrong itself.** Two used a post as an example of a type that is the app's own.
- **The whole suite found what the narrow runs had not.** It found an old log line's name in phase 1, and tests of the old turns in phase 4.

**4. Impact on follow-on work?**

- RM50, the wipe, can go ahead for what this task changed in the stored types.
- RM415 was new: Studio's agent called people "human 2". It is built too (D53). RM414 is still to do.
- An item about replies to a post, and one about the agent speaking first, no longer wait for anything here.

**5. Process changes?** Each of these is applied.

- **`studio-guidance.md` gained a rule** on text that a person chose, once Larry had read this (D52). Its first wording did not hold for an app's agent, which only a check of the code against it showed.
- **`live-scenarios.md` gained a rule**, which Larry approved on 2026-12-27: a limb that checks something is absent from a page finds it first, with the same selector. The panel found limbs that had not.
- **`/build-task` step 3 gained a sentence** where it asks for a new reader, which Larry approved on 2026-12-27. The reader is asked, of each fix, where else in the codebase the same thing is still open, and is told no files to look in. The question found the other forgeries here. It missed some, most of them in `app-agent.ts`, which it had not named.
