<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { store } from './nebula';
import { ALMANAC_NODE_ID } from './ontology';
import { formatDay, seasonDot, seasonLabel, seasonTint, stageLabel } from './almanac';
import NewRecipeForm from './components/NewRecipeForm.vue';
import RecipeDetail from './components/RecipeDetail.vue';

// What the person is looking at rides the URL: the open recipe, and whether the
// "write a new one down" modal is open.
const readParam = (name: string) => new URLSearchParams(location.search).get(name);
const recipeId = ref<string | null>(readParam('recipe'));
const isNewOpen = ref(readParam('new') !== null);

function syncFromUrl() {
  recipeId.value = readParam('recipe');
  isNewOpen.value = readParam('new') !== null;
}
onMounted(() => addEventListener('popstate', syncFromUrl));
onUnmounted(() => removeEventListener('popstate', syncFromUrl));

function openRecipe(id: string) {
  const url = new URL(location.href);
  url.searchParams.set('recipe', id);
  url.searchParams.delete('new');
  history.pushState(null, '', url);
  syncFromUrl();
}

function goBack() {
  const url = new URL(location.href);
  url.searchParams.delete('recipe');
  history.pushState(null, '', url);
  syncFromUrl();
}

function openNew() {
  const url = new URL(location.href);
  url.searchParams.set('new', '1');
  history.pushState(null, '', url);
  syncFromUrl();
}

function closeNew() {
  const url = new URL(location.href);
  url.searchParams.delete('new');
  history.pushState(null, '', url);
  syncFromUrl();
}

function onCreated(id: string) {
  closeNew();
  openRecipe(id);
}

const recipes = store.queryCurrent({ typeName: 'Recipe', nodeId: ALMANAC_NODE_ID });

// Newest written-down first; the page holds every recipe's value already.
const ordered = computed(() => {
  const ids = recipes.ids;
  if (!ids) return undefined;
  return [...ids].sort((a, b) => {
    const av = store.resources.Recipe[a]?.value?.writtenOn;
    const bv = store.resources.Recipe[b]?.value?.writtenOn;
    return new Date(bv ?? 0).getTime() - new Date(av ?? 0).getTime();
  });
});
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <main class="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-6 md:p-8">
      <header class="flex flex-wrap items-end justify-between gap-3">
        <div class="min-w-0">
          <h1 class="text-3xl sm:text-4xl">Gigi Kaizen</h1>
          <p class="text-sm text-base-content/60">A seasonal almanac — recipes, kept unhurried.</p>
        </div>
        <button class="btn btn-primary" @click="openNew">Write a recipe down</button>
      </header>

      <RecipeDetail v-if="recipeId" :id="recipeId" @back="goBack" />

      <template v-else>
        <div v-if="recipes.readError" role="alert" class="alert alert-warning">
          {{ recipes.readError.message }}
        </div>
        <div v-else-if="!ordered" class="flex flex-col gap-3">
          <div class="skeleton h-24"></div>
          <div class="skeleton h-24"></div>
        </div>
        <div v-else-if="ordered.length === 0" class="flex flex-col items-start gap-3 rounded-box border border-dashed border-base-300 p-6">
          <p class="text-base-content/70">
            Your almanac is empty, and that's a lovely place to begin. Think of something you'd like to make
            when its season comes round.
          </p>
          <button class="btn btn-primary" @click="openNew">Write a recipe down</button>
        </div>
        <ul v-else class="flex flex-col gap-3">
          <li v-for="id in ordered" :key="id">
            <button
              class="flex w-full flex-col gap-2 rounded-box border p-4 text-left transition hover:brightness-95"
              :class="seasonTint[store.resources.Recipe[id]?.value?.season ?? 'spring']"
              @click="openRecipe(id)"
            >
              <div class="flex items-start justify-between gap-3">
                <span class="min-w-0 break-words text-lg font-medium">
                  {{ store.resources.Recipe[id]?.value?.title ?? '…' }}
                </span>
                <span class="badge badge-sm whitespace-nowrap">
                  {{ stageLabel(store.resources.Recipe[id]?.value?.stage) }}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-2 text-xs text-base-content/60">
                <span class="flex items-center gap-1">
                  <span class="size-2 rounded-full" :class="seasonDot[store.resources.Recipe[id]?.value?.season ?? 'spring']" />
                  {{ seasonLabel(store.resources.Recipe[id]?.value?.season) }}
                </span>
                <span>· written down {{ formatDay(store.resources.Recipe[id]?.value?.writtenOn) }}</span>
              </div>
            </button>
          </li>
        </ul>
      </template>
    </main>

    <Modal v-if="isNewOpen" @close="closeNew">
      <div class="modal-box max-w-lg">
        <h2 class="mb-4 text-xl">A new recipe</h2>
        <NewRecipeForm @close="closeNew" @created="onCreated" />
      </div>
    </Modal>
  </div>
</template>
