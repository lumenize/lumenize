# Every app includes an agent

**Status:** Pass 0.5, written on 2026-12-22. It holds the objective, the goals and the decisions made while they were drafted. It has no design intent and no phases yet. It builds row RM29 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), before the first invite. Larry has read the Objective, and his notes on it are worked into every section. He reads from § *Goals* next, and Pass 1 is written once the goals are settled. G4 and G11 also build row RM2 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md), so Pass 1 adds `rm2-` to this file's name.

## Conventions

Each list item carries an ID: `G` for a goal, `D` for a decision and `Q` for an open question. Each series is numbered in the order its items were raised, and a number is never reused. So D3 is the third decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Every app a user-developer builds has a chat, and the agent in it reads and writes the app's data as the person who asked.**

The examples below use a grocery app at `acme.groceries`, whose `.dev` Star has the personas Sally and Sam.

In the app:

1. **A person opens the app's chat and posts.** Sally types "add bananas to this week's list". Her first post creates her chat. Nothing is stored for a person who never posts.
2. **The agent has the app's own name for it, and acts as the person who asked.** An app that names none has "Agent", tagged as `@agent`. Gigi's Almanac would name its agent "Gigi", tagged as `@gigi`, and `@agent` still works there. The agent has a Profile, so its name and picture show beside its posts as a person's do. Each of its tool calls runs under the claims recorded on Sally's post, so it reads and writes what Sally can and nothing more.
3. **A chat is the people in it.** Sally adds Sam. That opens the chat of Sally and Sam, which is a different chat, and Sam sees nothing Sally said before. The agent is in every chat.
4. **The agent answers when it is spoken to.** It answers every post that tags it, and every post in a chat with one person in it. In the chat of Sally and Sam it considers each post, and it usually leaves "@sam can you stop for milk?" to Sam.
5. **A refusal comes with a way forward.** Sally asks what is on Sam's private list. The agent tells her she cannot read it, and quotes nothing from it. It can see that Sam holds the grant there, since every member may read who holds one (ADR-008). So it offers to ask him, and she says yes. It opens the chat of Sally and Sam, and its first post there repeats her request and asks for his approval. Sam answers yes. The agent then reads the list under the claims on Sam's post, and tells Sally what is on it.
6. **The agent sees a picture, and keeps it where it belongs.** Sally attaches a photo of a receipt, and the agent reads it as Studio's agent reads one. Asked about a recipe that holds a photo, it can open that photo too. When she posts a photo "for the cobbler recipe", it adds the photo to that recipe.
7. **The agent invites a person when asked.** Sally says "add my sister, sue@example.com". If Sue is not yet a member of the Star, she is invited to it. Either way a chat with Sue in it opens.
8. **The agent remembers what a person tells it about themselves.** Sally says "I'm allergic to peanuts". The agent says it has noted that, and suggests no satay next week. She can ask what it has noted, and have a note removed.

In Studio:

9. **The user-developer says how the app's agent should behave.** Jennifer tells Studio's agent "it should suggest what is in season". Studio's agent shows her the guidance in the chat, as a quoted block, and changes it. The app's agent follows it on its next turn, in every Star of the app, with no build and no publish. She names the agent the same way.

## Goals

- **G1. A person asks in the app's chat and the agent does it.** It reads, queries and writes the app's resources under the claims on the person's post. Its answer streams in as Studio's does.
- **G2. The agent is refused what the person is refused, and offers a way forward.** It says who can approve the request, and offers to ask them in a chat with both people in it. The approval is that person's own post, so the agent then acts under their claims.
- **G3. A chat belongs to its participants.** A chat is created on its first post. Its orgTree node grants exactly its participants and the agent. Adding a person opens another chat, with none of the first chat's posts. The agent may write the first post there.
- **G4. The agent's guidance is data the user-developer shapes in Studio.** Studio's agent writes it as resources on the Galaxy. Each Star of the app holds a copy that follows the Galaxy's. No page of the app receives it. What every app's agent is told, such as offering a way forward, is ours and ships with the platform.
- **G5. The agent sees pictures as Studio's agent does:** one attached to a post, and one stored on a resource it reads. It adds a posted picture to a resource when that is why the person posted it.
- **G6. The agent invites a person to a chat when asked,** and to the Star first when the person is not yet a member.
- **G7. Every new app has the agent, and an existing app gains it at its next build.** Studio's agent resists removing it, as [roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *RM29: Every app includes an agent* says.
- **G8. The app's chat and Studio's chat are built from the same components,** and each keeps its own permission model. G14 is the one change to how Studio's chat behaves.
- **G9. Each of G1 to G6, and G11 to G14, is driven by a `/live` scenario in a `.dev` Star, as personas.** A tenant Star is checked when fast-follow's RM5 serves one. Nothing here is built for `.dev` only.
- **G10. `website/docs/nebula` says what an app's agent does, and under whose claims.**
- **G11. The user-developer names the app's agent in Studio.** The agent has a name, a picture and its tags, with common misspellings among them. `@agent` is always one of the tags, and an app that names nothing has an agent called "Agent".
- **G12. The agent answers the posts meant for it.** It always answers a post that tags it, and every post in a chat with one person. With more people in the chat it considers each post, and a tag of someone else counts against answering.
- **G13. The agent remembers what a person tells it about themselves,** and says so when it writes a note. Each turn starts with the notes of the person whose post it took up, and nobody else's. The person can read them and remove them.
- **G14. Both chats show a posted message as Markdown,** and both agents are told to write it. A reply that is still streaming shows as it does today.

