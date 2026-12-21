<script setup lang="ts">
import { computed, ref } from 'vue';
import { store } from '../nebula';
import { navigate, query } from '../url';
import {
  STAGES, STAGE_LABEL, STAGE_HINT, KIND_LABEL, HEMISPHERE_LABEL,
  currentSeason, hemisphereOf, spiritLine, parseSeason, parseYear, seasonKey, seasonTitle, stepSeason, type Season,
} from '../almanac';
import Globe from '~icons/lucide/globe';
import KindIcon from './KindIcon.vue';
import SeasonIcon from './SeasonIcon.vue';
import NewEntryForm from './NewEntryForm.vue';
import ChevronLeft from '~icons/lucide/chevron-left';
import ChevronRight from '~icons/lucide/chevron-right';
import Plus from '~icons/lucide/plus';
import Repeat from '~icons/lucide/repeat';

const props = defineProps<{ ids: string[]; almanacId: string; mine: boolean; label: string }>();

const hemi = computed(() => hemisphereOf(props.almanacId));
const now = computed(() => currentSeason(hemi.value));
const season = computed<Season>(() => parseSeason(query.value.get('season')) ?? now.value.season);
const year = computed(() => parseYear(query.value.get('year')) ?? now.value.year);
const isNow = computed(() => season.value === now.value.season && year.value === now.value.year);
const adding = ref(false);
const title = (s: Season, y: number) => seasonTitle(s, y, hemi.value);

function step(delta: number) {
  const s = stepSeason(season.value, year.value, delta, hemi.value);
  navigate({ season: s.season, year: String(s.year) });
}

const entryOf = (id: string) => store.resources.Entry[id]?.value;

const inSeason = computed(() => props.ids.filter((id) => {
  const e = entryOf(id);
  return !!e && e.season === season.value && e.year === year.value;
}));

const byStage = computed(() => STAGES.map((stage) => ({
  stage,
  ids: inSeason.value
    .filter((id) => entryOf(id)?.stage === stage)
    .sort((a, b) => (entryOf(a)?.title ?? '').localeCompare(entryOf(b)?.title ?? '')),
})));

/** Every other season that has pages, newest first, to turn back to. */
const otherSeasons = computed(() => {
  const seen = new Map<number, { season: Season; year: number; count: number }>();
  for (const id of props.ids) {
    const e = entryOf(id);
    if (!e || (e.season === season.value && e.year === year.value)) continue;
    const key = seasonKey(e.season, e.year, hemi.value);
    const found = seen.get(key);
    if (found) found.count += 1;
    else seen.set(key, { season: e.season, year: e.year, count: 1 });
  }
  return [...seen.entries()].sort((a, b) => b[0] - a[0]).map(([key, v]) => ({ key, ...v }));
});

const grewFromYear = (id: string) => {
  const from = entryOf(id)?.grewFrom;
  const earlier = from ? entryOf(from) : undefined;
  return earlier ? title(earlier.season, earlier.year) : null;
};
</script>

<template>
  <div class="flex flex-col gap-8">
    <div v-if="!mine" class="alert bg-base-200 border-base-300 text-sm">
      You're reading {{ label }}. You can see it because you look after this app.
    </div>

    <section class="flex flex-col items-center gap-2 text-center">
      <div class="flex items-center gap-2 sm:gap-4">
        <button class="btn btn-ghost btn-circle" aria-label="The season before" @click="step(-1)">
          <ChevronLeft class="size-5" />
        </button>
        <h1 class="flex items-center gap-3 text-3xl sm:text-4xl">
          <SeasonIcon :season="season" icon-class="size-7 text-primary" />
          {{ title(season, year) }}
        </h1>
        <button class="btn btn-ghost btn-circle" aria-label="The season after" @click="step(1)">
          <ChevronRight class="size-5" />
        </button>
      </div>
      <button v-if="!isNow" class="btn btn-link btn-sm text-base-content/70" @click="navigate({ season: null, year: null })">
        Back to this season
      </button>
      <p v-else class="text-sm italic text-base-content/60">This season</p>
      <button class="btn btn-ghost btn-xs text-base-content/60" @click="navigate({ settings: 'seasons' })">
        <Globe class="size-3" /> {{ HEMISPHERE_LABEL[hemi] }} seasons
      </button>
    </section>

    <NewEntryForm v-if="adding" :almanac-id="almanacId" :season="season" :year="year" @close="adding = false" />
    <div v-else class="flex justify-center">
      <button class="btn btn-primary" @click="adding = true"><Plus class="size-4" /> Add a page</button>
    </div>

    <p v-if="inSeason.length === 0" class="text-center italic text-base-content/60">
      No pages for {{ title(season, year) }} yet. There's no hurry.
    </p>

    <section v-for="group in byStage" :key="group.stage" class="flex flex-col gap-3">
      <div class="flex items-baseline gap-3 border-b border-base-300 pb-1">
        <h2 class="text-xl">{{ STAGE_LABEL[group.stage] }}</h2>
        <span class="text-sm italic text-base-content/60">{{ STAGE_HINT[group.stage] }}</span>
      </div>
      <p v-if="group.ids.length === 0" class="text-sm text-base-content/40">Nothing here just now.</p>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          v-for="id in group.ids" :key="id"
          class="card bg-base-200 border border-base-300 min-w-0 text-left transition hover:border-primary"
          @click="navigate({ entry: id })"
        >
          <div class="card-body flex-row items-start gap-3 p-4">
            <KindIcon :kind="entryOf(id)?.kind ?? 'memory'" icon-class="size-5 mt-1 shrink-0 text-secondary" />
            <div class="min-w-0">
              <div class="font-display text-lg break-words">{{ entryOf(id)?.title || 'Untitled page' }}</div>
              <div class="text-sm text-base-content/60">
                {{ KIND_LABEL[entryOf(id)?.kind ?? 'memory'] }}<template v-if="spiritLine(entryOf(id)?.archetype, entryOf(id)?.supporting)"> · {{ spiritLine(entryOf(id)?.archetype, entryOf(id)?.supporting) }}</template>
              </div>
              <div v-if="grewFromYear(id)" class="mt-1 flex items-center gap-1 text-xs text-base-content/60">
                <Repeat class="size-3" /> Brought round from {{ grewFromYear(id) }}
              </div>
            </div>
          </div>
        </button>
      </div>
    </section>

    <section v-if="otherSeasons.length > 0" class="flex flex-col gap-3 border-t border-base-300 pt-6">
      <h2 class="text-lg">Turn the pages</h2>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in otherSeasons" :key="s.key"
          class="btn btn-sm btn-ghost border-base-300"
          @click="navigate({ season: s.season, year: String(s.year) })"
        >
          <SeasonIcon :season="s.season" icon-class="size-4" />
          {{ title(s.season, s.year) }}
          <span class="badge badge-sm badge-ghost">{{ s.count }}</span>
        </button>
      </div>
    </section>
  </div>
</template>
