# Every app includes an agent

**Status:** Pass 0.5, written on 2026-12-22. It holds the objective, the goals and the decisions Larry made while they were drafted. It has no design intent and no phases yet. It builds row RM29 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), before the first invite. Larry reads the objective and the goals next, and Pass 1 is written once they are settled.

## Conventions

Each list item carries an ID: `G` for a goal, `D` for a decision and `Q` for an open question. Each series is numbered in the order its items were raised, and a number is never reused. So D3 is the third decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Every app a user-developer builds has a chat, and the agent in it reads and writes the app's data as the person who asked.**

The examples below use a grocery app at `acme.groceries`, whose `.dev` Star has the personas Sally and Sam.

In the app:

1. **A person opens the app's chat and posts.** Sally types "add bananas to this week's list". Her first post creates her chat. Nothing is stored for a person who never posts.
2. **The agent answers as itself, and acts as her.** It posts as `agent:lumenize`. Each of its tool calls runs under the claims recorded on Sally's post, so it reads and writes what Sally can and nothing more. <!-- I don't want to use agent:lumenize for this. That's just for Studio. We need to have a config option for the app to give a name to its agent and aliases/mispellings for tags. @agent with label "Agent" should always be an alias and the original default one. For Gigi's Almanac, we'd want it to be @gigi with label "Gigi" and we'd want it to have a Profile (like I think it does for Studio today). If the user tags the agent explicitly, the agent should always respond. If there is only one end-user in the chat, it should always respond. If it's multi-person and the message tags another person, the agent should probably not respond but for all multi-user chat messages, it should consider whether or not to respond similar to how the Studio is supposed to work today (untested) -->
3. **A refusal is an answer.** Sally asks what is on Sam's private list. The agent tells her she cannot read it, and quotes nothing from it.  <!-- To follow our guiding principles, the agent should never just say "no". It should always try to give a path forward. In this instance, it could offer to send an email to Sam askin him to share it with her. Alternatively, it could offer to invite Sam to the chat where he can authorize it. That gets a bit tricky though because that chat will not have the request, so the agent would have to bridge the gap and make the first post after Sam is added repeating the request and asking for his approval. -->
4. **A chat is the people in it.** Sally adds Sam. That opens the chat of Sally and Sam, which is a different chat, and Sam sees nothing Sally said before. The agent is in every chat.
5. **The agent sees a picture.** Sally attaches a photo of a receipt, and the agent reads it as Studio's agent reads one. Asked about a recipe that holds a photo, it can open that photo too. <!-- The agent can decide to add the image to the app's resources (and the global R2) if that's the reason for the upload -->
6. **The agent invites a person when asked.** Sally says "add my sister, sue@example.com". If Sue is not yet a member of the Star, she is invited to it. Either way a chat with Sue in it opens.  <!-- This is probably a later feature but it would be really nice if we could provide auto-complete for tagging someone and even convert an email to a tag live in the text box. -->

In Studio:

7. **The user-developer says how the app's agent should behave.** Jennifer tells Studio's agent "it should suggest what is in season". Studio's agent shows her the guidance and changes it. The app's agent follows it on its next turn, in every Star of the app, with no build and no publish.  <!-- This can be really simple at first where the agent only shows her in the chat window. Later we may want to have file preview, then even later, comment and edit features. However, for this task we may want to add generic markdown support for rendering messages that have already been posted and instruct all of the agents to use markdown. That way something like this could be a blockquote. Thoughts? -->

## Goals

- **G1. A person asks in the app's chat and the agent does it.** It reads, queries and writes the app's resources under the claims on the person's post. Its answer streams in as Studio's does.
- **G2. The agent is refused what the person is refused,** and its answer says so.
- **G3. A chat belongs to its participants.** A chat is created on its first post. Its orgTree node grants exactly its participants and the agent. Adding a person opens another chat, with none of the first chat's posts.
- **G4. The agent's guidance is data the user-developer shapes in Studio.** Studio's agent writes it as resources on the Galaxy. Each Star of the app holds a copy that follows the Galaxy's. No page receives it.
- **G5. The agent sees pictures as Studio's agent does:** one attached to a post, and one stored on a resource it reads.
- **G6. The agent invites a person to a chat when asked,** and to the Star first when the person is not yet a member.
- **G7. Every new app has the agent, and an existing app gains it at its next build.** Studio's agent resists removing it, as [roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *RM29: Every app includes an agent* says.
- **G8. The app's chat and Studio's chat are built from the same components,** and each keeps its own permission model. Studio's chat behaves as it does today.
- **G9. Each of G1 to G6 is driven by a `/live` scenario in a `.dev` Star, as personas.** A tenant Star is checked when fast-follow's RM5 serves one. Nothing here is built for `.dev` only.
- **G10. `website/docs/nebula` says what an app's agent does, and under whose claims.**

