# Every app includes an agent

**Status:** Pass 1, written on 2026-12-22 and ready for its framing review. It has no phases yet. It builds row RM29 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md) and row RM2 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md), and it lands before the wipe (D9). Every open question is answered, and each answer is a row of § *Decisions*.

## Conventions

Each list item carries an ID: `G` for a goal, `B` for something in today's code that stands in the way, `DI` for an item of design intent, `C` for a claim that can be checked, `D` for a decision and `Q` for an open question. Each series is numbered in the order its items were raised, and a number is never reused. So D3 is the third decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Every app a user-developer builds has a chat, and the agent in it reads and writes the app's data as the person who asked.**

Each goal below is a part of that, with an example. Jennifer is building a grocery app at `acme.groceries`, whose `.dev` Star has the personas Sally and Sam.

In the app:

- **G1. The agent does what a person asks in the chat, under that person's claims.** Sally types "add bananas to this week's list", and they are on it. Each of the agent's tool calls runs under the claims recorded on her post. So it reads, queries and writes what Sally can, and nothing more. Its answer streams in as Studio's does.
- **G11. The agent has the app's own name for it.** Gigi's Almanac would name its agent "Gigi", give it a picture, and have people tag it as `@gigi`. The app lists common misspellings as tags too. `@agent` works in every app, and an agent nobody has named is called "Agent". Its name and picture show beside its posts as a person's do.
- **G3. A chat is the people in it.** Sally's first post creates her chat, and nothing is stored for a person who never posts. Then Sally adds Sam. That opens the chat of Sally and Sam, which is a different chat, and Sam sees nothing Sally said before. The agent is in every chat. A chat's orgTree node grants exactly the people in it, and the agent holds its grant on the node above every chat.
- **G15. A person finds every chat they are in.** The page lists them, each by the names of its people. When Sally opens the chat with Sam, it is in Sam's list too.
- **G12. The agent answers the posts meant for it.** It always answers a post that tags it, and every post in a chat with one person. With more people in the chat it considers each post. It usually ignores Sally's "@sam can you stop for milk?", but it may judge that an offer helps, such as adding milk to a list Sam sees.
- **G2. A refusal comes with a way forward.** Sally asks what is on Sam's private list. The agent tells her she cannot read it, and quotes nothing from it. It can see that Sam holds the grant there, since every member may read who holds one (ADR-008). So it offers to ask him, and she says yes. It opens the chat of Sally and Sam, and its first post there repeats her request and asks for his approval. Sam answers yes. The agent then reads the list under the claims on Sam's post, and tells Sally what is on it. That yes shares the list once. The agent may also offer Sam to give Sally the permission from now on, such as `write` on a shopping list they both use so Sally can add items later (D22).
- **G5. The agent sees a picture, and keeps it where it belongs.** Sally attaches a photo of a receipt, and the agent reads it as Studio's agent reads one. Asked about a recipe that holds a photo, it can open that photo too. When she posts a photo "for the cobbler recipe", it adds the photo to that recipe.
- **G6. The agent invites a person when asked.** Sally says "add my sister, sue@example.com". If Sue is not yet a member of the Star, she is invited to it. Either way a chat with Sue in it opens.
- **G13. The agent remembers what a person tells it about themselves.** Sally says "I'm allergic to peanuts", or that Sue is her sister. The agent says it has noted that in Sally's Profile, and suggests no satay next week. The agent of another app she uses knows it too. Each turn starts with the notes of the person whose post it took up, and nobody else's. Sally can ask what is noted, and have a note removed. If she said it in a chat Sue is in, then once Sue posts there, the agent may note in Sue's Profile that Sally is her sister.
- **G16. The agent adds a suggestion of its own to some replies, when the user-developer wants that.** Jennifer says what it may suggest, and when. That is a condition, such as asparagus coming into season, or a chance, such as one reply in five. Sally asks for bananas, and the reply mentions that asparagus is in season.
- **G17. The agent speaks first when a person comes back, when the user-developer wants that.** Sally opens the page on Sunday, and her chat has been quiet since Thursday. The agent posts "Want to plan this week's meals?" It has not looked at her lists, since no post of hers gives it her claims yet. She answers yes, and it plans them. It speaks once when she comes back, and only after the chat has been quiet for as long as Jennifer says.

In Studio:

- **G4. The user-developer shapes the app's agent by talking to Studio's agent.** Jennifer says "it should suggest what is in season". Studio's agent shows her the guidance in the chat, as a quoted block, and changes it. The app's agent follows it on its next turn, in every Star of the app, with no build and no publish. She names the agent the same way, and Studio's agent asks whether she wants the suggestions of G16, and an agent that speaks first (G17). No page of the app receives the guidance. What every app's agent is told, such as offering a way forward, is ours and ships with the platform.
- **G7. Every new app has the agent, and an existing app gains it at its next build.** Studio's agent resists removing it, as [roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *RM29: Every app includes an agent* says, but doesn't refuse if the user-developer insists.

In both chats:

- **G8. The app's chat and Studio's chat are built from the same components,** and each keeps its own permission model. G14 is the one change to how Studio's chat behaves.
- **G14. A posted message shows as Markdown,** and both agents are told to write it. A reply that is still streaming shows as it does today.

How it is checked and taught:

- **G9. Each of G1 to G6, and G11 to G17, is driven by a `/live` scenario in a `.dev` Star, as personas.** A tenant Star is checked when fast-follow's RM5 serves one. Nothing here is built for `.dev` only.
- **G10. `website/docs/nebula` says what an app's agent does, and under whose claims.**

## Context

An app a user-developer builds today has pages and no agent. `docs/vision/agent-first-ui.md` puts chat over components. A person tells the app's agent what they want, and a button earns its place once they do the same thing many times. Jennifer's app needs the agent most. Her North Star for it asks for an AI that helps a person notice, connect and reflect. It is also the app's search for now. Asked for everything about Grandma's peach cobbler, it reads the recipe, its plans, its photos and its reflections. So Larry put it before the first invite (2026-12-19).

Studio's agent already does most of what an app's agent does, for the one chat on a Galaxy. A few things in today's code stand in the way of a second agent, on a Star that holds many chats:

