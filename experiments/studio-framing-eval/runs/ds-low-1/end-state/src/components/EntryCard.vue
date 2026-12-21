<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { kindBadge, kindLabel, seasonLabel, stageLabel } from '../almanac';
import CycleMark from './CycleMark.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [id: string] }>();

const entry = computed(() => store.resources.Entry[props.id]?.value);
</script>

<template>
  <button
    v-if="entry"
    type="button"
    class="card bg-base-100 border border-base-300 text-left w-full min-w-0 transition hover:border-primary/50 hover:shadow-md"
    @click="emit('open', id)"
  >
    <div class="card-body gap-3 p-5">
      <div class="flex items-start justify-between gap-3">
        <h3 class="text-lg leading-snug break-words">{{ entry.title }}</h3>
        <span class="badge badge-sm shrink-0" :class="kindBadge(entry.kind)">{{ kindLabel(entry.kind) }}</span>
      </div>

      <p v-if="entry.notes" class="text-sm text-base-content/60 line-clamp-2 break-words">
        {{ entry.notes }}
      </p>

      <div class="flex items-center justify-between gap-3 mt-1">
        <span class="text-sm text-base-content/70">{{ stageLabel(entry.stage) }}</span>
        <CycleMark :stage="entry.stage" />
      </div>

      <p class="text-xs text-base-content/50 break-words">
        {{ seasonLabel(entry.season) }}<template v-if="entry.year">, {{ entry.year }}</template>
        <template v-if="entry.cameFrom"> · from {{ entry.cameFrom }}</template>
      </p>
    </div>
  </button>
</template>
