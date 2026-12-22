<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Modal } from '@lumenize/ui';
import { ROOT_NODE_ID, isPermissionDeniedError } from '@lumenize/resources/frontend';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID, type Entry } from './ontology';
import { SEASON_CHOSEN, SEASON_INK, SEASON_WASH } from './seasonColors';
import EntryCard from './components/EntryCard.vue';
import EntryDetail from './components/EntryDetail.vue';
import NewEntryForm from './components/NewEntryForm.vue';
import HemisphereChoice from './components/HemisphereChoice.vue';
import SeasonIcon from './components/SeasonIcon.vue';

const SEASONS: Entry['season'][] = ['spring', 'summer', 'autumn', 'winter'];
const STAGES: Entry['stage'][] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

/* ---- the person's own almanac ---- */

const me = client.claims.sub;

// The node under `almanacs` that is this person's own: the one they were granted
// `admin` on. A person who administers the whole app holds no grant, and makes one.
const myNodeId = computed<string | undefined>(() => {
  const nodes = store.resources._OrgNode ?? {};
  return Object.entries(nodes).find(
    ([id, n]) =>
      n?.value?.parents?.includes(ALMANACS_NODE_ID) &&
      n?.value?.grants?.[me] === 'admin' &&
      client.resources.permissionAt(id) === 'admin',
  )?.[0];
});

const isAppAdmin = computed(() => client.resources.permissionAt(ROOT_NODE_ID) === 'admin');

/* ---- the season we are standing in ---- */

// Time is told in seasons, not dates. The almanac opens on the season the year
// is in now, so the first thing a person sees is what comes round this season.
// Which season that is depends on where they live: south of the equator the year
// turns the other way round.
function seasonOf(date: Date, hemisphere: 'north' | 'south'): Entry['season'] {
  const m = date.getMonth(); // 0 is January
  const north: Entry['season'] =
    m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
  if (hemisphere === 'north') return north;
  return north === 'spring'
    ? 'autumn'
    : north === 'summer'
      ? 'winter'
      : north === 'autumn'
        ? 'spring'
        : 'summer';
}

// Where they live, kept in a record of its own on their almanac's shelf — never at
// the shelf's own id, since a record and a shelf share one pool of ids.
const whereRecord = computed(() =>
  myNodeId.value ? store.queryCurrent({ typeName: 'Almanac', nodeId: myNodeId.value }) : undefined,
);

// Until they have said, the northern half of the world is assumed — which is
// where most almanacs are kept.
const hemisphere = computed<'north' | 'south'>(() => {
  const id = whereRecord.value?.ids?.[0];
  return (id && store.resources.Almanac?.[id]?.value?.hemisphere) || 'north';
});

const today = ref(new Date());
const refreshSeason = () => {
  today.value = new Date();
};
const currentSeason = computed<Entry['season']>(() => seasonOf(today.value, hemisphere.value));

/* ---- what the person is looking at rides the URL ---- */

const params = () => new URLSearchParams(location.search);

// No `season` in the address means the season we are standing in now; `all` is
// the whole year. So the almanac opens on this season, and the rest of the year
// is one click away.
function seasonFromUrl(raw: string | null): string {
  if (raw === 'all') return 'all';
  return SEASONS.includes(raw as Entry['season']) ? (raw as string) : currentSeason.value;
}

const seasonFilter = ref<string>(seasonFromUrl(params().get('season')));
const stageFilter = ref<string | null>(params().get('stage'));
const openEntryId = ref<string | null>(params().get('entry'));
const addingNew = ref(params().get('new') === '1');
const choosingWhere = ref(params().get('where') === '1');

function readUrl() {
  const p = params();
  seasonFilter.value = seasonFromUrl(p.get('season'));
  stageFilter.value = p.get('stage');
  openEntryId.value = p.get('entry');
  addingNew.value = p.get('new') === '1';
  choosingWhere.value = p.get('where') === '1';
}
const onBack = () => readUrl();
const onVisible = () => {
  if (document.visibilityState === 'visible') refreshSeason();
};
onMounted(() => {
  addEventListener('popstate', onBack);
  addEventListener('focus', refreshSeason);
  document.addEventListener('visibilitychange', onVisible);
});
onUnmounted(() => {
  removeEventListener('popstate', onBack);
  removeEventListener('focus', refreshSeason);
  document.removeEventListener('visibilitychange', onVisible);
});

