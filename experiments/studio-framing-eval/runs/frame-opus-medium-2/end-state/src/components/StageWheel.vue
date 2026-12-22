<script setup lang="ts">
import { computed } from 'vue';
import Sparkles from '~icons/lucide/sparkles';
import BookOpen from '~icons/lucide/book-open';
import ChefHat from '~icons/lucide/chef-hat';
import Camera from '~icons/lucide/camera';
import Moon from '~icons/lucide/moon';
import ChevronRight from '~icons/lucide/chevron-right';
import type { Stage } from '../ontology';
import { STAGES, STAGE_HINT, STAGE_LABEL, formatDay } from '../season';

/** The cycle as a ring: no numbers, no finish line. Reflect sits next to Imagine. */
const props = defineProps<{
  stage: Stage;
  stageLog: { stage: Stage; at: string }[];
  canWrite: boolean;
}>();
const emit = defineEmits<{ move: [stage: Stage] }>();

// Stand-in pictures until the proper icons are drawn
const ICON = { imagine: Sparkles, learn: BookOpen, prepare: ChefHat, remember: Camera, reflect: Moon };

const RADIUS = 38; // percent of the wheel
const angleOf = (i: number) => -90 + i * (360 / STAGES.length);
const at = (deg: number, r = RADIUS) => {
  const rad = (deg * Math.PI) / 180;
  return { left: `${50 + r * Math.cos(rad)}%`, top: `${50 + r * Math.sin(rad)}%` };
};
const nodes = computed(() => STAGES.map((stage, i) => ({ stage, pos: at(angleOf(i)), icon: ICON[stage] })));
// Little arrows between the stages, pointing the way round (clockwise)
const arrows = computed(() =>
  STAGES.map((_, i) => {
    const deg = angleOf(i) + 180 / STAGES.length;
    return { key: i, pos: at(deg), rotate: `translate(-50%, -50%) rotate(${deg + 90}deg)` };
  }));

const lastMoved = (stage: Stage) => [...props.stageLog].reverse().find((e) => e.stage === stage)?.at;
const currentIcon = computed(() => ICON[props.stage]);
const next = computed<Stage | undefined>(() => {
  const i = STAGES.indexOf(props.stage);
  return i >= 0 && i < STAGES.length - 1 ? STAGES[i + 1] : undefined;
});
</script>

<template>
  <div class="flex flex-col items-center gap-3">
    <div class="relative aspect-square w-full max-w-[22rem]">
      <svg viewBox="0 0 100 100" class="absolute inset-0 size-full text-base-300" aria-hidden="true">
        <circle cx="50" cy="50" :r="RADIUS" fill="none" stroke="currentColor" stroke-width="1.2" />
      </svg>
      <ChevronRight
        v-for="a in arrows"
        :key="a.key"
        class="absolute size-4 text-base-content/30"
        :style="{ left: a.pos.left, top: a.pos.top, transform: a.rotate }"
        aria-hidden="true"
      />

      <!-- The middle: where it rests now -->
      <div class="absolute inset-[24%] flex flex-col items-center justify-center gap-1 text-center">
        <component :is="currentIcon" class="size-6 text-primary" />
        <span class="font-display text-lg leading-tight">{{ STAGE_LABEL[stage] }}</span>
        <span v-if="lastMoved(stage)" class="text-[0.7rem] leading-tight text-base-content/60">since {{ formatDay(lastMoved(stage) ?? '') }}</span>
      </div>

      <button
        v-for="n in nodes"
        :key="n.stage"
        class="absolute flex w-20 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5"
        :style="{ left: n.pos.left, top: n.pos.top }"
        :disabled="!canWrite"
        :aria-current="n.stage === stage ? 'step' : undefined"
        :title="lastMoved(n.stage) ? `${STAGE_LABEL[n.stage]}: last moved here ${formatDay(lastMoved(n.stage) ?? '')}` : STAGE_LABEL[n.stage]"
        @click="emit('move', n.stage)"
      >
        <span
          class="flex size-11 items-center justify-center rounded-full border transition"
          :class="n.stage === stage
            ? 'border-primary bg-primary text-primary-content shadow-md scale-110'
            : 'border-base-300 bg-base-100 text-base-content/60 hover:border-primary/60'"
        >
          <component :is="n.icon" class="size-5" />
        </span>
        <span class="rounded-full bg-base-100/80 px-1 text-xs" :class="n.stage === stage ? 'font-semibold text-base-content' : 'text-base-content/70'">
          {{ STAGE_LABEL[n.stage] }}
        </span>
      </button>
    </div>

    <p class="max-w-sm text-center text-sm text-base-content/70">{{ STAGE_HINT[stage] }}</p>
    <button v-if="canWrite && next" class="btn btn-sm btn-ghost" @click="emit('move', next)">
      When you're ready: on to {{ STAGE_LABEL[next] }}
    </button>
    <p v-else-if="canWrite" class="text-center text-xs text-base-content/60">
      Reflect leads back round to Imagine: when the season returns, begin again below.
    </p>
  </div>
</template>
