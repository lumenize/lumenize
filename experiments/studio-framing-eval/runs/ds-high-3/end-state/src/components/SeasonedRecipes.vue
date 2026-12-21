<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { SEASONS, type SeasonKey } from '../stages';
import RecipeCard from './RecipeCard.vue';

/* An almanac's recipes, laid out gently: this season's first, then the ones that belong
   to no season in particular, then the rest — so nothing is ever hidden. */
const props = defineProps<{ ids: string[]; season: SeasonKey }>();
const emit = defineEmits<{ open: [id: string] }>();

const seasonLabel = computed(() => SEASONS.find((s) => s.key === props.season)?.label ?? '');
const seasonOfId = (id: string) => store.resources.Recipe?.[id]?.value?.season;

const nearby = computed(() => props.ids.filter((id) => seasonOfId(id) === props.season));
const anyTime = computed(() => props.ids.filter((id) => !seasonOfId(id)));
const elsewhere = computed(() =>
  props.ids.filter((id) => {
    const s = seasonOfId(id);
    return !!s && s !== props.season;
  }),
);
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-base-300 pb-2">
        <h3 class="text-xl font-semibold">Resting nearby</h3>
        <p class="text-sm text-base-content/50">things that belong to {{ seasonLabel.toLowerCase() }}</p>
      </div>
      <div v-if="nearby.length" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <RecipeCard v-for="id in nearby" :key="id" :id="id" show-stage @open="emit('open', id)" />
      </div>
      <p v-else class="text-sm text-base-content/40 italic">
        nothing marked for {{ seasonLabel.toLowerCase() }} just now
      </p>
    </section>

    <section v-if="anyTime.length" class="flex flex-col gap-3">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-base-300 pb-2">
        <h3 class="text-xl font-semibold">Any time of year</h3>
        <p class="text-sm text-base-content/50">no season in particular</p>
      </div>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <RecipeCard v-for="id in anyTime" :key="id" :id="id" show-stage @open="emit('open', id)" />
      </div>
    </section>

    <section v-if="elsewhere.length" class="flex flex-col gap-3">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-base-300 pb-2">
        <h3 class="text-xl font-semibold">From other seasons</h3>
        <p class="text-sm text-base-content/50">kept for when their season comes round</p>
      </div>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <RecipeCard v-for="id in elsewhere" :key="id" :id="id" show-stage @open="emit('open', id)" />
      </div>
    </section>
  </div>
</template>
