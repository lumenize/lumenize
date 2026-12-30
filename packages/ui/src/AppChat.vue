<script setup lang="ts">
/**
 * An app's chats, with its agent and with the people in it: `<AppChat v-model:chat="chatId" />`.
 * It fills the box its page puts it in, and keeps its own margin inside it. A person's own chat with the agent shows until another is
 * opened, and `chat` is the id of the orgTree node of the one that was, so a page can keep it in
 * its address. Without `v-model:chat` the component keeps it itself.
 *
 * *New chat* offers the people who share something with this one (`peopleToOffer`). `people-from` is
 * the id of an orgTree node to take them from instead: whoever is granted it, or what is above it or
 * beneath it.
 *
 * It needs the page's store, which `createLumenizeUi` provides, and is written `<script setup>` with
 * no `vapor` so each app's build compiles it as it compiles its own components.
 */
import { computed, inject, reactive, ref, watch } from 'vue';
import {
  AGENT_SETTINGS_ID, answeredPosts, buildOrgTreeView, byMoment, clientOf, deriveParticipants, openingLineOf,
  displayNameOf, peopleToOffer, postsOf, ROOT_NODE_ID,
  type GrantedPerson, type OrgNodes, type StoreEntry, type _File,
} from '@lumenize/resources/frontend';
import type { TurnLine as Line } from '@lumenize/resources/turn-liveness';
import ChatPost from './ChatPost.vue';
import MessageInput from './MessageInput.vue';
import ProfilePicture from './ProfilePicture.vue';
import TurnLine from './TurnLine.vue';
import { agentOn, chatsIn, chatWith, shownOf, type Chat, type StoredChat } from './chat-people';
import { useRunningTurn } from './running-turn';
import { LUMENIZE_STORE } from './store-key';

const openId = defineModel<string>('chat');
const props = defineProps<{ peopleFrom?: string }>();

const store = inject(LUMENIZE_STORE, undefined);
// Plain: only an app wired without `createLumenizeUi` gets here, and Vue logs it, since that app sets no handler.
if (!store) throw new Error('AppChat needs the store createLumenizeUi provides; install it in main.ts');
const client = clientOf(store);
const me: GrantedPerson = { sub: client.claims.sub, profileId: client.claims.profileId };
const agent = agentOn(client.claims.aud);
const agentShown = computed(() => shownOf(store, agent));

// ─── Which chat shows ───────────────────────────────────────────────────────
const tree = computed(() => buildOrgTreeView(store.resources._OrgNode as unknown as OrgNodes | undefined));
const treeRead = computed(() => Object.keys(tree.value.nodes).length > 0);

/** The chats this page made, until the tree it holds has them. */
const made = ref<StoredChat[]>([]);
watch(tree, ({ nodes }) => { made.value = made.value.filter(({ nodeId }) => !nodes[nodeId]); });
const chats = computed(() => new Map([...made.value.map((one): [string, StoredChat] => [one.nodeId, one]), ...chatsIn(tree.value)]));
const storedAs = (key: string): StoredChat | undefined => [...chats.value.values()].find((one) => one.key === key);

/** My chat with the agent, which shows when no other is open. */
const own = chatWith([me]);
/** A chat that was started and has no orgTree node yet. It gets one with its first post or file. */
const starting = ref<Chat>();
watch(openId, () => { starting.value = undefined; });

/** The chat on show. There is none for an address that names no chat. */
const chat = computed((): Chat | undefined => {
  if (openId.value && !starting.value) return chats.value.get(openId.value);
  const one = starting.value ?? own;
  return storedAs(one.key) ?? one;
});
/** Whether the address names no chat. One that was just made reaches this page a moment after its id does, and until then its entry reads `undefined`. */
const missing = computed(() => treeRead.value && !chat.value && store.resources._OrgNode?.[openId.value!] !== undefined);
const chatKey = computed(() => chat.value?.key ?? '');
const othersIn = ({ people }: Chat): GrantedPerson[] => people.filter(({ sub }) => sub !== me.sub);