## Beyond this task

- **Recent chats, and a named group.** The page lists the chats a person is in, most recent first. A group's name is its orgTree node's label (D2). Q12 asks whether a plain list comes in now.
- **Changing the orgTree in chat,** such as "share my holiday list with Sam from now on". The agent's tools here are resources and `invite` (D7), and Q13 asks about this one case.
- **An email the agent sends for a person,** such as Sally's request to Sam. An app has mail of its own once RM370 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) is built.
- **Completing a tag as it is typed,** and turning a typed email address into a tag.
- **A preview of the guidance in Studio,** and after it comments and edits there.
- **Voice,** which `docs/vision/agent-first-ui.md` § *A grocery list app* shows.
- **An agent that speaks first, a long chat compacted, and the wake check.** Each keeps its own row in [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **Moving the agent under the app's avatar menu,** which Studio's agent proposes when asked to remove it.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **A chat is identified by its participants, and is created on its first post** (Larry, 2026-12-22). Adding a person opens a different chat, and the new person sees none of the old posts. The agent is in every chat. | One shared chat per Star, as Studio has — every answer would show a tenant's data to people who may not read it. One chat per person — it has no way to talk with someone else in the room. |
| D2 | **A group's name is its orgTree node's label** (Larry, 2026-12-22). Every member of the Star can read a label, by ADR-008. The page shows a person only the chats they are in, and Larry accepts that a determined member could find another chat's name. | A resource under the chat's node, read only by its participants — a type and a query for a name that is nearly always harmless. |
| D3 | **Studio's chat and an app's chat are two implementations, composed from shared components** (Larry, 2026-12-22). The permission models differ too much for one to serve both. A collaborator invited to Studio's chat reads its whole history, and a person added to an app's chat reads none. `runCodegenLoop`, `model-stream.ts`, `turn-heartbeat.ts`, `turn-liveness.ts` and `MessageInput.vue` already know nothing of either model. The rule for when the agent answers (D12) and the Markdown a message shows (D14) join them. This replaces the roadmap's 2026-12-04 wording, that Studio's chat splits into a core. | One core that the Galaxy also moves onto — it would have to abstract the permission model, which is what differs. |
| D4 | **The agent's guidance is data, not source** (Larry, 2026-12-22). It is resources on the Galaxy, which Studio's agent writes. A Star subscribes to them, and no page does. It is also a working case of the agent guidance Larry's MCP work is for. | A file in the app's source, carried to the Star with its ontology row — it would change only with a build, and for a tenant only with a publish. The tone in the app's `docs/vision.md`, as RM2 has it — that is source too. |
| D5 | **Every Star follows the guidance live** (Larry, 2026-12-22). Changing how the agent behaves needs no publish, which is a reason for D4. | A tenant Star reads the version pinned at its publish — a change of wording would wait for a publish. |
| D6 | **The agent sees pictures the way Studio's agent does,** through the `_File` and R2 storage the files task built (Larry, 2026-12-22). It may also add a posted picture to a resource (Larry, 2026-12-22). A file's bytes are stored under the Star's scope, so the resource takes the post's `_File` value and no bytes move. | — |
| D7 | **The agent's tools are reading and writing resources, and `invite`** (Larry, 2026-12-22). More are added later. The Registry already answers whether an invitee is a member: its invite returns `already-member`, and `invite-entry.ts` picks the `invite-existing` letter. So the Star does not work it out from its orgTree. | The whole `resources` door, orgTree changes included — Larry chose the smaller set to start. |
| D8 | **The app's agent runs on Studio's default model, through the same lane** (Claude, 2026-12-22). This task meters nothing per tenant. | — |
| D9 | **The row's Gate is `data`** (Claude, 2026-12-22). The task adds platform types to the Galaxy and to every Star, so it lands before the wipe. | — |
| D10 | **The app's agent has a name of its own, and is "Agent" until the app gives it one** (Larry, 2026-12-22). `@agent` always works, and the app lists its other tags, misspellings included. This file says *name*, as a Profile does, because a *label* here is an orgTree node's. | `agent:lumenize` — it is Studio's agent, so every app's agent would show as Lumenize. |
| D11 | **The app's agent has a Profile, which holds its name and picture** (Larry, 2026-12-22). Studio's agent has one, which seeds itself. | The name and picture beside the guidance (Claude) — no page of the app receives the guidance, so they would need a path of their own. |
| D12 | **Whether the agent answers depends on who is tagged and who is in the chat** (Larry, 2026-12-22). RM6 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md) decided nearly the same rule for Studio, and it is not built: Studio's agent answers every post. The rule here counts the people in the chat, where RM6 counts those present, since someone away reads the answer later. It considers a post that tags someone else, where RM6 leaves it alone. Considering is a call to the classifier RM6 chose, Cloudflare's Clef, and a failed call counts as yes. Studio takes the same part up in RM6. | Answer every post, as Studio does — the agent would answer what people say to each other. The agent's own model decides (Claude) — each post between people would cost a turn. |
| D13 | **After a refusal, the agent offers to ask the person who can approve, in a chat with both of them** (Larry, 2026-12-22). That chat holds nothing from the first one, so the agent's first post repeats the request, and nothing else said there. A yes works as it does in Studio's chat: the agent acts under the claims on the post that says it. | A plain "you cannot read that" — it leaves the person nowhere to go. An email that carries the request — Larry named it too, and an app has no mail of its own until RM370. |
| D14 | **Both chats show Markdown** (Larry, 2026-12-22). Studio prints a message as plain text today. With Markdown, the guidance Studio's agent shows is a quoted block, and it needs no view of its own yet. | A panel in Studio for the guidance — it comes later, as a preview, then with comments and edits. |

