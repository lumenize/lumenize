<script setup lang="ts">
import { computed } from 'vue';
import EntryCard from './EntryCard.vue';
import { SEASON_LABEL, STAGES, STAGE_LABEL, hemisphere, lastMovedAt, seasonOf, useEntries } from '../almanac';

const emit = defineEmits<{ open: [id: string] }>();

const { ids, rows } = useEntries();

const now = new Date();
const thisSeason = computed(() => seasonOf(now, hemisphere.value));

const byRecent = (a: { snap: unknown }, b: { snap: unknown }) =>
  lastMovedAt(b.snap as never) - lastMovedAt(a.snap as never);

const inSeason = computed(() =>
  rows.value.filter((r) => r.snap.value?.season === thisSeason.value).sort(byRecent));

const groups = computed(() =>
  STAGES.map((stage) => ({
    stage,
    label: STAGE_LABEL[stage],
    rows: inSeason.value.filter((r) => r.snap.value?.stage === stage),
  })).filter((g) => g.rows.length > 0));
</script>

<template>
  <section class="flex flex-col gap-8">
    <div>
      <h2 class="text-xl md:text-2xl">{{ SEASON_LABEL[thisSeason] }}</h2>
      <p class="mt-1 text-sm text-base-content/60">
        Everything that belongs to this time of year.
      </p>
    </div>

    <div v-if="ids === undefined" class="flex flex-col gap-3">
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-24 w-full"></div>
    </div>

    <div v-else-if="!inSeason.length" class="card border border-dashed border-base-300 bg-base-200/40">
      <div class="card-body items-start gap-2">
        <h3 class="text-lg">Nothing kept for {{ SEASON_LABEL[thisSeason] }} yet</h3>
        <p class="text-sm text-base-content/60">
          An entry belongs to a season, and its colour follows it. Change an entry's season on its
          own page and it will appear here.
        </p>
      </div>
    </div>

    <template v-else>
      <div v-for="group in groups" :key="group.stage" class="flex flex-col gap-3">
        <h3 class="text-base text-base-content/70">{{ group.label }}</h3>
        <EntryCard v-for="r in group.rows" :key="r.id" :id="r.id" @open="(id) => emit('open', id)" />
      </div>
    </template>
  </section>
</template>
