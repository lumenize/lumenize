<script setup lang="ts">
import { computed } from 'vue';
import Leaf from '~icons/lucide/leaf';
import Lightbulb from '~icons/lucide/lightbulb';
import { store } from '../nebula';
import { byTitle, useAlmanac } from '../almanac';
import type { Season } from '../ontology';
import { SEASON_BG, SEASON_BORDER, SEASON_LABEL } from '../season';
import { go } from '../url';
import RecipeCard from './RecipeCard.vue';

const props = defineProps<{ nodeId: string }>();
const { nowSeason, latest, pastYears, yearsInRow } = useAlmanac(() => props.nodeId);

const now = new Date();
const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';
const today = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

const SEASON_LINE: Record<Season, string> = {
  spring: 'Light returning, and everything beginning again.',
  summer: 'Long days, ripe fruit and full tables.',
  autumn: 'Gathering in, and the kitchen warm again.',
  winter: 'Short days, slow cooking, and time to look back.',
};

/** What sits in the almanac for this season, newest of each row. */
const thisSeason = computed(() =>
  latest.value.filter((id) => store.resources.Recipe[id]?.value?.season === nowSeason.value).sort(byTitle));

/** A page from an earlier year of this season, with something written to look back on. */
const fromBefore = computed(() => {
  const ids = pastYears.value.filter((id) => {
    const r = store.resources.Recipe[id]?.value;
    return r?.season === nowSeason.value && (r.reflection?.trim() || r.memories?.trim());
  });
  ids.sort((a, b) => (store.resources.Recipe[b]?.value?.year ?? 0) - (store.resources.Recipe[a]?.value?.year ?? 0));
  return ids[0];
});
const fromBeforeRec = computed(() => (fromBefore.value ? store.resources.Recipe[fromBefore.value]?.value : undefined));
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-2">
      <p class="text-sm uppercase tracking-widest text-base-content/60">{{ today }}</p>
      <h1 class="font-display text-4xl">{{ greeting }}</h1>
      <p class="flex items-center gap-2 text-base-content/80">
        <span class="size-3 rounded-full" :class="SEASON_BG[nowSeason]" aria-hidden="true"></span>
        <span>It's {{ SEASON_LABEL[nowSeason].toLowerCase() }}. {{ SEASON_LINE[nowSeason] }}</span>
      </p>
    </section>

    <section v-if="fromBefore && fromBeforeRec" class="card border-l-4 bg-base-100 shadow-sm" :class="SEASON_BORDER[fromBeforeRec.season]">
      <div class="card-body gap-2">
        <p class="text-sm uppercase tracking-widest text-base-content/60">From {{ SEASON_LABEL[fromBeforeRec.season].toLowerCase() }} {{ fromBeforeRec.year }}</p>
        <h2 class="font-display text-xl break-words">{{ fromBeforeRec.title }}</h2>
        <p class="whitespace-pre-wrap italic text-base-content/80 line-clamp-4">“{{ (fromBeforeRec.reflection?.trim() || fromBeforeRec.memories?.trim()) }}”</p>
        <button class="btn btn-ghost btn-sm self-start" @click="go({ recipe: fromBefore })">Turn to that page</button>
      </div>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="font-display text-2xl">In your almanac this {{ SEASON_LABEL[nowSeason].toLowerCase() }}</h2>
      <div v-if="thisSeason.length > 0" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <RecipeCard v-for="id in thisSeason" :key="id" :id="id" :years="yearsInRow(id)" />
      </div>
      <p v-else class="text-base-content/70">Nothing written for this season yet. The page is here whenever something comes to mind.</p>
    </section>

    <section class="flex flex-wrap gap-2">
      <button class="btn btn-outline" @click="go({ view: 'season' })"><Leaf class="size-4" /> Every season</button>
      <button class="btn btn-outline" @click="go({ view: 'inspiration' })"><Lightbulb class="size-4" /> A little inspiration</button>
    </section>
  </div>
</template>