- **B1. The turn code serves one chat.** It is in `galaxy.ts`, where the chat's nodes have fixed ids and one stored record says which turn is in progress.
- **B2. The loop and the chat's helpers know one agent.** `codegen-loop.ts` names Studio's tools throughout. `participants.ts` takes any `sub` but `agent:lumenize` for a person's.
- **B3. A Star does nothing when a post commits.** The Resources plane tells its host of each commit, and `star.ts` gives it nothing to tell.
- **B4. A person can't create a chat's node.** Creating one needs `write` on the node above it, which would also be `write` in every other chat.
- **B5. Nothing tells a Star that a page subscribed,** so it can't know that a person came back (G17).
- **B6. An agent's `sub` holds no dot.** `lmz.asAgentPrincipal` refuses `agent:acme.groceries`, and a Profile under that name would refuse every admin of the app.
- **B7. A page of any app can read and rewrite its visitor's private notes.** The Profile checks whose token it is and not where the page is. The notes are also one string, so the last write wins.
- **B8. A grant names a person by `sub` alone,** which neither a page nor a Star can turn into a name.

The sections below say what this task depends on and what becomes of the code it starts from. The design then follows a post from the page to the reply. After that come the people in a chat, the guidance the user-developer writes, and the pages.

## Relationships

- **RM50, the wipe,** in [roadmap-pre-alpha.md](roadmap-pre-alpha.md), waits for this. The task adds platform types to the Galaxy and to every Star.
- **RM360, stages for a big build,** in the same file, changes Studio's guidance while its experiments run. G4 and G7 change it too, so whichever lands second merges.
- **RM293** in [roadmap-backlog.md](roadmap-backlog.md) keeps what Studio's agent does with notes. This task builds the Profile's half (D17).
- **RM6** in [roadmap-agent-generalization.md](roadmap-agent-generalization.md) brings the rule for when an agent answers to Studio's chat (D12).
- **RM5** in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) serves tenant Stars, which is when G9 is checked in one.

## Current state

What this task starts from, and what becomes of each part:

| Part | Where | What becomes of it |
|---|---|---|
| The agent loop, `runCodegenLoop` | `codegen-loop.ts` | **Adapted.** It takes the model call, the stored rounds and the tools' code as arguments already. The tools' names, their descriptions and the first system message become arguments too. |
| The model call and its two lanes | `callModel` and what it calls, in `galaxy.ts` | **Moved** to a module of its own, which the Galaxy and the Star both call. |
| Streaming, the heartbeat and the state of a turn on the page | `model-stream.ts`, `turn-heartbeat.ts`, `turn-liveness.ts` | **Carried over.** The stream also says which of its text is the model's reasoning (DI9). |
| What starts, continues and ends a turn | `#takeUpPosts`, `#wake`, `#endTurn` and their neighbours, in `galaxy.ts` | **Left where it is,** for Studio. The Star gets its own, with a record for each chat (DI10). |
| Who wrote a post | `deriveKind` and `messageByline`, in `participants.ts` | **Adapted** to know any `sub` that starts with `agent:` as an agent's. |
| Acting under a post's claims | `Resources.actUnderClaimsOf` | **Carried over** unchanged. |
| Subscriptions, transactions, files and the orgTree | `packages/resources` | **Carried over.** The plane also tells its host of a subscribe (DI13), and a grant carries a `profileId` (DI17). |
| The input and the file views | `MessageInput`, `FileImage` and `FileLink`, in `packages/ui` | **Carried over** unchanged. |
| The rest of Studio's chat page | `App.vue`, in `apps/nebula-studio-ui` | **Adapted.** The parts an app's chat needs move to `packages/ui` (DI18). |
| The Profile, and the invite | `profile.ts` and `auth-facade.ts`, in `packages/mesh/src/auth` | **Adapted:** the notes (DI15), an agent's own Profile (DI16), and the `profileId` in an invite's answer (DI17). |

## Design intent

The example throughout is `acme.groceries.dev`, the `.dev` Star of Jennifer's grocery app.

### The chats

**DI7. Every chat is an orgTree node, beneath one that the agent administers.** This is the Star's tree once Sally has posted alone, and then in a chat with Sam:

```text
root
├── about               read: anyone
├── …                   the app's own nodes
└── agent-chats         admin: agent:acme.groceries
    ├── chat-7f3a9c21   write: Sally
    └── chat-b20e64d8   write: Sally, Sam
```

- **Who a node grants is who is in the chat.** Sally's page lists the chat nodes that grant her (G15). It names each by its people, or by its label once a group has a name (D2).
- **A person's `write` lets them post, and does not let them add anyone.** Giving a grant needs `admin`. So the tree itself keeps Sam out of what Sally said before he was there (G3).
- **A turn's rounds sit on `agent-chats`, where no person holds a grant.** A round records each tool call and what it returned. Say Sally, in her chat with Sam, asks what is left on her private list. Sam sees the answer she asked for, and nothing else the agent read to write it.
- **The plane writes `agent-chats` wherever it builds a Star's tree,** as it writes `about`. So the node is there after a wipe of `.dev`, and no app's code creates it. If an admin removes the agent's grant, the Star writes it back, as the Galaxy does for Studio's agent.
- **A grant at the root covers every chat,** as it covers everything else. So the guidance we ship tells Studio's agent to grant people the app's own nodes, and never the root. An admin of the Star can read every chat, as they can read the rest of it (ADR-015).

**DI8. A post and a round are platform types, so every Star has them and no app declares them.**

```ts
/** One post in a chat, a person's or the agent's. The chat is the node it sits on. */
interface _ChatMessage {
  content: string;             // Markdown
  attachments?: _File[];       // a photo of a receipt
  answers?: _ChatMessage[];    // on the agent's, each post it answers
}
```

`_ChatRound` holds what Studio's `Round` holds. A page may create a `_ChatMessage` and do nothing else to one, and it may do nothing to a `_ChatRound`. Who wrote a post is read from the claims the server recorded with it.

**DI21. The Star opens a chat, given the people in it.** Sally's page asks for the chat of Sally and Sam like this:

```ts
const nodeId = await client.chats.open([samSub]);   // the caller is always in it
```

- **It finds the chat whose node grants exactly those people, or creates one.** The Star does it as the agent, which holds `admin` on `agent-chats`. So no person needs a grant there.
- **C3. Two pages that open the same chat at once get the same node.** The Star looks for it and creates it in one synchronous step.
- **The page asks when a person who has no chat sends a first post, or attaches a file to one.** A file's bytes are stored under a node, so attaching needs the node too. A person who does neither leaves nothing behind.
- **The agent opens a chat the same way,** and posts in it as itself (G2, G6).

### A turn

**DI9. The Star answers a post, and asks its Galaxy what the agent is told.** Here is G1 from the post to the reply:

