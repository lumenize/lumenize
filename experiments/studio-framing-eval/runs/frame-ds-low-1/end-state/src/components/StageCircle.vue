<script setup lang="ts">
import { computed } from 'vue';
import { STAGES, stageName, stageNoteOf, type Stage } from '../lib/season';

/**
 * The cycle as a circle: five resting places round a ring, reflecting leading back
 * round to imagining. Nothing here is a step to tick off — the ring has no end.
 */
const props = defineProps<{ stage: string }>();
const emit = defineEmits<{ move: [stage: Stage] }>();

/** Where each resting place sits on the ring, as a percentage of the box. */
const points = computed(() =>
  STAGES.map((s, i) => {
    const angle = (-90 + i * (360 / STAGES.length)) * (Math.PI / 180);
    return {
      stage: s,
      label: stageName(s),
      style: {
        left: `${50 + 38 * Math.cos(angle)}%`,
        top: `${50 + 38 * Math.sin(angle)}%`,
      },
    };
  }),
);
</script>

<template>
  <div class="flex flex-col items-center gap-2">
    <div class="relative aspect-square w-full max-w-[20rem]">
      <!-- The ring, with an arrowhead closing it back round to the top. -->
      <svg viewBox="0 0 100 100" class="absolute inset-0 size-full text-base-300" aria-hidden="true">
        <defs>
          <marker
            id="cycle-arrow"
            viewBox="0 0 10 10"
            refX="6"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
          </marker>
        </defs>
        <path
          d="M 72.3 19.3 A 38 38 0 1 1 27.7 19.3"
          fill="none"
          stroke="currentColor"
          stroke-width="0.8"
          stroke-linecap="round"
          marker-end="url(#cycle-arrow)"
        />
      </svg>

      <!-- What it rests in now, in the middle of the ring. -->
      <div class="absolute inset-0 flex flex-col items-center justify-center gap-1 px-[22%] text-center">
        <span class="font-display text-lg leading-tight">{{ stageName(props.stage) }}</span>
        <span class="text-xs text-base-content/60">{{ stageNoteOf(props.stage) }}</span>
      </div>

      <!-- Each resting place: touch it to move the thing gently round. -->
      <button
        v-for="p in points"
        :key="p.stage"
        type="button"
        class="btn btn-xs sm:btn-sm absolute -translate-x-1/2 -translate-y-1/2 rounded-full whitespace-nowrap"
        :class="props.stage === p.stage ? 'btn-primary' : 'btn-outline bg-base-100'"
        :style="p.style"
        :aria-current="props.stage === p.stage ? 'true' : undefined"
        @click="emit('move', p.stage)"
      >
        {{ p.label }}
      </button>
    </div>
    <p class="text-xs text-base-content/60 text-center">
      Round and round — reflecting leads back to imagining.
    </p>
  </div>
</template>
