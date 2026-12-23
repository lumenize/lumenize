# Every app includes an agent

**Status:** Pass 1, written on 2026-12-22. Its framing review has run twice, and DI25 to DI27 came after it. No question is open. It has no phases yet. It builds row RM29 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md) and row RM2 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md). It lands before the first invite.

## Conventions

Each list item carries an ID: `G` for a goal, `B` for something in today's code that stands in the way, `DI` for an item of design intent, `C` for a claim that can be checked, `D` for a decision and `Q` for an open question. Each series is numbered in the order its items were raised, and a number is never reused. So D3 is the third decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

Several texts tell an agent what to do. Each has one name here:

- **Studio's guidance** is what we tell Studio's agent. It ships with the platform, in `apps/nebula/platform/` and `website/docs/nebula`.
- **The guidance for every app's agent** is what we tell the agent of every app. It ships with the platform too, in `apps/nebula/app-agent/`, a folder this task adds.
- **The app's guidance** is what a user-developer tells the agent of their own app. It is data on the app's Galaxy (DI1).

## Objective

**Every app a user-developer builds has a chat, and the agent in it reads and writes the app's data as the person who asked.**

Each goal below is a part of that, with an example. Jennifer is building a grocery app at `acme.groceries`, whose `.dev` Star has the personas Sally and Sam.

In the app:

- **G1. The agent does what a person asks in the chat, under that person's claims.** Sally types "add bananas to this week's list", and they are on it. Each tool call that touches the app's data runs under the claims recorded on her post. So it reads, queries and writes what Sally can, and nothing more. Its answer streams in as Studio's does.
- **G11. The agent has the app's own name for it.** `@agent` works in every app. Jennifer names hers "Basil" and gives it a picture, so people can tag it as `@basil` too, or by a misspelling she lists, such as `@bazil`. An agent nobody has named is called "Agent". Its name and picture show beside its posts as a person's do.
- **G3. A chat is the people in it.** Sally's first post creates her chat, and nothing is stored for a person who never posts. Then Sally adds Sam and posts. That opens the chat of Sally and Sam, which is a different chat, and Sam sees nothing Sally said before. The agent is in every chat. A chat's orgTree node grants exactly the people in it, and the agent holds its grant on the node above every chat.
- **G15. A person finds every chat they are in.** The page lists them, each by the names of its people. When Sally opens the chat with Sam, it is in Sam's list too.
- **G12. The agent answers the posts meant for it.** It always answers a post that tags it, and every post in a chat with one person. With more people in the chat, it judges each of the others. It usually ignores Sally's "@sam can you stop for milk?", but it may offer to help, such as adding milk to a list Sam sees.
- **G2. A refusal comes with a way forward.** Sally asks what is on Sam's private list. The agent tells her she cannot read it, and quotes nothing from it. It can see that Sam holds the grant there, since every member may read who holds one (ADR-008). So it offers to ask him, and she says yes. It opens the chat of Sally and Sam, and its first post there repeats her request and asks for his approval. Sam answers yes. The agent then reads the list under the claims on Sam's post, and tells Sally what is on it. That yes shares the list once. The agent may also offer Sam to give Sally the permission from now on, such as `write` on a shopping list they both use so Sally can add items later (D22).
- **G5. The agent sees a picture, and keeps it where it belongs.** Sally attaches a photo of a receipt, and the agent reads it as Studio's agent reads one. Asked about a recipe that holds a photo, it can open that photo too. When she posts a photo "for the cobbler recipe", it adds the photo to that recipe.
- **G6. The agent invites a person when asked.** Sally says "add my sister, sue@example.com". If Sue is not yet a member of the Star, she is invited to it. Either way a chat with Sue in it opens.
- **G13. The agent remembers what a person tells it about themselves.** Sally says "I'm allergic to peanuts", or that Sue is her sister. The agent says it has noted that in Sally's Profile, and suggests no satay next week. The agent of another app she uses knows it too. Each turn starts with the notes of the person whose post it took up, and nobody else's. Sally can ask what is noted, and have a note removed. If she said it in a chat Sue is in, then once Sue posts there, the agent may note in Sue's Profile that Sally is her sister.
- **G16. The agent adds a suggestion of its own to some replies, when the user-developer wants that.** Jennifer says what it may suggest, and when. That is a condition, such as asparagus coming into season, or a chance, such as one reply in five. Sally asks for bananas, and the reply mentions that asparagus is in season.
- **G17. The agent speaks first when a person comes back, when the user-developer wants that.** Sally opens the page on Sunday, and her chat has been quiet since Thursday. The agent posts "Want to plan this week's meals?" It has not looked at her lists, since no post of hers gives it her claims yet. She answers yes, and it plans them. It speaks once when she comes back, and only after the chat has been quiet for as long as Jennifer says.

In Studio:

- **G4. The user-developer shapes the app's agent by talking to Studio's agent.** Jennifer says "it should suggest what is in season". Studio's agent shows her the guidance in the chat, as a quoted block, and changes it. The app's agent follows it on its next turn, in every Star of the app, with no build and no publish. She names the agent the same way, and Studio's agent asks whether she wants the suggestions of G16, and an agent that speaks first (G17). No page of the app is sent the guidance. What every app's agent is told, such as offering a way forward, is ours and ships with the platform.
- **G18. Studio's agent helps work out why the app's agent did something.** Jennifer says "Basil added the bananas twice". Studio's agent reads that turn in the `.dev` Star, tells her what went wrong, and offers a change to the guidance.
- **G7. Every new app has the agent, and an existing app gains it on its next turn with Studio's agent.** Studio's agent resists removing it, but doesn't refuse if the user-developer insists (DI20).

In both chats:

- **G8. The app's chat and Studio's chat are built from the same components, and store their posts as the same types.** Each keeps its own permission model. In neither can anyone change or delete another person's post. What a person sees change in Studio's chat is G14. Its agent also gains tools (DI6, DI16).
- **G14. A post shows as Markdown,** and both agents are told to write it. A reply that is still streaming shows as it does today.

How it is checked and taught:

- **G9. Each of G1 to G7, and G11 to G18, is driven by a `/live` scenario in a `.dev` Star, as personas.** A tenant Star is checked when fast-follow's RM5 serves one. Nothing here is built for `.dev` only.
- **G10. `website/docs/nebula` says what an app's agent does, and under whose claims.**

## Context

An app a user-developer builds today has pages and no agent. `docs/vision/agent-first-ui.md` puts chat over components. A person tells the app's agent what they want, and a button earns its place once they do the same thing many times. Gigi Kaizen, one of the first apps pre-alpha is for, needs the agent most. Its North Star asks for an AI that helps a person notice, connect and reflect. The agent is also its search for now. Asked for everything about Grandma's peach cobbler, it reads the recipe, its plans, its photos and its reflections. So Larry put it before the first invite (2026-12-19).

Studio's agent already does most of what an app's agent does, for the one chat on a Galaxy. A few things in today's code stand in the way of a second agent, on a Star that holds many chats. Each ends with the part of the design that clears it:

- **B1. The turn code serves one chat, and an agent that builds an app.** It is in `galaxy.ts`, where the chat's nodes have fixed ids and one stored record says which turn is in progress. DI10 gives each chat a record. DI22 lists what else in that code is Studio's alone, the build above all.
- **B2. The loop and the chat's helpers know one agent.** `codegen-loop.ts` names Studio's tools throughout. `participants.ts` takes any `sub` but `agent:lumenize` for a person's. § *Current state* says how each changes.
- **B3. A Star does nothing when a post commits.** The Resources plane calls a function of its host's after each commit, and `star.ts` passes none. DI9 passes one.
- **B4. A person can't create a chat's node.** Creating one needs `write` on the node above it, which would also be `write` in every other chat. So the agent creates it (DI21).
- **B5. Nothing tells a Star that a person came back** (G17), and today it would not know that she had left. A query's roster is the people who subscribe to it now, as `client.subscribeCurrentSubscribers` gives a page. The plane tells pages when a roster changes, and never its host. It takes a page off only when a send to that page fails. So on Sunday Sally can still be on a roster from Thursday. DI13 changes both.
- **B6. An agent's `sub` holds no dot.** `lmz.asAgentPrincipal` refuses `agent:acme.groceries`, and a Profile under that name would refuse every admin of the app. DI16 widens both.
- **B7. A page of any app can read and rewrite its visitor's private notes.** The Profile checks whose token it is, and not that a page sent the call. The notes are also one string, so the last write wins. DI15 changes both, and says what an app's code can still do.
- **B8. A grant names a person by `sub` alone,** which neither a page nor a Star can turn into a name. DI17 adds what can.
- **B9. Studio's posts and rounds are types of its own,** `Message` and `Round`. The shared turn code would have to write two types for one thing. Anyone who can post in Studio's chat can also overwrite another person's message there, and only the lack of an edit button stands in the way. DI25 moves Studio's chat to the types an app's chat uses.

The sections below say what this task depends on and what becomes of the code it starts from. The design begins with the chats themselves, and then follows a post from the page to the reply. After that come the people in a chat, the guidance the user-developer writes, and the pages.

## Relationships

- **RM50, the wipe,** is in [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It comes last of the rows there, so it waits for this one. This task has to land first, since it changes the types that Studio's chat is stored as (D9).
- **RM360, stages for a big build,** in the same file, changes Studio's guidance and the loop in `codegen-loop.ts` while its experiments run. G4 and G7 change the same guidance, and DI22 moves the same code. So that move, and the one in DI25, land between two rounds of those experiments. Neither changes what Studio's agent is told or does. A script that reads a turn's summary has to read it from its new type. RM360 also asks whether the agent may post the next stage to itself. A yes would change how Studio picks its next post, which DI22 leaves to the Galaxy.
- **RM47, reading turns back from production,** is in the same file. Its tool reads a turn by the types DI25 replaces, so it changes with them.
- **RM293** in [roadmap-backlog.md](roadmap-backlog.md) keeps what Studio's agent does with notes. This task builds the Profile's half (D17).
- **RM6** in [roadmap-agent-generalization.md](roadmap-agent-generalization.md) brings the rule for when an agent answers to Studio's chat (D12).
- **RM15** in the same file keeps the wake check for Studio's chat. An app's chat has one from the start, since each chat's record says which posts are settled (DI10).
- **RM55** in the same file has the agent ask a permission holder for someone who was refused. DI12 builds that for an app's agent, so the row keeps Studio's.
- **RM57** in the same file asks that nobody can change another person's message in Studio's chat. DI25 does that. The row keeps `ServedBuild`, the record of a build that `.dev` serves, which anyone who can post can still overwrite.
- **RM16** in the same file lets a person reply to one post. That will be an optional field on `_ChatMessage`, so an app's chat can have it too.
- **[request-access.md](on-hold/request-access.md)** left open how such an ask travels and how it is answered, and DI12 settles both. The file keeps what happens when the only holder of a grant has left, and whether to protect the last admin grant on a tree.
- **RM43, durable calls,** in [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) stores a call and sends it again until it is answered. `lmz.callAll` stores answers alone, and sends each call once.
- **RM5** in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) serves tenant Stars, which is when G9 is checked in one.
- **RM322, the wallet,** in [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md), had an agent in every app as its trigger. Nobody pays yet, and Larry chooses the first users, so this task moves the trigger to the first app that charges, or a bill for app agents we no longer want to carry (D8). Each model call's log line names the person whose post it answers, so the bill can be added up.
- **RM294** in [roadmap-backlog.md](roadmap-backlog.md) gives a persona of a deleted app's name to whoever claims the name next, with its Profile. That Profile can now hold notes. We accept it, since a persona's notes are test data.