## Open questions

- **Q1. How large is a mesh node as a subscriber?** A subscriber today is a tab: the subscriptions table's column is `clientAddress`, and every update leaves through one `lmz.broadcast` to tabs. D4 needs a Star to subscribe to a resource on its Galaxy. Pass 1 sizes it first. If it is large, the first version has the Star ask on wake, with the subscription following.
- **Q2. What identifies a participant who has been invited and has not yet accepted?** D1 needs every participant named when the chat is created.
- **Q3. Which principal creates a chat's orgTree node and writes its grants?** A member holds no permission to create a node and grant others on it.
- **Q4. How many turns run at once in a Star?** The Galaxy runs one turn at a time. A Star has many chats, and a turn in one should not wait for a turn in another.
- **Q5. Who may read the guidance on the Galaxy, and as which principal does a Star read it?**
- **Q6. How does an existing app gain the agent at its next build?**
- **Q7. Does one chat per set of people need compaction sooner?** A person alone with the agent has one chat that never ends, and RM26 is in [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **Q8. What are the app agent's `sub` and `profileId`, and who may write its Profile?** Mesh accepts an agent principal of the form `agent:name`, and uses it for both. A grant is local to one Star, but a Profile is global, so its id has to say which app. Recommendation: one `sub` for every app, never the agent's name, because a name can change and a key cannot (ADR-010). The `profileId` then names the app, and an admin of the app may write that Profile. Only we can write Studio's.
- **Q9. What does a post store for a tag?** RM6 matches the typed text against the names of the people in the chat. Two people can be called Sam, and a person can change their name. Recommendation: match the text now, and let the completion under § *Beyond this task* add the person's id later, as an optional field.
- **Q10. What draws the Markdown?** It must set no HTML that a model wrote, and load no picture from another site. Recommendation: a parser that answers tokens, such as `marked`, and a component in `@lumenize/ui` that draws them. It is a new dependency, so it needs Larry's yes.
- **Q11. Where do the agent's notes about a person live?** Larry proposed the Profile's `privateNotes`, which RM293 of [roadmap-backlog.md](roadmap-backlog.md) gives to Studio's agent. Recommendation: in the app's own Star, one resource for each note, on an orgTree node that grants only that person. The Star's admins can read them there, as they can read everything in it.
  - **Most of what an app's agent learns belongs to that app.** RM293 asks whether a note would be fine for a client to read in a different app. A peanut allergy fails that, and the grocery app needs it.
  - **An app's guidance is written by its user-developer.** With the Profile, one company's guidance could have its agent read what another company's agent noted, or leave an instruction for it. RM293 plans to refuse the private notes to every call from a Star for that reason.
  - **The agent runs in the Star,** so it reads the notes from its own storage as each turn starts. A Profile's private notes can be read and cannot be subscribed to.
  - **What the agent is told about writing one.** It writes a note when the person states something lasting about themselves, corrects how it works with them, or asks it to remember. It writes none for what the app already stores, for what someone else says about the person, or for a guess.
  - **The cost:** a person tells each app the same thing once.
- **Q12. How does Sam find the chat Sally opened?** It is a different chat from his own (D1), and the list of a person's chats is under § *Beyond this task*. Without one, G2, G3 and G6 each open a chat its second person never sees. Recommendation: a plain list of the chats a person is in comes into this task, and naming a group stays later.
- **Q13. Does Sam's yes share the list once, or from now on?** Once needs nothing new: the agent reads the list under the claims on Sam's post, and answers. From now on needs a tool that changes a grant, which D7 leaves out. Recommendation: once, with that tool the first one added later.
