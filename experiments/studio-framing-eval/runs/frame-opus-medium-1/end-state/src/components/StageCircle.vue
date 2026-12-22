<script setup lang="ts">
import { computed } from 'vue';
import { STAGES, STAGE_INFO, STAGE_ICONS, type Stage } from '../seasons';

/**
 * The five stages drawn as a circle that comes back round: reflecting leads to imagining.
 * No numbers, no "done" shading — only where the round sits now.
 */
const props = withDefaults(defineProps<{
  stage: Stage;
  shown?: Stage;
  dates?: Partial<Record<Stage, string | null>>;
  size?: 'lg' | 'sm';
  interactive?: boolean;
}>(), { size: 'lg', interactive: false });
const emit = defineEmits<{ select: [stage: Stage] }>();

const markerId = `stage-arrow-${Math.random().toString(36).slice(2, 9)}`;
const R = 36;
const angleOf = (i: number) => -90 + i * (360 / STAGES.length);
const point = (deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return { x: 50 + R * Math.cos(rad), y: 50 + R * Math.sin(rad) };
};

const nodes = computed(() => STAGES.map((s, i) => {
  const p = point(angleOf(i));
  return { stage: s, left: `${p.x}%`, top: `${p.y}%` };
}));

/** One gentle arc from each stage to the next, the last one back to the first. */
const arcs = computed(() => {
  const gap = props.size === 'lg' ? 17 : 20;
  return STAGES.map((_, i) => {
    const a = point(angleOf(i) + gap);
    const b = point(angleOf(i + 1) - gap);
    return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${R} ${R} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
  });
});
</script>

<template>
  <div
    class="relative mx-auto aspect-square shrink-0"
    :class="size === 'lg' ? 'w-full max-w-80' : 'w-28'"
    role="group"
    :aria-label="`Stages, now ${STAGE_INFO[stage].label.toLowerCase()}`"
  >
    <svg viewBox="0 0 100 100" class="absolute inset-0 size-full text-base-content/30" aria-hidden="true">
      <defs>
        <marker :id="markerId" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M 1 1 L 8 5 L 1 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </marker>
      </defs>
      <path
        v-for="(d, i) in arcs"
        :key="i"
        :d="d"
        fill="none"
        stroke="currentColor"
        :stroke-width="size === 'lg' ? 0.8 : 1.4"
        stroke-linecap="round"
        :marker-end="`url(#${markerId})`"
      />
    </svg>

    <p v-if="size === 'lg'" class="absolute inset-0 flex items-center justify-center text-center font-display text-sm italic text-base-content/50">
      and round<br />again
    </p>

    <component
      :is="interactive ? 'button' : 'div'"
      v-for="n in nodes"
      :key="n.stage"
      :type="interactive ? 'button' : undefined"
      class="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
      :style="{ left: n.left, top: n.top }"
      :title="STAGE_INFO[n.stage].label"
      @click="interactive && emit('select', n.stage)"
    >
      <span
        class="flex items-center justify-center rounded-full border-2 transition-colors"
        :class="[
          size === 'lg' ? 'size-11' : 'size-7',
          n.stage === stage ? 'border-primary bg-primary text-primary-content' : 'border-base-300 bg-base-100 text-base-content/70',
          interactive && n.stage === shown && n.stage !== stage ? 'border-primary' : '',
          interactive ? 'hover:border-primary' : '',
        ]"
      >
        <component :is="STAGE_ICONS[n.stage]" :class="size === 'lg' ? 'size-5' : 'size-3.5'" />
      </span>
      <span
        v-if="size === 'lg'"
        class="mt-1 whitespace-nowrap text-xs sm:text-sm"
        :class="n.stage === shown ? 'font-bold' : ''"
      >{{ STAGE_INFO[n.stage].label }}</span>
      <span v-if="size === 'lg' && dates?.[n.stage]" class="whitespace-nowrap text-[0.65rem] text-base-content/60 sm:text-xs">
        {{ dates[n.stage] }}
      </span>
    </component>
  </div>
</template>
