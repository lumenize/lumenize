<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { STAGES, STAGE_LABEL, STAGE_HINT, KIND_LABEL, SEASONS, SEASON_LABEL } from '../words';

const props = defineProps<{ nodeId: string; season: string | null }>();
const emit = defineEmits<{ open: [id: string] }>();

// Every entry kept in this person's own almanac. No filter — the season is a
// gentle narrowing done in the page, so switching seasons never re-reads anything.
const entries = store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId });

const groups = computed(() => {
  const ids = entries.ids;
  if (!ids) return [];
  const shown = ids.filter((id) => {
    const entry = store.resources.Entry[id]?.value;
    if (!entry) return false;
    return props.season === null || entry.season === props.season;
  });
  return STAGES.map((stage) => ({
    stage,
    ids: shown.filter((id) => store.resources.Entry[id]?.value?.stage === stage),
  })).filter((group) => group.ids.length > 0);
});

function titleOf(id: string): string {
  return store.resources.Entry[id]?.value?.title ?? 'Untitled';
}

function kindLabel(id: string): string {
  const kind = store.resources.Entry[id]?.value?.kind;
  return kind ? (KIND_LABEL[kind] ?? '') : '';
}

function seasonLabel(id: string): string {
  const season = store.resources.Entry[id]?.value?.season;
  return season ? (SEASON_LABEL[season] ?? '') : '';
}

/** The season being shown, as a word — null for one of the four, '' for anything else. */
const seasonWord = computed(() => {
  const value = props.season;
  if (!value) return '';
  return (SEASONS as readonly string[]).includes(value) ? SEASON_LABEL[value as (typeof SEASONS)[number]] : '';
});
</script>

<template>
  <div v-if="entries.readError" role="alert" class="alert alert-warning">
    <span>
      This almanac can't be opened right now. {{ entries.readError.message }}
    </span>
  </div>

  <div v-else-if="!entries.ids" class="flex flex-col gap-3">
    <div class="skeleton h-24 rounded-box"></div>
    <div class="skeleton h-24 rounded-box"></div>
  </div>

  <div v-else-if="entries.ids.length === 0" class="text-center py-12 px-4">
    <p class="font-display text-xl text-base-content/80">Nothing here yet.</p>
    <p class="text-base-content/60 mt-2 max-w-sm mx-auto">
      Whenever something catches your eye — a recipe, a seed, a walk — add it, and let it rest
      in whichever stage feels right.
    </p>
  </div>

  <template v-else>
    <p v-if="groups.length === 0" class="text-center py-12 text-base-content/60">
      Nothing filed under {{ seasonWord || 'that season' }} yet.
    </p>

    <section v-for="group in groups" :key="group.stage" class="mb-10">
      <div class="mb-3">
        <h2 class="font-display text-xl text-primary">{{ STAGE_LABEL[group.stage] }}</h2>
        <p class="text-sm text-base-content/50">{{ STAGE_HINT[group.stage] }}</p>
      </div>
      <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="id in group.ids" :key="id" class="min-w-0">
          <button
            type="button"
            class="card bg-base-100 border border-base-300 w-full text-left p-4 gap-1 hover:border-primary transition-colors"
            @click="emit('open', id)"
          >
            <span class="text-xs uppercase tracking-wider text-base-content/50">
              {{ kindLabel(id) }}
            </span>
            <span class="font-display text-lg break-words">{{ titleOf(id) }}</span>
            <span class="text-sm text-base-content/60 mt-1">{{ seasonLabel(id) }}</span>
          </button>
        </li>
      </ul>
    </section>
  </template>
</template>