/** The chats to pick from: my own with the agent, and then mine with others, the newest first. */
const listed = computed((): Chat[] => [own, ...[...chats.value.values()]
  .filter((one) => one.people.some(({ sub }) => sub === me.sub) && othersIn(one).length > 0)
  .sort((a, b) => b.validFrom.localeCompare(a.validFrom))]);
/** Whom a post in this chat may tag: its agent, and everyone else in it who has given a name. */
const toTag = (one: Chat) => [...(agentShown.value.name ? [agentShown.value] : []), ...othersIn(one).filter(({ profileId }) => displayNameOf(store, profileId)).map((person) => shownOf(store, person))];
const nameOf = (one: Chat): string =>
  one.label ?? (othersIn(one).map((person) => shownOf(store, person).name).join(', ') || agentShown.value.name);

const listOpen = ref(false);
function show(nodeId: string | undefined): void {
  starting.value = undefined;
  picking.value = undefined;
  listOpen.value = false;
  openId.value = nodeId;
}

// ─── Starting a chat with others ────────────────────────────────────────────
/** The people ticked in the list, or `undefined` while the list is closed. */
const picking = ref<GrantedPerson[]>();
// An admin of the workspace may hold no grant, and `permissionAt` answers `admin` for them.
const others = computed(() => peopleToOffer(tree.value, { sub: me.sub, dominion: client.resources.permissionAt(ROOT_NODE_ID) === 'admin' }, props.peopleFrom)
  .filter(({ sub }) => sub !== me.sub));
function start(): void {
  const one = chatWith([me, ...picking.value!]);
  const stored = storedAs(one.key);
  show(stored?.nodeId ?? openId.value);
  if (!stored) starting.value = one;
}

/** The id of the chat's orgTree node, which is made here the first time something is stored in it. */
async function nodeFor(one: Chat): Promise<string> {
  // The node the chat had may be gone since, and another made for the same people.
  const stored = one.nodeId && chats.value.has(one.nodeId) ? one.nodeId : storedAs(one.key)?.nodeId;
  if (stored) return stored;
  const nodeId = await client.chats.open(othersIn(one).map(({ sub }) => sub));
  if (!chats.value.has(nodeId)) made.value.push({ ...one, nodeId, validFrom: new Date().toISOString() });
  // The person may have opened another chat while the node was made.
  if (starting.value?.key === one.key) openId.value = nodeId;
  return nodeId;
}

/**
 * The chats this page has shown. Each keeps a text box of its own while another chat shows, so a
 * draft is still there on the way back, and a post whose file is still uploading is still sent. Two
 * orgTree nodes with the same people share a box, which writes to the one on show.
 */
const shownSoFar = ref<Chat[]>([]);
watch(chat, (one) => {
  if (!one) return;
  const at = shownSoFar.value.findIndex(({ key }) => key === one.key);
  shownSoFar.value.splice(at < 0 ? shownSoFar.value.length : at, 1, one);
}, { immediate: true });

// ─── The posts ──────────────────────────────────────────────────────────────
interface Post { content: string; attachments?: _File[]; answers?: string[] }
const query = computed(() => chat.value?.nodeId ? store.queryCurrent(postsOf(chat.value.nodeId)) : undefined);
const thread = computed(() => {
  const byId = store.resources._ChatMessage as Record<string, StoreEntry<Post | undefined>> | undefined;
  return (query.value?.ids ?? []).flatMap((id) => {
    const { value, meta } = byId?.[id] ?? {};
    return value && meta?.recordedClaims ? [{ id, value, validFrom: meta.validFrom, recordedClaims: meta.recordedClaims }] : [];
  }).sort(byMoment);
});

