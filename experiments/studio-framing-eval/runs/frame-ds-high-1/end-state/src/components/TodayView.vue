<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { SEASON_LABEL, STAGES, longDate, type Season } from '../seasons';
import type { EntryRef } from '../kinds';
import EntryCard from './EntryCard.vue';

/**
 * Today — the way in for the day itself, and the page that asks nothing of you.
 * Whatever is being prepared right now, then a few things resting in this season,
 * drawn by season rather than by urgency: no counts, no dates, no "not touched since".
 */
const props = defineProps<{ entries: EntryRef[]; season: Season; today: Date }>();
const emit = defineEmits<{ open: [ref: EntryRef]; add: [] }>();

const valueOf = (e: EntryRef) => store.resources[e.kind]?.[e.id]?.value;

/** Whatever is being prepared right now — the one stage with a day attached. */
const preparing = computed(() => props.entries.filter((e) => valueOf(e)?.stage === 'preparing'));

/**
 * A few things resting in the other stages, one from each, round the circle.
 * This season's come first; when this season is quiet the others rest nearby,
 * each in its own colour — never a count, never a nudge.
 */
const resting = computed(() => {
  const others = props.entries.filter((e) => {
    const v = valueOf(e);
    return v && v.stage !== 'preparing';
  });
  const here = others.filter((e) => valueOf(e)?.season === props.season);
  const picked: EntryRef[] = [];
  for (const stage of STAGES) {
    if (stage === 'preparing') continue;
    const hit = here.find((e) => valueOf(e)?.stage === stage) ?? others.find((e) => valueOf(e)?.stage === stage);
    if (hit) picked.push(hit);
  }
  return picked.slice(0, 3);
});

/** Whether anything shown is from another season, so the heading can say so. */
const restingElsewhere = computed(() => resting.value.some((e) => valueOf(e)?.season !== props.season));

const seasonWord = computed(() => SEASON_LABEL[props.season].toLowerCase());

function open(ref: EntryRef) {
  emit('open', ref);
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        <h2 class="font-display text-2xl">Today</h2>
        <p class="text-sm text-base-content/60">{{ longDate(today) }} · {{ SEASON_LABEL[season] }} where you are</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" @click="emit('add')">Keep something</button>
    </div>

    <!-- Whatever is being prepared right now -->
    <div class="flex flex-col gap-3">
      <h3 class="font-display text-lg">Being prepared</h3>
      <p
        v-if="preparing.length === 0"
        class="rounded-box border border-dashed border-base-300 p-5 text-center text-sm text-base-content/60"
      >
        Nothing is being prepared just now — and nothing needs to be.
      </p>
      <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <EntryCard v-for="e in preparing" :key="`${e.kind}:${e.id}`" :kind="e.kind" :id="e.id" @open="open" />
      </div>
    </div>

    <!-- A few things resting in this season -->
    <div class="flex flex-col gap-3">
      <h3 class="font-display text-lg">
        {{ restingElsewhere ? 'Resting nearby' : `Resting this ${seasonWord}` }}
      </h3>
      <p v-if="resting.length === 0" class="text-sm text-base-content/50">
        Nothing else resting just now.
      </p>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <EntryCard v-for="e in resting" :key="`${e.kind}:${e.id}`" :kind="e.kind" :id="e.id" @open="open" />
      </div>
    </div>
  </section>
</template>