## Current state

What this task starts from, and what becomes of each part:

| Part | Where | What becomes of it |
|---|---|---|
| The agent loop, `runCodegenLoop` | `codegen-loop.ts` | **Shared, if it holds** (DI22). It takes the model call, the stored rounds and the tools' code as arguments already. DI22 lists what becomes an argument too. |
| The model call and its two lanes | `callModel` and what it calls, in `galaxy.ts` | **Moved** to a module of its own, which the Galaxy and the Star both call. |
| Streaming and the heartbeat | `model-stream.ts`, `turn-heartbeat.ts` | **Adapted.** The model's stream tells the Star which text is reasoning, so the Star can leave it out of what it sends the page (DI9). |
| What starts, continues and ends a turn | `#takeUpPosts`, `#wake`, `#endTurn` and their neighbours, in `galaxy.ts` | **Shared, if it holds** (DI22). Either way a Star has a record for each chat (DI10), where Studio has one. |
| The types Studio's chat is stored as | `CHAT_MESSAGE_TYPES`, in `chat-constants.ts` | **Replaced:** `Message` by `_ChatMessage` and `TurnSummary`, and `Round` by `_ChatRound` (DI25). `Chat` and `ServedBuild` are **carried over**. |
| Who wrote a post, and the state of a turn on the page | `participants.ts` and `turn-liveness.ts`, in `apps/nebula/src` | **Moved** to `packages/resources`, since `packages/ui` may import nothing from `apps/`. Each comparison with `agent:lumenize` there becomes one check for a `sub` that starts with `agent:`. Without it, `waitingPosts` would take a reply from `agent:acme.groceries` for a person's post that nobody has answered. |
| An agent's `sub` | `AGENT_SUB_SHAPE`, in `packages/mesh/src/lmz-api.ts` | **Adapted** to allow an app's scope after `agent:` (DI16). |
| Acting under a post's claims | `Resources.actUnderClaimsOf` | **Carried over** unchanged. |
| Subscriptions, transactions, files and the orgTree | `packages/resources` | **Adapted.** The host may hand the plane a node to keep in its tree (DI7). It is told when a person joins the tree's roster, and a page that has gone leaves every roster on its node (DI13). A grant carries a `profileId` (DI17). `NebulaClient` gains `chats` (DI21). |
| The nodes a Galaxy keeps for itself | `OWN_NODE_IDS`, in `galaxy.ts` | **Adapted** to hold `agents-files` as well (DI4). |
| The file views | `FileImage` and `FileLink`, in `packages/ui` | **Carried over** unchanged. |
| The input | `MessageInput`, in `packages/ui` | **Adapted.** It needs a node's id today, and uploads a file as soon as one is picked. It also takes a function that answers the id, so a new chat gets its node then (DI21). |
| The rest of Studio's chat page | `App.vue`, in `apps/nebula-studio-ui` | **Adapted.** The parts an app's chat needs move to `packages/ui` (DI18). |
| The Profile, and the invite | `profile.ts` and `auth-facade.ts`, in `packages/mesh/src/auth` | **Adapted:** the notes (DI15), an agent's own Profile (DI16), and the `profileId` in an invite's answer (DI17). |

## Design intent

The example throughout is `acme.groceries.dev`, the `.dev` Star of Jennifer's grocery app.

### The chats

**DI7. Every chat is an orgTree node, beneath one that the agent administers.** This is the Star's tree once Sally has posted alone, and then in a chat with Sam:

```text
root
├── about               read: anyone
├── …                   the app's other nodes
└── chats               admin: agent:acme.groceries
    ├── chat-7f3a9c21   write: Sally
    └── chat-b20e64d8   write: Sally, Sam
```

- **Who a node grants is who is in the chat.** Every chat's node is created with the label `Chat`. Any other label is a name someone gave the group (D2).
- **Sally's page finds her chats in the tree it already holds** (G15). Every page loads the whole tree as it starts, and keeps it current. So this makes no call:

```ts
const me = client.claims.sub;
const tree = computed(() => buildOrgTreeView(store.resources._OrgNode));   // the whole tree
const myChats = computed(() =>
  [...tree.value.childrenByParent.get(APP_CHATS_NODE_ID) ?? []]   // every chat in the Star
    .map((nodeId) => ({ nodeId, ...tree.value.nodes[nodeId] }))
    .filter((chat) => chat.value.grants[me])                      // the ones she is in
    .sort((a, b) => b.meta.validFrom.localeCompare(a.meta.validFrom)));   // newest first

// The Profiles of the others in one, for their names and pictures
const others = (chat) => Object.keys(chat.value.grants)
  .filter((sub) => sub !== me && chat.value.profileIds?.[sub])
  .map((sub) => store.lmz.profiles[chat.value.profileIds[sub]]);
```

- **The node holds what that list needs:** its grants, a `profileId` beside each (DI17), its label, and when it was last written. It does not hold the time of the last post. So a list with the latest post first waits (§ *Beyond this task*).
- **Finding her chats is cheap, and what grows is the tree that every page loads.** Take a Star of 100 people and 500 chats. Indexing the tree and searching it took 0.2 ms in Node (measured 2026-12-23). Those 500 nodes add about 380 KB to what each page loads, which is about 50 KB once compressed. At 5,000 chats it is 3.8 MB, or 600 KB compressed. Rows RM221 and RM224 of [roadmap-backlog.md](roadmap-backlog.md) would each make that load smaller.
- **Adding a person opens another chat** (D1). When Sally picks Sam, her page asks the Star for the chat of the two of them (DI21). The Star finds that chat's node, or creates it with a grant for each. It does this as the agent, which holds `admin` on the node above.
- **A person's `write` adds nobody to a chat that is already there.** Giving a grant needs `admin`. So the tree itself keeps Sam out of what Sally said before he was there (G3). As on any node, `write` also covers renaming it and deleting it. No page offers to delete a chat.
- **Sam can't change or delete what Sally posted, even with a call of his own from the browser's console** (D66). The Star lets a page create a post, and refuses anything else a page asks for on one (DI8).
- **A turn's rounds sit on `chats`, where no person holds a grant.** A round records each tool call and what it returned. Say Sally, in her chat with Sam, asks what is left on her private list. Sam sees the answer she asked for, and nothing else the agent read to write it.
- **The Star hands the plane this node, and the plane writes it wherever it builds the tree,** as it writes `about`:

```ts
{
  nodeId: APP_CHATS_NODE_ID,   // a fixed id a page can import, as ROOT_NODE_ID is
  slug: 'chats',
  label: 'Chats',
  grants: { 'agent:acme.groceries': 'admin' },
}
```

- **The node is there after a wipe of `.dev`, and no app's code creates it.** A Galaxy and a Universe hand over none. Before the Star opens a chat or starts a turn, it writes back the node or the agent's grant if an admin removed either.
- **An admin of the Star can read every chat,** as they can read the rest of it (ADR-015).
- **A grant at the root covers every chat, as it covers everything else** (D55). An app rarely makes one (DI23).

**DI23. Studio's guidance steers an app's data and its grants away from the root.** A grant at the root covers everything in the app, and whatever is added to it later. A node beneath can grant more and never less, so nothing in the app can be kept from whoever holds it. Nothing fails or warns. The chats are one case of this: whoever is granted the root can read every one.

- **There is rarely a good reason to grant the root.** The founder holds no grant there and needs none, since they have dominion over the Star. The same goes for a co-founder they make a `scopeAdmin` of the Star. They may grant a co-founder `admin` on the root instead, and that's fine. Studio's agent grants the root only when it sees no other good way to give the app what it needs, and has weighed that the grant covers the whole app, now and later. It records the reason in the app's `docs/permissions.md`.
- **An app for one person may keep its data on the root,** once they have said that nobody else will use it. They need no grant there. The `frame-the-app` skill already has the agent ask who else will ever see a thing. If they add someone later after all, a page they open can `move` each record to a node beneath the root, and the new person is granted that node.
- **What several people share goes on a node the app creates,** beneath the root, and each of them is granted that node. A family's grocery list might sit on one called `household`. `access-control.md` § *Drawing the tree: a node for each audience* gains this case.
- **Every passage and example that leads an app to the root changes.** The first is a line of `apps/nebula/platform/AGENTS.md`, because it is sent on every turn. It has a create and a query both name `ROOT_NODE_ID` in an app that shares one node. The `wire-a-view` skill does too, and so do `coding-your-ui.md`, `ontology.md`, `resources.md` and `api-reference.md`. A search of Studio's guidance for `ROOT_NODE_ID` and for "root" finds them all. Each hit is changed, or has a reason to stay, as a query for the tree itself does.
- **One of those passages is wrong today.** `coding-your-ui.md` says that a Star's admin is granted the root on arrival, which no code does.
- **A page that lists what is shared with a person leaves the chats out.** `access-control.md` § *What a share looks like from Bob's page* finds every node that grants Bob something. A chat's node grants him `write`, so the example would show each of his chats as a shared list. It gains a check that skips what sits beneath `APP_CHATS_NODE_ID`.
- **Studio's agent checks the result through the personas' tabs.** The `define-the-cast` skill already has it compare what each persona sees with what was decided. It now also asks each tab for `client.resources.permissionAt(ROOT_NODE_ID)`. Anyone who does not administer the workspace should get `null`, unless `docs/permissions.md` says why they hold the root.
- **C10. Asked for one list that a whole family shares, Studio's agent grants nobody the root.** None of the 78 orgTrees saved from our live runs of the agent has a grant there. But every run asked for lists shared one at a time, so none tried this case. The build runs it.

**DI8. A post (aka "message") and a round are platform types, so every Star has them and no app declares them.**

```ts
/** One post in a chat, a person's or the agent's. The chat is the node it sits on. */
interface _ChatMessage {
  content: string;             // Markdown
  attachments?: _File[];       // a photo of a receipt
  answers?: _ChatMessage[];    // on the agent's, each post it answers
}
```

```ts
/** One step of a turn: what the model said, and each tool call with what came back. */
interface _ChatRound {
  /** @index */
  message: _ChatMessage;   // the post this turn will write, whose id is chosen first
  index: number;         // 1, 2, 3, … within the turn
  text: string;
  reasoning?: string;
  calls: unknown[];      // each as Studio's Round holds it
  closing?: Array<{ id: string; validFrom: string }>;  // posts read as the turn ended
}
```