/** What this person sent, which shows until the thread holds it. `to` stays the chat it was sent in while they open another, and `error` is why it was not stored. */
interface Sent { id: string; to: Chat; content: string; attachments: _File[]; error?: string }
const sent = ref<Sent[]>([]);
const onItsWay = computed(() => {
  const stored = new Set(thread.value.map(({ id }) => id));
  return sent.value.filter(({ id, to }) => to.key === chatKey.value && !stored.has(id));
});

const onShow = computed(() => ({
  key: chatKey.value,
  posts: new Set([...thread.value, ...onItsWay.value].map(({ id }) => id)),
  answered: answeredPosts(thread.value.map(({ id, value, recordedClaims }) => ({ id, sub: recordedClaims.sub, answers: value.answers }))),
}));
const { turn, begin } = useRunningTurn(client, () => onShow.value);
function saysOf({ row, step }: Line): string {
  const name = agentShown.value.name || 'The agent';
  switch (row) {
    case 'thinking': return `${name} is thinking…`;
    case 'step': return step!;
    case 'writing': return `${name} is writing…`;
    case 'words': return '';
    case 'slow': return 'This is taking longer than usual';
    case 'failed': return 'No reply came. Post again to ask once more.';
  }
}

/** Store a post, under the id it was sent with, so trying one again never makes a second. */
async function deliver(post: Sent): Promise<void> {
  post.error = undefined;
  try {
    const nodeId = await nodeFor(post.to);
    await client.resources.transaction({
      [post.id]: {
        op: 'create', typeName: '_ChatMessage', nodeId,
        value: { content: post.content, ...(post.attachments.length > 0 ? { attachments: post.attachments } : {}) },
      },
    });
    // The agent answers every post in a chat with one person. In any other it may pass one over.
    if (post.to.people.length === 1 && post.to.key === chatKey.value) begin(post.id);
  } catch (error) {
    post.error = (error as Error).message;
  }
}
function send(to: Chat, { text, attachments }: { text: string; attachments: _File[] }): void {
  const post = reactive<Sent>({ id: crypto.randomUUID(), to, content: text, attachments });
  sent.value.push(post);
  void deliver(post);
}

// ─── The opening line ───────────────────────────────────────────────────────
/** The app's own line, which a page reads once. `undefined` until the Galaxy has answered. */
const settings = ref<{ openingLine?: string }>();
client.at('galaxy').resources.read('_AgentSettings', AGENT_SETTINGS_ID)
  .then((snapshot) => (snapshot?.value ?? {}) as { openingLine?: string }, () => ({}))
  .then((value) => { settings.value = value; });
const opening = computed(() => chat.value?.people.length === 1 && settings.value && agentShown.value.name
  ? openingLineOf(agentShown.value.name, settings.value.openingLine) : undefined);
</script>

