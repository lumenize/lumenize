<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { SEASONS, SEASON_LABEL } from './words';
import EntryList from './components/EntryList.vue';
import EntryDetail from './components/EntryDetail.vue';
import EntryForm from './components/EntryForm.vue';
import PlanList from './components/PlanList.vue';
import PlanDetail from './components/PlanDetail.vue';
import PlanForm from './components/PlanForm.vue';
import Sprout from '~icons/lucide/sprout';
import Plus from '~icons/lucide/plus';
import CalendarHeart from '~icons/lucide/calendar-heart';

/* ---- what the person is looking at rides the URL ---- */
const readParam = (name: string) => new URLSearchParams(location.search).get(name);
const season = ref<string | null>(readParam('season'));
const openEntry = ref<string | null>(readParam('entry'));
const adding = ref(readParam('new') !== null);
const openPlan = ref<string | null>(readParam('plan'));
const addingPlan = ref(readParam('newplan') !== null);

const syncFromUrl = () => {
  season.value = readParam('season');
  openEntry.value = readParam('entry');
  adding.value = readParam('new') !== null;
  openPlan.value = readParam('plan');
  addingPlan.value = readParam('newplan') !== null;
};
onMounted(() => addEventListener('popstate', syncFromUrl));
onUnmounted(() => removeEventListener('popstate', syncFromUrl));

function setParam(name: string, value: string | null) {
  const url = new URL(location.href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  history.pushState(null, '', url);
  syncFromUrl();
}

/* ---- the person's own almanac ---- */
const me = client.claims.sub;

/**
 * The tree arrives as one live query, and `getState()` resolves only once the page
 * holds all of it. Waiting on "any node is here" was too loose: the `almanacs` node
 * could land before its children, and the page then told someone who already keeps
 * an almanac to start one. So wait for the whole tree, and for the `almanacs` node
 * itself, before deciding anything about a person's almanac.
 */
const treeSettled = ref(false);
onMounted(() => {
  client.orgTree.getState().then(
    () => { treeSettled.value = true; },
    () => { treeSettled.value = true; },
  );
});
const treeReady = computed(
  () => treeSettled.value && Boolean(store.resources._OrgNode?.[ALMANACS_NODE_ID]?.value),
);

/** The node of this person's own almanac: the one under `almanacs` that grants them admin. */
const myNodeId = computed<string | null>(() => {
  for (const [id, node] of Object.entries(store.resources._OrgNode ?? {})) {
    const value = node?.value;
    if (!value) continue;
    if (!value.parents.includes(ALMANACS_NODE_ID)) continue;
    if (value.grants?.[me] === 'admin') return id;
  }
  return null;
});

const canMakeAlmanac = computed(() => {
  const permission = client.resources.permissionAt(ALMANACS_NODE_ID);
  return permission === 'admin' || permission === 'write';
});

const creating = ref(false);
const almanacError = ref<string>();

/** Someone who administers the workspace holds no grant, so their almanac is made on first visit. */
async function makeAlmanac() {
  if (creating.value) return;
  creating.value = true;
  almanacError.value = undefined;
  try {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${me.slice(0, 8)}`, 'My almanac', [
      { sub: me, permission: 'admin' },
    ]);
  } catch (err) {
    almanacError.value = (err as Error).message;
  } finally {
    creating.value = false;
  }
}

/* ---- the season tabs ---- */
/** The season named in the address bar, as a word — or null for anything else, never throwing. */
const seasonLabel = computed(() => {
  const value = season.value;
  if (!value) return null;
  return (SEASONS as readonly string[]).includes(value) ? SEASON_LABEL[value as (typeof SEASONS)[number]] : null;
});
</script>

<template>
  <div class="min-h-screen bg-base-200">
    <header class="bg-base-100 border-b border-base-300">
      <div class="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8 flex flex-col gap-4">
        <div class="flex items-start justify-between gap-4 flex-wrap">
          <div class="min-w-0">
            <h1 class="font-display text-3xl md:text-4xl text-primary flex items-center gap-2">
              <Sprout class="size-7 shrink-0" />
              <span class="break-words">Gigi Kaizen</span>
            </h1>
            <p class="text-base-content/60 mt-1">A seasonal almanac, kept at your own pace.</p>
          </div>
          <div v-if="myNodeId" class="flex flex-wrap gap-2">
            <button
              type="button"
              class="btn btn-primary"
              @click="setParam('new', '1')"
            >
              <Plus class="size-4" />
              Add an entry
            </button>
            <button
              type="button"
              class="btn btn-outline"
              @click="setParam('newplan', '1')"
            >
              <CalendarHeart class="size-4" />
              Plan an occasion
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-sm"
            :class="season === null ? 'btn-primary' : 'btn-ghost'"
            @click="setParam('season', null)"
          >
            Everything
          </button>
          <button
            v-for="s in SEASONS"
            :key="s"
            type="button"
            class="btn btn-sm"
            :class="season === s ? 'btn-primary' : 'btn-ghost'"
            @click="setParam('season', s)"
          >
            {{ SEASON_LABEL[s] }}
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 py-8 md:px-8 md:py-10">
      <div v-if="!treeReady" class="flex flex-col gap-3">
        <div class="skeleton h-24 rounded-box"></div>
        <div class="skeleton h-24 rounded-box"></div>
      </div>

      <div v-else-if="!myNodeId" class="card bg-base-100 border border-base-300 p-6 max-w-lg mx-auto text-center">
        <template v-if="canMakeAlmanac">
          <h2 class="font-display text-xl">Your almanac is waiting to be started.</h2>
          <p class="text-base-content/60 mt-2">
            It will be yours alone — no one else's page can open it, and nothing here offers to
            share it.
          </p>
          <p class="text-base-content/50 text-sm mt-3">
            Whoever looks after this workspace can still open everything in it. That's how the
            workspace itself works, and this app can't change it.
          </p>
          <p v-if="almanacError" role="alert" class="text-error text-sm mt-3">{{ almanacError }}</p>
          <button type="button" class="btn btn-primary mt-4 self-center" :disabled="creating" @click="makeAlmanac">
            Start my almanac
          </button>
        </template>
        <template v-else>
          <h2 class="font-display text-xl">No almanac here yet.</h2>
          <p class="text-base-content/60 mt-2">
            This account doesn't have an almanac of its own yet. Ask whoever set up the workspace to
            give you one.
          </p>
        </template>
      </div>

      <template v-else>
        <p v-if="seasonLabel" class="text-base-content/60 mb-6">
          Showing what belongs to {{ seasonLabel }}.
        </p>
        <PlanList :node-id="myNodeId" :season="season" @open="(id) => setParam('plan', id)" />
        <EntryList :node-id="myNodeId" :season="season" @open="(id) => setParam('entry', id)" />
      </template>
    </main>

    <Modal v-if="openEntry" @close="setParam('entry', null)">
      <EntryDetail :id="openEntry" @close="setParam('entry', null)" />
    </Modal>

    <Modal v-if="adding && myNodeId" @close="setParam('new', null)">
      <EntryForm :node-id="myNodeId" @close="setParam('new', null)" />
    </Modal>

    <Modal v-if="openPlan && myNodeId" @close="setParam('plan', null)">
      <PlanDetail
        :id="openPlan"
        :node-id="myNodeId"
        @close="setParam('plan', null)"
        @open="(id) => setParam('plan', id)"
      />
    </Modal>

    <Modal v-if="addingPlan && myNodeId" @close="setParam('newplan', null)">
      <PlanForm :node-id="myNodeId" @close="setParam('newplan', null)" />
    </Modal>
  </div>
</template>
