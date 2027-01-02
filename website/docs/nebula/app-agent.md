---
title: The app's agent
description: What the agent inside every Nebula app does and under whose claims, how a page shows its chat, what its builders tell it, and how to read back what it did.
---

# The app's agent

Every app has an agent, which the people who use the app talk to in the app's chat. Sally asks it to put bananas on this week's list, and it does. It is the app's own: a grocery app's agent might be called Basil, and it knows what the people who build that app told it. It is not Studio's agent, which builds the app and never talks to the people who use it.

This page says what the agent may do, how a page shows its chat, what its builders tell it, and how to read back what it did.

## Under whose claims

**Everything the agent does is for one post, and runs with the access of the person who wrote it.** Each call it makes is for one post, and is checked against the org tree as a call from that person's own page would be. So Basil can do for Sally what Sally may do, and nothing she may not. When Sally and Sam both ask for something, one turn does both: hers with her access, and his with his.

- **A refusal is Sally's refusal.** When she may not read Sam's list, Basil says so, finds who can grant it, and offers to ask them.
- **It finds people as the chat offers them.** Asked who is here, it lists the people who share something with Sally. After a refusal it looks at the list that refused her, for someone who can say yes.
- **What it writes names them both.** The version of a record that Basil wrote for Sally has her `sub` in `meta.recordedClaims`, with the agent's id, such as `agent:acme.groceries`, in its `act`.
- **What it says is its own.** A post of Basil's has the agent's id as its `sub`.
- **Everyone in a chat reads what it posts there.** In a chat of Sally and Sam, one turn may read what she asked about and what he did, so it shares what one of them may read only when that person asked for it or said yes.
- **Someone who administers the workspace may do everything, and so may the agent when it answers them.**

An app needs no code for any of this, and no check of its own. What the agent may do for a person is what the app's nodes and grants say ([Access control](./access-control.md)).

It can read, write and list the app's records, make a node and change a grant, open a file a record holds, invite someone by email, and post in another chat. It cannot change the app: a new page or a button takes whoever builds it.

## Show the chat: `AppChat`

`AppChat` from `@lumenize/ui` is the whole chat: the person's chats, the posts, the box to write in, and what the agent is doing while it works. A new app starts with this page, in `src/App.vue`:

```vue @check-example('apps/nebula/container/app/src/App.vue')
<script setup lang="ts">
// The page an app starts with: its chat, and nothing else yet. Studio's agent writes the app's own
// page over this one, and keeps the chat in it.
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { AppChat } from '@lumenize/ui';

// The open chat rides the URL, so a shared link opens it and Back returns to the one before.
const readChat = () => new URLSearchParams(location.search).get('chat') ?? undefined;
const chatId = ref(readChat());
watch(chatId, (id) => {
  if (id === readChat()) return; // Back or Forward put it there
  const url = new URL(location.href);
  if (id) url.searchParams.set('chat', id);
  else url.searchParams.delete('chat');
  history.pushState(null, '', url);
});
const onBack = () => { chatId.value = readChat(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));
</script>

<template>
  <main class="mx-auto h-dvh max-w-5xl">
    <AppChat v-model:chat="chatId" />
  </main>
</template>
```

- **It fills the box it is put in,** so give that box a height. It keeps a margin of its own inside the box, so add no padding there.
- **Beside a page it is a column, and on a phone it covers the screen.** One `<aside>` around one `AppChat` is both. A button in the header sets `chatOpen`, and shows below `md:` alone. A Close button inside the `<aside>` does too.
  - Its classes at every width: `md:sticky md:top-0 md:z-auto md:flex md:h-dvh md:w-80 md:shrink-0 md:flex-col md:border-l md:border-base-300 lg:w-96`.
  - With them on a phone: `fixed inset-0 z-40 flex flex-col bg-base-100` while `chatOpen`, and `hidden` otherwise.
- **An app that needs its whole width opens the chat as a panel at every width,** from a button in the header.
- **Never put it under the page.** Nobody scrolls past a list to find it. A column that starts at `lg:` ends up there in Studio's preview, which is narrower than that on most laptops.
- **It shows the person's own chat with the agent until they open another.** `chatId` is the id of the orgTree node of the one that is open, and `undefined` for their own.
- **New chat offers the people who share something with the person:** whoever is granted the same orgTree node, or one above it or beneath it. In a wedding planner's app the bride is offered her groom, her mother and the planner, and nobody from another wedding. An admin of the workspace is offered everyone.
  - When that offers too many or too few, name the node to take the people from: `<AppChat v-model:chat="chatId" :people-from="weddingNodeId" />`. It offers whoever is granted that node, or one above it or beneath it.
  - This decides who is offered, and hides nobody. Every member of a workspace can read its whole org tree, with everyone's names. People who must not know of each other each need a workspace of their own.
- **It takes its look from the app's theme.** It needs `createLumenizeUi({ store })`, which `src/main.ts` installs.
- **Nothing is stored for a person who never posts.** Their page shows an opening line, such as "I'm Basil. What can I do for you?"

## Open a chat with someone: `client.chats.open`

