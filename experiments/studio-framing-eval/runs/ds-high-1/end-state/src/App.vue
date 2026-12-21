<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { SEASON_LABEL, STAGES, STAGE_LABEL, seasonOf, toDate, type Season } from './season';
import EntryCard from './components/EntryCard.vue';
import CycleCircle from './components/CycleCircle.vue';
import NewEntry from './components/NewEntry.vue';

// One almanac per person, keyed by their own sub, so nobody else's page knows its id.
const almanacId = ref<string>();
const attachNodeId = ref<string>();
const refused = ref<string>();

// `permissionAt` answers `undefined` until the page holds the tree, so the shelf
// is worked out in a computed and the page waits on it rather than deciding once.
const treeReady = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);

// The shelf this person's almanac sits on: the app's node for someone who
// administers the workspace, and otherwise the node made for them beneath it.
const shelfNodeId = computed<string | undefined>(() => {
  const atApp = client.resources.permissionAt(ALMANACS_NODE_ID);
  if (atApp === undefined) return undefined;          // the tree has not arrived yet
  if (atApp === 'admin') return ALMANACS_NODE_ID;     // an admin needs no node of their own
  return Object.entries(store.resources._OrgNode ?? {}).find(
    ([id, node]) =>
      node?.value?.parents?.includes(ALMANACS_NODE_ID) &&
      client.resources.permissionAt(id) === 'admin',
  )?.[0];
});

let started = false;
watch(
  shelfNodeId,
  async (nodeId) => {
    if (started || !nodeId) return;
    started = true;
    const sub = client.claims.sub;

    const res = await client.resources.read('Almanac', sub).then(
      (value) => ({ ok: true as const, value }),
      (error: Error) => ({ ok: false as const, error }),
    );
    if (!res.ok) {
      refused.value = res.error.message;
      return;
    }

    if (res.value === null) {
      try {
        await client.resources.transaction({
          [sub]: {
            op: 'create',
            typeName: 'Almanac',
            nodeId,
            value: { hemisphere: 'north', entries: [] },
          },
        });
      } catch (err) {
        // Two tabs racing the first create both reject the loser; re-read to tell
        // "someone else made it" from a real refusal.
        const again = await client.resources.read('Almanac', sub).catch(() => null);
        if (again === null) {
          refused.value = (err as Error).message;
          return;
        }
      }
    }

    attachNodeId.value = nodeId;
    almanacId.value = sub;
  },
  { immediate: true },
);

const noShelf = computed(() => treeReady.value && !shelfNodeId.value && !almanacId.value);

const almanac = computed(() =>
  almanacId.value ? store.resources.Almanac[almanacId.value]?.value : undefined,
);
const hemisphere = computed(() => almanac.value?.hemisphere ?? 'north');
const entryIds = computed<string[]>(() => almanac.value?.entries ?? []);

// What the person is looking at — the pages or the circle, a season, a stage —
// rides the URL, so a shared link lands on the same view and Back undoes a look.
const SEASON_FILTERS = ['any', 'spring', 'summer', 'autumn', 'winter'] as const;
const STAGE_FILTERS = ['any', ...STAGES] as const;

const query = () => new URLSearchParams(location.search);
const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

const view = ref<'pages' | 'circle'>(query().get('view') === 'circle' ? 'circle' : 'pages');
const seasonFilter = ref<string>(pick(query().get('season'), SEASON_FILTERS, 'any'));
const stageFilter = ref<string>(pick(query().get('stage'), STAGE_FILTERS, 'any'));

function syncUrl() {
  const url = new URL(location.href);
  const set = (key: string, value: string, fallback: string) => {
    if (value === fallback) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  };
  set('view', view.value, 'pages');
  set('season', seasonFilter.value, 'any');
  set('stage', stageFilter.value, 'any');
  if (url.href !== location.href) history.pushState(null, '', url);
}

watch([view, seasonFilter, stageFilter], syncUrl);

function readUrl() {
  const q = query();
  view.value = q.get('view') === 'circle' ? 'circle' : 'pages';
  seasonFilter.value = pick(q.get('season'), SEASON_FILTERS, 'any');
  stageFilter.value = pick(q.get('stage'), STAGE_FILTERS, 'any');
}
onMounted(() => addEventListener('popstate', readUrl));
onUnmounted(() => removeEventListener('popstate', readUrl));