```mermaid
sequenceDiagram
    participant P as Sally's page
    participant S as Star acme.groceries.dev
    participant G as Galaxy acme.groceries
    participant F as Sally's Profile
    participant M as The model
    P->>S: create a _ChatMessage, "add bananas to this week's list"
    S->>G: read the _AgentSettings
    G-->>S: the tags, the chance, the quiet days
    Note over S: One person is in this chat, so the agent answers.
    S->>G: query every _AgentsFile
    G-->>S: AGENTS.md and the skills
    S->>F: read her notes
    F-->>S: "Allergic to peanuts."
    S->>M: the guidance, the app's types, the chat, her post
    M-->>S: call query_resources, for this week's list
    Note over S: The query runs under the claims on her post. The round is stored.
    S->>M: the list
    M-->>S: call write_resources, to create the item
    Note over S: The write runs the same way, and her page shows the item.
    S->>M: the write's result
    M-->>S: "Bananas are on this week's list."
    S-->>P: the reply, streamed as the model writes it
    S->>P: the agent's _ChatMessage, committed
```

- **What the model is sent,** in this order:
  - the guidance for every app's agent, which ships with the platform
  - the app's `AGENTS.md`, and the name and description of each skill
  - the app's `types.d.ts` and `index.ts`, from the ontology version the Star runs
  - who is in the chat, by name, and the notes about the person who posted
  - the newest posts that fit, each with its time
- **The guidance that ships with the platform says how every app's agent behaves.** It offers a way forward after a refusal, writes Markdown, and never names the model. It remembers that everyone in the chat reads what it writes, a person's notes included.
- **Each round is stored before the turn goes on,** as Studio's is. A turn that is cut off continues from its last round when the Star starts again.
- **The stream carries the reply, and a line for each step,** such as "Reading your lists". Studio's stream also carries the model's reasoning. In a chat with Sam it would show him what the agent read for Sally.
- **C4. A chat runs one turn at a time.** A post's commit, a page's arrival, the end of a turn and the Star's start can each begin one. All of them go through one function, which reads and writes the chat's record in one synchronous step.
- **C5. A turn cut short by a wipe of `.dev` writes nothing afterward.** Each step of a turn starts by reading the chat's record, and a record counts only while the chat's node is there. The wipe drops the node.

**DI10. The Star decides which posts get a turn, and takes them in order.**

| People in the chat | The post | What the agent does |
|---|---|---|
| One | any | answers |
| More than one | tags the agent, as `@gigi` or `@agent` | answers |
| More than one | anything else, such as "@sam can you stop for milk?" | asks Clef, the classifier D12 names, with the last few posts. A failed call counts as yes |

- **The Star keeps a record for each chat, in its own storage.** It names the turn in progress, if there is one, and the last post the agent has settled, by its `validFrom`. A settled post was answered, or passed over. The Star takes the posts after it in order, and skips one the agent has answered since. Studio needs no such record. Every post there gets an answer, so a post without one is waiting.
- **Clef sees what the agent asked.** Sam's "sure" in DI12 tags nobody. The agent's question is among the posts sent with it, so Clef can tell whom it is for.
- **A post that arrives during a turn waits.** The turn's reply may answer it, as Studio's does. Otherwise the Star considers it next.

**DI11. The agent has a tool for each thing it does, and most run under the claims on the post.**

| Tool | What it does | Runs under |
|---|---|---|
| `read_resource`, `query_resources` | reads the app's data, the orgTree and older posts | the post's claims |
| `write_resources` | one transaction on the app's data | the post's claims |
| `create_node`, `grant`, `revoke` | changes the orgTree (D7) | the post's claims |
| `invite` | invites a person into the Star | the post's claims |
| `read_attachment` | shows the agent a picture or a file, in a post or in the app's data | the post's claims |
| `add_note`, `remove_note` | changes the notes about the person who posted (DI15) | the post's claims, which name the Profile |
| `find_people` | answers who holds a grant in this Star, with the name on each one's Profile | none: the tree and a name are open to every member |
| `open_chat` | opens a chat with the person who posted and those it names, and posts there | the agent |
| `open_file` | opens a file of the agent's guidance (DI3) | none: the Star holds a copy |

- **A picture goes into a recipe as a value.** The tool writes the post's `_File` into the recipe's field, and no bytes move (D6).
- **`invite` answers later, and the turn goes on when it does,** as Studio's does after `run_in_tab`. The Registry's answer names Sue's `sub`, whether or not she was already a member. The agent then calls `open_chat` with it. Its first post there says who was invited, since Sue's Profile has no name yet.

**DI12. After a refusal, the agent asks the person who can say yes, in a chat with both of them.** This is G2:

```mermaid
sequenceDiagram
    participant A as Sally's page
    participant S as Star acme.groceries.dev
    participant B as Sam's page
    A->>S: in her own chat, "what's on Sam's list?"
    Note over S: The query runs under Sally's claims, and the list's node refuses it.
    Note over S: That node grants Sam admin, and find_people gives his name.
    S-->>A: "I can't read that one. Shall I ask Sam?"
    A->>S: "yes please"
    Note over S: open_chat opens the chat of Sally and Sam, and posts in it.
    S-->>A: "Sam, Sally would like to know what's on your list. May I tell her?"
    S-->>B: the same post
    B->>S: "sure"
    Note over S: This turn takes up Sam's post, so the query runs under Sam's claims.
    S-->>A: "Sam's list has milk and batteries on it."
    S-->>B: the same post
```

- **The request is stored only as the agent's first post.** The turn that takes up Sam's yes reads it there, so no record of a pending approval has to be kept in step.
- **If Sam agrees to share it from now on, the agent calls `grant` under his claims** (D22).
- **If no one in the tree holds the permission, an admin does.** An admin of the Star holds no grant, so the agent says that an admin of the workspace can help, and names nobody.

**DI13. The agent speaks first when a person comes back to a quiet chat, and suggests when the draw says to.**

- **The plane tells its host of each subscribe a page makes,** as it tells it of each commit. A page that reconnects subscribes again. So a laptop opened on Sunday counts as coming back, even if its tab was never closed.
- **The Star starts a turn when Jennifer set a number of quiet days and the chat has been quiet that long.** It does so only in a chat with one person, and once until that person posts again. An agent's message that answers no post is one where it spoke first, so nothing else is stored.
- **That turn has no post, and so no claims.** It has `find_people` and `open_file` alone, and it is sent the chat's posts as any turn is.
- **The Star draws the chance of a suggestion as each turn starts,** and the request says whether to add one. What the agent may suggest, and in what season, is in the app's `AGENTS.md`.

### The people in a chat

**DI15. A note is an entry in the person's Profile, and only our own code reads or writes one for an agent.** A note the agent wrote for Sally:

