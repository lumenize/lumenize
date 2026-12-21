<script setup lang="ts">
import { computed, ref } from 'vue';
import { isPermissionDeniedError, type Stored } from '@lumenize/resources/frontend';
import ChevronLeft from '~icons/lucide/chevron-left';
import ChevronRight from '~icons/lucide/chevron-right';
import Plus from '~icons/lucide/plus';
import { client, store } from '../nebula';
import type { Entry } from '../ontology';
import {
  KINDS, STAGES, kindLabel, parseSeasonKey, route, seasonKey, seasonLabel, seasonMonths, seasonOf, setRoute, shiftSeason,
  type Hemisphere, type Kind, type Stage,
} from '../almanac';
import EntryDetail from './EntryDetail.vue';

const props = defineProps<{ nodeId: string; label: string }>();

const entries = store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId });
const canWrite = computed(() => {
  const p = client.resources.permissionAt(props.nodeId);
  return p === 'write' || p === 'admin';
});

// Which half of the world this almanac's seasons follow: one AlmanacSettings on its node.
const settings = store.queryCurrent({ typeName: 'AlmanacSettings', nodeId: props.nodeId });
const settingsId = computed(() => settings.ids?.[0]);
const hemisphere = computed<Hemisphere>(() =>
  (settingsId.value && store.resources.AlmanacSettings[settingsId.value]?.value?.hemisphere) || 'northern');
const settingError = ref('');
const savingSetting = ref(false);
async function setHemisphere(h: Hemisphere) {
  if (h === hemisphere.value || savingSetting.value) return;
  settingError.value = '';
  const existing = settingsId.value ? store.resources.AlmanacSettings[settingsId.value]?.value : undefined;
  if (existing) { existing.hemisphere = h; return; }
  savingSetting.value = true;
  try {
    await client.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'AlmanacSettings', nodeId: props.nodeId, value: { hemisphere: h } },
    });
  } catch (err) {
    settingError.value = (err as Error).message;
  } finally {
    savingSetting.value = false;
  }
}

const today = computed(() => seasonOf(new Date(), hemisphere.value));
const shown = computed(() => parseSeasonKey(route.season) ?? today.value);
const isToday = computed(() => seasonKey(shown.value) === seasonKey(today.value));
const go = (by: number) => setRoute({ season: seasonKey(shiftSeason(shown.value, by, hemisphere.value)) });

const entryOf = (id: string): Stored<Entry> | undefined => store.resources.Entry[id]?.value ?? undefined;

/** The turn an entry took in the shown season, and the stage that turn reached. */
function turnHere(e: Stored<Entry>) {
  const s = shown.value;
  const i = e.turns.findLastIndex((t) => t.season === s.season && t.year === s.year);
  if (i < 0) return null;
  const turn = e.turns[i];
  const stage: Stage = i === e.turns.length - 1 ? e.stage : (turn.marks.at(-1)?.stage ?? 'imagining');
  return { turn, stage, nth: i + 1 };
}

/** The picture from the turn shown this season, if that turn has one. */
function photoOf(id: string): string | undefined {
  const e = entryOf(id);
  const here = e && turnHere(e);
  const pid = here?.turn.photo;
  return pid ? store.resources.Photo[pid]?.value?.image : undefined;
}

const byStage = computed(() => {
  const groups = Object.fromEntries(STAGES.map((s) => [s.value, [] as string[]])) as Record<Stage, string[]>;
  for (const id of entries.ids ?? []) {
    const e = entryOf(id);
    const here = e && turnHere(e);
    if (here) groups[here.stage].push(id);
  }
  for (const s of STAGES) groups[s.value].sort((a, b) => (entryOf(a)?.title ?? '').localeCompare(entryOf(b)?.title ?? ''));
  return groups;
});

