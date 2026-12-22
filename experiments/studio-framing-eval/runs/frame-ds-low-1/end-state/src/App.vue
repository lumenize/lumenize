<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from './nebula';
import { ensureAlmanac, myAlmanacEntry } from './lib/almanac';
import {
  SEASONS, isSeason, seasonDot, seasonName, seasonOf, type Season,
} from './lib/season';
import RecipeCard from './components/RecipeCard.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import NewRecipeForm from './components/NewRecipeForm.vue';

// What the person is looking at rides the URL: the open recipe, the season they are
// browsing, and the new-recipe panel. Back closes a panel and returns to the shelf.
const readParam = (key: string) => new URLSearchParams(location.search).get(key);
const openRecipe = ref<string | null>(readParam('recipe'));
// `season=all` is the Everything shelf; no `season` in the URL means the shelf of
// the season the person is living in now.
const seasonParam = ref<string | null>(readParam('season'));
const writing = ref<boolean>(readParam('new') !== null);
const onBack = () => {
  openRecipe.value = readParam('recipe');
  seasonParam.value = readParam('season');
  writing.value = readParam('new') !== null;
};
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

function setParams(changes: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.pushState(null, '', url);
  onBack();
}

const open = (id: string) => setParams({ recipe: id });
const closeRecipe = () => setParams({ recipe: null });
const startWriting = () => setParams({ new: '1' });
const closeWriting = () => setParams({ new: null });

const almanacEntry = computed(() => myAlmanacEntry());
const almanac = computed(() => almanacEntry.value?.value);
const hemisphere = computed(() => almanac.value?.hemisphere ?? 'northern');

/** The season this person is in now, by date and hemisphere. */
const thisSeason = computed<Season>(() => seasonOf(new Date(), hemisphere.value));

/** The shelf open: a season, or `null` for Everything. With no season in the URL, the one you are living in. */
const browsing = computed<Season | null>(() => {
  if (seasonParam.value === 'all') return null;
  if (seasonParam.value && isSeason(seasonParam.value)) return seasonParam.value;
  return thisSeason.value;
});

const recipeIds = computed(() => almanac.value?.recipes ?? []);
const shown = computed(() =>
  browsing.value ? recipeIds.value.filter((id) => store.resources.Recipe[id]?.value?.season === browsing.value) : recipeIds.value,
);

function setHemisphere(value: 'northern' | 'southern') {
  const entry = almanacEntry.value;
  if (!entry?.value || entry.value.hemisphere === value) return;
  store.resources.Almanac[client.claims.sub].value.hemisphere = value;
}

onMounted(async () => {
  try {
    await ensureAlmanac();
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
});
</script>

<template>
  <main class="mx-auto max-w-3xl p-4 pb-16 md:p-8 flex flex-col gap-6">
    <header class="flex flex-col gap-2">
      <h1 class="text-3xl md:text-4xl">Gigi Kaizen</h1>
      <p class="text-base-content/70">A seasonal almanac — things kept, not things to do.</p>
    </header>

    <div v-if="almanacEntry?.readError" role="alert" class="alert alert-warning">
      Your almanac could not be opened just now.
    </div>

    <div v-else-if="!almanac" class="flex flex-col gap-4">
      <div class="skeleton h-10 w-56"></div>
      <div class="skeleton h-32 w-full"></div>
    </div>

    <template v-else>
      <!-- The year's turning: which season it is now, and the setting that decides it. -->
      <section class="card bg-base-200 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-center gap-3 min-w-0">
          <span class="inline-block size-4 rounded-full shrink-0" :class="seasonDot[thisSeason]"></span>
          <p class="min-w-0">
            It is <span class="font-semibold">{{ seasonName(thisSeason) }}</span> where you are<template
              v-if="browsing === thisSeason"
            >, so the almanac opens on that shelf</template>.
          </p>
        </div>
        <div class="join self-start sm:self-auto">
          <button
            type="button"
            class="btn btn-sm join-item"
            :class="hemisphere === 'northern' ? 'btn-primary' : 'btn-outline'"
            @click="setHemisphere('northern')"
          >
            Northern
          </button>
          <button
            type="button"
            class="btn btn-sm join-item"
            :class="hemisphere === 'southern' ? 'btn-primary' : 'btn-outline'"
            @click="setHemisphere('southern')"
          >
            Southern
          </button>
        </div>
      </section>

      <!-- Which season's shelf is open. -->
      <nav class="flex flex-wrap gap-2" aria-label="Seasons">
        <button
          type="button"
          class="btn btn-sm"
          :class="browsing === null ? 'btn-primary' : 'btn-outline'"
          @click="setParams({ season: 'all' })"
        >
          Everything
        </button>
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-sm"
          :class="browsing === s ? 'btn-primary' : 'btn-outline'"
          @click="setParams({ season: s })"
        >
          <span class="inline-block size-2 rounded-full" :class="seasonDot[s]"></span>
          {{ seasonName(s) }}
        </button>
      </nav>

      <div class="flex items-center justify-between gap-3">
        <h2 class="text-xl">
          {{ browsing ? `${seasonName(browsing)} recipes` : 'Your recipes' }}
        </h2>
        <button type="button" class="btn btn-primary" @click="startWriting">Write a recipe in</button>
      </div>

      <p v-if="shown.length === 0" class="text-base-content/70">
        <template v-if="browsing">
          Nothing belongs to {{ seasonName(browsing) }} yet. When something does, it will wait here.
        </template>
        <template v-else>
          Nothing written in yet. When a recipe comes to mind, write it down and it will rest here.
        </template>
      </p>
      <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <RecipeCard v-for="id in shown" :key="id" :id="id" @open="open" />
      </div>
    </template>

    <!-- The open recipe rides the URL; Back closes it. -->
    <Modal v-if="openRecipe" @close="closeRecipe">
      <div class="modal-box max-w-2xl">
        <RecipeDetail :id="openRecipe" @close="closeRecipe" />
      </div>
    </Modal>

    <!-- Writing a new recipe in. -->
    <Modal v-if="writing" @close="closeWriting">
      <div class="modal-box max-w-2xl">
        <NewRecipeForm @close="closeWriting" @created="(id) => { closeWriting(); open(id); }" />
      </div>
    </Modal>
  </main>
</template>
