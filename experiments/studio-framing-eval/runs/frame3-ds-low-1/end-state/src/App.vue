<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { STAGE_DOT, STAGE_LABEL, STAGES, type Stage } from './stages';
import {
  SEASON_DOT, SEASON_LABEL, currentSeason, hemisphere, setHemisphere, type Hemisphere,
} from './seasons';
import { KINDS, KIND_LABEL, KIND_LISTS, KIND_PROMPT, type Kind } from './kinds';
import { otherAlmanacs } from './almanac';
import EntryCard from './components/EntryCard.vue';
import EntryDetail from './components/EntryDetail.vue';
import SharedEntry from './components/SharedEntry.vue';
import SharedAlmanac from './components/SharedAlmanac.vue';
import Sprout from '~icons/lucide/sprout';
import Plus from '~icons/lucide/plus';

// What the person is looking at rides the URL: ?entry=<id> opens one of my own entries,
// ?shared=<id> opens an entry in someone else's almanac that I may read.
const readEntry = () => new URLSearchParams(location.search).get('entry');
const readShared = () => new URLSearchParams(location.search).get('shared');
const openEntry = ref(readEntry());
const openShared = ref(readShared());
const onBack = () => { openEntry.value = readEntry(); openShared.value = readShared(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

/** Almanacs someone else shared with me (or any almanac, for whoever administers the app). */
const sharedAlmanacs = computed(() => otherAlmanacs());

const me = client.claims.sub;

// My own almanac: the node beneath `almanacs` that grants me admin.
const myAlmanacNodeId = computed<string | null>(() => {
  const nodes = store.resources._OrgNode;
  if (!nodes || Object.keys(nodes).length === 0) return null;
  for (const [id, node] of Object.entries(nodes)) {
    if (node?.value?.parents?.includes(ALMANACS_NODE_ID) && node.value.grants?.[me] === 'admin') return id;
  }
  return null;
});

// undefined while the tree is still arriving, null once it is here and I have none.
const treeReady = computed(() => {
  const nodes = store.resources._OrgNode;
  return !!nodes && Object.keys(nodes).length > 0;
});

const myName = computed(
  () => store.lmz.profiles[client.claims.profileId]?.value?.name
    ?? store.lmz.profiles[client.claims.profileId]?.value?.nickname
    ?? '',
);

const entries = computed(() =>
  myAlmanacNodeId.value
    ? store.queryCurrent({ typeName: 'Entry', nodeId: myAlmanacNodeId.value })
    : null,
);

const ids = computed(() => entries.value?.ids);
const readError = computed(() => entries.value?.readError);

const byStage = computed<Record<Stage, string[]>>(() => {
  const grouped: Record<Stage, string[]> = {
    imagining: [], learning: [], preparing: [], remembering: [], reflecting: [],
  };
  for (const id of ids.value ?? []) {
    const stage = (store.resources.Entry[id]?.value?.stage ?? 'imagining') as Stage;
    grouped[stage].push(id);
  }
  return grouped;
});

/** Only the stages holding something — the empty ones are not a list of gaps. */
const stagesWithEntries = computed(() => STAGES.filter((s) => byStage.value[s].length > 0));

/** The season today, and the hemisphere the person reads the year from. */
const today = computed(() => currentSeason(hemisphere.value));
const chooseHemisphere = (next: Hemisphere) => setHemisphere(next);

const busy = ref(false);

/** Make my own almanac, for someone who administers the workspace and holds no node yet. */
async function startAlmanac() {
  busy.value = true;
  try {
    const nodeId = crypto.randomUUID();
    await client.orgTree.ensureNode(nodeId, ALMANACS_NODE_ID, `almanac-${me.slice(0, 8)}`, 'My almanac', [
      { sub: me, permission: 'admin' },
    ]);
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    busy.value = false;
  }
}

/** Jot down a new entry of a kind, in imagining, and open it. */
async function jotDown(kind: Kind) {
  const nodeId = myAlmanacNodeId.value;
  if (!nodeId) return;
  busy.value = true;
  try {
    const id = crypto.randomUUID();
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId,
        value: {
          title: '',
          kind,
          // It starts as the season it was jotted down in; the person may change it.
          season: today.value,
          wroteBy: myName.value,
          stage: 'imagining',
          moves: [{ stage: 'imagining', at: new Date() }],
          rememberPhotos: [],
          imagining: {},
          learning: {},
          preparing: {
            lists: KIND_LISTS[kind].map((title) => ({ title, items: [] })),
          },
          remembering: {},
          reflecting: {},
        },
      },
    });
    const url = new URL(location.href);
    url.searchParams.set('entry', id);
    history.pushState(null, '', url);
    openEntry.value = id;
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <main class="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10 flex flex-col gap-6">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <a href="?" class="flex items-center gap-2 min-w-0">
          <Sprout class="size-7 text-primary shrink-0" />
          <span class="flex flex-col min-w-0">
            <span class="font-display text-2xl font-semibold leading-none">Gigi Kaizen</span>
            <span class="text-xs text-base-content/60">
              {{ myName ? `${myName}'s almanac` : 'a seasonal almanac' }}
            </span>
          </span>
        </a>
        <div class="flex flex-wrap items-center gap-2">
          <!-- the season today, and the hemisphere the year is read from -->
          <span class="badge badge-sm gap-1 border border-base-300 bg-base-100 text-base-content/70">
            <span class="size-1.5 rounded-full" :class="SEASON_DOT[today]"></span>
            {{ SEASON_LABEL[today] }}
          </span>
          <label class="flex items-center gap-1 text-xs text-base-content/60">
            <span class="sr-only">Hemisphere</span>
            <select
              class="select select-xs select-bordered w-auto"
              :value="hemisphere"
              @change="chooseHemisphere(($event.target as HTMLSelectElement).value as Hemisphere)"
            >
              <option value="north">Northern hemisphere</option>
              <option value="south">Southern hemisphere</option>
            </select>
          </label>

          <!-- jot down a recipe, a plant, an adventure or a memory -->
          <div v-if="myAlmanacNodeId && !openEntry" class="dropdown dropdown-end">
            <div tabindex="0" role="button" class="btn btn-primary btn-sm gap-1" :class="{ 'btn-disabled': busy }">
              <Plus class="size-4" /> Jot down
            </div>
            <ul tabindex="0" class="dropdown-content menu bg-base-100 rounded-box border border-base-300 z-10 mt-2 w-44 p-2 shadow">
              <li v-for="k in KINDS" :key="k">
                <button :disabled="busy" @click="jotDown(k)">{{ KIND_PROMPT[k] }}</button>
              </li>
            </ul>
          </div>
        </div>
      </header>

      <!-- one entry, open -->
      <SharedEntry v-if="openShared" :key="openShared" :id="openShared" />
      <EntryDetail v-else-if="openEntry" :key="openEntry" :id="openEntry" />

      <!-- the almanac's list -->
      <template v-else>
        <!-- the tree has not arrived yet -->
        <div v-if="!treeReady" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="skeleton h-24"></div>
          <div class="skeleton h-24"></div>
        </div>

        <!-- I hold no almanac of my own -->
        <div v-else-if="!myAlmanacNodeId" class="card bg-base-100 border border-base-300 p-6 flex flex-col gap-3 items-start">
          <h2 class="text-lg font-semibold">Your almanac isn't here yet</h2>
          <p class="text-base-content/70">
            Every almanac is its own quiet corner. Make yours and start with one thing.
          </p>
          <button class="btn btn-primary btn-sm" :disabled="busy" @click="startAlmanac">
            {{ busy ? 'Making it…' : 'Start my almanac' }}
          </button>
        </div>

        <!-- refused -->
        <div v-else-if="readError" role="alert" class="alert alert-warning">
          You can't see your almanac right now. {{ readError.message }}
        </div>

        <!-- loading the list -->
        <div v-else-if="ids === undefined" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="skeleton h-24"></div>
          <div class="skeleton h-24"></div>
        </div>

        <!-- nothing yet -->
        <div v-else-if="ids.length === 0" class="card bg-base-100 border border-base-300 p-8 flex flex-col gap-3 items-center text-center">
          <Sprout class="size-8 text-primary" />
          <h2 class="text-lg font-semibold">A blank page, and no hurry</h2>
          <p class="text-base-content/70 max-w-prose">
            Jot down the first thing you've been meaning to make or grow — Grandma's apple cake,
            a row of sweet peas. It can sit in imagining for as long as it likes.
          </p>
          <div class="dropdown dropdown-end">
            <div tabindex="0" role="button" class="btn btn-primary btn-sm gap-1" :class="{ 'btn-disabled': busy }">
              <Plus class="size-4" /> Jot down
            </div>
            <ul tabindex="0" class="dropdown-content menu bg-base-100 rounded-box border border-base-300 z-10 mt-2 w-44 p-2 shadow">
              <li v-for="k in KINDS" :key="k">
                <button :disabled="busy" @click="jotDown(k)">{{ KIND_PROMPT[k] }}</button>
              </li>
            </ul>
          </div>
        </div>

        <!-- the cycle, stage by stage — only the stages that hold something -->
        <div v-else class="flex flex-col gap-6">
          <section v-for="s in stagesWithEntries" :key="s" class="flex flex-col gap-3">
            <div class="flex items-center gap-2">
              <span class="size-2.5 rounded-full" :class="STAGE_DOT[s]"></span>
              <h2 class="text-lg font-semibold">{{ STAGE_LABEL[s] }}</h2>
            </div>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <EntryCard v-for="id in byStage[s]" :key="id" :id="id" />
            </div>
          </section>
        </div>
      </template>

      <!-- almanacs shared with me: someone else's, read-only, to take a recipe from -->
      <div v-if="!openEntry && !openShared && sharedAlmanacs.length" class="flex flex-col gap-6 border-t border-base-300 pt-6">
        <SharedAlmanac
          v-for="a in sharedAlmanacs"
          :key="a.id"
          :node-id="a.id"
          :label="a.label"
        />
      </div>
    </main>
  </div>
</template>
