<script setup lang="ts">
import { store } from '../nebula';
import { STAGES, SEASONS } from '../stages';

const props = defineProps<{ id: string; showStage?: boolean }>();
const emit = defineEmits<{ open: [] }>();

const seasonLabel = (key?: string) => SEASONS.find((s) => s.key === key)?.label ?? '';
const stageLabel = (key?: string) => STAGES.find((s) => s.key === key)?.label ?? '';
const lineFor = (id: string) => {
  const v = store.resources.Recipe?.[id]?.value;
  if (!v) return '';
  // Where it rests is the heading on the stages page, so it is only spelled out elsewhere.
  return [props.showStage ? stageLabel(v.stage) : '', seasonLabel(v.season), v.cameFrom]
    .filter(Boolean)
    .join(' · ');
};
</script>

<template>
  <button
    type="button"
    class="w-full min-w-0 text-left rounded-box bg-base-100 border border-base-300 px-4 py-3 flex flex-col gap-1 hover:border-primary/50 transition-colors"
    @click="emit('open')"
  >
    <span class="font-medium break-words">{{ store.resources.Recipe?.[id]?.value?.title ?? '…' }}</span>
    <span v-if="lineFor(id)" class="text-xs text-base-content/60 break-words">{{ lineFor(id) }}</span>
  </button>
</template>
