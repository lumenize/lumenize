<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { STAGES, seasonOf } from './stages';
import { hemisphere } from './hemisphere';
import SeasonCard from './components/SeasonCard.vue';
import AlmanacPeek from './components/AlmanacPeek.vue';
import RecipeCard from './components/RecipeCard.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import NewRecipe from './components/NewRecipe.vue';
import TodayPage from './components/TodayPage.vue';

/* What the person is looking at rides the URL: which almanac, which page of it (Today, or
   the stages), which recipe is open, and whether a new one is being written. Back closes
   what it opened. */
const readParam = (key: string) => new URLSearchParams(location.search).get(key);
const almanacParam = ref(readParam('almanac'));
const openRecipeId = ref(readParam('recipe'));
const writing = ref(readParam('new') !== null);
const showingStages = ref(readParam('view') === 'stages');

function syncFromUrl() {
  almanacParam.value = readParam('almanac');
  openRecipeId.value = readParam('recipe');
  writing.value = readParam('new') !== null;
  showingStages.value = readParam('view') === 'stages';
}
const onBack = () => syncFromUrl();
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

function setParams(patch: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.pushState(null, '', url);
  syncFromUrl();
}
// Only one overlay is open at a time, so opening one takes the other out of the URL.
const openRecipe = (id: string) => setParams({ recipe: id, new: null });
const closeRecipe = () => setParams({ recipe: null });
const startWriting = () => setParams({ new: '1', recipe: null });
const stopWriting = () => setParams({ new: null });

/* Which almanac this page is showing. Each person keeps their own, hanging under the
   app's `almanacs` node; a person who administers the workspace reaches all of them,
   so they pick one (and can make one of their own). */
const treeReady = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);

const almanacNodes = computed(() =>
  Object.entries(store.resources._OrgNode ?? {})
    .filter(([, node]) => node?.value?.parents?.includes(ALMANACS_NODE_ID) && !node?.meta?.deleted)
    .map(([id, node]) => ({ id, label: node.value.label })),
);

const reachable = computed(() => almanacNodes.value.filter((a) => client.resources.permissionAt(a.id) !== null));

/* The owner may not be able to click in the preview, so the picker reads as a page rather
   than a menu: the fullest almanac is shown in full, as its keeper sees it, and the rest
   wait a line below. "Fullest" is simply whichever holds the most — nothing about who
   keeps it. */
const almanacsWithCount = computed(() =>
  reachable.value.map((a) => {
    const q = store.queryCurrent({ typeName: 'Recipe', nodeId: a.id });
    return { ...a, count: q.ids?.length ?? -1 };
  }),
);
const featured = computed(() => [...almanacsWithCount.value].sort((a, b) => b.count - a.count)[0]);
const otherAlmanacs = computed(() => almanacsWithCount.value.filter((a) => a.id !== featured.value?.id));

const almanacId = computed<string | null | undefined>(() => {
  if (!treeReady.value) return undefined;
  const named = almanacParam.value;
  if (named && almanacNodes.value.some((a) => a.id === named) && client.resources.permissionAt(named) !== null) {
    return named;
  }
  if (reachable.value.length === 1) return reachable.value[0].id;
  return null;
});

const almanacLabel = computed(
  () => almanacNodes.value.find((a) => a.id === almanacId.value)?.label ?? 'The almanacs here',
);

