<script setup lang="ts">
import { computed, ref } from 'vue';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import ChevronLeft from '~icons/lucide/chevron-left';
import ChevronRight from '~icons/lucide/chevron-right';
import Settings from '~icons/lucide/settings-2';
import Plus from '~icons/lucide/plus';
import { client, store } from '../nebula';
import { route, go } from '../route';
import {
  STAGES, seasonOf, shiftSeason, seasonLabel, seasonKey, parseSeasonKey, seasonOrder,
  type Hemisphere, type SeasonYear,
} from '../almanac';
import AlmanacSetup from './AlmanacSetup.vue';
import AlmanacSettings from './AlmanacSettings.vue';
import RecipeDetail from './RecipeDetail.vue';
import StageWheel from './StageWheel.vue';
import RotateCcw from '~icons/lucide/rotate-ccw';
import { STAGE_ICONS } from '../stageIcons';
import type { Stage } from '../almanac';
import TodayView from './TodayView.vue';
import Sun from '~icons/lucide/sun';
import Lightbulb from '~icons/lucide/lightbulb';
import CalendarRange from '~icons/lucide/leaf';

/** Which way into the almanac: Today unless the URL says otherwise (an old link naming a season opens Season). */
const view = computed<'today' | 'inspiration' | 'season'>(() => {
  if (route.view === 'inspiration') return 'inspiration';
  if (route.view === 'season' || route.season) return 'season';
  return 'today';
});
const WAYS = [
  { key: 'today', label: 'Today', icon: Sun, to: { view: null, season: null } },
  { key: 'inspiration', label: 'Inspiration', icon: Lightbulb, to: { view: 'inspiration', season: null } },
  { key: 'season', label: 'Season', icon: CalendarRange, to: { view: 'season' } },
] as const;

function toStage(stage: Stage) {
  document.getElementById(`stage-${stage}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const props = defineProps<{ nodeId: string }>();

const almanacQuery = store.queryCurrent({ typeName: 'Almanac', nodeId: props.nodeId, allowScan: true });
const recipes = store.queryCurrent({ typeName: 'Recipe', nodeId: props.nodeId });

const almanacId = computed(() => almanacQuery.ids?.[0]);
const almanac = computed(() => (almanacId.value ? store.resources.Almanac[almanacId.value]?.value : undefined));
const hemisphere = computed<Hemisphere>(() => almanac.value?.hemisphere ?? 'northern');
const canWrite = computed(() => ['write', 'admin'].includes(client.resources.permissionAt(props.nodeId) ?? ''));

const showAll = computed(() => route.season === 'all');
const viewing = computed<SeasonYear>(() => parseSeasonKey(route.season) ?? seasonOf(new Date(), hemisphere.value));
const isNow = computed(() => seasonKey(viewing.value) === seasonKey(seasonOf(new Date(), hemisphere.value)));

function step(by: 1 | -1) {
  go({ season: seasonKey(shiftSeason(viewing.value, by, hemisphere.value)) });
}

const recipeOf = (id: string) => store.resources.Recipe[id]?.value;

const inView = computed(() => {
  const ids = recipes.ids ?? [];
  if (showAll.value) return ids;
  return ids.filter((id) => {
    const r = recipeOf(id);
    return r && r.season === viewing.value.season && r.year === viewing.value.year;
  });
});

function byStage(stage: string) {
  return inView.value
    .filter((id) => recipeOf(id)?.stage === stage)
    .sort((a, b) => {
      const ra = recipeOf(a)!;
      const rb = recipeOf(b)!;
      return seasonOrder(rb, hemisphere.value) - seasonOrder(ra, hemisphere.value) || ra.title.localeCompare(rb.title);
    });
}

// Adding a recipe: just a name, and it begins at Imagining in the season on the page.
const newTitle = ref('');
const adding = ref(false);
const addError = ref<string>();
const myName = computed(() => {
  const p = store.lmz.profiles[client.claims.profileId]?.value;
  return p?.name ?? p?.nickname ?? '';
});
async function addRecipe() {
  const title = newTitle.value.trim();
  if (!title) return;
  adding.value = true;
  addError.value = undefined;
  const id = crypto.randomUUID();
  const where = showAll.value ? seasonOf(new Date(), hemisphere.value) : viewing.value;
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Recipe', nodeId: props.nodeId,
        value: { title, stage: 'imagining', season: where.season, year: where.year, author: myName.value || 'Me' },
      },
    });
    newTitle.value = '';
    go({ recipe: id });
  } catch (err) {
    addError.value = `That recipe wasn't saved: ${(err as Error).message}`;
  } finally {
    adding.value = false;
  }
}
</script>

