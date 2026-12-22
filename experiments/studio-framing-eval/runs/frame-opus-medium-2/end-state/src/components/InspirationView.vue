<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAlmanac } from '../almanac';
import { SEASON_CARD, SEASON_LABEL, SEASON_TEXT, SEASONS } from '../season';
import { TEMPLATES } from '../templates';
import NewRecipeForm from './NewRecipeForm.vue';

const props = defineProps<{ nodeId: string }>();
const { nowSeason, canWrite } = useAlmanac(() => props.nodeId);

/** The almanac's templates, this season's first. */
const ordered = computed(() => {
  const rank = (s: string) => (SEASONS.indexOf(s as never) - SEASONS.indexOf(nowSeason.value) + 4) % 4;
  return [...TEMPLATES].sort((a, b) => rank(a.season) - rank(b.season));
});
const starting = ref<string>();
</script>

<template>
  <div class="flex flex-col gap-6">
    <section class="flex flex-col gap-2">
      <p class="text-sm uppercase tracking-widest text-base-content/60">Inspiration</p>
      <h1 class="font-display text-4xl">Something to try</h1>
      <p class="text-base-content/70">A few recipes the almanac keeps to start from. Take one and make it your own.</p>
    </section>

    <NewRecipeForm
      v-if="starting"
      :key="starting"
      :node-id="nodeId"
      :now-season="nowSeason"
      :template="starting"
      @close="starting = undefined"
    />

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <article v-for="t in ordered" :key="t.slug" class="card border-l-4 shadow-sm min-w-0" :class="SEASON_CARD[t.season]">
        <div class="card-body gap-2 p-5">
          <span class="text-xs uppercase tracking-widest" :class="SEASON_TEXT[t.season]">
            {{ SEASON_LABEL[t.season] }}<span v-if="t.season === nowSeason"> · now</span>
          </span>
          <h2 class="font-display text-lg break-words">{{ t.name }}</h2>
          <p class="whitespace-pre-wrap text-sm text-base-content/70 line-clamp-3">{{ t.tips }}</p>
          <button v-if="canWrite" class="btn btn-sm btn-primary self-start mt-1" @click="starting = t.slug">Start from this</button>
        </div>
      </article>
    </div>
  </div>
</template>
