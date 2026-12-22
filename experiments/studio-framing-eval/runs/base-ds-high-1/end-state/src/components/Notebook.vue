<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { SEASON_TINT, STAGES, seasonOfToday, seasonsFromNow, type Season } from '../almanac';
import { useHemisphere } from '../hemisphere';
import EntryCard from './EntryCard.vue';

const props = defineProps<{ nodeId: string; view: 'seasons' | 'stages' }>();
const emit = defineEmits<{ open: [id: string] }>();

// One live list of this keeper's entries, read at their own node.
const entries = computed(() => store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId }));

const titleOf = (id: string) => store.resources.Entry?.[id]?.value?.title ?? '';

// The season we are actually in — read with this keeper's hemisphere, so the year
// opens where they are standing, and turns over when they change it.
const hemisphere = useHemisphere();
const thisSeason = computed(() => seasonOfToday(hemisphere.value));

/** The year's four seasons, or the cycle's five places — each with what rests there. */
const groups = computed(() => {
  const ids = entries.value.ids;
  if (!ids) return null;

  const now = thisSeason.value;
  const shape = props.view === 'stages' ? STAGES : seasonsFromNow(now);
  const out = shape.map((s) => ({
    key: s.key as string,
    label: s.label,
    blurb: s.blurb,
    now: props.view === 'seasons' && s.key === now,
    // A small mark in the season's own shade, matching the cards beneath it.
    dot: props.view === 'seasons' ? (SEASON_TINT[s.key as Season]?.dot ?? '') : '',
    ids: [] as string[],
  }));

  for (const id of ids) {
    const entry = store.resources.Entry?.[id]?.value;
    if (!entry) continue;
    const key = props.view === 'stages' ? entry.stage : entry.season;
    out.find((g) => g.key === key)?.ids.push(id);
  }
  for (const group of out) {
    group.ids.sort((a, b) => titleOf(a).localeCompare(titleOf(b)));
  }
  return out;
});
</script>

<template>
  <div v-if="entries.readError" role="alert" class="alert alert-warning">
    <span>Your notebook can't be opened just now. Try reloading in a moment.</span>
  </div>

  <div v-else-if="!groups" class="flex flex-col gap-4">
    <div class="skeleton h-28"></div>
    <div class="skeleton h-28"></div>
  </div>

  <div v-else class="flex flex-col gap-10">
    <section v-for="group in groups" :key="group.key" class="min-w-0">
      <div class="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 class="flex items-baseline gap-2 text-2xl">
          <span v-if="group.dot" class="inline-block h-3 w-3 shrink-0 self-center rounded-full" :class="group.dot"></span>
          {{ group.label }}
        </h2>
        <span class="text-sm italic text-base-content/60">{{ group.blurb }}</span>
        <span v-if="group.now" class="text-sm italic text-base-content/50">— the season we're in</span>
      </div>

      <p
        v-if="group.ids.length === 0"
        class="rounded-2xl border border-dashed border-base-300 px-4 py-6 text-sm text-base-content/50"
      >
        Nothing rests here yet.
      </p>

      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <EntryCard
          v-for="id in group.ids"
          :key="id"
          :id="id"
          :view="view"
          @open="emit('open', id)"
        />
      </div>
    </section>
  </div>
</template>