```ts
{
  id: '5c1b…',
  text: 'Allergic to peanuts.',
  writtenAt: '2026-12-22T18:04:11.000Z',
  app: 'acme.groceries',
  // saidBy: Sally's profileId, on the note in Sue's Profile that Sally is her sister
}
```

- **The Star calls `@rawRpc()`-decorated methods on the Profile to list, add and remove notes.** It names the Profile from the claims recorded on the post, and never from anything the model wrote. So a turn that took up Sally's post can touch Sally's notes alone.
- **The Profile's own page methods for notes refuse a call whose `aud` is a Star.** Every page of a built app has one. A person's account page and Studio's pages keep them.
- **Each entry also keeps the full claims it was written under,** as ADR-016 asks.

**DI16. The app's agent has a Profile, named `agent:acme.groceries`.** Each page of the app subscribes to it for the name and picture beside the agent's posts.

- **Until someone names the agent, the Profile answers with the name "Agent",** and stores nothing.
- **C6. Only a caller with dominion over `acme.groceries` can change it.** The Profile reads the scope from its own name and asks `hasDominionOver` (D37).
- **Studio's agent has a tool that sets the name and the picture.** It runs under the claims on the post. Jennifer attaches the picture to her post in Studio's chat, and the tool stores it as a profile picture.
- **Deleting the app clears the Profile,** through the hook that tears down its Galaxy and Stars.

**DI17. A grant can say whose it is.** An orgTree node gains an optional field beside its grants:

```ts
grants:      { '8d2f…': 'write', 'c91a…': 'write' },       // by sub, as today
profileIds?: { '8d2f…': 'p-sally…', 'c91a…': 'p-sam…' },   // the same people
```

- **A page goes from a grant to a Profile, and so to a name and a picture** (D21, D24).
- **The answer to an invite carries the `profileId`,** and a new grant copies it from another grant the person holds. When someone arrives whose grants lack it, the plane fills it in from their token. The plane does that as the system principal, since nobody chose anything in it.

### The agent's guidance

**DI1. The agent's guidance is a small filesystem, held as resources on the Galaxy.** Each file is one resource of a platform type, and its `path` says where the file sits:

```ts
/** One file of what an app's agent is told. */
interface _AgentsFile {
  /** @index */
  path: string;   // 'skills/add-a-recipe/SKILL.md'
  text: string;   // the whole file, as Markdown
}
```

Gigi's Almanac might have these files:

```text
AGENTS.md                            sent whole on every turn
skills/add-a-recipe/SKILL.md         its name and description on every turn, the rest when the agent opens it
skills/add-a-recipe/conversions.md   opened when SKILL.md says to
```

- **`AGENTS.md` sits at the root, and skills sit under `skills/`.** In a repo, coding agents read `AGENTS.md` from the root and skills from `.agents/skills/`. That folder keeps an agent's files apart from the code. There is no code here, so it is left out, as it is in the platform layer at `apps/nebula/platform/`.
- **These files are the app's agent's alone.** The `AGENTS.md` in an app's Workspace is a different file, which Studio's agent reads.
- **The guidance shapes what the agent says, and never what it may read.** "Look at everyone's lists" in `AGENTS.md` adds nothing, because each tool still runs under the claims on the post. RM2 asks for a test of that.
- **A path is relative, with `/` between its parts and none at either end.** A skill's folder has the name its `SKILL.md` declares, as the Agent Skills format asks.
- **A path names one file at a time.** Studio's agent looks a path up before it writes, and changes the resource it finds. If two files ever share a path, the Star uses the one written last. The resource's id is random, as every id is (ADR-010), so a file that is renamed keeps its history.
- **The type's name starts with `_`, so a Star can read it.** A call to another mesh node carries no ontology version, and such a call may read only platform types (ADR-024).

