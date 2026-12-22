<script setup lang="ts">
import { computed } from 'vue';
import EntryCard from './EntryCard.vue';
import { SEASON_LABEL, hemisphere, lastMovedAt, seasonOf, useEntries } from '../almanac';

const emit = defineEmits<{ open: [id: string] }>();

const { ids, rows } = useEntries();

const now = new Date();
const thisSeason = computed(() => seasonOf(now, hemisphere.value));

const byRecent = (a: { snap: unknown }, b: { snap: unknown }) =>
  lastMovedAt(b.snap as never) - lastMovedAt(a.snap as never);

const inSeason = computed(() =>
  rows.value.filter((r) => r.snap.value?.season === thisSeason.value).sort(byRecent));

const alsoOnTheGo = computed(() =>
  rows.value
    .filter((r) => r.snap.value?.season !== thisSeason.value
      && ['preparing', 'remembering', 'reflecting'].includes(r.snap.value?.stage ?? ''))
    .sort(byRecent));

const nothingYet = computed(() => ids.value !== undefined && rows.value.length === 0);
</script>

<template>
  <section class="flex flex-col gap-8">
    <div>
      <h2 class="text-xl md:text-2xl">Today</h2>
      <p class="mt-1 text-sm text-base-content/60">
        It is {{ SEASON_LABEL[thisSeason] }} where you are.
      </p>
    </div>

    <div v-if="ids === undefined" class="flex flex-col gap-3">
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-24 w-full"></div>
    </div>

    <div v-else-if="nothingYet" class="card border border-dashed border-base-300 bg-base-200/40">
      <div class="card-body items-start gap-2">
        <h3 class="text-lg">Nothing here yet</h3>
        <p class="text-sm text-base-content/60">
          When something crosses your mind — a cake you have always meant to bake, a walk you keep
          meaning to take — start it here and it will find its way round the year with you.
        </p>
      </div>
    </div>

    <template v-else>
      <div v-if="inSeason.length" class="flex flex-col gap-3">
        <h3 class="text-base text-base-content/70">In season now</h3>
        <EntryCard v-for="r in inSeason" :key="r.id" :id="r.id" @open="(id) => emit('open', id)" />
      </div>

      <div v-if="alsoOnTheGo.length" class="flex flex-col gap-3">
        <h3 class="text-base text-base-content/70">Also on the go</h3>
        <EntryCard v-for="r in alsoOnTheGo" :key="r.id" :id="r.id" @open="(id) => emit('open', id)" />
      </div>

      <p v-if="!inSeason.length && !alsoOnTheGo.length" class="text-sm text-base-content/60">
        Nothing is calling just now. Inspiration and Season are both open when you feel like browsing.
      </p>
    </template>
  </section>
</template>
