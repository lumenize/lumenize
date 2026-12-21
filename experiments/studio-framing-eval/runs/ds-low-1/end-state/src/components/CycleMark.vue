<script setup lang="ts">
import { computed } from 'vue';
import { STAGES, type Stage } from '../almanac';

const props = defineProps<{ stage: Stage; big?: boolean }>();

/* The five places round the ring, in the cycle's own order, starting at the top and
   going clockwise. It closes, so there is no first and no last — only where it is now.
   The mark is drawn large enough to read at a glance: the place it stands is a solid
   brown dot on a paper halo, the other four are quiet. */
const C = 16;
const R = 11;
const DOTS = STAGES.map((s, i) => {
  const angle = ((-90 + i * 72) * Math.PI) / 180;
  return { key: s.key, x: C + R * Math.cos(angle), y: C + R * Math.sin(angle) };
});

const here = computed(() => props.stage);
</script>

<template>
  <svg viewBox="0 0 32 32" class="shrink-0" :class="big ? 'size-14' : 'size-9'" aria-hidden="true">
    <circle :cx="C" :cy="C" :r="R" class="fill-none stroke-current stroke-[1.5] text-base-300" />
    <template v-for="d in DOTS" :key="d.key">
      <template v-if="d.key === here">
        <circle :cx="d.x" :cy="d.y" r="5" class="fill-current text-base-100" />
        <circle :cx="d.x" :cy="d.y" r="3.6" class="fill-current text-primary" />
      </template>
      <circle v-else :cx="d.x" :cy="d.y" r="2.2" class="fill-current text-base-content/30" />
    </template>
  </svg>
</template>
