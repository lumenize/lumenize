<script setup lang="ts">
import { computed } from 'vue';
import { SEASON, STAGE, type Season, type Stage } from '../seasons';

const props = defineProps<{
  id: string;
  name: string;
  season: Season;
  stage: Stage;
}>();
const emit = defineEmits<{ open: [] }>();

const seasonInfo = computed(() => SEASON[props.season] ?? SEASON.spring);
const stageInfo = computed(() => STAGE[props.stage] ?? STAGE.imagining);
</script>

<template>
  <button
    type="button"
    class="card min-w-0 overflow-hidden border text-left transition hover:shadow-md"
    :class="seasonInfo.card"
    @click="emit('open')"
  >
    <span class="block h-1.5 w-full" :class="seasonInfo.dot"></span>
    <span class="card-body gap-2 p-4">
      <span class="font-display text-lg leading-tight font-semibold break-words">{{ name }}</span>
      <span class="flex flex-wrap items-center gap-2">
        <span class="badge badge-sm border" :class="seasonInfo.chip">{{ seasonInfo.label }}</span>
        <span class="text-xs text-base-content/60">{{ stageInfo.label }}</span>
      </span>
    </span>
  </button>
</template>
