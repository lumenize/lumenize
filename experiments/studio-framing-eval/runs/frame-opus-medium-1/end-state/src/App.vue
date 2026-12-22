<script setup lang="ts">
import { computed } from 'vue';
import Sprout from '~icons/lucide/sprout';
import { route, go } from './nav';
import { hemisphere, setHemisphere } from './almanac';
import { SEASON_CLASSES, seasonOf, SEASON_LABEL, today, type Hemisphere } from './seasons';
import RecipeList from './components/RecipeList.vue';
import RecipePage from './components/RecipePage.vue';
import RoundPage from './components/RoundPage.vue';

const nowSeason = computed(() => seasonOf(today(), hemisphere()));

function onHemisphere(event: Event) {
  setHemisphere((event.target as HTMLSelectElement).value as Hemisphere);
}
</script>

<template>
  <div class="min-h-screen bg-base-100 text-base-content">
    <header class="border-b border-base-300 bg-base-200/60">
      <div class="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-4 md:px-8">
        <a href="?" class="flex items-center gap-2" @click.prevent="go({})">
          <Sprout class="size-6 text-primary" />
          <span class="font-display text-2xl">Gigi Kaizen</span>
        </a>
        <span v-if="nowSeason" class="badge border-0" :class="SEASON_CLASSES[nowSeason].badge">
          It's {{ SEASON_LABEL[nowSeason].toLowerCase() }}
        </span>
        <label class="ml-auto flex items-center gap-2 text-sm text-base-content/70">
          <span class="hidden sm:inline">Seasons of the</span>
          <select class="select select-sm w-auto" :value="hemisphere()" @change="onHemisphere">
            <option value="northern">Northern hemisphere</option>
            <option value="southern">Southern hemisphere</option>
          </select>
        </label>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-10">
      <RoundPage v-if="route.round" :id="route.round" :key="route.round" />
      <RecipePage v-else-if="route.recipe" :id="route.recipe" :key="route.recipe" />
      <RecipeList v-else />
    </main>
  </div>
</template>