const elsewhere = computed(() =>
  (entries.ids ?? [])
    .filter((id) => { const e = entryOf(id); return e && !turnHere(e); })
    .sort((a, b) => (entryOf(a)?.title ?? '').localeCompare(entryOf(b)?.title ?? '')),
);

const seasonCount = computed(() => STAGES.reduce((n, s) => n + byStage.value[s.value].length, 0));

// Adding a page
const adding = ref(false);
const newTitle = ref('');
const newKind = ref<Kind>('recipe');
const addError = ref('');
async function addEntry() {
  const title = newTitle.value.trim();
  if (!title) return;
  addError.value = '';
  const profile = store.lmz.profiles[client.claims.profileId]?.value;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Entry', nodeId: props.nodeId,
        value: {
          kind: newKind.value,
          title,
          stage: 'imagining',
          turns: [{ season: shown.value.season, year: shown.value.year, notes: '', marks: [{ stage: 'imagining', at: new Date().toISOString() }] }],
          writtenBy: { name: profile?.name ?? profile?.nickname ?? 'Someone', profileId: client.claims.profileId },
        },
      },
    });
    newTitle.value = '';
    adding.value = false;
  } catch (err) {
    addError.value = (err as Error).message;
  }
}

const kindBadge: Record<Kind, string> = {
  recipe: 'badge-primary', plant: 'badge-success', adventure: 'badge-info', memory: 'badge-secondary',
};
</script>