// A page left open as the season turns follows the year, unless the person has
// chosen a season of their own to look at.
watch(currentSeason, (s) => {
  if (!params().get('season')) seasonFilter.value = s;
});

function setParam(key: string, value: string | null) {
  const url = new URL(location.href);
  if (value === null) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  history.pushState(null, '', url);
  readUrl();
}

// Clicking the season already open goes back to the whole year, so the year is
// never more than a click away.
const pickSeason = (s: string) => setParam('season', seasonFilter.value === s ? 'all' : s);
const toggleStage = (s: Entry['stage']) => setParam('stage', stageFilter.value === s ? null : s);
const openEntry = (id: string) => setParam('entry', id);
const closeEntry = () => setParam('entry', null);
const startNew = () => setParam('new', '1');
const closeNew = () => setParam('new', null);
const openWhere = () => setParam('where', '1');
const closeWhere = () => setParam('where', null);

// An entry that has been let go closes itself, so a link left over from before
// never opens on something that is no longer there.
watch(
  () => (openEntryId.value ? store.resources.Entry?.[openEntryId.value] : undefined),
  (snap) => {
    if (!openEntryId.value) return;
    if (snap === null || snap?.meta?.deleted) closeEntry();
  },
  { immediate: true },
);

/* ---- making an almanac, for someone who has none yet ---- */

const makingAlmanac = ref(false);

