<script setup lang="ts">
import { computed } from 'vue';
import { SEASONS, SEASON_NOTES, seasonOf, type Hemisphere } from '../stages';
import { hemisphere } from '../hemisphere';

/* The day's date, a few unhurried words about the season it is where the reader is, and
   the one setting that decides which season that is. */
const today = new Date();
const dateLine = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
}).format(today);

const thisSeason = computed(() => seasonOf(today, hemisphere.value));
const seasonLabel = computed(() => SEASONS.find((s) => s.key === thisSeason.value)?.label ?? '');
const seasonNote = computed(() => SEASON_NOTES[thisSeason.value]);

function setHemisphere(where: Hemisphere) {
  hemisphere.value = where;
}
</script>

<template>
  <section class="card bg-base-100 border border-base-300">
    <div class="card-body gap-3">
      <p class="text-sm text-base-content/50">{{ dateLine }}</p>
      <h2 class="text-2xl font-semibold">{{ seasonLabel }}</h2>
      <p class="text-base-content/70 max-w-prose">{{ seasonNote }}</p>
      <div class="flex flex-wrap items-center gap-2 pt-1">
        <span class="text-sm text-base-content/50">Your half of the world</span>
        <div class="join">
          <button
            type="button"
            class="btn btn-sm join-item"
            :class="{ 'btn-active': hemisphere === 'north' }"
            @click="setHemisphere('north')"
          >
            Northern
          </button>
          <button
            type="button"
            class="btn btn-sm join-item"
            :class="{ 'btn-active': hemisphere === 'south' }"
            @click="setHemisphere('south')"
          >
            Southern
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
