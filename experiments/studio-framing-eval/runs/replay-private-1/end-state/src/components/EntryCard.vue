<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import {
  ARCHETYPE_LABEL, SEASON_BAR, SEASON_LABEL, SEASON_TINT, STAGE_LABEL,
  type Archetype, type Season, type Stage,
} from '../almanac';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [id: string] }>();

const entry = computed(() => store.resources.Entry[props.id]?.value);
const season = computed<Season>(() => (entry.value?.season ?? 'spring') as Season);
const stage = computed<Stage>(() => (entry.value?.stage ?? 'imagining') as Stage);
const archetype = computed<Archetype>(() => (entry.value?.archetype ?? 'dream') as Archetype);
</script>

<template>
  <button
    type="button"
    class="card w-full overflow-hidden border border-base-300 bg-base-100 text-left transition hover:border-base-content/25"
    @click="emit('open', id)"
  >
    <div class="flex min-w-0">
      <div class="w-1.5 shrink-0" :class="SEASON_BAR[season]"></div>
      <div class="min-w-0 flex-1 p-4">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="min-w-0 break-words text-lg">{{ entry?.title ?? '…' }}</h3>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span class="badge badge-sm border" :class="SEASON_TINT[season]">{{ SEASON_LABEL[season] }}</span>
          <span class="badge badge-sm badge-ghost">{{ STAGE_LABEL[stage] }}</span>
          <span class="badge badge-sm badge-outline">{{ ARCHETYPE_LABEL[archetype] }}</span>
        </div>
        <p v-if="entry?.author || entry?.source" class="mt-2 truncate text-xs text-base-content/50">
          <span v-if="entry?.author">{{ entry.author }}</span>
          <span v-if="entry?.author && entry?.source"> · </span>
          <span v-if="entry?.source">{{ entry.source }}</span>
        </p>
      </div>
    </div>
  </button>
</template>