async function makeMyAlmanac() {
  makingAlmanac.value = true;
  try {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${id.slice(0, 8)}`, 'My almanac', [
      { sub: me, permission: 'admin' },
    ]);
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    makingAlmanac.value = false;
  }
}

/* ---- the entries in it ---- */

const entries = computed(() =>
  myNodeId.value ? store.queryCurrent({ typeName: 'Entry', nodeId: myNodeId.value }) : undefined,
);

const visibleIds = computed<string[] | undefined>(() => {
  const ids = entries.value?.ids;
  if (!ids) return undefined;
  return ids
    .filter((id) => {
      const v = store.resources.Entry[id]?.value;
      if (!v) return true;
      if (seasonFilter.value !== 'all' && v.season !== seasonFilter.value) return false;
      if (stageFilter.value && v.stage !== stageFilter.value) return false;
      return true;
    })
    .sort((a, b) => {
      const ta = store.resources.Entry[a]?.value?.title ?? '';
      const tb = store.resources.Entry[b]?.value?.title ?? '';
      return ta.localeCompare(tb);
    });
});

// Grouped by the season each one returns in, so the almanac reads like its own pages.
const bySeason = computed(() => {
  const ids = visibleIds.value;
  if (!ids) return undefined;
  return SEASONS.map((season) => ({
    season,
    ids: ids.filter((id) => {
      const v = store.resources.Entry[id]?.value;
      return !v || v.season === season;
    }),
  })).filter((group) => group.ids.length > 0);
});

// The season of the entry that is open, so the window it opens in carries the same
// soft tint as its card.
const openEntrySeason = computed<Entry['season'] | undefined>(() =>
  openEntryId.value ? store.resources.Entry?.[openEntryId.value]?.value?.season : undefined,
);

const refusal = computed(() => {
  const err = entries.value?.readError;
  return isPermissionDeniedError(err) ? err : undefined;
});
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <main class="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 md:py-12">
      <header class="flex flex-col gap-2">
        <h1 class="font-display text-3xl leading-tight sm:text-4xl">Gigi Kaizen</h1>
        <p class="text-base-content/70">
          A seasonal almanac. Things come round with the year — it is
          <span class="capitalize">{{ currentSeason }}</span> now.
        </p>
        <p v-if="myNodeId" class="text-sm text-base-content/60">
          The seasons follow where you live:
          <span class="whitespace-nowrap">
            {{ hemisphere === 'south' ? 'south of the equator' : 'north of the equator' }}.
          </span>
          <button type="button" class="btn btn-ghost btn-xs ml-1" @click="openWhere">
            Change
          </button>
        </p>
      </header>

      <!-- No almanac yet: an admin of the app makes their own. -->
      <template v-if="client.resources.permissionAt(ALMANACS_NODE_ID) === undefined">
        <div class="skeleton h-24 w-full"></div>
      </template>

      <template v-else-if="!myNodeId">
        <div v-if="isAppAdmin" class="card border border-base-300 bg-base-100 p-6">
          <h2 class="text-xl">Your almanac is not made yet</h2>
          <p class="mt-2 text-base-content/70">
            Every person keeps their own. Make yours and it is yours alone.
          </p>
          <div class="mt-4">
            <button class="btn btn-primary" :disabled="makingAlmanac" @click="makeMyAlmanac">
              Make my almanac
            </button>
          </div>
        </div>
        <div v-else role="alert" class="alert alert-warning">
          <span>You have no almanac of your own here yet. Ask whoever looks after this workspace.</span>
        </div>
      </template>

      <template v-else>
        <!-- Filters -->
        <section class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-sm"
              :class="seasonFilter === 'all' ? 'btn-primary' : 'btn-ghost border border-base-300'"
              @click="setParam('season', 'all')"
            >
              All year
            </button>
            <button
              v-for="s in SEASONS"
              :key="s"
              type="button"
              class="btn btn-sm capitalize"
              :class="seasonFilter === s ? SEASON_CHOSEN[s] : 'btn-ghost border border-base-300'"
              @click="pickSeason(s)"
            >
              <SeasonIcon :season="s" />
              {{ s }}
              <span v-if="s === currentSeason" class="text-xs opacity-60">now</span>
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-sm"
              :class="stageFilter === null ? 'btn-secondary' : 'btn-ghost border border-base-300'"
              @click="setParam('stage', null)"
            >
              Any stage
            </button>
            <button
              v-for="s in STAGES"
              :key="s"
              type="button"
              class="btn btn-sm capitalize"
              :class="stageFilter === s ? 'btn-secondary' : 'btn-ghost border border-base-300'"
              @click="toggleStage(s)"
            >
              {{ s }}
            </button>
          </div>
        </section>

        <div class="flex flex-wrap items-center gap-3">
          <button
            v-if="['write', 'admin'].includes(client.resources.permissionAt(myNodeId)!)"
            class="btn btn-primary"
            @click="startNew"
          >
            Something to keep
          </button>
        </div>

        <!-- The refusal, where the list would be -->
        <div v-if="refusal" role="alert" class="alert alert-warning">
          <span>You cannot see this almanac right now.</span>
        </div>

        <div v-else-if="!bySeason" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div v-for="n in 3" :key="n" class="skeleton h-32 w-full"></div>
        </div>

        <div
          v-else-if="bySeason.length === 0"
          class="card border border-dashed border-base-300 bg-base-100 p-8 text-center"
        >
          <template v-if="seasonFilter !== 'all'">
            <p class="text-base-content/70">
              Nothing comes round in {{ seasonFilter }} yet. The rest of the year is here whenever
              you want it.
            </p>
            <div class="mt-4">
              <button type="button" class="btn btn-sm" @click="setParam('season', 'all')">
                All year
              </button>
            </div>
          </template>
          <p v-else class="text-base-content/70">
            Nothing here yet. When something is worth keeping, set it down and it will come round
            with the year.
          </p>
        </div>

        <template v-else>
          <section v-for="group in bySeason" :key="group.season" class="flex flex-col gap-3">
            <h2 class="flex items-center gap-2 text-xl capitalize" :class="SEASON_INK[group.season]">
              <SeasonIcon :season="group.season" />
              {{ group.season }}
            </h2>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <EntryCard
                v-for="id in group.ids"
                :key="id"
                :id="id"
                @open="openEntry(id)"
              />
            </div>
          </section>
        </template>
      </template>
    </main>

    <!-- One entry, open -->
    <Modal v-if="openEntryId" @close="closeEntry">
      <div class="modal-box max-w-2xl" :class="openEntrySeason ? SEASON_WASH[openEntrySeason] : ''">
        <EntryDetail :id="openEntryId" @close="closeEntry" />
      </div>
    </Modal>

    <!-- Something new -->
    <Modal v-if="addingNew" @close="closeNew">
      <div class="modal-box max-w-2xl">
        <NewEntryForm
          :node-id="myNodeId ?? ''"
          @created="(id) => { closeNew(); openEntry(id); }"
          @close="closeNew"
        />
      </div>
    </Modal>

    <!-- Where in the world they live, so the seasons follow them -->
    <Modal v-if="choosingWhere && myNodeId" @close="closeWhere">
      <div class="modal-box max-w-xl">
        <HemisphereChoice :node-id="myNodeId" :current="hemisphere" @close="closeWhere" />
      </div>
    </Modal>
  </div>
</template>
