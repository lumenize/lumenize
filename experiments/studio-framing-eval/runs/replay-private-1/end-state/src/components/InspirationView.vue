<script setup lang="ts">
import { computed } from 'vue';
import EntryCard from './EntryCard.vue';
import { lastMovedAt, useEntries } from '../almanac';

const emit = defineEmits<{ open: [id: string] }>();

const { ids, rows } = useEntries();

const byRecent = (a: { snap: unknown }, b: { snap: unknown }) =>
  lastMovedAt(b.snap as never) - lastMovedAt(a.snap as never);

const dreams = computed(() =>
  rows.value.filter((r) => r.snap.value?.stage === 'imagining').sort(byRecent));

const learning = computed(() =>
  rows.value.filter((r) => r.snap.value?.stage === 'learning').sort(byRecent));
</script>

<template>
  <section class="flex flex-col gap-8">
    <div>
      <h2 class="text-xl md:text-2xl">Inspiration</h2>
      <p class="mt-1 text-sm text-base-content/60">
        Ideas and things still to be started — browse at your leisure.
      </p>
    </div>

    <div v-if="ids === undefined" class="flex flex-col gap-3">
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-24 w-full"></div>
    </div>

    <template v-else>
      <div v-if="dreams.length" class="flex flex-col gap-3">
        <h3 class="text-base text-base-content/70">Little dreams</h3>
        <EntryCard v-for="r in dreams" :key="r.id" :id="r.id" @open="(id) => emit('open', id)" />
      </div>

      <div v-if="learning.length" class="flex flex-col gap-3">
        <h3 class="text-base text-base-content/70">Still learning about</h3>
        <EntryCard v-for="r in learning" :key="r.id" :id="r.id" @open="(id) => emit('open', id)" />
      </div>

      <div v-if="!dreams.length && !learning.length" class="card border border-dashed border-base-300 bg-base-200/40">
        <div class="card-body items-start gap-2">
          <h3 class="text-lg">A quiet shelf</h3>
          <p class="text-sm text-base-content/60">
            Nothing is waiting to be started. Use <em>Start something</em> above whenever an idea
            comes along.
          </p>
        </div>
      </div>
    </template>
  </section>
</template>