<template>
  <section class="flex flex-col gap-6">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        <p class="text-sm text-base-content/60">{{ label }}</p>
        <div class="flex items-center gap-1">
          <button class="btn btn-ghost btn-sm btn-square" aria-label="Previous season" @click="go(-1)"><ChevronLeft class="size-5" /></button>
          <h2 class="text-3xl font-bold">{{ seasonLabel(shown.season) }} {{ shown.year }}</h2>
          <button class="btn btn-ghost btn-sm btn-square" aria-label="Next season" @click="go(1)"><ChevronRight class="size-5" /></button>
        </div>
        <p class="px-1 text-sm italic text-base-content/60">{{ seasonMonths(shown.season, hemisphere) }}</p>
        <button v-if="!isToday" class="btn btn-link btn-sm px-1" @click="setRoute({ season: null })">Back to this season</button>
      </div>
      <button v-if="canWrite && !adding" class="btn btn-primary" @click="adding = true"><Plus class="size-4" /> A new page</button>
    </div>

    <form v-if="adding" class="card bg-base-100 shadow-sm" @submit.prevent="addEntry">
      <div class="card-body gap-3">
        <h3 class="font-semibold">Something you're imagining for {{ seasonLabel(shown.season) }}</h3>
        <div class="flex flex-col gap-2 sm:flex-row">
          <select v-model="newKind" class="select sm:w-40">
            <option v-for="k in KINDS" :key="k.value" :value="k.value">{{ k.label }}</option>
          </select>
          <input v-model="newTitle" class="input w-full" placeholder="Grandma's plum cake" autofocus />
        </div>
        <p v-if="addError" class="text-sm text-error">{{ addError }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-ghost" @click="adding = false">Never mind</button>
          <button type="submit" class="btn btn-primary" :disabled="!newTitle.trim()">Add to the almanac</button>
        </div>
      </div>
    </form>

    <div v-if="isPermissionDeniedError(entries.readError)" role="alert" class="alert alert-warning">
      This almanac belongs to someone else, and they haven't opened it to you.
    </div>
    <div v-else-if="entries.readError" role="alert" class="alert alert-error">{{ entries.readError.message }}</div>
    <div v-else-if="entries.ids === undefined" class="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div class="skeleton h-32"></div><div class="skeleton h-32"></div>
    </div>
    <template v-else>
      <p v-if="seasonCount === 0" class="rounded-box border border-dashed border-base-300 bg-base-100 p-6 text-center text-base-content/70">
        Nothing written for {{ seasonLabel(shown.season) }} {{ shown.year }} yet.
        <template v-if="canWrite"> What might this season hold? Start a new page, or open one from elsewhere in the almanac and begin another turn.</template>
      </p>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <template v-for="s in STAGES" :key="s.value">
          <div v-if="byStage[s.value].length > 0" class="flex min-w-0 flex-col gap-2">
            <div>
              <h3 class="text-lg font-semibold">{{ s.label }}</h3>
              <p class="text-xs text-base-content/60">{{ s.hint }}</p>
            </div>
            <button
              v-for="id in byStage[s.value]"
              :key="id"
              class="card bg-base-100 text-left shadow-sm transition hover:shadow-md"
              @click="setRoute({ entry: id })"
            >
              <figure v-if="photoOf(id)" class="h-32 overflow-hidden rounded-t-box">
                <img :src="photoOf(id)" alt="" class="h-full w-full object-cover" />
              </figure>
              <div class="card-body gap-1 p-4">
                <div class="flex items-center gap-2">
                  <span class="badge badge-soft badge-sm" :class="kindBadge[entryOf(id)?.kind ?? 'memory']">{{ kindLabel(entryOf(id)?.kind ?? 'memory') }}</span>
                  <span v-if="(entryOf(id)?.turns.length ?? 0) > 1" class="text-xs text-base-content/60">{{ entryOf(id)?.turns.length }} turns</span>
                </div>
                <p class="font-semibold break-words">{{ entryOf(id)?.title }}</p>
                <p v-if="entryOf(id)?.kind === 'recipe' && entryOf(id)?.recipe?.makes" class="text-xs text-base-content/60 break-words">{{ entryOf(id)?.recipe?.makes }}</p>
                <p v-if="entryOf(id)?.cameFrom" class="text-xs italic text-base-content/60">from {{ entryOf(id)?.cameFrom?.almanac }}</p>
              </div>
            </button>
          </div>
        </template>
      </div>

      <details v-if="elsewhere.length > 0" class="collapse collapse-arrow bg-base-100 shadow-sm">
        <summary class="collapse-title font-semibold">Elsewhere in the almanac ({{ elsewhere.length }})</summary>
        <div class="collapse-content">
          <ul class="flex flex-col divide-y divide-base-300">
            <li v-for="id in elsewhere" :key="id">
              <button class="flex w-full flex-wrap items-center gap-2 py-2 text-left" @click="setRoute({ entry: id })">
                <span class="badge badge-soft badge-sm" :class="kindBadge[entryOf(id)?.kind ?? 'memory']">{{ kindLabel(entryOf(id)?.kind ?? 'memory') }}</span>
                <span class="min-w-0 break-words">{{ entryOf(id)?.title }}</span>
                <span class="ml-auto text-xs text-base-content/60">
                  last turn {{ seasonLabel(entryOf(id)?.turns.at(-1)?.season ?? 'spring') }} {{ entryOf(id)?.turns.at(-1)?.year }}
                </span>
              </button>
            </li>
          </ul>
        </div>
      </details>
    </template>

    <div class="flex flex-wrap items-center gap-2 border-t border-base-300 pt-4 text-sm text-base-content/70">
      <span>Seasons in this almanac follow the</span>
      <div class="join" role="group" aria-label="Seasons follow">
        <button
          v-for="h in (['northern', 'southern'] as const)"
          :key="h"
          class="btn btn-xs join-item"
          :class="hemisphere === h ? 'btn-primary' : 'btn-ghost'"
          :disabled="!canWrite || settings.ids === undefined"
          @click="setHemisphere(h)"
        >{{ h === 'northern' ? 'Northern' : 'Southern' }}</button>
      </div>
      <span>hemisphere.</span>
      <span v-if="settingError" class="text-error">{{ settingError }}</span>
    </div>

    <EntryDetail v-if="route.entry" :key="route.entry" :id="route.entry" :can-write="canWrite" :shown="shown" :hemisphere="hemisphere" />
  </section>
</template>