<template>
  <div v-if="isPermissionDeniedError(almanacQuery.readError) || isPermissionDeniedError(recipes.readError)" role="alert" class="alert alert-warning">
    This almanac is private, and you haven't been given a key to it.
  </div>
  <div v-else-if="almanacQuery.readError || recipes.readError" role="alert" class="alert alert-warning">
    {{ (almanacQuery.readError ?? recipes.readError)?.message }}
  </div>
  <div v-else-if="almanacQuery.ids === undefined" class="skeleton h-40 w-full"></div>

  <template v-else-if="almanacQuery.ids.length === 0">
    <AlmanacSetup v-if="canWrite" :node-id="nodeId" />
    <p v-else class="text-center italic text-base-content/60">This almanac hasn't been begun yet.</p>
  </template>

  <div v-else-if="almanac" class="flex flex-col gap-6">
    <nav class="flex items-center gap-2">
      <div role="tablist" class="tabs tabs-box bg-base-100">
        <button
          v-for="w in WAYS"
          :key="w.key"
          role="tab"
          :class="['tab gap-1.5', view === w.key && 'tab-active']"
          :aria-selected="view === w.key"
          @click="go({ ...w.to })"
        >
          <component :is="w.icon" class="size-4" /> {{ w.label }}
        </button>
      </div>
      <button class="btn btn-ghost btn-sm ml-auto" aria-label="Almanac settings" @click="go({ panel: 'settings' })"><Settings class="size-4" /></button>
    </nav>

    <template v-if="view === 'today'">
      <div v-if="recipes.ids === undefined" class="skeleton h-40 w-full"></div>
      <TodayView v-else :ids="recipes.ids" :hemisphere="hemisphere" :name="almanac.name" />
    </template>

    <div v-else-if="view === 'inspiration'" class="rounded-box border border-dashed border-base-300 bg-base-100 p-8 text-center">
      <Lightbulb class="mx-auto size-8 text-primary" />
      <h2 class="mt-2 text-2xl font-semibold">Inspiration</h2>
      <p class="mx-auto mt-1 max-w-md italic text-base-content/70">
        A quiet corner for ideas that catch your eye. This page is still being imagined. We'll shape it together soon.
      </p>
    </div>

    <template v-else>
    <section class="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div class="min-w-0">
        <p class="text-sm italic text-base-content/60">{{ almanac.name }}</p>
        <h2 class="text-3xl font-semibold md:text-4xl">
          {{ showAll ? 'Every season' : seasonLabel(viewing, hemisphere) }}
        </h2>
        <p v-if="!showAll && isNow" class="text-sm text-base-content/60">The season you're in now.</p>
      </div>
      <div class="flex flex-wrap items-center gap-1 sm:ml-auto">
        <template v-if="!showAll">
          <button class="btn btn-ghost btn-sm" aria-label="The season before" @click="step(-1)"><ChevronLeft class="size-4" /></button>
          <button class="btn btn-ghost btn-sm" :disabled="isNow" @click="go({ season: null })">Now</button>
          <button class="btn btn-ghost btn-sm" aria-label="The season after" @click="step(1)"><ChevronRight class="size-4" /></button>
          <button class="btn btn-ghost btn-sm" @click="go({ season: 'all' })">Every season</button>
        </template>
        <button v-else class="btn btn-ghost btn-sm" @click="go({ season: null })">Back to this season</button>
      </div>
    </section>

    <form v-if="canWrite" class="flex flex-col gap-2 sm:flex-row" @submit.prevent="addRecipe">
      <input v-model="newTitle" class="input w-full sm:flex-1" placeholder="A recipe you're dreaming of… (Grandma's plum cake)" />
      <button class="btn btn-primary" type="submit" :disabled="adding || !newTitle.trim()">
        <Plus class="size-4" /> Add a recipe
      </button>
    </form>
    <p v-if="addError" role="alert" class="alert alert-warning">{{ addError }}</p>

    <div v-if="recipes.ids === undefined" class="skeleton h-32 w-full"></div>
    <div v-else-if="inView.length === 0" class="rounded-box border border-dashed border-base-300 bg-base-100 p-8 text-center">
      <p class="text-lg">🍲</p>
      <p class="italic text-base-content/70">
        {{ showAll ? 'No recipes yet. The first page is always the nicest to write.' : 'Nothing written for this season yet. There\'s no hurry.' }}
      </p>
    </div>
    <div v-else class="flex flex-col gap-6 md:flex-row md:items-start">
    <div class="md:sticky md:top-6 md:w-72 md:shrink-0">
      <StageWheel :marked="STAGES.filter((s) => byStage(s.key).length).map((s) => s.key)" @pick="toStage">
        <p class="text-xs italic leading-snug text-base-content/60">round and round, season after season</p>
      </StageWheel>
    </div>
    <ul class="flex min-w-0 flex-1 flex-col gap-5">
      <li v-for="(s, i) in STAGES" :id="`stage-${s.key}`" :key="s.key" class="flex scroll-mt-6 gap-3">
        <div class="flex flex-col items-center">
          <span class="flex size-9 shrink-0 items-center justify-center rounded-full border border-base-300 bg-base-100 text-primary">
            <component :is="STAGE_ICONS[s.key]" class="size-4" />
          </span>
          <span class="mt-1 w-px flex-1 border-l border-dashed border-base-300"></span>
        </div>
        <div class="min-w-0 flex-1 pb-2">
          <h3 class="text-lg font-semibold">{{ s.label }}</h3>
          <div v-if="byStage(s.key).length" class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <button
              v-for="id in byStage(s.key)"
              :key="id"
              class="card min-w-0 border border-base-300 bg-base-100 text-left transition hover:border-primary/50"
              @click="go({ recipe: id })"
            >
              <div class="card-body gap-1 p-4">
                <span class="break-words font-semibold">{{ recipeOf(id)?.title }}</span>
                <span class="truncate text-sm italic text-base-content/60">
                  by {{ recipeOf(id)?.author }}<template v-if="recipeOf(id)?.origin"> · {{ recipeOf(id)?.origin }}</template>
                </span>
                <span v-if="showAll && recipeOf(id)" class="text-xs text-base-content/60">{{ seasonLabel(recipeOf(id)!, hemisphere) }}</span>
              </div>
            </button>
          </div>
          <p v-else class="text-sm italic text-base-content/40">resting</p>
        </div>
      </li>
      <li class="flex items-center gap-3">
        <span class="flex size-9 shrink-0 items-center justify-center text-base-content/50">
          <RotateCcw class="size-4" />
        </span>
        <button type="button" class="text-left text-sm italic text-base-content/60 hover:text-primary" @click="toStage('imagining')">
          …and back round to Imagining, whenever it's ready to come again.
        </button>
      </li>
    </ul>
    </div>
    </template>

    <AlmanacSettings v-if="route.panel === 'settings' && almanacId" :almanac-id="almanacId" :can-write="canWrite" @close="go({ panel: null })" />
    <RecipeDetail
      v-if="route.recipe && (recipes.ids ?? []).includes(route.recipe)"
      :id="route.recipe"
      :hemisphere="hemisphere"
      :can-write="canWrite"
      @close="go({ recipe: null })"
    />
  </div>
  <div v-else class="skeleton h-40 w-full"></div>
</template>