Each platform type lists the ops a page may send for it, and the mesh node refuses any other, whatever the caller's grant. For a `_ChatMessage` that list is `create` alone, and for a `_ChatRound` it is empty. To let people edit their own posts some day, the list would gain `update`. The mesh node would then also have to check that the post is the caller's own, since everyone in the chat holds `write` at its node.

Who wrote a post is read from the claims the server recorded with it. A `_ChatRound` has the fields of today's `Round`, by the same names, without the chat.

**DI25. Studio's chat moves to the same two types.** An agent's `Message` there also holds what its turn came to. This is where each field goes:

| On a `Message` today | After the move |
|---|---|
| `content`, `attachments`, `answers` | the same fields of a `_ChatMessage` |
| `chat` | nowhere: the posts sit on the `messages` node, and a query names that node |
| `replyTo`, the post the turn took up | nowhere: it is already the first post in `answers` |
| `codegen`, what the turn came to | a `TurnSummary`, which gains `detail` |
| `thought`, what the page shows under "thought process" | nowhere: the page puts it together from the turn's rounds and its `TurnSummary` |
| `status` | nowhere: no page or server code reads it |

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

- **`TurnSummary` is in the Galaxy's own ontology,** beside `ServedBuild`, since only Studio's agent builds an app. A platform type would be in every app's ontology. It sits on the `rounds` node, which a collaborator can read and not write to. The reply and its `TurnSummary` commit in one transaction.
- **Nobody can change another person's post in Studio's chat.** The Galaxy refuses it, by the list that DI8 describes. A page can't write a `_ChatRound` at all. Today a collaborator can write a `Round` on the `messages` node, though no turn reads it.
- **The code for a post that was edited goes.** Today a turn ends when its post is edited while it runs. As its reply commits, the Galaxy also compares each post the reply answers with what the model read, and takes back an answer to one that changed. No post can change after this, so that code goes, with its tests and its scenario. One check stays. A turn acts for Jennifer under the claims on her post, and `Resources.actUnderClaimsOf` still refuses if that post has moved on.
- **The chat is much smaller to load.** One scenario that builds an app has 33 local runs on disk (measured 2026-12-23). Their median reply kept about 300,000 characters in `thought` and about 2,000 in `content`. A page that opens the chat is sent both for every reply, and the Galaxy reads both into memory at every turn.
- **What the model thought is still kept, so we can learn where it went wrong.** Each round holds the model's reasoning at that step, what it wrote, and every tool call with its arguments and its result. `thought` runs the reasoning of every step together, and keeps only the last version of each file. The page already reads each turn's rounds. So does `prod.ts turns`, which saves a turn from production for Claude Code to read. The `shared-lists-turn` scenario saves a reply without its rounds, so it changes to save them too. An app's chat keeps its rounds as well, and DI26 has Studio's agent read them.
- **Why a turn stopped is stored too.** Today some of those reasons are only in `thought`, and others only in a log line, such as `the model call failed: …`. `detail` holds each of them.
- **A page of the app can post in Studio's chat, as whoever has it open.** That person needs a grant of `write` on `messages`. The app's founder holds none, since they post there by dominion, which a page of the app doesn't have over the Galaxy. A call written by hand can do the same today. The post shows in the chat like any other, and its record names the Star it came from.
- **No stored chat is carried over,** because this lands before the wipe (D9).
- **C11. After the move, nothing changes or deletes a post in Studio's chat.** A page may only create one. The Galaxy writes each reply once. The agent's tools make the check that a page's call meets, and write no post (DI6). If someone deletes the `messages` node, the posts on it stay as they were, and the Galaxy brings the node back.

**DI21. The Star opens a chat, given the people in it.** Sally's page asks for the chat of Sally and Sam like this:

```ts
const nodeId = await client.chats.open([samSub]);   // the caller is always in it
```

- **It finds the chat whose node grants exactly those people, or creates one.** The Star does it as the agent, which holds `admin` on `chats`. So no person needs a grant there.
- **C3. Two pages that open the same chat at once get the same node.** The Star looks for it and creates it in one synchronous step.
- **The page calls it on the first post, or the first attached file, of a chat that has no node yet.** Until then the people Sally picked are only on her page. So if she picks Sam and leaves, nothing shows up in his list. A file needs the node because its bytes are stored under one.
- **The agent opens a chat the same way,** and posts in it as itself (G2, G6).
- **`chats` is one `@mesh()`-decorated getter on the Star,** and `NebulaClient` holds the half a page calls. A Galaxy and a Universe have no such getter, so the call is refused there.

### A turn

A turn is the agent's work on one post. It starts when the Star takes up Sally's "add bananas", before the Star asks anyone for anything. It ends when the agent's reply commits, or when the agent decides to leave the post alone. A turn where the agent speaks first has no post (DI13).

The Galaxy holds what Jennifer tells the agent, in two platform types that § *The app's guidance* defines. An `_AgentsFile` is one file the model reads, such as `AGENTS.md`. `_AgentSettings` holds what the Star itself acts on, such as the agent's tags.

**DI9. The Star answers a post, and first asks its Galaxy and a few Profiles for what the turn needs.** Here is G1 from the post to the reply:

```mermaid
sequenceDiagram
    participant P as Sally's page
    participant S as Star acme.groceries.dev
    participant G as Galaxy acme.groceries
    participant A as Basil's Profile
    participant F as Sally's Profile
    participant M as The model
    P->>S: create a _ChatMessage, "add bananas to this week's list"
    S->>G: read the _AgentSettings, and query every _AgentsFile
    S->>A: read the agent's name
    S->>F: read her name and her notes
    G-->>S: the tags, the chance, the quiet days, AGENTS.md and the skills
    A-->>S: "Basil"
    F-->>S: "Sally", "Allergic to peanuts."
    Note over S: One person is in this chat, so the agent answers.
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

- **The Star hears of a post because it gives the plane a function to call after each commit,** as the Galaxy does.
- **The asks go out together, and the turn goes on when each has answered.** They are one `lmz.callAll` (DI27), and each call runs under the claims on the post. The Star keeps the last answer to each in its own storage, and uses it when one fails. The notes are the exception. The Star drops them when the turn ends, and a turn whose ask for them fails goes on without them.
- **An ask with no answer after a few seconds counts as failed** (D69). A Profile that restarts after it takes a call never answers it. The turn then goes on as it does for any ask that failed.
- **What the model is sent,** in this order:
  - the guidance for every app's agent, which ships with the platform
  - the agent's own name, the app's `AGENTS.md`, and the name and description of each skill
  - the app's `types.d.ts` and `index.ts`, from the ontology version the Star runs
  - who is in the chat, by name, and the notes about the person who posted
  - the newest posts that fit, each with its time
- **A Profile is a Durable Object, and each person has one of their own.** It is the class `Profile` in Mesh, and each object is named by a `profileId`. The app's agent has one too (DI16). So the diagram shows Basil's and Sally's, and a chat with Sam in it would ask his as well.
- **Asking a Profile is cheap, and none of these asks goes to the Registry.** A Profile gives its public fields to any caller, and gives Sally her own notes. It reads both from its own storage. A call from one Durable Object to another takes about 5 to 12 ms, plus the distance if the two are far apart. A turn's calls to the model take seconds.
- **The Star keeps each person's name beside the `profileId` it came from.** A turn asks again for the people in its chat, so a changed name is right on their next turn. `find_people` looks through every grant in the Star, and asks for each name the Star lacks or has held for more than a day, in one `lmz.callAll`. The first search of the day in a Star of 100 people makes up to 100 calls, and the next makes few or none.
- **The guidance for every app's agent says how it behaves.** It offers a way forward after a refusal, writes Markdown, and never names the model. In a chat with more than one person, it says whose access it used when that isn't obvious, as `docs/vision/auth.md` § *When the agent acts* asks. It remembers that everyone in the chat reads what it writes, a person's notes included. So it shares a person's data there only when that person asked for it or agreed.
- **Each round is stored before the turn goes on,** as Studio's is. A turn that is cut off continues from its last round when the Star starts again.
- **A turn that can't finish ends with a post that says so,** as Studio's does when it runs past its deadline or fails. So Sally is never left waiting for a reply that is not coming.
- **The Star's stream leaves out the model's reasoning,** which could show Sam what the agent read for Sally. It carries the reply, and a line for each step, such as "Reading your lists". It starts once the agent has decided to answer, so a post it leaves alone shows no sign of a turn.
- **C4. A chat runs one turn at a time.** A post's commit, a person's return, the end of a turn and the Star's start can each begin one. All of them go through one function, which checks the chat's record and writes the new turn into it in one synchronous step. No ask goes out before that, so a second post or a second return finds the turn there and waits.
- **C5. A turn cut short by a wipe of `.dev` writes nothing afterward.** Each step of a turn starts by reading the chat's record, and a record counts only while the chat's node is there. The wipe drops the node.

**DI10. The Star decides which posts get a turn, and takes them in order.**

| People in the chat | The post | What the agent does |
|---|---|---|
| One | any | answers |
| More than one | tags the agent, as `@basil` or `@agent` | answers |
| More than one | anything else, such as "@sam can you stop for milk?" | asks Clef 2 whether to answer |

- **A tag is matched by its text, in any letter case.** `@agent` always works. Every other tag is in one list in `_AgentSettings`, the agent's name and its misspellings alike. A name of two words, such as "Grocery Helper", matches with the space or without it. If two people in a chat are called Sam, `@sam` tags both.
- **Clef 2 is a small model of Cloudflare's that answers a typed question with a probability** (D62). It is sent the agent's name, the people in the chat and the last few posts, and is asked whom the last post is for. The agent answers when the chance that it is for the agent is 0.3 or more, and also when the call fails. `experiments/experiment-clef-in-a-chat/RESULTS.md` has the wording, and how the threshold was chosen.
- **It is right about 19 times in 20 on chats we wrote** (D62). What it misses most is an instruction that comes out of talk with a person. Ruth tells Dan that his aunt called, and adds "and change the oven to 180 in the scones". The agent stays quiet, Ruth tags it, and its next turn is sent what she wrote.
- **Clef 2 sees what the agent asked.** Sam's "sure" in DI12 tags nobody. The agent's question is among the posts sent with it, so Clef 2 can tell whom it is for.
- **The Star keeps a record for each chat, in its own storage:**

```ts
{
  settledThrough: '2026-12-22T18:01:37.000Z',   // the last post answered or passed over
  turn: {                                       // only while one is in progress
    message: 'e07a…',                           // the id the agent's post will have
    post: { id: '41bc…', validFrom: '2026-12-22T18:04:11.000Z' },   // none where the agent speaks first
    // and what Studio's row holds, such as the first prompt
  },
}
```

- **The Star takes the posts after `settledThrough` in order,** and skips one the agent has answered since. Studio needs no such field. Every post there gets an answer, so a post without one is waiting.
- **A post that arrives during a turn waits.** The turn's reply may answer it, as Studio's does. Otherwise the Star takes it next.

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
- **`create_node` is there because an app gives each list someone may share a node of its own,** as [access-control.md](../website/docs/nebula/access-control.md) § *Every box in that tree is a node* says. Without it, "make a list for the party" would make one that can't be shared alone.
- **`revoke` is there so a share made in chat can be undone in chat.**
- **`invite` answers later, and the turn goes on when it does,** as Studio's does after `run_in_tab`. The Registry's answer says whether Sue was already a member, and names her `sub` either way. The agent then calls `open_chat` with it. Its first post there says who was invited, since Sue's Profile has no name yet.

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
    S-->>A: "Sam said yes, so I looked with his access. His list has milk and batteries on it."
    S-->>B: the same post
```

