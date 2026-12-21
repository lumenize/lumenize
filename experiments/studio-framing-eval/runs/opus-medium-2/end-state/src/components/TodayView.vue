<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { go } from '../route';
import { STAGES, seasonOf, seasonLabel, type Hemisphere } from '../almanac';
import { STAGE_ICONS } from '../stageIcons';
import StageWheel from './StageWheel.vue';

const props = defineProps<{ ids: string[]; hemisphere: Hemisphere; name: string }>();

const now = computed(() => seasonOf(new Date(), props.hemisphere));
const recipeOf = (id: string) => store.resources.Recipe[id]?.value;
const stageLabel = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key;

const greeting = computed(() => {
  const h = new Date().getHours();
  if (h < 5) return 'A quiet night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
});

const dateLine = computed(() =>
  new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
);

/** What is resting with this person in the season they are in now. */
const resting = computed(() =>
  props.ids
    .filter((id) => {
      const r = recipeOf(id);
      return r && r.season === now.value.season && r.year === now.value.year;
    })
    .sort((a, b) => recipeOf(a)!.title.localeCompare(recipeOf(b)!.title)),
);

/** The same season, a year ago — a small memory, never a task. */
const aYearAgo = computed(() =>
  props.ids.filter((id) => {
    const r = recipeOf(id);
    return r && r.season === now.value.season && r.year === now.value.year - 1;
  }),
);

const marked = computed(() => [...new Set(resting.value.map((id) => recipeOf(id)?.stage).filter((s) => s != null))]);
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="text-center sm:text-left">
      <p class="text-sm italic text-base-content/60">{{ dateLine }}</p>
      <h2 class="text-3xl font-semibold md:text-4xl">{{ greeting }}</h2>
      <p class="mt-1 text-lg text-base-content/80">It's {{ seasonLabel(now, hemisphere) }} in {{ name }}.</p>
    </section>

    <div class="flex flex-col gap-6 md:flex-row md:items-start">
      <div class="mx-auto w-full max-w-72 md:mx-0 md:w-72 md:shrink-0">
        <StageWheel :marked="marked">
          <p class="text-xs italic leading-snug text-base-content/60">round and round, season after season</p>
        </StageWheel>
      </div>

      <section class="flex min-w-0 flex-1 flex-col gap-4">
        <h3 class="text-xl font-semibold">Here's what's resting with you this season</h3>

        <div v-if="resting.length === 0" class="rounded-box border border-dashed border-base-300 bg-base-100 p-6 text-center">
          <p class="text-lg">🍵</p>
          <p class="italic text-base-content/70">
            Nothing is resting with you just now. That's a fine way for a season to be.
          </p>
          <button class="btn btn-ghost btn-sm mt-2" @click="go({ view: 'season', season: null })">Open this season's page</button>
        </div>

        <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            v-for="id in resting"
            :key="id"
            class="card min-w-0 border border-base-300 bg-base-100 text-left transition hover:border-primary/50"
            @click="go({ recipe: id })"
          >
            <div class="card-body flex-row items-center gap-3 p-4">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-full border border-base-300 text-primary">
                <component :is="STAGE_ICONS[recipeOf(id)!.stage]" class="size-4" />
              </span>
              <span class="min-w-0">
                <span class="block break-words font-semibold">{{ recipeOf(id)?.title }}</span>
                <span class="block text-sm italic text-base-content/60">resting at {{ stageLabel(recipeOf(id)!.stage) }}</span>
              </span>
            </div>
          </button>
        </div>

        <div v-if="aYearAgo.length" class="rounded-box bg-base-100/60 p-4">
          <p class="text-sm italic text-base-content/70">This time last year, you had with you:</p>
          <p class="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            <button
              v-for="id in aYearAgo"
              :key="id"
              class="link link-hover text-primary"
              @click="go({ recipe: id })"
            >{{ recipeOf(id)?.title }}</button>
          </p>
        </div>

        <p>
          <button class="link link-hover text-sm italic text-base-content/60" @click="go({ view: 'season', season: null })">
            Turn to the whole season's page →
          </button>
        </p>
      </section>
    </div>
  </div>
</template>
