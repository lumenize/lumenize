<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import {
  KIND_LABEL, SEASON_BADGE, SEASON_CARD, SEASON_LABEL, STAGES, STAGE_LABEL,
  monthYear, seasonOf, toDate, type Hemisphere, type Season,
} from '../season';

const props = defineProps<{ ids: string[]; hemisphere: Hemisphere; stage: string }>();
const emit = defineEmits<{ 'pick-stage': [stage: string] }>();

/**
 * The five stages set around a circle — the cycle is a circle, not a ladder.
 * The ring is kept well inside the box (34% of its width) so the widest label,
 * "Remembering", still fits inside a phone's width without running off the page.
 */
const RING = STAGES.map((stage, i) => {
  const angle = ((-90 + i * 72) * Math.PI) / 180;
  return {
    stage,
    left: 50 + 34 * Math.cos(angle),
    top: 50 + 34 * Math.sin(angle),
  };
});

interface Resting {
  id: string;
  title: string;
  kind: string;
  season?: Season;
  history: string;
}

/** The entries resting at each stage, in the circle's own order. */
const groups = computed(() =>
  STAGES.map((stage) => ({
    stage,
    resting: props.ids
      .filter((id) => store.resources.Entry[id]?.value?.stage === stage)
      .map((id): Resting => {
        const e = store.resources.Entry[id]?.value;
        const day = toDate(e?.happenedOn);
        return {
          id,
          title: e?.title ?? '',
          kind: e ? KIND_LABEL[e.kind] : '',
          season: day ? seasonOf(day, props.hemisphere) : undefined,
          // The quiet story of how it came round: "Imagining in August 2024 · Preparing in October 2024".
          history: (e?.stageHistory ?? [])
            .map((m) => {
              const moved = toDate(m.on);
              return moved ? `${STAGE_LABEL[m.stage]} in ${monthYear(moved)}` : STAGE_LABEL[m.stage];
            })
            .join(' · '),
        };
      }),
  })).filter((g) => g.resting.length > 0),
);
</script>

<template>
  <div class="flex flex-col gap-6">
    <!-- The circle itself: pick a stage to see what rests there, or the whole circle for all of it. -->
    <div class="relative w-full max-w-[18rem] aspect-square mx-auto">
      <div class="absolute inset-[16%] rounded-full border border-base-300"></div>

      <button
        v-for="p in RING"
        :key="p.stage"
        class="btn btn-xs sm:btn-sm absolute -translate-x-1/2 -translate-y-1/2 px-2 whitespace-nowrap"
        :class="stage === p.stage ? 'btn-primary' : 'btn-ghost'"
        :style="{ left: p.left + '%', top: p.top + '%' }"
        @click="emit('pick-stage', stage === p.stage ? 'any' : p.stage)"
      >{{ STAGE_LABEL[p.stage] }}</button>

      <button
        class="btn btn-xs sm:btn-sm btn-ghost absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap"
        :class="stage === 'any' ? 'btn-active' : ''"
        @click="emit('pick-stage', 'any')"
      >The whole circle</button>
    </div>

    <p v-if="groups.length === 0" class="text-base-content/60 text-sm px-1">
      Nothing resting here just now.
    </p>

    <section v-for="g in groups" :key="g.stage" class="flex flex-col gap-2">
      <h3 class="text-xs uppercase tracking-wide text-base-content/50 px-1">
        {{ STAGE_LABEL[g.stage] }}
      </h3>

      <article
        v-for="r in g.resting"
        :key="r.id"
        class="rounded-box border p-3 flex flex-col gap-1"
        :class="r.season ? SEASON_CARD[r.season] : 'bg-base-100 border-base-300'"
      >
        <div class="flex flex-wrap items-start gap-2">
          <h4 class="font-display font-semibold flex-1 min-w-0 break-words">{{ r.title }}</h4>
          <span
            v-if="r.season"
            class="badge badge-sm shrink-0 border-none"
            :class="SEASON_BADGE[r.season]"
          >{{ SEASON_LABEL[r.season] }}</span>
        </div>

        <p class="text-xs text-base-content/60">{{ r.kind }}</p>

        <p v-if="r.history" class="text-xs text-base-content/70 leading-relaxed">{{ r.history }}</p>
      </article>
    </section>
  </div>
</template>