`client.chats.open(others)` resolves with the id of the chat of this person and the people named, each by their `sub`. The agent is in every chat. A page opens one when a person has something to ask somebody, such as access to a list:

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs-app-agent.test.ts')
// Sally asks Sam something, in the chat of the two of them
async function ask(sam: string, content: string) {
  const chat = await client.chats.open([sam]);
  await client.resources.transaction({
    [crypto.randomUUID()]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content } },
  });
  chatId.value = chat;   // the page's `<AppChat v-model:chat="chatId" />` shows it
}
```

- **A repeat answers the same chat,** so a page keeps no id of its own.
- **Sam sees the post when he next opens the app.** He can say yes there, and the agent then tells Sally what she asked for. It makes a grant only where he agreed to access that lasts.
- **The agent answers every post in a chat with one person.** Where there are more, it answers a post that names it, such as `@basil`, and any other that is meant for it.
- **It sees what people post while it works,** before its next step. So Sam can add "No fish." after he asks for five dinners, and the plan has none. One reply then answers both posts, and its `answers` holds the id of each.
- **A page creates a `_ChatMessage` and never changes one.** What someone posted stays as they posted it.

[API reference § Show the refusal, and offer to ask](./api-reference.md#show-the-refusal-and-offer-to-ask) has the whole path, from the refused list to the person to ask.

## What its builders tell it

What an app's agent says and avoids is guidance, held as records on the app's own mesh node. Every workspace of the app follows it from the agent's next turn, with no build and no publish. No page of the app is sent it.

| Record | What it holds |
| --- | --- |
| The `_AgentsFile` whose `path` is `AGENTS.md` | What the agent is sent on every turn: what the app is for, how to talk, what to avoid. |
| An `_AgentsFile` whose `path` is `skills/add-a-recipe/SKILL.md` | One procedure, which the agent opens when a request calls for it. It starts with a `name` and a `description`, and the agent is sent those two on every turn. |
| The one `_AgentSettings` | What a workspace acts on before it calls the model. The next table has its fields. |

Each field of `_AgentSettings` can be left out:

| Field | What it does |
| --- | --- |
| `tags` | The names a post can call the agent by, in lower case: `['basil', 'bazil']`. |
| `openingLine` | What a chat with one person says after "I'm Basil.", above their first post: "Want to plan this week's meals?" |
| `speaksFirstAfterDays` | How many days a chat with one person is quiet before the agent speaks first there. After three with no answer it waits until they post. Left out, it never speaks first. |
| `suggestionChance` | How many of its replies get a suggestion: `0.2` is one in five. Left out, none does. |

**An update writes the whole value,** so read it first, and keep the fields you are not changing.

**What the agent suggests is in its `AGENTS.md`, with when it applies.** The two numbers say only how often, and the agent makes no suggestion that the file doesn't hold:

- **In a quiet chat:** "When you speak first in a quiet chat, suggest one of these: planning the week's meals, or a recipe for something that's in season." It speaks before anybody has asked it for anything, so an idea can't rest on what is on their list. It can offer to look.
- **In some replies:** "In some of your replies, suggest a recipe." `suggestionChance` picks the replies.
- **On a condition, with no number:** "When a fruit has just come into season, say so at the end of a reply about food."

The agent's name and picture are its Profile's, `store.lmz.profiles['agent:acme.groceries']`. Studio's agent sets both.

What it notes about a person is on that person's Profile. The agent is sent it when it answers them, in every chat and every workspace of the app, and no page can read it.

## Read back what it did

Every step of a turn is a `_ChatRound`: what the model wrote, what it thought, and each call with what came back. A round names the post the turn wrote, in `message`, and the posts the model was first shown at that step, in `posts`. Each call names the post it was for, in `messageSnapshot`, and has whose access it ran with, in `claims`. Where the agent spoke first, a call was for nobody's post, and has neither. So when someone says "Basil added the bananas twice", start from Basil's post about bananas. In Studio, this runs in the tab `me`, since whoever builds the app administers its `.dev` workspace and may read every chat there:

```js @check-example('apps/nebula/test/test-apps/baseline/for-docs-app-agent.test.ts')
// run_in_tab tab: "me"
const CHATS = '6bdad68b-6cce-47ed-ba1e-c84fc2e5fcf7'; // APP_CHATS_NODE_ID, the node above every chat
const { snapshots: posts } = await client.resources.queryCurrent({ typeName: '_ChatMessage', nodeId: CHATS, allowScan: true });
// The agent's newest post with a word of what it got wrong
const reply = posts.filter(({ value, meta }) =>
  meta.recordedClaims.sub.startsWith('agent:') && /banana/i.test(value.content)).at(-1);
if (!reply) return posts.slice(-10).map(({ value }) => value.content);
const { snapshots: rounds } = await client.resources.queryCurrent({
  typeName: '_ChatRound', nodeId: CHATS, filter: { 'value.message': reply.resourceId },
});
return { said: reply.value.content, rounds: rounds.map(({ value }) => value) };
```

It answers the turn's rounds in order, shortened here. The model looked for a list by a name that is not quite right, found nothing on it, and added the bananas again:

```js @skip-check
[
  { index: 1, calls: [{
    raw: { function: { name: 'query_resources', arguments: '…"This weeks list"…' } },
    result: { resources: [] } }] },
  { index: 2, reasoning: 'The bananas are not there yet, so I will add them.', calls: [{
    raw: { function: { name: 'write_resources', arguments: '…"Bananas"…' } },
    result: { validFrom: '2026-12-22T18:04:19.000Z' } }] },
]
```

- **A call that was refused, or that a restart cut off, has an `error` in place of a `result`,** in the words the model read. One refused before it ran, or cut off, has no `messageSnapshot` and no `claims`.
- **How a turn ended is in the agent's post.** A turn that ran out of time, or could not call its model, says so there. One where the agent was to speak first leaves no post when it fails.
- **To try a change, ask again as a persona.** Post in the persona's own chat from their tab, with `client.chats.open([])` and a `create` of a `_ChatMessage`. In the same run, look every second or two for the reply, whose `answers` hold your post's id. A turn takes some seconds, and a run ends after 20, so look again in a second run if none has come. Then read its rounds as above.
- **It reads the `.dev` workspace alone.** Somebody who collaborates on the app sees nothing of a workspace that people use. An admin of the app can open that workspace's page, and may read every chat there.
