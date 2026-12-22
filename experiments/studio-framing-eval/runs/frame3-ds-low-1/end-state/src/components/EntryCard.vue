<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { formatDay } from '../stages';
import { SEASON_CHIP, SEASON_DOT, SEASON_LABEL, SEASON_TINT, seasonChoice } from '../seasons';
import { KIND_BADGE, KIND_LABEL, kindOf } from '../kinds';

const props = defineProps<{ id: string; shared?: boolean }>();

const entry = computed(() => store.resources.Entry[props.id]);
const lastMoved = computed(() => {
  const moves = entry.value?.value?.moves ?? [];
  return moves.length ? moves[moves.length - 1].at : undefined;
});

// An entry's colour follows the season it is FOR — the one chosen on its page.
const season = computed(() => seasonChoice(entry.value?.value?.season));
const kind = computed(() => kindOf(entry.value?.value?.kind));

// A copy of an earlier year's entry says so, quietly, so two alike cards are not a puzzle.
const copiedFrom = computed(() => {
  const from = entry.value?.value?.from as unknown;
  return typeof from === 'string' && from.length > 0;
});

// An entry taken into this almanac from someone else's says so instead.
const handedDown = computed(() => entry.value?.value?.handedDown === true);
</script>

<template>
  <a
    :href="shared ? `?shared=${id}` : `?entry=${id}`"
    class="card border p-4 flex flex-col gap-2 min-w-0 transition-colors hover:border-primary/60"
    :class="season ? SEASON_TINT[season] : 'bg-base-100 border-base-300'"
  >
    <div class="flex items-start justify-between gap-3">
      <h3 class="text-lg font-semibold leading-snug break-words min-w-0">
        {{ entry?.value?.title || 'Untitled' }}
      </h3>
      <span
        v-if="season"
        class="badge badge-sm shrink-0 gap-1 border"
        :class="SEASON_CHIP[season]"
      >
        <span class="size-1.5 rounded-full" :class="SEASON_DOT[season]"></span>
        {{ SEASON_LABEL[season] }}
      </span>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <span class="badge badge-sm badge-outline" :class="KIND_BADGE[kind]">{{ KIND_LABEL[kind] }}</span>
      <p v-if="entry?.value?.cameFrom" class="text-sm text-base-content/70 break-words">
        from {{ entry.value.cameFrom }}
      </p>
    </div>
    <p class="text-xs text-base-content/50">
      <template v-if="lastMoved">moved {{ formatDay(lastMoved) }}</template>
      <template v-else>jotted down {{ formatDay(entry?.meta?.validFrom) }}</template>
      <template v-if="handedDown"> · passed down</template>
      <template v-else-if="copiedFrom"> · taken round again</template>
    </p>
  </a>
</template>