**DI2. The same `path` serves our query now and MCP later.** Larry's [Resource Events](https://github.com/lumenize/experimental-ext-triggers-events/blob/resource-webhooks-on-events/proposals/XXXX-resource-events.md) proposal lets an MCP client follow one `uri`, or every resource a `uriTemplate` covers. The Filesystems working group's [problem statements](https://github.com/modelcontextprotocol/experimental-ext-filesystems/blob/main/docs/problem-statements.md) address a file by its uri too. Each has a filter here:

| What is wanted | Our filter | In MCP |
|---|---|---|
| One file | `{ 'value.path': 'AGENTS.md' }` | the uri `{base}/AGENTS.md` |
| One skill's files | `{ 'value.path': { $startsWith: 'skills/add-a-recipe/' } }` | the uriTemplate `{base}/skills/add-a-recipe/{+path}` |
| Every file | none | the uriTemplate `{base}/{+path}` |

Here `{base}` stands for what comes before a path in an app's uris, which is settled when that work comes to Lumenize. MCP's [Skills extension](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/2640-skills-extension.md) writes the second file above as `skill://add-a-recipe/SKILL.md`. That is our path with `skill://` in place of `skills/`.

- **C1. A template whose only expression is a `{+path}` at its end covers exactly the files that `$startsWith` finds** for the text before it. A template with an expression in the middle, such as `skills/{skill}/SKILL.md`, starts from the prefix `skills/`, and the rest of it is tested on each file found.
- **C2. The index on `path` answers the first two filters without a scan.** A query with no filter needs no index.

**DI3. A Star asks for every file as each turn starts.** It sends the last query in the table to its Galaxy with `lmz.call`, and the turn begins when the answer arrives. The agent opens a skill, or a file beside one, by its path, with a tool for that.

- **The Star keeps the last answer in its own storage,** and writes it only when it has changed. The tool that opens a file reads it there. If the Galaxy does not answer, the turn uses that copy.
- **The copy is not a resource,** so no page of the app can subscribe to it (G4).

**DI4. The files sit on one orgTree node, and the tree alone decides who reads and writes them.** The node is `agents-files`, inside Studio's chat. This is the Galaxy's tree with it added, and the grants each node holds:

```text
chat                  read: each collaborator    write: Studio's agent
├── messages          write: each collaborator
│   └── agents-files  read: anyone
└── rounds
```

- **Writing.** A collaborator's `write` at `messages` covers the node beneath it, so inviting one gives no grant for these files. Studio's agent changes a file under the claims of the person who asked.
- **Reading.** A grant to `anyone` covers every caller with passage into the Galaxy, so a Star passes the tree's own check. A call a Star starts by itself carries no claims, and that check refuses it. So the Star asks as its system principal, such as `system:acme.groceries.dev`. No person chooses anything in that call, which is what `security.md` requires of one, and its list of uses gains this one.

**DI6. Both agents work on resources with the same tools, and these files need none of their own.** This task builds the tools for the app's agent (D7). Studio's agent gets them too, for the resources on its Galaxy. When Jennifer says "it should suggest what is in season", Studio's agent queries `_AgentsFile` with `{ 'value.path': 'AGENTS.md' }`. It then updates that resource with the new text.

- **A change sends the whole file.** An `update` carries the resource's whole value, and these files are small. Each version is kept as a snapshot, so a change that loses something can be undone.
- **Each call passes every check a page's call does.** It runs under the claims of the person who asked, and the orgTree decides. One check needs care: a page may not write a platform type unless that type allows it. The check sits where a page's call arrives, and a tool runs inside the mesh node, so the tool has to make it too. Without it, `write` on an orgTree node would be enough to add a grant of `admin` there. `_AgentsFile` allows a file to be created, updated, deleted and undeleted.
- **The tools read a chat's posts and never write one.** A post written under Jennifer's claims would count as a new post of hers, and start another turn. An agent posts by replying, as Studio's does. The chat's other records, such as a turn's rounds, are closed to the tools in the same way.
- **Studio's agent still works on the app's own data through a tab.** That data is in the `.dev` Star, and these tools see the Galaxy alone. Their descriptions say which is which.

**DI14. What the Star acts on is typed, and what the model reads is text.** The Star needs some of what Jennifer decides before the model is called. That is one resource of a platform type of its own, on the node with the files. Studio's agent creates it when Jennifer first decides one of these:

```ts
interface _AgentSettings {
  tags?: string[];              // ['gigi', 'gege'], beside @agent
  suggestionChance?: number;    // 0.2 is one reply in five
  speaksFirstAfterDays?: number;  // 3, of a quiet chat
}
```

- **Each field that is absent leaves its behaviour off,** so an app that says nothing has an agent that never interrupts (D20, D23).
- **The Star asks for it when a post waits or a page arrives, and for the files once it has decided on a turn.** It keeps a copy of this one too.

### The pages

**DI18. The chat is a component in `@lumenize/ui`, and an app places it.** Jennifer's `App.vue` holds `<AppChat />`, in the place and size her layout gives it.

- **It is made of the parts Studio's chat is made of:** a post with its picture and byline, the Markdown view, the reply as it streams, and `MessageInput`. Studio's page puts them together its own way.
- **It shows the list of chats and the open one.** Which one is open is a prop with an event, so the page can carry it in its URL (ADR-017).
- **It subscribes to the Profile of each person in the chat, and to the agent's** (D21). It shows "Invited" for a person whose Profile has no name yet.

**DI19. A posted message is drawn from Markdown, token by token.** `marked` splits the text into tokens, and the component draws each as an element of its own.

- **HTML in a message shows as the text it is.** So nothing a model or a person writes becomes part of the page.
- **A link opens only an `https:` or a `mailto:` address.** A picture on another site shows as a link to it.
- **A quoted block is how Studio's agent shows the guidance it is about to change** (G4).

**DI20. Studio's agent puts the chat in every app, because its guidance says every app has one.** A new app gets it at its first build. An app that lacks it gets it on its next turn. The guidance also tells Studio's agent to ask about suggestions and about speaking first, to describe the app in the agent's `AGENTS.md`, and to resist removing the agent (G7).

## Constraints

- **ADR-003:** the Star holds no reply Promise open across a hop. Each answer from the Galaxy or the Registry arrives in a result handler, and the turn goes on from storage.
- **ADR-005:** a write the agent makes names the moment it read, as a page's does.
- **ADR-008:** every member of the Star can read who is in each chat, and none can read what was said in a chat they are not in.
- **ADR-010:** a chat's node has a random id, and is found by whom it grants.
- **ADR-016:** what the agent writes for Sally records her claims with the agent in `act`, and no check reads `act`.
- **ADR-023:** the notes and the clearing of a deleted app's Profile are for our own code alone, so they are `@rawRpc()`-decorated.
- **ADR-024:** every change to a platform type is an optional field or a new type.
- **ADR-025:** the tree decides every permission here. The agent holds grants like anyone, and the Star's system principal does only what no person asked for.
- **No approval step** (`docs/vision/_ai-security.md`). Sam's yes in DI12 is how the agent comes to hold claims that can read his list.
- **What this changes in the ADRs and rules:** ADR-012 (D17, D37), ADR-013 (D24), and each list in `security.md`, `mesh.md` and `studio-guidance.md` that gains a member here.

## Beyond this task

- **A fuller list of chats:** the latest post first, a mark for what is unread, and a group's name, which is its orgTree node's label (D2).
- **A query for the newest posts alone.** A query has no order and no limit, so the page and the Star each read a whole chat, as Studio does. ⚠️ Design consideration: a chat that never ends will want one, and so will any app with a long list.
- **Leaving a chat,** or taking someone out of one.
- **The rest of the orgTree in chat:** moving, renaming and deleting a node, and giving one a second parent (D7).
- **An email the agent sends for a person,** such as Sally's request to Sam. An app has mail of its own once RM370 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) is built.
- **Completing a tag as it is typed,** and turning a typed email address into a tag.
- **A preview of the guidance in Studio,** and after it comments and edits there.
- **An MCP client that follows an app's guidance,** once Resource Events comes to Lumenize (DI2).
- **A change to a long text that sends only the words it changes.** Row RM339 of [roadmap-backlog.md](roadmap-backlog.md) has it.
- **A note that names the mesh scopes it applies to** (D16).
- **Voice,** which `docs/vision/agent-first-ui.md` § *A grocery list app* shows.
- **An agent that wakes with nobody there,** such as when a memory's season comes round. It is RM396 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **A long chat compacted, and the wake check.** Each keeps its own row in the same file.
- **Moving the agent under the app's avatar menu,** which Studio's agent proposes when asked to remove it.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **A chat is identified by its participants, and is created on its first post** (Larry, 2026-12-22). Adding a person opens a different chat, and the new person sees none of the old posts. The agent is in every chat. | One shared chat per Star, as Studio has — every answer would show a tenant's data to people who may not read it. One chat per person — it has no way to talk with someone else in the room. |
| D2 | **A group's name is its orgTree node's label** (Larry, 2026-12-22). Every member of the Star can read a label, by ADR-008. The page shows a person only the chats they are in, and Larry accepts that a determined member could find another chat's name. | A resource under the chat's node, read only by its participants — a type and a query for a name that is nearly always harmless. |
| D3 | **Studio's chat and an app's chat are two implementations, composed from shared components** (Larry, 2026-12-22). The permission models differ too much for one to serve both. A collaborator invited to Studio's chat reads its whole history, and a person added to an app's chat reads none. `runCodegenLoop`, `model-stream.ts`, `turn-heartbeat.ts`, `turn-liveness.ts` and `MessageInput.vue` already know nothing of either model. The rule for when the agent answers (D12) and the Markdown a message shows (D14) join them. This replaces the roadmap's 2026-12-04 wording, that Studio's chat splits into a core. | One core that the Galaxy also moves onto — it would have to abstract the permission model, which is what differs. |
| D4 | **The agent's guidance is data, not source** (Larry, 2026-12-22). It is resources on the Galaxy, which Studio's agent writes and each Star reads (D32). No page of the app receives them. It is also a working case of the agent guidance Larry's MCP work is for. | A file in the app's source, carried to the Star with its ontology row — it would change only with a build, and for a tenant only with a publish. The tone in the app's `docs/vision.md`, as RM2 has it — that is source too. |
| D5 | **Every Star follows the guidance live** (Larry, 2026-12-22). Changing how the agent behaves needs no publish, which is a reason for D4. | A tenant Star reads the version pinned at its publish — a change of wording would wait for a publish. |
| D6 | **The agent sees pictures the way Studio's agent does,** through the `_File` and R2 storage the files task built (Larry, 2026-12-22). It may also add a posted picture to a resource (Larry, 2026-12-22). A file's bytes are stored under the Star's scope, so the resource takes the post's `_File` value and no bytes move. | — |
| D7 | **The agent's tools are reading and writing resources, `invite`, giving or removing a grant, and creating an orgTree node** (Larry, 2026-12-22, for the first two and the grant). More are added later. An orgTree node is a resource any member may read, so the agent reads the tree with the same tools. Removing a grant comes with giving one, so a share made in chat can be undone there (Claude). Creating a node is there because an app gives each list that someone may share a node of its own, as [access-control.md](../website/docs/nebula/access-control.md) § *Every box in that tree is a node* says. Without it, "make a list for the party" would make one that cannot be shared alone (Claude). The Registry already answers whether an invitee is a member: its invite returns `already-member`, and `invite-entry.ts` picks the `invite-existing` letter. So the Star does not work it out from its orgTree. | The whole `resources` door, every orgTree change included — Larry chose a smaller set to start. |
| D8 | **The app's agent runs on Studio's default model, through the same lane** (Claude, 2026-12-22). This task meters nothing per tenant. | — |
| D9 | **The row's Gate is `data`** (Claude, 2026-12-22). The task adds platform types to the Galaxy and to every Star, so it lands before the wipe. | — |
| D10 | **The app's agent has a name of its own, and is "Agent" until the app gives it one** (Larry, 2026-12-22). `@agent` always works, and the app lists its other tags, misspellings included. This file says *name*, as a Profile does, because a *label* here is an orgTree node's. | `agent:lumenize` — it is Studio's agent, so every app's agent would show as Lumenize. |
| D11 | **The app's agent has a Profile, which holds its name and picture** (Larry, 2026-12-22). Studio's agent has one, which seeds itself. | The name and picture beside the guidance (Claude) — no page of the app receives the guidance, so they would need a path of their own. |
| D12 | **Whether the agent answers depends on who is tagged and who is in the chat** (Larry, 2026-12-22). RM6 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md) decided nearly the same rule for Studio, and it is not built: Studio's agent answers every post. The rule here counts the people in the chat, where RM6 counts those present, since someone away reads the answer later. It considers a post that tags someone else, where RM6 leaves it alone. Considering is a call to the classifier RM6 chose, Cloudflare's Clef, and a failed call counts as yes. Studio takes the same part up in RM6. | Answer every post, as Studio does — the agent would answer what people say to each other. The agent's own model decides (Claude) — each post between people would cost a turn. |
| D13 | **After a refusal, the agent offers to ask the person who can approve, in a chat with both of them** (Larry, 2026-12-22). That chat holds nothing from the first one, so the agent's first post repeats the request, and nothing else said there. A yes works as it does in Studio's chat: the agent acts under the claims on the post that says it. | A plain "you cannot read that" — it leaves the person nowhere to go. An email that carries the request — Larry named it too, and an app has no mail of its own until RM370. |
| D14 | **Both chats show Markdown** (Larry, 2026-12-22). Studio prints a message as plain text today. With Markdown, the guidance Studio's agent shows is a quoted block, and it needs no view of its own yet. | A panel in Studio for the guidance — it comes later, as a preview, then with comments and edits. |
| D15 | **`marked` parses the Markdown, and a component in `@lumenize/ui` draws its tokens** (Larry approved the dependency, 2026-12-22) (was Q10). The component sets no HTML that a model wrote, and loads no picture from another site. `marked` is MIT and has no dependencies of its own. | The HTML `marked` can write, set into the page (Claude) — text from a model or a person would become part of the page. |
| D16 | **The agent's notes about a person are in that person's Profile** (Larry, 2026-12-22) (was Q11). Later a note may name the mesh scopes it applies to. Every scope could read all the notes, and add itself to a note's list where the note fits. With the notes already in the Profile, that change migrates one Profile at a time. | The app's own Star, which Claude proposed — a person would tell each app the same thing, and moving the notes later would mean a migration in every Star. |
| D17 | **This task builds the Profile's half of RM293** in [roadmap-backlog.md](roadmap-backlog.md) (Claude, 2026-12-22). A built app's page is refused the private notes, which amends ADR-012. A note becomes an entry of its own, with when it was written and from which app. Both land before any agent reads a note: a built app's page holds its visitor's token, so today its code could write a note that every agent then follows. RM293 keeps what Studio's agent does with the notes. | Wait for RM293 — it has no date, and G13 needs both parts. |
| D18 | **The agent writes a note when the person states something lasting about themselves, corrects how it works with them, or asks it to remember** (Claude, 2026-12-22). It writes none for what the app already stores, or for a guess. What someone else says about a person may be noted too, on a turn that takes up a post of that person's own (Larry, 2026-12-22). Only their own claims may write to their Profile. That note says who said it (Claude). An admin of any scope where the person accepted a membership can read every note (ADR-012). So it also asks whether the person would be fine with each of their other apps reading it. A peanut allergy passes. | RM293's question, whether a client of a different app could read it — that one is for a user-developer, and it would refuse the allergy. |
| D19 | **The page lists the chats a person is in** (Larry, 2026-12-22) (was Q12). It holds the whole orgTree, grants included, so a person's chats are the chat nodes that grant them. The letter `invite` sends a member links to the app's front page and names no chat, so the list is how Sam finds the one Sally opened. | No list yet, as first planned — the second person would never see a chat someone opened with them. The fuller list now — the latest post first, and unread marks, each need a query or stored state. |
| D20 | **The agent adds its suggestions to a reply it is already writing** (Larry, 2026-12-22). It makes none until the user-developer agrees to them (Claude), since some want an agent that never interrupts, as Jennifer does. The Star draws the chance before the turn and tells the agent the result, because a model does not keep to a rate it is told (Claude). | Suggestions in every app from the start (Claude) — an app whose maker wants a quiet agent would have to find out how to stop it. |
| D21 | **The chat component subscribes to the Profile of each person in the chat** (Larry, 2026-12-22). A name or a picture that changes then shows at once, in the posts and in the list. The subscription carries the public fields alone, and never the private notes (ADR-012). | The Profiles of those who have posted, as Studio does — a person who has said nothing yet would have no name. |
| D22 | **Sam's yes shares the list once, and the agent may offer to share it from now on** (Larry, 2026-12-22) (was Q13). It offers once Sally has asked for the same thing before in that chat. Where the app's guidance says sharing is normal, as in a shopping list app, it offers the first time. It offers the permission that fits what she wants, `read` to see the list or `write` to add to it. The offer names everything the grant covers, since a grant covers all that sits on the node (Claude). Sam's yes to it is again his own post, so the grant is written under his claims, and needs `admin` on the list's node. | From now on, at any yes — someone who agreed to one look would have given more. Once, with no offer — Sally and Sam would go through it every time. |
| D23 | **The agent may speak first when a person comes back to the page** (Larry, 2026-12-22) (was Q16). It needs no post to answer. A turn already runs as the agent, and only its tool calls run under a person's claims. So it can read the chat and post in it, and cannot read the person's data until they answer. It does this only where the user-developer asked for it (Claude). The Star has to learn that a person's page opened the chat. The Resources plane tells its host of each commit today, and not of a subscribe, so it gains that (Claude). | Reading who is subscribed (Claude) — a closed tab stays in that list until a send to it fails, so a person who comes back looks as if they never left. Waiting for RM396 (Claude) — it needs a wake with nobody there, which this does not. |
| D24 | **A grant in the orgTree carries the person's `profileId` beside their `sub`** (Larry, 2026-12-22) (was Q15). Every member's page holds the whole orgTree, so it can go from any grant to that person's Profile. A chat's node grants exactly the people in it, so the chat component finds each Profile there (D21), and the agent can say that Sam may approve (G2). An app can name everyone a list is shared with, which it cannot do today. The rest is Claude's. The `profileId` is an optional field on the node, as ADR-024 asks of a platform type. It comes from the answer to `invite`, which gains it, and a grant that lacks it is filled in from the person's JWT when they arrive. Grants stay keyed on `sub`, and no permission check reads the `profileId`. ADR-013 turned this copy down, so this task amends it. Someone who administers the Star and holds no grant is not covered, and the agent calls them an admin. | A record in each Star of every member's two ids (Claude) — Larry read it as a point solution. The two ids of each person on the `Chat` resource (Claude) — a second list of who is in a chat, beside the grants. |
| D25 | **Someone invited is in the chat from the moment of the invite** (Claude, 2026-12-22) (was Q2). The Registry makes their membership then, and its answer names their `sub`, whether or not they accept. So the chat is opened with a grant for Sue before she has ever signed in, and she finds it when she does. Until her Profile has a name, the page shows "Invited", and the agent's first post in the chat says who was invited. | Waiting until she accepts — Sally could not write to her until then. |
| D26 | **The app's agent creates a chat's orgTree node and its grants, and each person in the chat holds `write`** (Claude, 2026-12-22) (was Q3). The agent holds `admin` on a node that sits above every chat, so it needs no permission that skips the tree's check (ADR-025). With `write` a person can post and name the group, and cannot let anyone else read the old posts. It also lets them delete the chat's node, as `write` does on any node, and no page offers that. | The Star's own system principal — it may not do work that a person asked for. `admin` for each person, as this row first had it — anyone in a chat could then add a person to its old posts, and an invite no longer needs it (D41). |
| D27 | **Each chat runs one turn at a time, and chats do not wait for each other** (Claude, 2026-12-22) (was Q4). The Galaxy keeps one record of the turn in progress, since it has one chat. A Star keeps one for each chat. | One turn at a time in a Star — Sam would wait for Sally's. |
| D28 | **Studio's agent adds the agent to an app that lacks one, and nothing is built to convert an app** (Claude, 2026-12-22) (was Q6). The guidance we ship tells it that every app has the agent, so it adds the chat on its next turn there. The wipe (RM50) removes every app made before this task, so few will need it. | Code that changes an existing app's source — it would have almost no app to run on. |
| D29 | **A turn sends the newest posts of the chat, up to a limit, and the agent can look up older ones** (Claude, 2026-12-22) (was Q7). A post is a resource, so the tools it reads the app's data with read old posts too. A person's lasting facts are in their Profile, and do not depend on the limit (D16). So this task does not wait for RM26. | The whole chat on every turn, as Studio does — a chat that never ends would cost more each week, and at last would not fit the model. RM26 first — it is a design of its own. |
| D30 | **A tag is matched by its text, and a post stores nothing for it** (Claude, 2026-12-22) (was Q9). RM6 matches the same way. If two people in a chat are called Sam, `@sam` tags both. The completion under § *Beyond this task* can add the person's id later, as an optional field. | The person's id on each post now — without completion, nobody chooses which Sam they mean. |
| D31 | **The agent reads and writes the private notes through `@rawRpc()`-decorated methods on the Profile** (Claude, 2026-12-22) (was Q14). A page and the agent carry the same person's claims with the same Star as `aud`, so the Profile cannot tell them apart, and D17 refuses the page. Only our own code can call such a method (ADR-023). The Star names the Profile from the claims recorded on the post. | A check for the agent in `act` — ADR-016 forbids deciding access from it. |
| D32 | **A Star asks for the guidance at the start of each turn** (Larry, 2026-12-22) (was Q1). It is one `lmz.call` to the Galaxy, with the query a subscription would use. | A subscription — each change would wake every Star of the app, and a Star uses the guidance only during a turn. It is a small addition around the same query if something needs it later. |
| D33 | **The guidance is a filesystem of resources, one for each file, found by a `path` field** (Larry, 2026-12-22). The same field suits a `uriTemplate`, so this is a working case for his MCP work with the Filesystems working group. `AGENTS.md` is at the root, and a skill is at `skills/add-a-recipe/SKILL.md`. `path` has an index: it costs one more row on each write, and the guidance is rarely written (Claude). | One resource that holds all of the guidance (Claude) — nothing could ask for one skill, or follow it. The path as the resource's id (Claude) — a renamed file would become a different resource (ADR-010). |
| D34 | **Anyone with passage into the Galaxy may read the agent's files, and anyone who can post in Studio's chat may write them** (Larry, 2026-12-22) (was Q5). They have an orgTree node of their own inside the chat, which grants `read` to `anyone`, and inviting a collaborator needs no grant for it (Larry). So a determined member of the app could read the files. The node is beneath `messages` (Claude): that is where a collaborator holds `write`. | A node beside `chat` (Larry) — each invite would need a grant there too. A node directly beneath `chat` (Claude) — a collaborator holds only `read` there, so writing would need that same extra grant. An entry on the Galaxy that admits only its Stars (Claude) — it hides the files, and adds an access check beside the tree's. |
| D35 | **The type is `_AgentsFile`** (Larry, 2026-12-22), after `AGENTS.md`. | `_StarStandingGuidance` (Larry) — standing guidance also takes in vision docs and ADRs, and that it is for a Star can be assumed. `_DotAgentsFile` (Larry) — these files have no `.agents` folder (Claude). |
| D36 | **The app's agent is `agent:acme.groceries` everywhere** (Claude, 2026-12-22) (part of Q8). That is its `sub` in each Star's orgTree and the `profileId` of its Profile, as `agent:lumenize` is both for Studio's agent. A page or a Star works it out from the app it belongs to, and a record of what the agent did says which app's agent it was. Mesh allows no dot in an agent's `sub` today, so that rule widens. Deleting an app also clears this Profile, because someone else may then claim the app's name. | One `sub` for every app, with a `profileId` that names the app — two ids where one does. The agent's own name in either — a name can change, and a key cannot (ADR-010). |
| D37 | **A scope admin of the app may change its agent's name and picture** (Larry, 2026-12-22) (was Q8). Studio's agent makes the change under the claims of the person who asked, as it sends an invite, and the Profile judges those claims. The Profile would refuse every admin of the app today. It asks the Registry which scopes the Profile's person has joined, and an agent has joined none. So it gains a rule for a Profile whose id starts with `agent:`, which looks at the scope in the caller's claims (Larry). The rest of the id is the app's scope, such as `acme.groceries`, and `hasDominionOver` asks whether the claims hold dominion over it. It reads their `aud` and their `scopeAdmin`. A page of the app has its Star as `aud`, so no page of the app can make the change, whoever is on it. The new rule takes an id that names an app, and never one that names a Universe (Claude). Otherwise whoever claimed a Universe called `lumenize` could change `agent:lumenize`, which keeps the rule it has. ADR-012 says who may write a Profile, so this task amends it. When a collaborator asks, Studio's agent asks for a scope admin's yes in the same chat, as it does for an invite today. | Anyone who can post in Studio's chat (Claude) — the Galaxy would have to write as the agent itself, whose claims never leave its mesh node, or go around the Profile's check with a `@rawRpc()`-decorated method. |
| D39 | **Studio's agent changes the agent's files with the resource tools this task builds for the app's agent** (Larry, 2026-12-22) (was Q17). One set of tools then serves both agents, and deleting a file needs nothing new. Studio's agent can then also change the app's name, picture and description, which are the app's `_About` resource. None of its tools can today (Claude). DI6 has the details, which are Claude's. | Studio's file tools under a reserved folder, `.app-agent/` (Claude) — each would learn a second place to look, and serve only these files. Tools of its own for these files (Claude) — a third set to choose from. |
| D40 | **A turn's rounds sit above the chats, where no person holds a grant, and the stream leaves out the model's reasoning** (Claude, 2026-12-22). Both hold what the agent read under one person's claims. | In the chat's own node, as Studio has them — Sam would read everything the agent read for Sally. |
| D41 | **The agent invites a person into the Star first, and opens the chat with the `sub` the answer names** (Claude, 2026-12-22). A chat is found by its people, and until then the Star does not know Sue's `sub`. | The plane's `invite`, which gives a grant on a node as it invites — the chat would have to exist before its people were known. If Sue were a member who already had a chat with Sally, a second one would be made. |
| D42 | **The plane writes the node above the chats, in a Star's tree alone** (Claude, 2026-12-22). | The app's `onNewOntologyVersion` hook, as the roadmap suggests — a model writes that code, and could leave the node out. The Star's `onStart` — a wipe rebuilds the tree with no start. |
| D43 | **The settings the Star acts on are fields of a type** (Claude, 2026-12-22). A value of the wrong kind is refused as Studio's agent writes it (ADR-001). | Fields at the head of `AGENTS.md`, as a skill's file has its name and description — a mistake in one would go unnoticed, and the agent would just never speak first. |
| D44 | **A page opens a chat by naming its people, in one call to the Star** (Claude, 2026-12-22). | The page creating the node — it needs `write` above every chat (B4). An id worked out from the people's ids — an id is random, and says nothing about what it names (ADR-010). |
| D45 | **A post and a round are platform types, `_ChatMessage` and `_ChatRound`** (Claude, 2026-12-22). Studio's `Message` and `Round` stay as they are, in the Galaxy's own ontology. | `Message` and `Round` in each app's ontology — an app may well have a `Message` of its own, and a model that writes the ontology could change ours. |
| D46 | **D7's tools are joined by ones that open a chat, find people, keep notes and open a file** (Claude, 2026-12-22). G2, G3, G6 and G13 each need one. | A rule in the Star that opens the chat when it sees a refusal — whether to ask Sam, and what to say to him, is what a model is for. |
| D47 | **`AppChat` ships in `@lumenize/ui`, and the app's `App.vue` places it** (Claude, 2026-12-22). An app gets our fixes at its next build. | A file in the scaffold — the model could change it, and an app built before a fix would keep the fault. Mounted by `main.ts` over every page — the layout is the user-developer's. |
| D48 | **The agent speaks first only in a chat with one person** (Claude, 2026-12-22). | In any chat — it would speak to Sam because Sally came back. |
| D49 | **The Star considers waiting posts in the order they came** (Claude, 2026-12-22). | Studio's step where the model picks the next post — here the rule in D12 has decided already, and the order is what lets one moment say which posts are settled. |
