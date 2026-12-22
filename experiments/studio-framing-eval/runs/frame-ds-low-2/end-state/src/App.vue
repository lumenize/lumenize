<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { SEASON_BG, SEASON_LABEL, currentSeason } from './almanac';
import RecipeForm from './components/RecipeForm.vue';
import RecipeDetail from './components/RecipeDetail.vue';

// Each person keeps their own almanac, keyed by who they are.
const almanacId = client.claims.sub;
const almanacSnap = computed(() => store.resources.Almanac[almanacId]);
const almanac = computed(() => almanacSnap.value?.value);
const entries = computed(() => almanac.value?.entries ?? []);

const hemisphere = computed({
  get: () => almanac.value?.hemisphere ?? 'northern',
  set: (value: 'northern' | 'southern') => {
    const s = almanacSnap.value;
    if (s?.value) s.value.hemisphere = value;
  },
});

const seasonNow = computed(() => currentSeason(hemisphere.value));

// What the person is looking at rides the URL: ?recipe=<id> opens one recipe.
const readRecipe = () => new URLSearchParams(location.search).get('recipe');
const openRecipeId = ref<string | null>(readRecipe());
const onBack = () => { openRecipeId.value = readRecipe(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

function openRecipe(id: string) {
  const url = new URL(location.href);
  url.searchParams.set('recipe', id);
  history.pushState(null, '', url);
  openRecipeId.value = id;
}
function closeRecipe() {
  const url = new URL(location.href);
  url.searchParams.delete('recipe');
  history.pushState(null, '', url);
  openRecipeId.value = null;
}

const writing = ref(false);
const setupError = ref<string>();
const ready = ref(false);

// A person's almanac is made the first time they arrive.
onMounted(async () => {
  try {
    const existing = await client.resources.read('Almanac', almanacId);
    if (!existing) {
      const nodeId = crypto.randomUUID();
      await client.orgTree.ensureNode(nodeId, ALMANACS_NODE_ID, `almanac-${almanacId.slice(0, 8)}`, 'An almanac');
      try {
        await client.resources.transaction({
          [almanacId]: {
            op: 'create',
            typeName: 'Almanac',
            nodeId,
            value: { entries: [], hemisphere: 'northern' },
          },
        });
      } catch (err) {
        // A second tab may have made it first; that is fine.
        if ((await client.resources.read('Almanac', almanacId)) === null) throw err;
      }
    }
  } catch (err) {
    setupError.value = (err as Error).message || 'Your almanac could not be opened.';
  } finally {
    ready.value = true;
  }
});
</script>

<template>
  <main class="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10 flex flex-col gap-6">
    <header class="flex flex-col gap-2">
      <h1 class="text-3xl sm:text-4xl">Gigi Kaizen</h1>
      <p class="opacity-70">A seasonal almanac — kept gently, season by season.</p>
    </header>

    <div v-if="setupError" role="alert" class="alert alert-warning">{{ setupError }}</div>
    <div v-else-if="almanacSnap?.readError" role="alert" class="alert alert-warning">
      {{ almanacSnap.readError.message }}
    </div>
    <div v-else-if="!ready || !almanac" class="skeleton h-24 w-full"></div>

    <template v-else>
      <section class="card bg-base-200 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-col">
          <span class="text-sm opacity-70">It is {{ SEASON_LABEL[seasonNow].toLowerCase() }} where you are.</span>
          <span class="text-sm opacity-70">Your entries take the colour of the season they belong to.</span>
        </div>
        <label class="flex items-center gap-2">
          <span class="text-sm opacity-70">You live in the</span>
          <select v-model="hemisphere" class="select select-sm">
            <option value="northern">northern hemisphere</option>
            <option value="southern">southern hemisphere</option>
          </select>
        </label>
      </section>

      <RecipeDetail
        v-if="openRecipeId"
        :id="openRecipeId"
        :almanac-id="almanacId"
        @close="closeRecipe"
      />

      <template v-else>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-2xl">Your recipes</h2>
          <button v-if="!writing" class="btn btn-primary" @click="writing = true">Write a recipe down</button>
        </div>

        <RecipeForm v-if="writing" :almanac-id="almanacId" @close="writing = false" @created="openRecipe" />

        <p v-if="entries.length === 0 && !writing" class="opacity-70">
          Nothing written down yet. When a recipe comes to mind — a plum cake spotted in late summer, say —
          write it down and it will sit in <em>imagining</em> until you turn the circle on.
        </p>

        <ul v-else-if="entries.length" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <li v-for="id in entries" :key="id">
            <button
              class="card w-full text-left p-4 flex flex-col gap-2 border border-base-300"
              :class="store.resources.Recipe[id]?.value ? SEASON_BG[store.resources.Recipe[id]!.value!.season] : 'bg-base-100'"
              @click="openRecipe(id)"
            >
              <template v-if="store.resources.Recipe[id]?.value">
                <span class="text-lg font-semibold">{{ store.resources.Recipe[id]!.value!.title }}</span>
                <span class="text-sm">{{ store.resources.Recipe[id]!.value!.stage }}</span>
                <span class="text-sm opacity-70">
                  {{ store.resources.Recipe[id]!.value!.writtenBy || 'Someone' }}
                  <template v-if="store.resources.Recipe[id]!.value!.cameFrom">
                    · from {{ store.resources.Recipe[id]!.value!.cameFrom }}
                  </template>
                </span>
              </template>
              <span v-else class="skeleton h-16 w-full"></span>
            </button>
          </li>
        </ul>
      </template>
    </template>
  </main>
</template>