<template>
  <section class="@container flex h-full max-h-dvh min-h-80 w-full min-w-0 flex-col p-3" aria-label="Chat" data-testid="app-chat">
    <div class="flex min-h-0 flex-1 gap-4">
      <nav :class="[listOpen ? 'flex' : 'hidden', 'w-full min-w-0 shrink-0 flex-col gap-2 overflow-y-auto @3xl:flex @3xl:w-60 @3xl:border-r @3xl:border-base-300 @3xl:pr-4']" aria-label="Chats">
        <form v-if="picking" class="flex flex-col gap-2" data-testid="people-picker" @submit.prevent="start">
          <p v-if="others.length === 0" class="p-2 text-sm opacity-70">Nobody shares anything with you here yet.</p>
          <label v-for="person in others" :key="person.sub" class="flex cursor-pointer items-center gap-2 rounded-field p-2 hover:bg-base-200" data-testid="person">
            <input v-model="picking" type="checkbox" class="checkbox checkbox-sm" :value="person" />
            <ProfilePicture :shown="shownOf(store, person)" />
            <span class="truncate">{{ shownOf(store, person).name }}</span>
          </label>
          <div class="flex gap-2">
            <button class="btn btn-primary btn-sm" :disabled="picking.length === 0">Open chat</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="picking = undefined">Cancel</button>
          </div>
        </form>
        <template v-else>
          <button
            v-for="one in listed" :key="one.nodeId ?? 'own'" type="button"
            :class="['btn btn-ghost justify-start gap-2 px-2 font-normal', { 'btn-active': one.key === chatKey }]"
            :aria-current="one.key === chatKey ? 'true' : undefined" :data-testid="one === own ? 'own-chat' : 'chat-in-list'"
            @click="show(one.nodeId)"
          >
            <ProfilePicture :shown="shownOf(store, othersIn(one)[0] ?? agent)" />
            <span class="truncate">{{ nameOf(one) }}</span>
          </button>
          <button type="button" class="btn btn-ghost btn-sm border-base-300" data-testid="new-chat" @click="picking = []">New chat</button>
        </template>
      </nav>

      <div :class="[listOpen ? 'hidden' : 'flex', 'min-w-0 flex-1 flex-col gap-2 @3xl:flex']">
        <header class="flex items-center gap-2">
          <button type="button" class="btn btn-ghost btn-sm @3xl:hidden" data-testid="show-chats" @click="listOpen = true">‹ Chats</button>
          <!-- The padding keeps the last letter of a slanted typeface, which `truncate` would cut. -->
          <h2 v-if="chat" class="truncate px-1 py-0.5 font-semibold" data-testid="chat-name">{{ nameOf(chat) }}</h2>
        </header>

        <p v-if="missing" class="p-4 opacity-70" data-testid="no-such-chat">This chat isn't here any more.</p>
        <p v-else-if="!treeRead || !chat" class="p-4 opacity-70" aria-busy="true">Opening the chat…</p>
        <p v-else-if="query?.readError" class="p-4 opacity-70" data-testid="chat-refused">You aren't in this chat, so you can't read it.</p>
        <template v-else>
          <!-- Reversed, so the newest post stays in view as posts come, until the person scrolls up. -->
          <div class="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto" data-testid="chat-thread">
            <div class="flex flex-col gap-2 pb-2">
              <ChatPost v-if="opening" :face="agentShown" :byline="agentShown.name" :content="opening" data-testid="opening-line" />
              <ChatPost
                v-for="{ id, value, validFrom, recordedClaims } in thread" :key="id"
                :face="shownOf(store, deriveParticipants(recordedClaims)[0]!)"
                :byline="deriveParticipants(recordedClaims).map((party) => shownOf(store, party).name).join(' for ')"
                :mine="recordedClaims.sub === me.sub" :content="value.content" :version="{ id, validFrom }" :attachments="value.attachments"
                :read-by="turn?.read.includes(id) ? agentShown.name : undefined"
                data-testid="chat-post" :data-post="id"
              />
              <div v-for="one in onItsWay" :key="one.id" data-testid="post-on-its-way">
                <ChatPost :face="shownOf(store, me)" :byline="shownOf(store, me).name" mine :content="one.content" :class="{ 'opacity-60': !one.error }" />
                <p v-if="one.error" class="flex items-center justify-end gap-2 text-sm text-error" role="alert">
                  <span data-testid="post-error">Not sent: {{ one.error }}</span>
                  <button type="button" class="btn btn-outline btn-error btn-xs" @click="deliver(one)">Send again</button>
                </p>
              </div>
              <template v-if="turn">
                <ChatPost v-if="turn.words" :face="agentShown" :byline="agentShown.name" :content="turn.words" streaming data-testid="turn-words" />
                <TurnLine class="pl-12" :says="saysOf(turn)" :pulsing="turn.pulsing" :clock="turn.clock" />
              </template>
            </div>
          </div>
        </template>
        <!-- Outside the branches above, since a chat that can't be read would take every other's box away. -->
        <MessageInput
          v-for="one in shownSoFar" v-show="one.key === chatKey && treeRead && !query?.readError" :key="one.key"
          :node-id="() => nodeFor(one)" :people="toTag(one)" placeholder="Write a message" @send="send(one, $event)"
        />
      </div>
    </div>
  </section>
</template>
