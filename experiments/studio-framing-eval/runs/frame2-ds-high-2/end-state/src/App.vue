<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from './nebula';
import { ALMANAC_NODE_ID } from './ontology';
import type { NewRecipe } from './shapes';
import NewRecipeForm from './components/NewRecipeForm.vue';
import RecipeCard from './components/RecipeCard.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import {
  ARCHETYPE_LABEL,
  SEASON_LABEL,
  SEASON_TEXT,
  clean,
  currentSeason,
} from './seasons';
import type { Hemisphere } from './seasons';

// ── the hemisphere, a setting for this device ─────────────────────────────
const HEMISPHERE_KEY = 'gigi-kaizen:hemisphere';
const hemisphere = ref<Hemisphere>('north');
onMounted(() => {
  const saved = localStorage.getItem(HEMISPHERE_KEY);
  if (saved === 'north' || saved === 'south') hemisphere.value = saved;
});
function setHemisphere(next: Hemisphere) {
  hemisphere.value = next;
  localStorage.setItem(HEMISPHERE_KEY, next);
}

const seasonNow = computed(() => currentSeason(hemisphere.value));

// ── what the person is looking at rides the URL ───────────────────────────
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

// ── this person's own almanac ─────────────────────────────────────────────
// Each person keeps their own almanac, private to them: a node of their own under
// the app's `almanac` node, where they hold `admin`. An admin of the workspace holds
// no grant and may do everything, so they make one for themself.
const me = client.claims.sub;

const almanacChildren = computed(() =>
  Object.entries(store.resources._OrgNode ?? {}).filter(
    ([, node]) => node?.value?.parents?.includes(ALMANAC_NODE_ID),
  ),
);

/** The node that is this person's own: the one that grants them `admin` directly. */
const myAlmanacNodeId = computed<string | undefined>(() => {
  const own = almanacChildren.value.find(([, node]) => node.value.grants?.[me] === 'admin');
  return own?.[0];
});

/** Whether this person administers the workspace, and so may make an almanac of their own. */
const isWorkspaceAdmin = computed(() => client.resources.permissionAt(ALMANAC_NODE_ID) === 'admin');

const makingAlmanac = ref(false);
async function makeMyAlmanac() {
  makingAlmanac.value = true;
  try {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(
      id,
      ALMANAC_NODE_ID,
      `almanac-${me.slice(0, 8)}`,
      'My almanac',
      [{ sub: me, permission: 'admin' }],
    );
  } catch (err) {
    store.lmz.toasts.push({ message: `That did not work: ${(err as Error).message}`, color: 'error' });
  } finally {
    makingAlmanac.value = false;
  }
}

// ── the recipes in it ─────────────────────────────────────────────────────
const recipeList = computed(() =>
  myAlmanacNodeId.value
    ? store.queryCurrent({ typeName: 'Recipe', nodeId: myAlmanacNodeId.value })
    : null,
);

const recipeIds = computed(() => recipeList.value?.ids ?? []);

// ── keeping a new one ─────────────────────────────────────────────────────
const adding = ref(false);

async function keepRecipe(recipe: NewRecipe) {
  const nodeId = myAlmanacNodeId.value;
  if (!nodeId) return;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Recipe',
        nodeId,
        value: clean({
          name: recipe.name,
          stage: 'imagining',
          season: recipe.season,
          archetype: recipe.archetype,
          supporting: recipe.supporting.length ? recipe.supporting : undefined,
          author: recipe.author,
          source: recipe.source,
          dream: recipe.dream,
          moves: [{ stage: 'imagining', at: new Date() }],
        }),
      },
    });
    adding.value = false;
    openRecipe(id);
  } catch (err) {
    store.lmz.toasts.push({ message: `That did not save: ${(err as Error).message}`, color: 'error' });
  }
}
</script>

<template>
  <div class="min-h-screen bg-base-100 text-base-content">
    <div class="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 md:px-8 md:py-10">
      <!-- the notebook's cover -->
      <header class="flex flex-col gap-3">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0">
            <h1 class="text-3xl leading-tight md:text-4xl">Gigi Kaizen</h1>
            <p class="text-sm text-base-content/60">A personal seasonal almanac</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <div class="join">
              <button
                type="button"
                class="btn btn-sm join-item"
                :class="hemisphere === 'north' ? 'btn-primary' : 'btn-ghost border border-base-300'"
                @click="setHemisphere('north')"
              >
                Northern
              </button>
              <button
                type="button"
                class="btn btn-sm join-item"
                :class="hemisphere === 'south' ? 'btn-primary' : 'btn-ghost border border-base-300'"
                @click="setHemisphere('south')"
              >
                Southern
              </button>
            </div>
          </div>
        </div>
        <p class="text-sm text-base-content/70">
          It is
          <span class="font-semibold" :class="SEASON_TEXT[seasonNow]">{{ SEASON_LABEL[seasonNow] }}</span>
          where you are.
        </p>
      </header>

      <!-- no almanac of their own yet -->
      <div
        v-if="!myAlmanacNodeId && isWorkspaceAdmin"
        class="card bg-base-200 border border-base-300"
      >
        <div class="card-body gap-3">
          <h2 class="text-xl">Your almanac is not here yet</h2>
          <p class="text-sm text-base-content/70">
            Each person keeps their own almanac, private to them. You can make yours now.
          </p>
          <div>
            <button type="button" class="btn btn-primary" :disabled="makingAlmanac" @click="makeMyAlmanac">
              Make my almanac
            </button>
          </div>
        </div>
      </div>

      <div
        v-else-if="!myAlmanacNodeId"
        role="alert"
        class="alert alert-warning"
      >
        <span>You have no almanac here yet. Ask someone who looks after this workspace for one.</span>
      </div>

      <template v-else>
        <!-- a new recipe -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-xl">Recipes</h2>
          <button v-if="!adding" type="button" class="btn btn-primary btn-sm" @click="adding = true">
            A new recipe
          </button>
        </div>

        <NewRecipeForm
          v-if="adding"
          :default-season="seasonNow"
          :default-author="store.lmz.profiles[client.claims.profileId]?.value?.name"
          @save="keepRecipe"
          @cancel="adding = false"
        />

        <!-- the list -->
        <div v-if="recipeList?.readError" role="alert" class="alert alert-warning">
          <span>{{ recipeList.readError.message }}</span>
        </div>

        <div v-else-if="!recipeList?.ids" class="flex flex-col gap-3">
          <div class="skeleton h-24 w-full"></div>
          <div class="skeleton h-24 w-full"></div>
        </div>

        <div v-else-if="recipeIds.length === 0" class="card bg-base-200 border border-base-300">
          <div class="card-body gap-2">
            <h3 class="text-lg">Nothing kept yet</h3>
            <p class="text-sm text-base-content/70">
              When a recipe first crosses your mind, write it down here — a name is enough to begin.
              It can rest in its season and be picked up again later.
            </p>
          </div>
        </div>

        <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <RecipeCard
            v-for="id in recipeIds"
            :key="id"
            :recipe-id="id"
            @open="openRecipe(id)"
          />
        </div>
      </template>
    </div>

    <!-- one recipe, opened by its own link -->
    <Modal v-if="openRecipeId" @close="closeRecipe">
      <div class="modal-box max-w-2xl">
        <RecipeDetail
          :recipe-id="openRecipeId"
          :hemisphere="hemisphere"
          @close="closeRecipe"
        />
      </div>
    </Modal>
  </div>
</template>
