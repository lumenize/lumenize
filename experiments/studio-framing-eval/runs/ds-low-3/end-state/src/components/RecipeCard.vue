<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { SEASON_LABEL, STAGE_LABEL, STAGE_PAST } from '../almanac';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [] }>();

const recipe = computed(() => store.resources.Recipe[props.id]?.value);

/** "imagined in spring, prepared in autumn" — the journey so far, in plain words. */
const journey = computed(() => {
  const steps = recipe.value?.journey ?? [];
  return steps
    .map((step: { stage: string; season: string }) =>
      `${STAGE_PAST[step.stage as keyof typeof STAGE_PAST]} in ${SEASON_LABEL[step.season as keyof typeof SEASON_LABEL].toLowerCase()}`)
    .join(', ');
});
</script>

<template>
  <button
    v-if="recipe"
    type="button"
    class="card w-full bg-base-100 text-left shadow-sm transition hover:shadow-md"
    @click="emit('open')"
  >
    <div class="card-body gap-2 p-5">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="card-title min-w-0 flex-1 break-words text-xl">{{ recipe.title }}</h2>
        <span class="badge badge-secondary badge-sm">{{ SEASON_LABEL[recipe.season] }}</span>
        <span class="badge badge-outline badge-sm">{{ STAGE_LABEL[recipe.stage] }}</span>
      </div>
      <p v-if="journey" class="text-sm text-base-content/60">{{ journey }}</p>
      <p v-if="recipe.fromWhom" class="text-sm text-base-content/70">From {{ recipe.fromWhom }}</p>
      <p v-if="recipe.cameFrom && recipe.cameFrom !== recipe.fromWhom" class="text-sm text-base-content/60">
        {{ recipe.cameFrom }}
      </p>
    </div>
  </button>
</template>