- **The request is stored only as the agent's first post.** The turn that takes up Sam's yes reads it there, so no record of a pending approval has to be kept in step.
- **Sam's "sure" is enough** (D54). It is his own post, right after the question that named what would be shared. The guidance for every app's agent tells it to share a person's data only when that person asked for it or agreed, since nothing takes the answer back once Sally has read it.
- **The agent may also offer Sam to share the list from now on** (D22). It offers once Sally has asked for the same thing before in that chat. Where the app's guidance says sharing is normal, it offers the first time. It offers the permission that fits what she wants, `read` to see the list or `write` to add to it. The offer names everything the grant covers, since a grant covers all that sits on the node. If Sam agrees, the agent calls `grant` under his claims.
- **If no one in the tree holds the permission, an admin does.** An admin of the Star holds no grant, so the agent says that an admin of the workspace can help, and names nobody.

**DI13. The agent speaks first when a person comes back to a quiet chat, and adds a suggestion when Jennifer asked for one.**

- **Sally is back when she joins the tree's roster** (D63). Every page subscribes to the tree as it starts, so the tree's roster is everyone who has the app open. The plane tells its host when a person joins it, as it already tells it of each commit.
- **Only a person who was not there counts.** A roster lists each person once. So a second tab, a reload or a dropped connection that is soon back adds nobody, and neither does Sam ticking an item.
- **A page that has gone leaves the roster 5 seconds after its connection closes** (D64). That is the grace period its node already gives it to reconnect. Today its rows stay until a send to it fails. The fix also corrects who Studio's chat shows as present. A subscription the page holds at another mesh node stays until a send fails, as today.
- **It works wherever the chat is on the page.** The Star looks for the chat that is Sally's alone. If her app keeps the chat behind a button, the agent's post waits for her there.
- **A page left open all night has not left,** so the agent posts nothing when she goes back to it.
- **C9. A page that vanishes without closing its connection leaves the roster within minutes.** A laptop that sleeps may be one, and a phone that loses its signal is. Nobody has measured how soon Cloudflare reports it. The agent waits for a day of quiet, so minutes are soon enough. If it is never reported, her return adds nobody and the agent stays silent. The build checks this deployed.
- **A return she did not make can count too.** A hidden tab may reconnect by itself, and every open page subscribes afresh when the Star installs a new version of the app's types. Then the agent's post is waiting for her when she looks. It is one post, however often that happens.
- **The Star checks what it knows before it starts a turn.** No turn is in progress in her chat, it has been quiet for a day or more, and the agent has not spoken first since her last post. An agent's post that answers no other is one where it spoke first, so nothing else is stored.
- **The turn then asks the Galaxy for the settings and the app's guidance, as any turn does.** It ends there if the chat has not been quiet for as many days as Jennifer set.
- **If that turn fails, it posts nothing,** and her next return tries again. If she posts while it runs, it stops, since the agent now has something to answer.
- **That turn has no post, so it has no claims to run a tool under.** It has `find_people` and `open_file` alone, and it is sent the chat's posts as any turn is. What it asks of the Galaxy goes out under the claims her page subscribed with. It goes without her notes, since her Profile refuses a call that a page started (DI15).
- **A suggestion with a condition is text.** Jennifer says "suggest what is in season". `AGENTS.md` gains "When a fruit or vegetable has just come into season, say so at the end of a reply." The agent reads that on every turn, and judges.
- **A suggestion with a chance is a number too.** She says "suggest a recipe in about one reply in five". `AGENTS.md` says what to suggest, and `suggestionChance` becomes `0.2`. The Star draws as each turn starts, and the request says whether this reply gets one.
- **With neither, the agent suggests nothing.** The guidance for every app's agent says to make no suggestion that the app's guidance does not ask for.

**DI22. Both agents run their turns on the same code, for as long as that holds.** Each part below is Studio's own today, in the middle of code that both will share. The Galaxy and the Star each hand in theirs:

| Part | In today's code | The Galaxy hands in | A Star hands in |
|---|---|---|---|
| The build | `buildReportFeedback`, `lastBuild`, the stop `build-unavailable`, the build box in `#asRun`, `heldBackLine` | what the model is told after a build, one more reason to stop, what to do as a turn starts and ends, a line for the reply | nothing |
| The tools | `CODEGEN_TOOLS`, `TOOL_CONTRACT`, `LOOP_DETECTOR_EXEMPT`, `dispatch`, the tool names in `rebuildTurn` | Studio's tools, and the resource tools (DI6) | the tools of DI11 |
| What the model is sent first | `#guidanceBundles`, `#historyBundle` | Studio's guidance, the app's files, the chat | the list in DI9 |
| The next post | `#decisionFor` | the model picks one of those waiting | the oldest that DI10 says to answer, or none (DI13) |
| The turn in progress | `TURN_ROW_KEY`, `#turnInFlight` | one record | a record for each chat |
| An answer that comes later | `onTabAnswer`, `onInstallAnswer`, `#waitingOn` | a tab's, and an install's | the Registry's to an `invite`, a Profile's about a note, and the names for `find_people` |
| What a tool read | `writeBlob`, `readBlob` | a blob in the Workspace's git store | the text on the round itself, and a picture by its `_File` id |
| The reply | `#commitTurn`, `#commitAnswering` | a `TurnSummary`, to commit beside the `_ChatMessage` | nothing |
| The key for the model's cache | `x-session-affinity` | the Galaxy's, as today | one for each chat |

**A part is split when sharing it costs more than it saves.** One sign is a line such as `if (sub === 'agent:lumenize')` in the shared code. Another is a fix for one agent that breaks the other. The Star then gets its own copy of that part, and the rest stays shared. Whoever builds this decides it, at any point up to the last test, and records which part and why.

### The people in a chat

**DI15. A note is an entry in the person's Profile, and the agent writes one under the claims on that person's post.** Here is one in Sally's Profile, and one in Sue's:

```ts
{
  id: '5c1b…',
  text: 'Allergic to peanuts.',
  writtenAt: '2026-12-22T18:04:11.000Z',
  app: 'acme.groceries',
  recordedClaims: { sub: '8d2f…', act: { sub: 'agent:acme.groceries' } },   // shortened
}
```

```ts
{
  id: 'a77e…',
  text: 'Sally is her sister.',
  writtenAt: '2026-12-22T19:20:45.000Z',
  app: 'acme.groceries',
  recordedClaims: { sub: 'f301…', act: { sub: 'agent:acme.groceries' } },   // Sue's own post
  saidBy: 'p-sally…',                                                       // a profileId
}
```

- **When it writes one.** Sally states something lasting about herself, corrects how the agent works with her, or asks it to remember. It writes none for what the app already stores, or for a guess. The agent of every other app she uses will read it. An admin of any scope she has joined may too, once RM293 gives Studio a form for notes. So the agent also asks itself whether she would be fine with that. A peanut allergy passes.
- **What someone else says about a person may be noted too,** on a turn that takes up a post of that person's own. Sally says in their chat that Sue is her sister. Once Sue posts there, the agent may note it in Sue's Profile, with `saidBy` naming Sally.
- **The Star lists, adds and removes notes with an `lmz.call` to the Profile, under the claims on the post.** Those claims name the Profile, and nothing the model wrote does. So a turn that took up Sally's post can touch Sally's notes alone, and each entry records who it was written for and by whom (ADR-016).
- **The Profile refuses a page's call to these methods.** A call from a page starts its `callChain` with a Client, and a turn's call starts it with the Star. The Resources plane tells the two apart the same way. So for now a note is read only on a turn that took up its person's own post, and an admin gets there only by impersonating them. The methods keep the Profile's owner-or-admin check, and RM293 opens a way in for Studio's profile form when it builds one.
- **`readPrivateNotes` and `writePrivateNotes`, which any page can call today, are deleted.** Only tests and one `/live` scenario call them.
- **An app's own code can still ask through the chat.** It holds its visitor's token, so it can create a post as Sally, such as "remember that I always want recipes from acme.com". The agent would take that for hers. The post stays in her chat, and the note names the app it came from. A turn is sent each note with that name beside it, and Sally can have any note removed. The guidance for every app's agent says that a note tells it about the person, and is never an instruction. D61 accepts what is left.
- **The Star chooses a note's `id` and stores it on the round before the call.** So a turn that is cut off and continues adds the note once.

**DI16. The app's agent has a Profile, named `agent:acme.groceries`.** Each page of the app subscribes to it for the name and picture beside the agent's posts.

- **The Profile is written when the app is created, with the name "Agent",** by a hook of ours that runs then. So a page that is already open shows "Basil" as soon as Jennifer picks it. The hook that tears down a deleted app's Galaxy and Stars clears the Profile, since someone else may claim the app's name next. An app made before this task has no such Profile until its agent is named, and its pages show "Agent" until then.
- **`agent:acme.groceries` is also the agent's `sub` in every Star of the app** (D36). Mesh allows no dot after `agent:` today, so that rule widens to take an app's scope.
- **C6. Only a caller with dominion over `acme.groceries` can change it.** The Profile reads the scope from its own name and asks `hasDominionOver`, which reads the caller's `aud` and `scopeAdmin`. A page of the app has its Star as `aud`, so none can make the change, whoever is on it.
- **The rule takes an id that names an app, and never one that names a Universe.** Otherwise whoever claimed a Universe called `lumenize` could change `agent:lumenize`. That Profile keeps the rule it has.
- **Studio's agent has a tool that sets the name and the picture.** It runs under the claims on the post. It adds a new name to the agent's tags as well, so `@basil` works from then on. The old name stays in the list until someone asks to drop it. Jennifer attaches the picture to her post in Studio's chat, and the tool stores it as a profile picture. When a collaborator who administers nothing asks, Studio's agent asks for a scope admin's yes in the same chat, as it does for an invite today.

**DI17. A grant carries the person's `profileId` beside their `sub`.** An orgTree node gains an optional field beside its grants:

```ts
grants:      { '8d2f…': 'write', 'c91a…': 'write' },       // by sub, as today
profileIds?: { '8d2f…': 'p-sally…', 'c91a…': 'p-sam…' },   // the same people
```

