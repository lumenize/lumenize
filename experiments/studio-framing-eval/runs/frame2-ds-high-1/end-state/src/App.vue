<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import {
  SEASON_LABEL, SEASON_TINT, SEASON_BORDER, SEASON_DOT, SEASON_TEXT, SEASON_RULE, SEASON_ORDER,
  seasonOf, seasonNow, stageLabel, archetypeLabel, formatDay, type Hemisphere, type Season,
} from './seasons';
import EntryView from './components/EntryView.vue';
import NewEntryForm from './components/NewEntryForm.vue';

const sub = client.claims.sub;
const almanacId = sub;

// The almanac is keyed by the person's own sub, so each person has their own.
const almanacSnap = computed(() => store.resources.Almanac[almanacId]);
const almanac = computed(() => almanacSnap.value?.value);
const hemisphere = computed<Hemisphere>(() => almanac.value?.hemisphere ?? 'northern');
const entryIds = computed(() => almanac.value?.entries ?? []);

const status = computed(() => {
  const snap = almanacSnap.value;
  if (snap === null) return 'absent';
  if (snap?.readError) return 'refused';
  if (!snap?.value) return 'loading';
  return 'ready';
});

const problem = ref<string>();
const creating = ref(false);

/** The season we are in now — the almanac opens on it. */
const currentSeason = computed<Season>(() => seasonNow(hemisphere.value));

/** Entries the person was refused, which have no season to sit under and are shown in their own place. */
const refusedIds = computed(() =>
  entryIds.value.filter((id) => store.resources.Recipe[id]?.readError),
);
/** Entries whose value has not arrived yet, so the list is still filling in. */
const anyLoading = computed(() =>
  entryIds.value.some((id) => {
    const snap = store.resources.Recipe[id];
    return !snap?.value && !snap?.readError;
  }),
);

/**
 * The recipes grouped by the season of their day: the season we are in first,
 * always, then the other seasons in the order a year turns, each only when it
 * holds something.
 */
const seasonGroups = computed(() => {
  const buckets = new Map<Season, string[]>();
  for (const id of entryIds.value) {
    const s = seasonOf(store.resources.Recipe[id]?.value?.day, hemisphere.value);
    if (!s) continue;
    const list = buckets.get(s) ?? [];
    list.push(id);
    buckets.set(s, list);
  }
  const now = currentSeason.value;
  const order = [now, ...SEASON_ORDER.filter((s) => s !== now)];
  return order
    .filter((s) => s === now || buckets.has(s))
    .map((s) => ({ season: s, ids: buckets.get(s) ?? [] }));
});

