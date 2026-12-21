<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { STAGE_LABEL, SEASON_LABEL } from '../words';

const props = defineProps<{ nodeId: string; season: string | null }>();
const emit = defineEmits<{ open: [id: string] }>();

// Every plan kept in this person's own almanac. The season is a gentle narrowing
// done in the page, so switching seasons never re-reads anything.
const plans = store.queryCurrent({ typeName: 'Plan', nodeId: props.nodeId });

const shown = computed(() => {
  const ids = plans.ids;
  if (!ids) return [];
  return ids.filter((id) => {
    const plan = store.resources.Plan[id]?.value;
    if (!plan) return false;
    return props.season === null || plan.season === props.season;
  });
});

function titleOf(id: string): string {
  return store.resources.Plan[id]?.value?.title ?? 'Untitled';
}

function stageLabel(id: string): string {
  const stage = store.resources.Plan[id]?.value?.stage;
  return stage ? (STAGE_LABEL[stage] ?? '') : '';
}

function seasonLabel(id: string): string {
  const season = store.resources.Plan[id]?.value?.season;
  return season ? (SEASON_LABEL[season] ?? '') : '';
}

/** The recipes this plan points at, by name — read one by one, so each follows its own entry. */
function recipeNames(id: string): string[] {
  const recipes = store.resources.Plan[id]?.value?.recipes;
  if (!recipes) return [];
  return recipes
    .map((rid: string) => store.resources.Entry[rid]?.value?.title)
    .filter((title: string | undefined): title is string => !!title);
}
</script>

<template>
  <div v-if="plans.readError" role="alert" class="alert alert-warning mb-10">
    <span>These plans can't be opened right now. {{ plans.readError.message }}</span>
  </div>

  <div v-else-if="!plans.ids" class="skeleton h-20 rounded-box mb-10"></div>

  <section v-else-if="shown.length > 0" class="mb-10">
    <div class="mb-3">
      <h2 class="font-display text-xl text-primary">Plans for an occasion</h2>
      <p class="text-sm text-base-content/50">Getting ready for something, with its own lists</p>
    </div>
    <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="id in shown" :key="id" class="min-w-0">
        <button
          type="button"
          class="card bg-base-100 border border-base-300 w-full text-left p-4 gap-1 hover:border-primary transition-colors"
          @click="emit('open', id)"
        >
          <span class="text-xs uppercase tracking-wider text-base-content/50">
            {{ stageLabel(id) }} · {{ seasonLabel(id) }}
          </span>
          <span class="font-display text-lg break-words">{{ titleOf(id) }}</span>
          <span v-if="recipeNames(id).length > 0" class="text-sm text-base-content/60 mt-1 break-words">
            {{ recipeNames(id).join(' · ') }}
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>