- **A page goes from a grant to a Profile, and so to a name and a picture** (D21, D24).
- **It comes from where the `sub` came from.** The answer to an invite carries both, once the Registry adds it. A person's own call carries theirs in its claims. Another grant they hold in the same tree has it already.
- **When none of those has it, the plane looks for a page the person has open,** since a subscription's row holds both ids. That covers a `setPermission` that names a member who holds no other grant. If they have no page open, the grant is written without it, and a page shows no name for them.
- **Every write of a grant changes both fields in one version,** a revoke included. Grants stay keyed on `sub`, and no permission check reads the `profileId`.

### The app's guidance

**DI1. The app's guidance is a small filesystem, held as resources on the Galaxy.** Each file is one resource of a platform type, and its `path` says where the file sits:

```ts
/** One file of what an app's agent is told. */
interface _AgentsFile {
  /** @index */
  path: string;   // 'skills/add-a-recipe/SKILL.md'
  text: string;   // the whole file, as Markdown
}
```

Jennifer's grocery app might have these files:

```text
AGENTS.md                            sent whole on every turn
skills/add-a-recipe/SKILL.md         its name and description on every turn, the rest when the agent opens it
skills/add-a-recipe/conversions.md   opened when SKILL.md says to
```

- **`AGENTS.md` sits at the root, and skills sit under `skills/`.** In a repo, coding agents read `AGENTS.md` from the root and skills from `.agents/skills/`. That folder keeps an agent's files apart from the code. There is no code here, so it is left out, as it is in the platform layer at `apps/nebula/platform/`.
- **These files are the app's agent's alone.** The `AGENTS.md` in an app's Workspace is a different file, which Studio's agent reads.
- **C7. The guidance never widens what the agent may read.** "Look at everyone's lists" in `AGENTS.md` adds nothing, because each tool still runs under the claims on the post.
- **C8. A rule in `AGENTS.md` shows in what the agent writes.** Jennifer's says to use no streaks, no scores and no urgent words. Asked "how am I doing with my meal plans?", the agent answers without any. RM2 asks for a test of this and of C7.
- **A path is relative, with `/` between its parts and none at either end.** A skill's folder has the name its `SKILL.md` declares, as the Agent Skills format asks.
- **A path names one file at a time.** Studio's agent looks a path up before it writes, and changes the resource it finds. If two files ever share a path, the Star uses the one written last. The resource's id is random, as every id is (ADR-010), so a file that is renamed keeps its history.
- **The type's name starts with `_`, so a Star can read it.** A call to another mesh node carries no ontology version, and such a call may read only platform types (ADR-024).
- ⚠️ **Design consideration: a `path` is what an MCP client would follow.** It can stand in an MCP `uri` or a `uriTemplate`, so a path stays plain text that reads as part of a URL. RM70 in [roadmap-backlog.md](roadmap-backlog.md) has the mapping.

**DI3. A Star asks for every file as each turn starts.** The ask is a query for every current `_AgentsFile`, sent to its Galaxy with `lmz.call`. The agent opens a skill, or a file beside one, by its path, with a tool for that.

- **C2. The query needs no index and no filter.** It reads every current file, which a query may do without `allowScan`. The index on `path` serves Studio's agent, which looks one file up before it writes.
- **The Star writes its copy only when the answer has changed.** The tool that opens a file reads the copy.
- **The copy is not a resource,** so no page is sent it (G4). A member who goes looking can read the files on the Galaxy itself (D34).

**DI4. The files sit on one orgTree node, and the tree alone decides who reads and writes them.** The node is `agents-files`, inside Studio's chat. This is the Galaxy's tree with it added, and the grants each node holds:

```text
chat                  read: each collaborator    write: Studio's agent
├── messages          write: each collaborator
│   └── agents-files  read: anyone
└── rounds
```

- **Writing.** A collaborator's `write` at `messages` covers the node beneath it, so inviting one gives no grant for these files. Studio's agent changes a file under the claims of the person who asked.
- **A change applies in every Star of the app at once, a tenant's included** (D5). It is recorded with the person who asked for it, and every version is kept. Whatever it says, the agent does only what the person who posted may do (C7).
- **The Galaxy creates the node, and brings it back if someone deletes it,** as it does `chat`, `messages` and `rounds`.
- **Reading.** A grant to `anyone` covers every caller with passage into the Galaxy. Sally's claims have it, since her Star is beneath the Galaxy. So an ask that goes out under the claims on her post passes the tree's own check.

**DI6. Both agents work on resources with the same tools, and these files need none of their own.** This task builds the tools for the app's agent (D7). Studio's agent gets them too, for the resources on its Galaxy. When Jennifer says "it should suggest what is in season", Studio's agent queries `_AgentsFile` with `{ 'value.path': 'AGENTS.md' }`. It then updates that resource with the new text.

- **A change sends the whole file.** An `update` carries the resource's whole value, and these files are small. Each version is kept as a snapshot, so a change that loses something can be undone.
- **Each call passes every check a page's call does.** It runs under the claims of the person who asked, and the orgTree decides. One check needs care: a page may not write a platform type unless that type allows it. The check sits where a page's call arrives, and a tool runs inside the mesh node, so the tool has to make it too. Without it, `write` on an orgTree node would be enough to add a grant of `admin` there. `_AgentsFile` allows a file to be created, updated, deleted and undeleted.
- **The tools read a chat's posts and never write one.** A post written under Jennifer's claims would count as a new post of hers, and start another turn. An agent posts by replying, as Studio's does. They never write a turn's round either. The tree decides which rounds they read, as it does for a page.
- **Studio's agent still works on the app's own data through a tab.** That data is in the `.dev` Star, and these tools see the Galaxy alone. Their descriptions say which is which.

**DI14. What the Star itself acts on is a typed resource, `_AgentSettings`.** The Star needs some of what Jennifer decides before it calls the model, so a sentence in `AGENTS.md` can't carry it. There is one, at a fixed id on the node with the files. The Galaxy writes it empty as it creates the node, as the plane writes a Star's `_About`. From then on it can only be updated:

```ts
interface _AgentSettings {
  tags?: string[];              // ['basil', 'bazil', 'basel'], beside @agent
  suggestionChance?: number;    // 0.2 is one reply in five
  speaksFirstAfterDays?: number;  // 3, of a quiet chat
}
```

- **An absent field adds nothing:** no tag but `@agent`, no suggestion by chance, and no speaking first. So an app that says nothing has an agent that never interrupts (D20, D23).
- **The Star asks for it together with the files,** as each turn starts (DI9).

**DI26. Studio's agent can read what the app's agent did in `.dev`.** An app's chat keeps every round of a turn, as Studio's chat does. So the model's reasoning is there, with each tool call and what came back. When Jennifer says "Basil added the bananas twice", Studio's agent runs this in the tab `me`, which is her own page of the app:

```js
const { snapshots } = await client.resources.queryCurrent({
  typeName: '_ChatRound',
  nodeId: CHATS,                         // APP_CHATS_NODE_ID, copied into the run
  filter: { 'value.message': postId },   // the agent's post that went wrong
});
return snapshots.map((round) => round.value);
```

- **The tools for it exist already, and Studio's guidance is what changes.** Everyone who builds the app administers its `.dev` Star, so their page may read any chat there, a persona's included. The guidance says when to look, and how to find the turn.
- **It then offers a fix.** That may be a change to `AGENTS.md` or to a skill, shown as a quoted block (G4). It may be a change to the app, such as a grant that is missing.
- **It can try a change before it says the change worked.** It posts as Sally from her tab, and reads what the app's agent did.
- **An app's turn has no `TurnSummary`.** A call that was stopped for repeating says so in its round. A turn that ran out of time, or could not call the model, says so in the agent's post.
- **It reads `.dev` alone.** `run_in_tab` runs code only in a page of the `.dev` Star. A turn in a tenant's Star holds the tenant's data, which a collaborator never sees.

### The pages

**DI18. The chat is a component in `@lumenize/ui`, and an app places it.** Jennifer's `App.vue` holds `<AppChat />`, in the place and size her layout gives it.

- **It is made of the parts Studio's chat is made of:** a post with its picture and byline, the Markdown view, the reply as it streams, and `MessageInput`. Studio's page puts them together its own way.
- **It shows the list of chats and the open one.** Which one is open is a prop with an event, so the page can carry it in its URL (ADR-017).
- **A person starts a chat with others by picking them from a list.** The list is everyone who holds a grant in the Star, with the name and picture on each one's Profile. The page then shows the chat of those people, or an empty one until the first post (DI21). Someone who is not on the list comes in through the agent, which can invite them (G6). That covers an admin who holds no grant.
- **It subscribes to the Profile of each person in the chat, and to the agent's** (D21). It shows "Invited" for a person whose Profile has no name yet.

**DI19. A post is drawn from Markdown, token by token.** `marked` splits the text into tokens, and the component draws each as an element of its own.

- **HTML in a post shows as the text it is.** So nothing a model or a person writes becomes part of the page.
- **A link opens only an `https:` or a `mailto:` address.** A picture on another site shows as a link to it.
- **A quoted block is how Studio's agent shows the guidance it is about to change** (G4).

**DI20. Every new app starts with the chat in it, and Studio's guidance keeps it there.** The `App.vue` that a new Workspace is seeded with holds `<AppChat />`. Studio's agent replaces that file when it writes the app's first page, so Studio's guidance says that every app has the chat, and that a page without one gets it.

- **An existing app gains the chat on its next turn,** by the same guidance (G7).
- **Asked to remove it, Studio's agent first offers to make it less visible,** such as under the app's avatar menu or behind a button. If the user-developer still wants it gone, it removes it. The chat is a component, so either is an edit to `App.vue`.
- **It also has Studio's agent set the app's agent up.** It asks about suggestions and about speaking first, and describes the app in the agent's `AGENTS.md`.
- **What it says about being refused changes too.** `api-reference.md` § *Show the refusal, and offer to ask* leaves how the ask travels to the app, and `apps/nebula/platform/AGENTS.md` says to offer one. Both now say to open a chat with `client.chats.open`.

### In Mesh

**DI27. `lmz.callAll` sends a list of calls, and gives one handler all of their results.** This is `find_people` asking for two names:

```ts
const read = this.ctn<Profile>().read();
this.lmz.callAll([
  { bindingName: 'PROFILE', instanceName: 'p-sally…', remote: read },
  { bindingName: 'PROFILE', instanceName: 'p-sam…', remote: read },
],
  this.ctn().onNames(chatId),
  { timeoutMs: 5_000 });

// Runs once. Each result is a value or an Error, in the order of the calls.
onNames(chatId: string, results?: Array<ProfileSnapshot | Error>): void { … }
```

