<script setup lang="ts">
import { STAGES, STAGE_LABEL, stageRingPosition } from '../almanac';
import type { Stage } from '../almanac';

// The cycle as a ring, not a ladder: Imagining at the top, round clockwise, and Reflecting
// leading gently back to Imagining for next season. Nothing here is a step to finish.
withDefaults(defineProps<{ selected?: Stage | null; compact?: boolean }>(), { selected: null, compact: false });
const emit = defineEmits<{ pick: [stage: Stage] }>();
</script>

<template>
  <div class="relative mx-auto aspect-square w-full" :class="compact ? 'max-w-[15rem]' : 'max-w-sm'">
    <!-- The ring itself: a quiet dashed circle, so the eye reads a loop and not a queue. -->
    <svg class="absolute inset-0 h-full w-full text-base-content/25" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="32" fill="none" stroke="currentColor" stroke-width="0.5" stroke-dasharray="1.5 2.5" />
    </svg>

    <!-- What sits in the middle of the ring, if anything. -->
    <div class="absolute inset-0 flex items-center justify-center p-8 text-center">
      <slot />
    </div>

    <button
      v-for="(s, i) in STAGES"
      :key="s"
      type="button"
      class="btn absolute -translate-x-1/2 -translate-y-1/2 rounded-full whitespace-nowrap"
      :class="[compact ? 'btn-xs' : 'btn-sm', selected === s ? 'btn-primary' : 'btn-outline']"
      :style="stageRingPosition(i)"
      :aria-pressed="selected === s"
      @click="emit('pick', s)"
    >
      {{ STAGE_LABEL[s] }}
    </button>
  </div>
</template>
