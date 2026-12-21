<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import type { SeasonKey } from '../stages';
import SeasonedRecipes from './SeasonedRecipes.vue';
import RecipeSheet from './RecipeSheet.vue';

/* A look inside an almanac without opening it: one of its recipes opened up in full
   first — so a person who cannot click still sees what a recipe reads like, and sees it
   without scrolling — and then the same gentle Today layout the almanac itself shows. */
const props = defineProps<{ nodeId: string; season: SeasonKey }>();
const emit = defineEmits<{ open: [id: string] }>();

// Read inside a computed so the query follows the node it is given: the picker may swap
// which almanac it shows once it knows how much is written in each.
const recipes = computed(() => store.queryCurrent({ typeName: 'Recipe', nodeId: props.nodeId }));
const ids = computed(() => recipes.value.ids ?? []);

// The one being remembered if there is one — a memory kept is the heart of an almanac —
// and otherwise the first one written down.
const openedId = computed<string | undefined>(() => {
  const all = ids.value;
  return (
    all.find((id) => store.resources.Recipe?.[id]?.value?.stage === 'remembering') ?? all[0]
  );
});
</script>

<template>
  <p v-if="recipes.readError" class="text-sm text-base-content/50">not open to you just now</p>
  <div v-else-if="recipes.ids === undefined" class="flex flex-col gap-3">
    <div class="skeleton h-16"></div>
    <div class="skeleton h-16"></div>
  </div>
  <p v-else-if="ids.length === 0" class="text-sm text-base-content/50 italic">a blank page so far</p>
  <div v-else class="flex flex-col gap-8">
    <section v-if="openedId" class="flex flex-col gap-3">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-base-300 pb-2">
        <h3 class="text-xl font-semibold">One of them, opened up</h3>
        <p class="text-sm text-base-content/50">as it reads when you open it</p>
      </div>
      <RecipeSheet :id="openedId" />
      <button type="button" class="btn btn-ghost btn-sm w-fit" @click="emit('open', openedId)">
        Open this recipe
      </button>
    </section>

    <SeasonedRecipes :ids="ids" :season="props.season" @open="(id) => emit('open', id)" />
  </div>
</template>