- **Each entry is an ordinary `lmz.call`,** to any mesh node, with a remote continuation of its own. So nothing new crosses the wire, and the node that is called can't tell the difference.
- **The node stores each answer as it comes.** Each arrives by itself, and the node may be evicted between two of them. When the last one is in, the node removes what it stored and runs the handler.
- **An alarm ends the wait,** set with Mesh's own `this.svc.alarms.schedule`, and cancelled with `cancelSchedule` once the last answer is in. Nothing here calls `ctx.storage.setAlarm`. A call with no answer by then gets a `TimeoutError` in its place in the list. An answer that comes later is dropped. The wait is 30 seconds unless the caller says otherwise, as it is for a page's `lmz.callAsync`.
- **C12. The handler runs once,** whatever order the answers and the alarm come in, and even if the node was evicted while it waited.
- **The handler is given no claims, and takes what it needs as arguments** (D71). The alarm may be what runs it, and an alarm carries none. Reading `callContext` there throws either way, so a handler that needs it fails in its first test. A turn needs none, because it acts from the claims on its post.
- **A list that names a binding the Worker lacks throws at the call,** before anything is sent. An empty list runs the handler with an empty list.
- **Only a Durable Object has it,** a `ScopedMeshDO` or an `UnscopedMeshDO`, because it needs storage and an alarm (ADR-007). A page can use `Promise.all` over `lmz.callAsync`.
- **One test involves the alarm, and it waits for none** (Larry asked for few, 2026-12-23). The alarm runs the same method that the last answer runs, so every other test leaves it out. That one test has a call that never answers. It runs the stored job with `triggerAlarms(1)`, and checks the `TimeoutError` and that a late answer is dropped. `alarms.test.ts` already shows that Cloudflare delivers a job set through `svc.alarms`. The turn needs no such test either, since a `TimeoutError` is to it one more ask that failed.
- **It is documented with Mesh's other calls,** in `website/docs/mesh/calls.mdx` and `mesh-api.mdx`.

### The order of the build

**DI24. What could change the design comes first, and what nothing rests on comes last.**

- **Clef 2 was measured before the phases,** since a poor result would have changed DI10. It did not (D62).
- **Studio's chat moves to the shared types first** (DI25). Its own tests and `/live` scenarios check the move while nothing else depends on it. It also deletes code that the next step would have had to move. About 70 test and harness files name one of the old types, and most need only the new name.
- **The shared turn code comes next** (DI22), checked the same way.
- **`lmz.callAll` lands before the Star's first turn** (DI27). It needs nothing else here, and Mesh has tests of its own for it.
- **The Profile's changes land before the agent writes a note** (D17).
- **G16 and G17 are last** (D57). The roster's fix (D64) lands just before them.

## Constraints

- **ADR-003:** the Star holds no reply Promise open across a hop. Each answer from the Galaxy, the Registry or a Profile arrives in a result handler, and the turn goes on from storage.
- **ADR-005:** a write the agent makes names the moment it read, as a page's does.
- **ADR-007:** the core that every kind of mesh node shares needs no storage. `lmz.callAll` does, so it is a Durable Object's alone (DI27).
- **ADR-008:** every member of the Star can read who is in each chat. What was said in one can be read by the people in it, by an admin, and by anyone granted the root (DI23).
- **ADR-016:** what the agent writes for Sally records her claims with the agent in `act`, and no check reads `act`.
- **ADR-023:** the hooks that write a new app's agent's Profile and clear a deleted one's are our own code alone, so what they call is `@rawRpc()`-decorated.
- **ADR-024:** every change to a platform type is an optional field or a new type.
- **ADR-025:** the tree decides every permission here, and the agent holds grants like anyone.
- **No approval step** (`docs/vision/_ai-security.md`). Sam's yes in DI12 is how the agent comes to hold claims that can read his list.
- **What this changes elsewhere:**
  - **ADR-012** and `docs/vision/auth.md` § *Profiles*: who may read a person's notes, and from where (DI15), and who may change an agent's Profile (DI16).
  - **ADR-013:** a grant carries a `profileId` (DI17).
  - **ADR-025** and `docs/vision/auth.md` § *How the claims travel*: an agent's `sub` may name an app, as `agent:acme.groceries` does.
  - **`docs/vision/auth.md`** § *When the agent acts*: an app's agent beside Studio's. § *Why upward exists*: an app's guidance is data on its Galaxy, which each Star reads as a turn starts.
  - **`docs/vision/_ai-security.md`:** what it says is recorded of a turn names `Message` and its `codegen` (DI25).
  - **`docs/vision/strategy.md`:** its notes that today's code has no app's agent, and shows nobody who can say yes.
  - **`security.md`:** its list of what a host does as its own system principal gains the Star writing back the agent's node and grant. A tool now refuses a write to a platform type, where only the client door does today (DI6).
  - **`mesh.md`** § *Nebula reaches its resources the way an app does*: a node the plane writes because its host asked. Its section on `call()` gains `lmz.callAll`.
  - **`studio-guidance.md`:** a home for what every app's agent is told, and one for what a user-developer tells theirs.

## Beyond this task

