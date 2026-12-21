<script setup lang="ts">
import ChevronRight from '~icons/lucide/chevron-right';
import { STAGES, type Stage } from '../almanac';
import { STAGE_ICONS } from '../stageIcons';

// The five steps set around a circle, with small arrows going round clockwise,
// so Reflecting leads back into Imagining. Nothing is "done" or "filled in".
const props = defineProps<{ marked?: Stage[]; open?: Stage }>();
const emit = defineEmits<{ pick: [stage: Stage] }>();

const R = 38; // percent of the box, from the centre
function at(deg: number) {
  const a = (deg * Math.PI) / 180;
  return { left: `${50 + R * Math.cos(a)}%`, top: `${50 + R * Math.sin(a)}%` };
}
const points = STAGES.map((s, i) => ({ ...s, pos: at(-90 + i * 72) }));
const arrows = STAGES.map((_, i) => {
  const deg = -90 + i * 72 + 36;
  return { pos: at(deg), rotate: deg + 90 };
});
const isMarked = (k: Stage) => props.marked?.includes(k) ?? false;
</script>

<template>
  <div class="px-10">
    <div class="relative mx-auto size-56 sm:size-64">
      <svg viewBox="0 0 100 100" class="absolute inset-0 size-full text-base-300" aria-hidden="true">
        <circle cx="50" cy="50" :r="R" fill="none" stroke="currentColor" stroke-width="0.6" stroke-dasharray="2 2" />
      </svg>
      <span
        v-for="(a, i) in arrows"
        :key="'a' + i"
        class="absolute -translate-x-1/2 -translate-y-1/2 text-base-content/30"
        :style="{ left: a.pos.left, top: a.pos.top, transform: `translate(-50%, -50%) rotate(${a.rotate}deg)` }"
        aria-hidden="true"
      >
        <ChevronRight class="size-3" />
      </span>
      <div class="absolute inset-0 flex items-center justify-center p-16 text-center">
        <slot />
      </div>
      <button
        v-for="p in points"
        :key="p.key"
        type="button"
        class="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5"
        :style="{ left: p.pos.left, top: p.pos.top }"
        :aria-pressed="open === p.key"
        @click="emit('pick', p.key)"
      >
        <span
          class="flex size-10 items-center justify-center rounded-full border transition"
          :class="[
            isMarked(p.key) ? 'border-primary bg-primary text-primary-content' : 'border-base-300 bg-base-100 text-base-content/70',
            open === p.key ? 'ring-2 ring-secondary ring-offset-2 ring-offset-base-100' : '',
          ]"
        >
          <component :is="STAGE_ICONS[p.key]" class="size-5" />
        </span>
        <span class="whitespace-nowrap text-xs" :class="open === p.key ? 'font-semibold' : 'text-base-content/70'">{{ p.label }}</span>
      </button>
    </div>
  </div>
</template>