const mayMakeAlmanac = computed(() => ['admin', 'write'].includes(client.resources.permissionAt(ALMANACS_NODE_ID) ?? ''));
const makingAlmanac = ref(false);
async function makeAlmanac() {
  makingAlmanac.value = true;
  const id = crypto.randomUUID();
  try {
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${id.slice(0, 8)}`, 'My almanac');
    setParams({ almanac: id });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    makingAlmanac.value = false;
  }
}

/* The recipes of the almanac on screen, resting in the stage they rest in. */
const recipes = computed(() =>
  almanacId.value ? store.queryCurrent({ typeName: 'Recipe', nodeId: almanacId.value }) : undefined,
);

const byStage = computed(() => {
  const ids = recipes.value?.ids ?? [];
  return STAGES.map((stage) => ({
    ...stage,
    ids: ids.filter((id) => store.resources.Recipe?.[id]?.value?.stage === stage.key),
  }));
});

const nothingYet = computed(() => recipes.value?.ids !== undefined && recipes.value.ids.length === 0);

/* Which season it is where the reader is, for the Today page and for the look inside
   each almanac on the picker. */
const thisSeason = computed(() => seasonOf(new Date(), hemisphere.value));
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <div class="mx-auto max-w-5xl px-4 py-8 sm:px-6 md:py-12 flex flex-col gap-8">
      <header class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div class="min-w-0">
          <p class="text-sm tracking-wide text-base-content/50">Gigi Kaizen</p>
          <h1 class="text-3xl md:text-4xl font-semibold break-words">{{ almanacLabel }}</h1>
        </div>
        <button
          v-if="almanacId"
          type="button"
          class="btn btn-primary shrink-0"
          @click="startWriting"
        >
          Write down a recipe
        </button>
      </header>

      <!-- The tree has not arrived yet -->
      <div v-if="almanacId === undefined" class="flex flex-col gap-4">
        <div class="skeleton h-8 w-48"></div>
        <div class="skeleton h-24"></div>
        <div class="skeleton h-24"></div>
      </div>

      <!-- No almanac of their own to show yet -->
      <section v-else-if="almanacId === null && reachable.length === 0" class="card bg-base-100 border border-base-300">
        <div class="card-body gap-4">
          <h2 class="card-title">Your almanac isn't here yet</h2>
          <p class="text-base-content/70">
            When your almanac is set up, your recipes will be waiting here.
          </p>
          <div v-if="mayMakeAlmanac" class="card-actions">
            <button type="button" class="btn btn-primary" :disabled="makingAlmanac" @click="makeAlmanac">
              Make my almanac
            </button>
          </div>
        </div>
      </section>

      <!-- They reach several almanacs. The fullest one is shown whole, as its keeper sees it,
           so the heart of the notebook is on screen without a click; the rest wait below. -->
      <template v-else-if="almanacId === null">
        <SeasonCard />

        <section v-if="featured" class="flex flex-col gap-4 min-w-0">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
              <h2 class="text-2xl font-semibold break-words">{{ featured.label }}</h2>
              <p class="text-sm text-base-content/60">as its keeper sees it</p>
            </div>
            <button
              type="button"
              class="btn btn-primary btn-sm shrink-0"
              @click="setParams({ almanac: featured.id })"
            >
              Open this almanac
            </button>
          </div>
          <AlmanacPeek :node-id="featured.id" :season="thisSeason" @open="openRecipe" />
        </section>

        <section v-if="otherAlmanacs.length" class="flex flex-col gap-3">
          <div class="flex flex-col gap-1">
            <h2 class="text-xl font-semibold">Other almanacs here</h2>
            <p class="text-base-content/70">You can read every almanac in this workspace.</p>
          </div>
          <ul class="flex flex-col gap-2">
            <li
              v-for="a in otherAlmanacs"
              :key="a.id"
              class="rounded-box bg-base-100 border border-base-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2 min-w-0"
            >
              <span class="font-medium break-words min-w-0">{{ a.label }}</span>
              <button type="button" class="btn btn-ghost btn-sm shrink-0" @click="setParams({ almanac: a.id })">
                Open this almanac
              </button>
            </li>
          </ul>
        </section>

        <div v-if="mayMakeAlmanac" class="card-actions">
          <button type="button" class="btn btn-primary" :disabled="makingAlmanac" @click="makeAlmanac">
            Make my own almanac
          </button>
        </div>
      </template>

      <!-- The almanac itself -->
      <template v-else>
        <!-- Today, or the five resting places, one step away -->
        <div role="tablist" class="tabs tabs-box w-fit max-w-full">
          <button
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': !showingStages }"
            @click="setParams({ view: null })"
          >
            Today
          </button>
          <button
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': showingStages }"
            @click="setParams({ view: 'stages' })"
          >
            The stages
          </button>
        </div>

        <div v-if="recipes?.readError" role="alert" class="alert alert-warning">
          <span>
            {{
              isPermissionDeniedError(recipes.readError)
                ? `You can't see ${almanacLabel} just now.`
                : recipes.readError.message
            }}
          </span>
        </div>

        <div v-else-if="recipes?.ids === undefined" class="flex flex-col gap-4">
          <div class="skeleton h-24"></div>
          <div class="skeleton h-24"></div>
        </div>

        <section v-else-if="nothingYet" class="card bg-base-100 border border-base-300">
          <div class="card-body items-start gap-3">
            <h2 class="card-title">A blank page, for now</h2>
            <p class="text-base-content/70">
              Nothing has been written down yet. When something comes to mind — a dish someone
              mentioned, one you have made for years — write it here and let it rest wherever it rests.
            </p>
            <div class="card-actions">
              <button type="button" class="btn btn-primary" @click="startWriting">Write down a recipe</button>
            </div>
          </div>
        </section>

        <TodayPage v-else-if="!showingStages" :ids="recipes.ids" @open="openRecipe" />

        <div v-else class="flex flex-col gap-8">
          <section v-for="stage in byStage" :key="stage.key" class="flex flex-col gap-3">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-base-300 pb-2">
              <h2 class="text-xl font-semibold">{{ stage.label }}</h2>
              <p class="text-sm text-base-content/50">{{ stage.blurb }}</p>
            </div>
            <div v-if="stage.ids.length" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <RecipeCard v-for="id in stage.ids" :key="id" :id="id" @open="openRecipe(id)" />
            </div>
            <p v-else class="text-sm text-base-content/40 italic">nothing resting here just now</p>
          </section>
        </div>
      </template>
    </div>

    <Modal v-if="openRecipeId" @close="closeRecipe">
      <div class="modal-box max-w-2xl">
        <RecipeDetail :id="openRecipeId" @close="closeRecipe" />
      </div>
      <form method="dialog" class="modal-backdrop"><button>Close</button></form>
    </Modal>

    <Modal v-if="writing && almanacId" @close="stopWriting">
      <div class="modal-box max-w-2xl">
        <NewRecipe :node-id="almanacId" @close="stopWriting" />
      </div>
      <form method="dialog" class="modal-backdrop"><button>Close</button></form>
    </Modal>
  </div>
</template>