/** The node this person's almanac hangs under: their own, found by their grant, or a new one. */
async function myAlmanacNode(): Promise<string> {
  const mine = Object.entries(store.resources._OrgNode ?? {}).find(
    ([, n]) => n?.value?.parents?.includes(ALMANACS_NODE_ID) && n.value.grants?.[sub] === 'admin',
  );
  if (mine) return mine[0];
  const id = crypto.randomUUID();
  await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${sub.slice(0, 8)}`, 'My almanac');
  return id;
}

async function makeAlmanac() {
  if (creating.value) return;
  creating.value = true;
  problem.value = undefined;
  try {
    const nodeId = await myAlmanacNode();
    await client.resources.transaction({
      [almanacId]: {
        op: 'create',
        typeName: 'Almanac',
        nodeId,
        value: { hemisphere: 'northern', entries: [] },
      },
    });
  } catch (err) {
    problem.value = (err as Error)?.message || 'Your almanac could not be opened yet.';
  } finally {
    creating.value = false;
  }
}

// An almanac that has never been made is made the moment the page learns it is absent.
watch(status, (s) => { if (s === 'absent') void makeAlmanac(); }, { immediate: true });

// What the person is looking at rides the URL, so a shared link lands on the same entry.
const readEntry = () => new URLSearchParams(location.search).get('entry');
const openEntryId = ref<string | null>(readEntry());
const onPop = () => { openEntryId.value = readEntry(); };
onMounted(() => addEventListener('popstate', onPop));
onUnmounted(() => removeEventListener('popstate', onPop));

function openEntry(id: string) {
  const url = new URL(location.href);
  url.searchParams.set('entry', id);
  history.pushState(null, '', url);
  openEntryId.value = id;
}

function closeEntry() {
  const url = new URL(location.href);
  url.searchParams.delete('entry');
  history.pushState(null, '', url);
  openEntryId.value = null;
}

const writing = ref(false);

function onCreated(id: string) {
  writing.value = false;
  openEntry(id);
}

async function setHemisphere(event: Event) {
  const value = (event.target as HTMLSelectElement).value as Hemisphere;
  const snap = almanacSnap.value;
  if (!snap?.value || snap.value.hemisphere === value) return;
  try {
    await client.resources.transaction({
      [almanacId]: {
        op: 'update',
        typeName: 'Almanac',
        value: { hemisphere: value, entries: snap.value.entries },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error)?.message || 'That did not save.', color: 'error' });
  }
}
</script>

<template>
  <main class="mx-auto flex max-w-3xl flex-col gap-6 p-4 pb-16 sm:p-6 md:p-8">
    <header class="flex flex-col gap-2">
      <h1 class="font-display text-3xl font-semibold sm:text-4xl">Gigi Kaizen</h1>
      <p class="text-base-content/70">Your seasonal almanac — recipes, kept by hand.</p>
    </header>

    <div v-if="status === 'refused'" role="alert" class="alert alert-warning">
      You can't open your almanac. {{ almanacSnap?.readError?.message }}
    </div>
    <div v-else-if="status === 'loading'" class="flex flex-col gap-4">
      <div class="skeleton h-20 rounded-box"></div>
      <div class="skeleton h-40 rounded-box"></div>
    </div>
    <div v-else-if="status === 'absent'" class="card bg-base-100">
      <div class="card-body gap-3">
        <h2 class="card-title">Opening your almanac…</h2>
        <p v-if="problem" role="alert" class="text-error">{{ problem }}</p>
        <button v-if="problem" class="btn btn-primary self-start" @click="makeAlmanac">Try again</button>
        <div v-else class="skeleton h-10 w-40 rounded-box"></div>
      </div>
    </div>

    <template v-else>
      <!-- The entry a person opened, driven by the URL -->
      <EntryView v-if="openEntryId" :id="openEntryId" :hemisphere="hemisphere" @close="closeEntry" />

      <template v-else>
        <div class="card bg-base-200">
          <div class="card-body gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex flex-col gap-1">
              <label class="text-xs uppercase tracking-wide text-base-content/60" for="hemisphere">Your seasons follow</label>
              <select id="hemisphere" class="select w-full sm:w-56" :value="hemisphere" @change="setHemisphere">
                <option value="northern">The northern hemisphere</option>
                <option value="southern">The southern hemisphere</option>
              </select>
            </div>
            <button v-if="!writing" type="button" class="btn btn-primary" @click="writing = true">
              Write a recipe in
            </button>
          </div>
        </div>

        <NewEntryForm
          v-if="writing"
          :almanac-id="almanacId"
          :hemisphere="hemisphere"
          @close="writing = false"
          @created="onCreated"
        />

        <section class="flex flex-col gap-6">
          <h2 class="font-display text-xl">Your recipes</h2>

          <p v-if="entryIds.length === 0" class="rounded-box bg-base-200 p-6 text-base-content/70">
            Nothing written in yet. When you are ready, write down a recipe you have been turning over.
          </p>

          <div v-else class="flex flex-col gap-6">
            <!-- An entry the person cannot see has no season to sit under, so it says so here. -->
            <div v-for="id in refusedIds" :key="id" role="alert" class="alert alert-warning">
              You can't see this entry. {{ store.resources.Recipe[id].readError.message }}
            </div>

            <div v-for="group in seasonGroups" :key="group.season" class="flex flex-col gap-3">
              <div class="flex flex-col gap-1">
                <div class="flex items-center gap-3">
                  <h3 class="font-display text-lg font-semibold" :class="SEASON_TEXT[group.season]">
                    {{ SEASON_LABEL[group.season] }}
                  </h3>
                  <span class="h-px min-w-4 flex-1 rounded-full" :class="SEASON_RULE[group.season]"></span>
                </div>
                <p v-if="group.season === currentSeason" class="text-xs text-base-content/50">
                  Where the year is now
                </p>
              </div>

              <p v-if="group.ids.length === 0 && anyLoading" class="skeleton h-28 rounded-box"></p>
              <p v-else-if="group.ids.length === 0" class="rounded-box bg-base-200/60 p-5 text-sm text-base-content/60">
                Nothing here yet. A recipe for {{ SEASON_LABEL[group.season].toLowerCase() }} can come whenever it comes.
              </p>

              <ul v-else class="flex flex-col gap-3">
                <li v-for="id in group.ids" :key="id">
              <div v-if="!store.resources.Recipe[id]?.value" class="skeleton h-28 rounded-box"></div>
              <button
                v-else
                type="button"
                class="card w-full border-l-4 text-left transition hover:brightness-95"
                :class="[
                  seasonOf(store.resources.Recipe[id].value.day, hemisphere) ? SEASON_TINT[seasonOf(store.resources.Recipe[id].value.day, hemisphere)!] : 'bg-base-100',
                  seasonOf(store.resources.Recipe[id].value.day, hemisphere) ? SEASON_BORDER[seasonOf(store.resources.Recipe[id].value.day, hemisphere)!] : 'border-base-300',
                ]"
                @click="openEntry(id)"
              >
                <div class="card-body gap-2 p-4 sm:p-5">
                  <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h4 class="font-display text-lg font-semibold">{{ store.resources.Recipe[id].value.title }}</h4>
                    <span
                      v-if="seasonOf(store.resources.Recipe[id].value.day, hemisphere)"
                      class="badge badge-sm gap-1.5"
                    >
                      <span
                        class="size-2 rounded-full"
                        :class="SEASON_DOT[seasonOf(store.resources.Recipe[id].value.day, hemisphere)!]"
                      ></span>
                      {{ SEASON_LABEL[seasonOf(store.resources.Recipe[id].value.day, hemisphere)!] }}
                    </span>
                  </div>

                  <p v-if="store.resources.Recipe[id].value.about" class="line-clamp-2 text-sm text-base-content/70">
                    {{ store.resources.Recipe[id].value.about }}
                  </p>

                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/60">
                    <span>{{ stageLabel(store.resources.Recipe[id].value.stage) }}</span>
                    <span>· {{ archetypeLabel(store.resources.Recipe[id].value.mainArchetype) }}</span>
                    <span v-if="store.resources.Recipe[id].value.writtenBy">· by {{ store.resources.Recipe[id].value.writtenBy }}</span>
                    <span>· {{ formatDay(store.resources.Recipe[id].value.day) }}</span>
                  </div>
                </div>
              </button>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </template>
    </template>
  </main>
</template>