const shownIds = computed(() =>
  entryIds.value.filter((id) => {
    const entry = store.resources.Entry[id]?.value;
    if (!entry) return true; // still arriving — leave it in its place
    if (stageFilter.value !== 'any' && entry.stage !== stageFilter.value) return false;
    if (seasonFilter.value !== 'any') {
      const day = toDate(entry.happenedOn);
      if (!day) return false;
      if (seasonOf(day, hemisphere.value) !== (seasonFilter.value as Season)) return false;
    }
    return true;
  }),
);

async function removeEntry(id: string) {
  const a = almanac.value;
  if (!a || !almanacId.value) return;
  try {
    await client.resources.transaction({
      [id]: { op: 'delete', typeName: 'Entry' },
      [almanacId.value]: {
        op: 'update',
        typeName: 'Almanac',
        value: { ...a, entries: a.entries.filter((x) => x !== id) },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}
</script>

<template>
  <main class="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12 flex flex-col gap-8">
    <header class="flex flex-col gap-2">
      <h1 class="font-display text-3xl sm:text-4xl font-semibold tracking-tight">Gigi Kaizen</h1>
      <p class="text-base-content/60 leading-relaxed">
        A seasonal almanac — recipes, plants, adventures and memories, kept at their own pace.
      </p>
    </header>

    <div v-if="refused" role="alert" class="alert alert-warning">{{ refused }}</div>

    <div v-else-if="noShelf" role="alert" class="alert alert-warning">
      There is no almanac shelf for you yet. Ask whoever looks after this workspace to make one.
    </div>

    <div v-else-if="!almanacId || !store.resources.Almanac[almanacId]?.value" class="flex flex-col gap-4">
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-40 w-full"></div>
    </div>

    <template v-else>
      <section class="card bg-base-200 border border-base-300">
        <div class="card-body gap-3 p-4 sm:p-5">
          <div class="join self-start">
            <button
              class="btn btn-sm join-item"
              :class="view === 'pages' ? 'btn-primary' : 'btn-ghost'"
              @click="view = 'pages'"
            >Pages</button>
            <button
              class="btn btn-sm join-item"
              :class="view === 'circle' ? 'btn-primary' : 'btn-ghost'"
              @click="view = 'circle'"
            >The circle</button>
          </div>

          <div class="flex flex-col sm:flex-row gap-3">
            <label class="flex flex-col gap-1 flex-1 min-w-0">
              <span class="text-xs text-base-content/50">Where you read the seasons</span>
              <select
                v-model="store.resources.Almanac[almanacId].value.hemisphere"
                class="select select-bordered select-sm w-full"
              >
                <option value="north">Northern hemisphere</option>
                <option value="south">Southern hemisphere</option>
              </select>
            </label>

            <label class="flex flex-col gap-1 flex-1 min-w-0">
              <span class="text-xs text-base-content/50">A season</span>
              <select v-model="seasonFilter" class="select select-bordered select-sm w-full">
                <option v-for="s in SEASON_FILTERS" :key="s" :value="s">
                  {{ s === 'any' ? 'Any season' : SEASON_LABEL[s as Season] }}
                </option>
              </select>
            </label>

            <label v-if="view === 'pages'" class="flex flex-col gap-1 flex-1 min-w-0">
              <span class="text-xs text-base-content/50">A stage</span>
              <select v-model="stageFilter" class="select select-bordered select-sm w-full">
                <option v-for="s in STAGE_FILTERS" :key="s" :value="s">
                  {{ s === 'any' ? 'Any stage' : STAGE_LABEL[s] }}
                </option>
              </select>
            </label>
          </div>
        </div>
      </section>

      <section class="flex flex-col gap-4">
        <div v-if="entryIds.length === 0" class="card bg-base-100 border border-dashed border-base-300">
          <div class="card-body items-center text-center gap-2 p-8">
            <p class="font-display text-lg">The notebook is open and empty.</p>
            <p class="text-base-content/60 text-sm">
              Write a first page below — a recipe, a plant, an adventure, a memory.
            </p>
          </div>
        </div>

        <CycleCircle
          v-else-if="view === 'circle'"
          :ids="shownIds"
          :hemisphere="hemisphere"
          :stage="stageFilter"
          @pick-stage="stageFilter = $event"
        />

        <template v-else>
          <p v-if="shownIds.length === 0" class="text-base-content/60 text-sm px-1">
            Nothing here in that season or stage just now.
          </p>

          <EntryCard
            v-for="id in shownIds"
            :key="id"
            :id="id"
            :hemisphere="hemisphere"
            @remove="removeEntry"
          />
        </template>
      </section>

      <NewEntry
        v-if="attachNodeId"
        :almanac-id="almanacId"
        :node-id="attachNodeId"
      />
    </template>
  </main>
</template>
