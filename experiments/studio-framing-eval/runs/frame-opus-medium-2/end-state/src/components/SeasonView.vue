<script setup lang="ts">
import { computed, ref } from 'vue';
import Leaf from '~icons/lucide/leaf';
import Plus from '~icons/lucide/plus';
import { client, store } from '../nebula';
import { byTitle, useAlmanac } from '../almanac';
import { SEASON_BG, SEASON_LABEL, seasonsFrom } from '../season';
import RecipeCard from './RecipeCard.vue';
import NewRecipeForm from './NewRecipeForm.vue';

const props = defineProps<{ nodeId: string }>();
const { almanacId, hemisphere, nowSeason, canWrite, latest, yearsInRow } = useAlmanac(() => props.nodeId);

const bySeason = computed(() =>
  seasonsFrom(nowSeason.value).map((season) => ({
    season,
    ids: latest.value.filter((id) => store.resources.Recipe[id]?.value?.season === season).sort(byTitle),
  })),
);

// Opening a missing almanac record (a node made without one)
async function openAlmanac() {
  await client.resources.transaction({
    [crypto.randomUUID()]: { op: 'create', typeName: 'Almanac', nodeId: props.nodeId, value: { title: 'My almanac', hemisphere: 'northern' } },
  });
}

const adding = ref(false);
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-3">
      <p class="text-sm uppercase tracking-widest text-base-content/60">This season</p>
      <h1 class="font-display text-4xl">{{ SEASON_LABEL[nowSeason] }}</h1>
      <div v-if="almanacId && store.resources.Almanac[almanacId]?.value && canWrite" class="flex flex-wrap items-center gap-2 text-sm text-base-content/70">
        <span>Seasons follow the</span>
        <select v-model="store.resources.Almanac[almanacId].value.hemisphere" class="select select-sm w-auto" aria-label="Hemisphere">
          <option value="northern">northern hemisphere</option>
          <option value="southern">southern hemisphere</option>
        </select>
      </div>
      <p v-else-if="almanacId" class="text-sm text-base-content/70">Seasons follow the {{ hemisphere }} hemisphere.</p>
      <div v-else-if="canWrite" class="flex flex-wrap items-center gap-2">
        <button class="btn btn-sm" @click="openAlmanac">Set up this almanac's seasons</button>
      </div>
    </section>

    <section v-if="canWrite">
      <button v-if="!adding" class="btn btn-primary" @click="adding = true">
        <Plus class="size-4" /> A new recipe
      </button>
      <NewRecipeForm v-else :node-id="nodeId" :now-season="nowSeason" @close="adding = false" />
    </section>

    <section v-if="latest.length === 0" class="card bg-base-100">
      <div class="card-body items-center text-center text-base-content/70">
        <Leaf class="size-8 text-secondary" />
        <p>The pages are empty for now. Whenever a recipe comes to mind, write it down here.</p>
      </div>
    </section>

    <template v-for="group in bySeason" :key="group.season">
      <section v-if="group.ids.length > 0" class="flex flex-col gap-3">
        <h2 class="flex items-center gap-2 font-display text-2xl">
          <span class="size-3 rounded-full" :class="SEASON_BG[group.season]" aria-hidden="true"></span>
          {{ SEASON_LABEL[group.season] }}
          <span v-if="group.season === nowSeason" class="badge badge-accent align-middle">now</span>
        </h2>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <RecipeCard v-for="id in group.ids" :key="id" :id="id" :years="yearsInRow(id)" />
        </div>
      </section>
    </template>
  </div>
</template>