## Beyond this task

- **Recent chats, and a named group.** The page lists the chats a person is in, most recent first. A group's name is its orgTree node's label (D2).
- **Changing the orgTree in chat,** such as "share my holiday list with Sam". The agent's tools here are resources and `invite` (D7).
- **Voice,** which `docs/vision/agent-first-ui.md` § *A grocery list app* shows.
- **An agent that speaks first, a long chat compacted, and the wake check.** Each keeps its own row in [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **A name and a picture for the app's agent.**
- **Moving the agent under the app's avatar menu,** which Studio's agent proposes when asked to remove it.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **A chat is identified by its participants, and is created on its first post** (Larry, 2026-12-22). Adding a person opens a different chat, and the new person sees none of the old posts. The agent is in every chat. | One shared chat per Star, as Studio has — every answer would show a tenant's data to people who may not read it. One chat per person — it has no way to talk with someone else in the room. |
| D2 | **A group's name is its orgTree node's label** (Larry, 2026-12-22). Every member of the Star can read a label, by ADR-008. The page shows a person only the chats they are in, and Larry accepts that a determined member could find another chat's name. | A resource under the chat's node, read only by its participants — a type and a query for a name that is nearly always harmless. |
| D3 | **Studio's chat and an app's chat are two implementations, composed from shared components** (Larry, 2026-12-22). The permission models differ too much for one to serve both. A collaborator invited to Studio's chat reads its whole history, and a person added to an app's chat reads none. `runCodegenLoop`, `model-stream.ts`, `turn-heartbeat.ts`, `turn-liveness.ts` and `MessageInput.vue` already know nothing of either model. This replaces the roadmap's 2026-12-04 wording, that Studio's chat splits into a core. | One core that the Galaxy also moves onto — it would have to abstract the permission model, which is what differs. |
| D4 | **The agent's guidance is data, not source** (Larry, 2026-12-22). It is resources on the Galaxy, which Studio's agent writes. A Star subscribes to them, and no page does. It is also a working case of the agent guidance Larry's MCP work is for. | A file in the app's source, carried to the Star with its ontology row — it would change only with a build, and for a tenant only with a publish. |
| D5 | **Every Star follows the guidance live** (Larry, 2026-12-22). Changing how the agent behaves needs no publish, which is a reason for D4. | A tenant Star reads the version pinned at its publish — a change of wording would wait for a publish. |
| D6 | **The agent sees pictures the way Studio's agent does,** through the `_File` and R2 storage the files task built (Larry, 2026-12-22). | — |
| D7 | **The agent's tools are reading and writing resources, and `invite`** (Larry, 2026-12-22). More are added later. The Registry already answers whether an invitee is a member: its invite returns `already-member`, and `invite-entry.ts` picks the `invite-existing` letter. So the Star does not work it out from its orgTree. | The whole `resources` door, orgTree changes included — Larry chose the smaller set to start. |
| D8 | **The app's agent runs on Studio's default model, through the same lane** (Claude, 2026-12-22). This task meters nothing per tenant. | — |
| D9 | **The row's Gate is `data`** (Claude, 2026-12-22). The task adds platform types to the Galaxy and to every Star, so it lands before the wipe. | — |

## Open questions

- **Q1. How large is a mesh node as a subscriber?** A subscriber today is a tab: the subscriptions table's column is `clientAddress`, and every update leaves through one `lmz.broadcast` to tabs. D4 needs a Star to subscribe to a resource on its Galaxy. Pass 1 sizes it first. If it is large, the first version has the Star ask on wake, with the subscription following.
- **Q2. What identifies a participant who has been invited and has not yet accepted?** D1 needs every participant named when the chat is created.
- **Q3. Which principal creates a chat's orgTree node and writes its grants?** A member holds no permission to create a node and grant others on it.
- **Q4. How many turns run at once in a Star?** The Galaxy runs one turn at a time. A Star has many chats, and a turn in one should not wait for a turn in another.
- **Q5. Who may read the guidance on the Galaxy, and as which principal does a Star read it?**
- **Q6. How does an existing app gain the agent at its next build?**
- **Q7. Does one chat per set of people need compaction sooner?** A person alone with the agent has one chat that never ends, and RM26 is in [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
