<script setup lang="ts">
import { computed } from 'vue';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import { store } from '../nebula';
import { SEASON_ORDER, STAGE_LABEL } from '../almanac';
import type { Stage } from '../almanac';
import EntryCard from './EntryCard.vue';
import PlanCard from './PlanCard.vue';

const props = defineProps<{ nodeId: string; stageFilter?: Stage | null }>();
const emit = defineEmits<{ open: [id: string]; openPlan: [id: string] }>();

// One live list of this person's pages, read at their own almanac node, and one of their plans.
const entries = store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId });
const plans = store.queryCurrent({ typeName: 'Plan', nodeId: props.nodeId });

/** The pages and plans on screen, newest season first — the almanac read backwards through the years. */
const shown = computed(() => {
  const rows: { id: string; plan: boolean; year: number; season: number; title: string }[] = [];
  for (const id of entries.ids ?? []) {
    const v = store.resources.Entry[id]?.value;
    if (!v) continue;
    if (props.stageFilter && v.stage !== props.stageFilter) continue;
    rows.push({ id, plan: false, year: v.year, season: SEASON_ORDER[v.season], title: v.title });
  }
  for (const id of plans.ids ?? []) {
    const v = store.resources.Plan[id]?.value;
    if (!v) continue;
    if (props.stageFilter && v.stage !== props.stageFilter) continue;
    rows.push({ id, plan: true, year: v.year, season: SEASON_ORDER[v.season], title: v.title });
  }
  return rows.sort((a, b) => (b.year - a.year) || (b.season - a.season) || a.title.localeCompare(b.title));
});

const loading = computed(() => !entries.ids || !plans.ids);

const emptyText = computed(() =>
  props.stageFilter
    ? `Nothing is at ${STAGE_LABEL[props.stageFilter].toLowerCase()} just now.`
    : 'Nothing written here yet. When something catches your eye, write it down.',
);
</script>

<template>
  <div v-if="entries.readError" role="alert" class="alert alert-warning">
    <span>
      {{ isPermissionDeniedError(entries.readError) ? 'You cannot see this almanac.' : entries.readError.message }}
    </span>
  </div>

  <div v-else-if="loading" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
    <div v-for="n in 3" :key="n" class="card skeleton h-32"></div>
  </div>

  <p v-else-if="shown.length === 0" class="font-display text-lg text-base-content/60 py-8 text-center">
    {{ emptyText }}
  </p>

  <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
    <template v-for="row in shown" :key="row.id">
      <PlanCard v-if="row.plan" :id="row.id" @open="emit('openPlan', row.id)" />
      <EntryCard v-else :id="row.id" @open="emit('open', row.id)" />
    </template>
  </div>
</template>
