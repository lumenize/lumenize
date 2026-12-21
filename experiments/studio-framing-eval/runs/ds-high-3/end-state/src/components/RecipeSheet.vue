<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { STAGES, SEASONS } from '../stages';

/* One recipe read as a page of the notebook — the same fields the open recipe shows,
   laid out to be read rather than edited. Used where a recipe has to be seen without
   a click (the picker's look inside an almanac). */
const props = defineProps<{ id: string }>();

const recipe = computed(() => store.resources.Recipe?.[props.id]?.value);
const stage = computed(() => STAGES.find((s) => s.key === recipe.value?.stage));
const seasonLine = computed(() =>
  [SEASONS.find((s) => s.key === recipe.value?.season)?.label, recipe.value?.year ? String(recipe.value.year) : '']
    .filter(Boolean)
    .join(' '),
);
</script>

<template>
  <div v-if="store.resources.Recipe?.[id]?.readError" role="alert" class="alert alert-warning">
    <span>You can't see this recipe.</span>
  </div>
  <div v-else-if="!recipe" class="skeleton h-40"></div>
  <!-- A page of the notebook rather than a form: a rule down the margin, the title in the
       display serif, the notes written out, and who it came from at the foot. -->
  <article
    v-else
    class="rounded-box bg-base-100 border border-base-300 border-l-4 border-l-primary/30 px-5 py-5 sm:px-7 sm:py-6 flex flex-col gap-5 min-w-0"
  >
    <header class="flex flex-col gap-2">
      <h4 class="font-display text-2xl font-semibold leading-snug break-words">{{ recipe?.title }}</h4>
      <p class="text-sm text-base-content/60 break-words">
        Resting in {{ stage?.label ?? 'the cycle' }}<span v-if="stage"> — {{ stage.blurb }}</span>
      </p>
      <p v-if="seasonLine" class="text-sm text-base-content/60">{{ seasonLine }}</p>
    </header>

    <p
      v-if="recipe?.notes"
      class="font-display text-base leading-relaxed whitespace-pre-line text-base-content/85 break-words sm:text-lg"
    >
      {{ recipe?.notes }}
    </p>
    <p v-else class="text-sm italic text-base-content/40">nothing written down here yet</p>

    <dl class="border-t border-base-300 pt-4 flex flex-col gap-1 text-sm">
      <div class="flex flex-wrap gap-x-2 min-w-0">
        <dt class="text-base-content/50">Written by</dt>
        <dd class="font-medium break-words">{{ recipe?.writtenBy || 'not written down' }}</dd>
      </div>
      <div class="flex flex-wrap gap-x-2 min-w-0">
        <dt class="text-base-content/50">Came from</dt>
        <dd class="italic break-words">{{ recipe?.cameFrom || 'not written down' }}</dd>
      </div>
    </dl>
  </article>
</template>
