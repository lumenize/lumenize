<script setup lang="ts">
import { STAGES, type Stage } from '../almanac';
import StageIcon from './StageIcon.vue';
import ChevronRight from '~icons/lucide/chevron-right';

defineProps<{ current?: Stage }>();

const RADIUS = 37; // percent of the ring's width

function at(angleDeg: number) {
  const r = (angleDeg * Math.PI) / 180;
  return { left: `${50 + RADIUS * Math.cos(r)}%`, top: `${50 + RADIUS * Math.sin(r)}%` };
}

/** Each page sits round the ring, imagining at the top, going clockwise. */
function stageStyle(i: number) {
  return { ...at(-90 + i * 72), transform: 'translate(-50%, -50%)' };
}

/** A small arrow between each page and the next, pointing the way round, reflecting back to imagining too. */
function arrowStyle(i: number) {
  const angle = -90 + i * 72 + 36;
  return { ...at(angle), transform: `translate(-50%, -50%) rotate(${angle + 90}deg)` };
}
</script>

<template>
  <div class="relative aspect-square w-64 sm:w-72 mx-auto" role="img" aria-label="The cycle goes round: imagining, learning, preparing, remembering, reflecting, and back to imagining">
    <div class="absolute inset-[13%] rounded-full border-2 border-dashed border-base-300"></div>
    <div class="absolute inset-0 flex items-center justify-center px-[30%] text-center">
      <p class="font-display text-sm italic text-base-content/60 leading-snug">round and round, season after season</p>
    </div>
    <ChevronRight
      v-for="(s, i) in STAGES"
      :key="`arrow-${s.key}`"
      class="absolute size-4 text-secondary/70"
      :style="arrowStyle(i)"
    />
    <div
      v-for="(s, i) in STAGES"
      :key="s.key"
      class="absolute flex flex-col items-center gap-1"
      :style="stageStyle(i)"
    >
      <span
        class="flex size-9 items-center justify-center rounded-full border"
        :class="s.key === current ? 'bg-primary text-primary-content border-primary' : 'bg-base-200 text-primary border-base-300'"
      >
        <StageIcon :stage="s.key" class="size-4" />
      </span>
      <span class="text-xs whitespace-nowrap" :class="s.key === current ? 'text-primary font-semibold' : 'text-base-content/70'">
        {{ s.label }}
      </span>
    </div>
  </div>
</template>