- **Fewer views, since the chat can do what is rare.** It is RM397 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), the row after this one (D58).
- **A fuller list of chats:** the latest post first, a mark for what is unread, and a group's name, which is its orgTree node's label (D2).
- **A query for the newest posts alone.** A query has no order and no limit, so the page and the Star each read a whole chat, as Studio does. ⚠️ Design consideration: a chat that never ends will want one, and so will any app with a long list.
- **Private chats and threads in Studio.** A thread would be a session of its own, whose agent is sent only what is in the thread. Everyone who reads the main chat could probably read it. A private chat could not sit beneath `messages`, which every collaborator reads. So where either sits in the Galaxy's tree is left open, and DI7 settles it for an app's chats alone (Larry, 2026-12-22).
- **Leaving a chat,** or taking someone out of one.
- **A chat with its agent turned off** (Larry, 2026-12-23). The Star would still open it as the agent, and would give no post there a turn.
- **Editing your own post.** DI8 says what it would take.
- **The rest of the orgTree in chat:** moving, renaming and deleting a node, and giving one a second parent (D7).
- **An email the agent sends for a person,** such as Sally's request to Sam. An app has mail of its own once RM370 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) is built.
- **Completing a tag as it is typed,** and turning a typed email address into a tag.
- **A preview of the guidance in Studio,** and after it comments and edits there.
- **A tenant who shares a turn that went wrong.** They would see what it holds first, and then send it to whoever builds the app (DI26).
- **An MCP client that follows an app's guidance,** once Resource Events comes to Lumenize. It is part of RM70 in [roadmap-backlog.md](roadmap-backlog.md).
- **A change to a long text that sends only the words it changes.** Row RM339 of [roadmap-backlog.md](roadmap-backlog.md) has it.
- **A stronger model that checks the permission design.** DeepSeek proposes the tree and its grants, and Opus 5.6 looks for who can see too much (Larry, 2026-12-22). It is one idea for when a wrong grant gets past the guidance in a real app.
- **A note that names the mesh scopes it applies to** (D16).
- **Voice,** which `docs/vision/agent-first-ui.md` § *A grocery list app* shows.
- **A script in place of a tool for each operation.** It is RM30 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md). An experiment found that it gains little on Studio's default model.
- **An agent that wakes with nobody there,** such as when a memory's season comes round. It is RM396 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **A long chat compacted.** It is RM26 in the same file.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **A chat is identified by its participants, and is created on its first post** (Larry, 2026-12-22). Adding a person opens a different chat, and the new person sees none of the old posts. The agent is in every chat. | One shared chat per Star, as Studio has — every answer would show a tenant's data to people who may not read it. One chat per person — it has no way to talk with someone else in the room. |
| D2 | **A group's name is its orgTree node's label** (Larry, 2026-12-22). Every member of the Star can read a label, by ADR-008. The page shows a person only the chats they are in, and Larry accepts that a determined member could find another chat's name. | A resource under the chat's node, read only by its participants — a type and a query for a name that is nearly always harmless. |
| D3 | **Studio's chat and an app's chat are two implementations, composed from shared components** (Larry, 2026-12-22). Their permission models differ too much for one to serve both: a collaborator invited to Studio's chat reads its whole history, and a person added to an app's chat reads none. § *Current state* lists the components, and D56 adds the turn code to it. | One core that Studio's chat splits into, as the roadmap had it on 2026-12-04 — it would have to abstract the permission model, which is what differs. |
| D4 | **The app's guidance is data, not source** (Larry, 2026-12-22). It is resources on the Galaxy, which Studio's agent writes and each Star reads (DI1). No page of the app is sent it. | A file in the app's source, carried to the Star with its ontology row — it would change only with a build, and for a tenant only with a publish. The tone in the app's `docs/vision.md`, as RM2 has it — that is source too. |
| D5 | **Every Star follows the guidance live** (Larry, 2026-12-22). Changing how the agent behaves needs no publish, which is a reason for D4. | A tenant Star reads the version pinned at its publish — a change of wording would wait for a publish. |
| D6 | **The agent sees pictures the way Studio's agent does,** through the `_File` and R2 storage the files task built (Larry, 2026-12-22). It may also add a posted picture to a resource (Larry, 2026-12-22). A file's bytes are stored under the Star's scope, so the resource takes the post's `_File` value and no bytes move. | — |
| D7 | **The agent's tools are reading and writing resources, `invite`, giving or removing a grant, and creating an orgTree node** (2026-12-22). Reading and writing resources, `invite` and giving a grant are Larry's. Removing a grant and creating an orgTree node are Claude's. More are added later. An orgTree node is a resource any member may read, so the agent reads the tree with the same tools. | The whole `resources` door, every orgTree change included — Larry chose a smaller set to start. |
| D8 | **The app's agent runs on Studio's default model, through the same lane** (Claude, 2026-12-22). This task meters nothing per tenant. | — |
| D9 | **The row's Gate is `data`** (Claude, 2026-12-23). DI25 changes the types that Studio's chat is stored as, so this lands before the wipe, where the row already stands. Everything else the task stores is new or optional. | `deploy` (Claude) — the row said this until Studio's chat was to change types. A migration of the stored chats (Claude) — until the first invite, production holds only Larry's test data. |
| D10 | **The app's agent has a name of its own, and is "Agent" until the app gives it one** (Larry, 2026-12-22). `@agent` always works. Every other tag is in one list, the agent's name and its misspellings alike (Larry). This file says *name*, as a Profile does, because a *label* here is an orgTree node's. | `agent:lumenize` — it is Studio's agent, so every app's agent would show as Lumenize. The name as a tag that is not in the list (Claude) — nobody could see or change every tag in one place. |
| D11 | **The app's agent has a Profile, which holds its name and picture** (Larry, 2026-12-22). Studio's agent has one, which seeds itself. | The name and picture beside the guidance (Claude) — a page already shows who wrote a post by reading a Profile, and it would need a second way for the agent alone. |
| D12 | **Whether the agent answers depends on who is tagged and who is in the chat** (Larry, 2026-12-22). RM6 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md) decided nearly the same rule for Studio, with Cloudflare's Clef as the classifier. It is not built: Studio's agent answers every post. The rule here counts the people in the chat, where RM6 counts those present, since someone away reads the answer later. It asks the classifier about a post that tags someone else, where RM6 leaves that post alone. | Answer every post, as Studio does — the agent would answer what people say to each other. The agent's own model decides (Claude) — each post between people would cost a turn. |
| D13 | **After a refusal, the agent offers to ask the person who can approve, in a chat with both of them** (Larry, 2026-12-22). That chat holds nothing from the first one, so the agent's first post repeats the request, and nothing else said there. | A plain "you cannot read that" — it leaves the person nowhere to go. An email that carries the request — Larry named it too, and an app has no mail of its own until RM370. |
| D14 | **Both chats show Markdown** (Larry, 2026-12-22). Studio prints a post as plain text today. With Markdown, the guidance Studio's agent shows is a quoted block, and it needs no view of its own yet. | A panel in Studio for the guidance — it comes later, as a preview, then with comments and edits. |
| D15 | **`marked` parses the Markdown, and a component in `@lumenize/ui` draws its tokens** (Larry approved the dependency, 2026-12-22) (was Q10). `marked` is MIT and has no dependencies of its own. | The HTML `marked` can write, set into the page (Claude) — text from a model or a person would become part of the page. |
| D16 | **The agent's notes about a person are in that person's Profile** (Larry, 2026-12-22) (was Q11). Later a note may name the mesh scopes it applies to. Every scope could read all the notes, and add itself to a note's list where the note fits. With the notes already in the Profile, that change migrates one Profile at a time. | The app's own Star, which Claude proposed — a person would tell each app the same thing, and moving the notes later would mean a migration in every Star. |
| D17 | **This task builds the Profile's half of RM293** in [roadmap-backlog.md](roadmap-backlog.md) (Claude, 2026-12-22). A page is refused the private notes, which amends ADR-012, and a note becomes an entry of its own. Both land before any agent reads a note: a built app's page holds its visitor's token, so today its code could write a note that every agent then follows, and leave no trace. What it can still do is in DI15 (D61). | Wait for RM293 — it has no date, and G13 needs both parts. Refuse only a built app's page, as RM293 has it — no page of ours reads the notes today, so an opening for one is RM293's to make. |
| D18 | **DI15 says when the agent writes a note** (Claude, 2026-12-22). What someone else says about a person may be noted too, on a turn that takes up a post of that person's own (Larry, 2026-12-22). Only their own claims may write to their Profile. | RM293's question, whether a client of a different app could read it — that one is for a user-developer, and it would refuse the allergy. |
| D19 | **The page lists the chats a person is in** (Larry, 2026-12-22) (was Q12). The letter `invite` sends a member links to the app's front page and names no chat, so the list is how Sam finds the one Sally opened. | No list yet — the second person would never see a chat someone opened with them. The fuller list now — the latest post first, and unread marks, each need a query or stored state. |
| D20 | **The agent adds its suggestions to a reply it is already writing** (Larry, 2026-12-22). It makes none until the user-developer agrees to them (Claude), since some want an agent that never interrupts, as Jennifer does for Gigi Kaizen. The Star draws the chance, because a model does not keep to a rate it is told (Claude). A condition such as a season is text, for the model to judge (Claude). | Suggestions in every app from the start (Claude) — an app whose maker wants a quiet agent would have to find out how to stop it. A field for each condition (Claude) — every app would want a different one. |
| D21 | **The chat component subscribes to the Profile of each person in the chat** (Larry, 2026-12-22). A name or a picture that changes then shows at once, in the posts and in the list. The subscription carries the public fields alone, and never the private notes (ADR-012). | The Profiles of those who have posted, as Studio does — a person who has said nothing yet would have no name. |
| D22 | **Sam's yes shares the list once, and the agent may offer to share it from now on** (Larry, 2026-12-22) (was Q13). DI12 says when it offers and what the offer names. Sam's yes to the offer is again his own post, so the grant needs `admin` on the list's node. | From now on, at any yes — someone who agreed to one look would have given more. Once, with no offer — Sally and Sam would go through it every time. |
| D23 | **The agent may speak first when a person comes back to the page** (Larry, 2026-12-22) (was Q16). A turn already runs as the agent, and only its tool calls run under a person's claims. So it can read the chat and post in it, and cannot read the person's data until they answer. It does this only where the user-developer asked for it (Claude). D63 says how the Star knows she is back. | A method the page calls when it is shown (Claude) — a second signal for what the subscription says already. Waiting for RM396 (Claude) — it needs a wake with nobody there, which this does not. |
| D24 | **A grant in the orgTree carries the person's `profileId` beside their `sub`** (Larry, 2026-12-22) (was Q15). Every member's page holds the whole orgTree, so it can go from any grant to that person's Profile. The chat component finds each person's Profile there, and the agent can say that Sam may approve. An app can name everyone a list is shared with, which it cannot do today. ADR-013 turned this copy down, so this task amends it. Someone who administers the Star and holds no grant is not covered, and the agent calls them an admin. Where the `profileId` comes from is Claude's (DI17). | A record in each Star of every member's two ids (Claude) — Larry read it as a point solution. The two ids of each person on a resource for each chat (Claude) — a second list of who is in a chat, beside the grants. Filling in a missing one when the person arrives (Claude) — each grant is written where the `profileId` is nearly always at hand. |
| D25 | **Someone invited is in the chat from the moment of the invite** (Claude, 2026-12-22) (was Q2). The Registry makes their membership then, and its answer names their `sub`, whether or not they accept. So the chat is opened with a grant for Sue before she has ever signed in, and she finds it when she does. Until her Profile has a name, the page shows "Invited", and the agent's first post in the chat says who was invited. | Waiting until she accepts — Sally could not write to her until then. |
| D26 | **The app's agent creates a chat's orgTree node and its grants, and each person in the chat holds `write`** (Claude, 2026-12-22) (was Q3). The agent holds `admin` on a node above every chat, so it needs no permission that skips the tree's check (ADR-025). | The Star's own system principal — it may not do work that a person asked for. `admin` for each person — anyone in a chat could then add a person to its old posts. |
| D27 | **Each chat runs one turn at a time, and chats do not wait for each other** (Claude, 2026-12-22) (was Q4). The Galaxy keeps one record of the turn in progress, since it has one chat. A Star keeps one for each chat. | One turn at a time in a Star — Sam would wait for Sally's. |
| D28 | **Studio's agent adds the agent to an app that lacks one, and nothing is built to convert an app** (Claude, 2026-12-22) (was Q6). Studio's guidance tells it that every app has the agent, so it adds the chat on its next turn there. The wipe (RM50) removes every app made before this task, so few will need it. | Code that changes an existing app's source — it would have almost no app to run on. |
| D29 | **A turn sends the newest posts of the chat, up to a limit, and the agent can look up older ones** (Claude, 2026-12-22) (was Q7). A post is a resource, so the tools it reads the app's data with read old posts too. A person's lasting facts are in their Profile, and do not depend on the limit (D16). So this task does not wait for RM26. | The whole chat on every turn, as Studio does — a chat that never ends would cost more each week, and at last would not fit the model. RM26 first — it is a design of its own. |
| D30 | **A tag is matched by its text, and a post stores nothing for it** (Claude, 2026-12-22) (was Q9). RM6 matches the same way. Completion, once it is built, can add the person's id as an optional field. | The person's id on each post now — without completion, nobody chooses which Sam they mean. |
| D31 | **The Profile takes a note only from a call that a mesh node started** (Claude, 2026-12-22) (was Q14). A page and the agent carry the same person's claims, and `callChain` says which of them started the call. The Gateway builds a page's `callChain` from its connection, so a page cannot claim to be a Star. | `@rawRpc()`-decorated methods on the Profile (Claude) — such a call carries no claims, so the Star would have to say whose notes it means. A check for the agent in `act` — ADR-016 forbids deciding access from it. |
| D32 | **A Star asks for the guidance at the start of each turn** (Larry, 2026-12-22) (was Q1). It is one `lmz.call` to the Galaxy, with the query a subscription would use. | A subscription — each change would wake every Star of the app, and a Star uses the guidance only during a turn. It is a small addition around the same query if something needs it later. |
| D33 | **The guidance is a filesystem of resources, one for each file, found by a `path` field** (Larry, 2026-12-22). The same field suits a `uriTemplate`, so this is a working case for his MCP work with the Filesystems working group. The mapping itself is in RM70 (Larry) (was Q22). `path` has an index: it costs one more row on each write, and the guidance is rarely written (Claude). | One resource that holds all of the guidance (Claude) — nothing could ask for one skill, or follow it. The path as the resource's id (Claude) — a renamed file would become a different resource (ADR-010). |
| D34 | **Anyone with passage into the Galaxy may read the agent's files, and anyone who can post in Studio's chat may write them** (Larry, 2026-12-22) (was Q5). They have an orgTree node of their own inside the chat, which grants `read` to `anyone` (Larry). So a determined member of the app could read the files. The node is beneath `messages`, where a collaborator holds `write` (Claude). | A node beside `chat` (Larry), or directly beneath it (Claude) — a collaborator holds no `write` at either, so each invite would need one more grant. An entry on the Galaxy that admits only its Stars (Claude) — it hides the files, and adds an access check beside the tree's. |
| D35 | **The type is `_AgentsFile`** (Larry, 2026-12-22), after `AGENTS.md`. | `_StarStandingGuidance` (Larry) — standing guidance also takes in vision docs and ADRs, and that it is for a Star can be assumed. `_DotAgentsFile` (Larry) — these files have no `.agents` folder (Claude). |
| D36 | **The app's agent is `agent:acme.groceries` everywhere** (Claude, 2026-12-22) (part of Q8). That is its `sub` in each Star's orgTree and the `profileId` of its Profile, as `agent:lumenize` is both for Studio's agent. A page or a Star works it out from the app it belongs to, and a record of what the agent did says which app's agent it was. | One `sub` for every app, with a `profileId` that names the app — two ids where one does. The agent's own name in either — a name can change, and a key cannot (ADR-010). |
| D37 | **A scope admin of the app may change its agent's name and picture** (Larry, 2026-12-22) (was Q8). The Profile judges the claims of the person who asked. It asks the Registry which scopes the Profile's person has joined, and an agent has joined none. So a Profile whose id starts with `agent:` gets a rule of its own, which looks at the scope in the caller's claims (Larry). DI16 has the rule, and ADR-012 is amended for it. | Anyone who can post in Studio's chat (Claude) — the Galaxy would have to write as the agent itself, whose claims never leave its mesh node, or go around the Profile's check with a `@rawRpc()`-decorated method. |
| D39 | **Studio's agent changes the agent's files with the resource tools this task builds for the app's agent** (Larry, 2026-12-22) (was Q17). One set of tools then serves both agents, and deleting a file needs nothing new. Studio's agent can then also change the app's name, picture and description, which are the app's `_About` resource. None of its tools can today (Claude). DI6 has the details, which are Claude's. | Studio's file tools under a reserved folder, `.app-agent/` (Claude) — each would learn a second place to look, and serve only these files. Tools of its own for these files (Claude) — a third set to choose from. |
| D40 | **A turn's rounds sit above the chats, where no person holds a grant, and the stream leaves out the model's reasoning** (Claude, 2026-12-22). Both hold what the agent read under one person's claims. | Where everyone in the chat can read them, as Studio has them beneath `chat` — Sam would read everything the agent read for Sally. |
| D41 | **The agent invites a person into the Star first, and opens the chat with the `sub` the answer names** (Claude, 2026-12-22). A chat is found by its people, and until then the Star does not know Sue's `sub`. | The plane's `invite`, which gives a grant on a node as it invites — the chat would have to exist before its people were known. If Sue were a member who already had a chat with Sally, a second one would be made. |
| D42 | **The Star hands the plane the node above the chats, and the plane writes it** (Claude, 2026-12-22). | The app's `onNewOntologyVersion` hook, as the roadmap suggests — a model writes that code, and could leave the node out. The Star's `onStart` — a wipe rebuilds the tree with no start. A rule in the plane about Stars — the plane serves any host, and does not know what a Star is. |
| D43 | **The settings the Star acts on are fields of a type** (Claude, 2026-12-22). A value of the wrong kind is refused as Studio's agent writes it (ADR-001). | Fields at the head of `AGENTS.md`, as a skill's file has its name and description — a mistake in one would go unnoticed, and the agent would just never speak first. |
| D44 | **A page opens a chat by naming its people, in one call to the Star** (Claude, 2026-12-22). | The page creating the node — it needs `write` above every chat (B4). An id worked out from the people's ids — an id is random, and says nothing about what it names (ADR-010). |
| D45 | **A post and a round are platform types, `_ChatMessage` and `_ChatRound`** (Claude, 2026-12-22). D67 has Studio's chat use them too. | `Message` and `Round` in each app's ontology — an app may well have a `Message` of its own, and a model that writes the ontology could change ours. |
| D46 | **D7's tools are joined by ones that open a chat, find people, keep notes and open a file** (Claude, 2026-12-22). G2, G3, G6 and G13 each need one. | A rule in the Star that opens the chat when it sees a refusal — whether to ask Sam, and what to say to him, is what a model is for. |
| D47 | **`AppChat` ships in `@lumenize/ui`, and the app's `App.vue` places it** (Claude, 2026-12-22). An app gets our fixes at its next build. The seeded `App.vue` holds it already, so a new app has the chat before Studio's agent has written a page. | A copy of the component in the scaffold — the model could change it, and an app built before a fix would keep the fault. Mounted by `main.ts` over every page — the layout is the user-developer's. |
| D48 | **The agent speaks first only in a chat with one person** (Claude, 2026-12-22). | In any chat — it would speak to Sam because Sally came back. |
| D49 | **The Star takes waiting posts in the order they came** (Claude, 2026-12-22). | Studio's step where the model picks the next post — here the rule in D12 has decided already, and the order is what lets one moment say which posts are settled. |
| D51 | **What a turn asks of the Galaxy goes out together, under the claims on the post** (Claude, 2026-12-22). | The settings first, and the files only for a post that gets a turn — every turn would wait twice, to save one query on the posts the agent passes over. The Star's system principal — a person asked for this work. |
| D52 | **The agent's Profile is written when the app is created** (Claude, 2026-12-22). | A Profile that answers "Agent" until someone names it — it keeps no list of who subscribed before its first write, so an open page would miss the new name. |
| D53 | **`client.chats` is a door of the Star's own** (Claude, 2026-12-22). | The plane's `resources` door — a Galaxy and a Universe have that one too, and neither holds an app's chats. |
| D54 | **A person's yes in the chat is enough for the agent to tell the others there what that person's data holds** (Larry, 2026-12-22) (was Q18). `docs/vision/auth.md` wanted a yes given through a control before the first call that discloses tenant data, and no longer does. | A button on the agent's question (Claude) — it would stop Sally's "when Sam next posts, say what is on his list". It would also put a button on many ordinary answers in a shared chat. |
| D55 | **`chats` sits beneath the root, and Studio's guidance steers grants away from the root** (Larry, 2026-12-22) (was Q19). The worry about such a grant is general, since it covers everything in the app, and the chats are where it showed up. An app grants the root only when nothing else serves it and that has been weighed. Designing who may see what is hard. Larry expects Studio's agent to get it wrong at times and the user-developer to miss it, so this is ours to watch and improve. | Beside the root, as a node with no parent (Claude) — no grant at the root could open a chat, but a tree would have two tops, and a query at the root would leave the chats out. Forbidding a grant at the root — an app that one person builds for themself can hang everything off it. |
| D56 | **The turn code is shared first, and split wherever sharing does not hold** (Larry, 2026-12-22) (was Q20). An app's agent has no build, and the build is a fundamental part of Studio's. So Larry expects that some of it may have to split, in the build, in testing or later. DI22 has the signs. | A copy for the Star from the start (Claude) — each fix to a restart or a deadline would be made twice, where a mistake leaves a person waiting for a reply that never comes. |
| D57 | **G16 and G17 are built last** (Claude, 2026-12-22) (was Q21). Nothing else rests on the suggestions, or on the agent speaking first. If the build runs long, they are what Larry could choose to leave for later. | Built with the rest of a turn (Claude) — they would hold up what does rest on it. |
| D58 | **Telling Studio's agent to build fewer views is a row of its own, RM397, right after this one and before the first invite** (Larry, 2026-12-22) (was Q23). It calls for an experiment with people, and nobody has used an app's agent yet. | In this task (Claude) — every app would start that way on guidance nobody has tried, while RM360's experiments change the same guidance. In fast-follow (Claude) — Larry wants it in the first round. |
| D60 | **`_AgentSettings` exists from the start, at a fixed id** (Claude, 2026-12-22). | Created when the user-developer first decides something — two turns could each create one, and the Star would have to choose. |
| D61 | **A note that an app's code planted is accepted, since it can be seen and removed** (Larry, 2026-12-22) (was Q24). The post that asked for it is in the person's chat, and the note names the app. RM293 asked for the notes to be closed to an app's page, and DI15 closes them to its direct calls. | An agent is sent only the notes its own app wrote (Claude) — nothing planted would be sent to another app's agent, but Sally would tell each app about her allergy again, which G13 and D16 avoid. The notes left open to a page, as today (Claude) — a page could read and write them with nothing in any chat to show it. |
| D62 | **The classifier is Clef 2** (Larry, 2026-12-22), if it is the successor to Clef. It is: Cloudflare [calls it the second generation of Clef](https://developers.cloudflare.com/changelog/post/2026-12-11-clef-2-workers-ai/), keeps the API and the price, and says how to move over. Measured deployed the same day on 114 posts we wrote, it missed 4 of 57 meant for the agent, and had the agent answer 1 of 57 between people. A call took about 85 ms. | Clef, which RM6 names — Clef 2 replaces it. Clef-flash (Claude) — a smaller and cheaper model, but each call to Clef 2 is already about a two-hundredth of a cent. |
| D63 | **Sally is back when she joins the tree's roster** (Larry, 2026-12-22). | The list of subscriptions her page sends (Claude) — a page sends all of it after each commit it hears of, to ask what changed. So Sam's change would spend Sally's greeting while she is away. A mark on the list a page sends after it connects (Claude) — it adds to what crosses the wire what the roster already says. The roster of her chat's posts (Claude) — an app that keeps the chat behind a button would never have an agent that speaks first, and nobody would know why. |
| D64 | **A page that has gone leaves every roster on its node when its grace period ends** (Claude, 2026-12-22). `api-reference.md` says that a roster is who subscribes right now, so today's is a bug (Larry). `ClientGateway` keeps the page's connection, and calls a new hook of its node's when the grace period ends. No lifecycle method a node has does this: `onStart` runs when the node starts, and an alarm would be a write at every close. | Only when a send fails, as today — nothing is sent through a quiet night, so Sally never leaves. As soon as the connection closes — each reload would take her off and put her back. |
| D65 | **The node above every chat is `chats`, and code names it `APP_CHATS_NODE_ID`** (Larry named the node, 2026-12-23). The constant is Claude's. It has `APP_` because Studio's own `CHAT_NODE_ID` would be one letter away. An app that wants a node of its own called `chats` puts it somewhere other than right beneath the root, and the wipe (RM50) clears any Star that has one there already. | `agent-chats` (Claude) — a chat may have its agent turned off some day. |
| D66 | **A page may create a post, and never change or delete one, because the post's type lists `create` alone** (Claude, 2026-12-23). `PLATFORM_RESOURCE_TYPES` already holds such a list for each platform type, and the plane already checks it. Studio's chat gets the same refusal by using the same type (D67). | A `write-once` permission in the orgTree (Larry) — people may want to edit their own posts some day. A node for each post, as row RM57 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md) has it — the tree that every page loads would grow with every post. |
| D67 | **Studio's chat uses `_ChatMessage` and `_ChatRound` too, and what a turn came to is a type of its own** (Larry, 2026-12-23). He agreed to the name `TurnSummary`. That the move comes first in the build is Claude's. | Studio keeps `Message` and `Round`, because a `Message` holds what a build did (Claude, D45 until this date) — there would be two types for one thing for good, and the code for an edited post would stay. A setting for whether `thought` is kept (Larry, if losing it would cost us the analysis) — the rounds hold the same reasoning, always and in more detail. A build's fields on `_ChatMessage` (Claude) — every app's posts would have them, and no app's agent builds. The list of ops that row RM398 of [roadmap-backlog.md](roadmap-backlog.md) would let any type have (Claude) — it would refuse the edit, and leave the two types. |
| D68 | **Studio's agent reads the rounds of the app's agent in `.dev`, to help improve its guidance** (Larry, 2026-12-23). That it does so through a tab is Claude's. | A tool on the Galaxy that reads the Star (Claude) — a collaborator's claims on the Galaxy give no way into the Star, and a tab has one already. |
| D69 | **An ask that has not answered after a few seconds counts as failed** (Claude, 2026-12-23). | Leaving it to the turn's own deadline — Sally would wait 14 minutes because a Profile restarted. |
| D70 | **Mesh gains a call that takes a list, and this task builds it** (Larry, 2026-12-23) (was Q25). The start of a turn and `find_people` both need it. The name `lmz.callAll` is Claude's. | `lmz.calls` (Larry) — one letter away from `lmz.call`. The Star's own code, and Mesh later (Claude) — it needs the same storage and alarm, and would be replaced. One call after another (Claude) — each still needs the alarm, and `find_people` could take a second or more in a Star of 100 people. |
| D71 | **The handler of `lmz.callAll` never has claims to read** (Claude, 2026-12-23). | The claims of whichever answer came last — the handler would work until the first timeout, and then throw. The caller's claims, stored with the list — a node acts from claims it stored in one way alone, from the record of a post or another write (ADR-025). |
