<script setup lang="ts">
import type { Entry } from '../ontology';

const STAGES: Entry['stage'][] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

defineProps<{ stage: Entry['stage'] }>();
const emit = defineEmits<{ change: [stage: Entry['stage']] }>();
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <button
      v-for="s in STAGES"
      :key="s"
      type="button"
      class="btn btn-sm capitalize"
      :class="stage === s ? 'btn-primary' : 'btn-ghost border border-base-300'"
      @click="emit('change', s)"
    >
      {{ s }}
    </button>
  </div>
</template>
