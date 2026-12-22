<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import RecipeCard from './components/RecipeCard.vue';
import RecipeForm from './components/RecipeForm.vue';
import RecipeDetail from './components/RecipeDetail.vue';

const sub = client.claims.sub;
const almanac = computed(() => store.resources.Almanac[sub]);
const recipeIds = computed(() => almanac.value?.value?.recipes ?? []);

// --- What the person is looking at rides the URL -----------------------------
const readParam = (key: string) => new URLSearchParams(location.search).get(key);
const openId = ref(readParam('recipe'));
const onBack = () => { openId.value = readParam('recipe'); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

function openRecipe(id: string) {
  const url = new URL(location.href);
  url.searchParams.set('recipe', id);
  history.pushState(null, '', url);
  openId.value = id;
}
function closeRecipe() {
  const url = new URL(location.href);
  url.searchParams.delete('recipe');
  history.pushState(null, '', url);
  openId.value = null;
}

// --- The new-recipe form is something they are doing, not a view -------------
const adding = ref(false);

// --- First visit: make this person's own almanac -----------------------------
const problem = ref<string>();
const myNodeId = ref<string>();
let started = false;

async function ensureAlmanac() {
  if (started) return;
  started = true;
  if (store.resources.Almanac[sub]?.value) return;

  // A node of their own under `almanacs`: the one they hold `admin` at.
  const mine = Object.entries(store.resources._OrgNode ?? {})
    .filter(([id, n]) => n?.value?.parents?.includes(ALMANACS_NODE_ID) && client.resources.permissionAt(id) === 'admin')
    .map(([id]) => id);

  let nodeId: string | null = null;
  if (mine.length === 1) {
    nodeId = mine[0];
  } else if (mine.length > 1) {
    // Someone who runs the workspace holds `admin` everywhere; take a node no almanac sits on yet.
    const { snapshots } = await client.resources.queryCurrent({ typeName: 'Almanac', nodeId: ALMANACS_NODE_ID });
    const taken = new Set(snapshots.map((s) => s.meta.nodeId));
    nodeId = mine.find((id) => !taken.has(id)) ?? null;
    if (!nodeId) {
      nodeId = crypto.randomUUID();
      await client.orgTree.ensureNode(nodeId, ALMANACS_NODE_ID, `almanac-${nodeId.slice(0, 8)}`, 'My almanac');
    }
  }

  if (!nodeId) {
    problem.value = 'You do not have an almanac of your own yet. Ask whoever runs this workspace to give you one.';
    return;
  }
  myNodeId.value = nodeId;

  try {
    await client.resources.transaction({
      [sub]: { op: 'create', typeName: 'Almanac', nodeId, value: { recipes: [] } },
    });
  } catch (err) {
    // A create someone else won is fine; re-read to tell that from a real failure.
    if (!store.resources.Almanac[sub]?.value) problem.value = (err as Error).message;
  }
}

const treeReady = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);
watch(treeReady, (ok) => { if (ok) ensureAlmanac(); }, { immediate: true });

const newNodeId = computed(() => myNodeId.value ?? almanac.value?.meta?.nodeId ?? '');

function onCreated(id: string) {
  adding.value = false;
  openRecipe(id);
}
</script>

<template>
  <div class="min-h-screen bg-base-200">
    <main class="mx-auto max-w-5xl px-4 py-8 md:px-8 md:py-12 flex flex-col gap-8">
      <header class="flex flex-col gap-1">
        <h1 class="text-3xl md:text-4xl">Gigi Kaizen</h1>
        <p class="text-base-content/60">Your seasonal almanac — things that ripen, season after season.</p>
      </header>

      <div v-if="problem" role="alert" class="alert alert-warning">{{ problem }}</div>

      <div v-else-if="almanac?.readError" role="alert" class="alert alert-warning">
        {{ almanac.readError.message }}
      </div>

      <template v-else>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-xl">Recipes</h2>
          <button
            v-if="newNodeId"
            class="btn btn-primary"
            @click="adding = true"
          >
            Add a recipe
          </button>
        </div>

        <div v-if="!almanac?.value" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div v-for="n in 3" :key="n" class="skeleton h-48 rounded-box"></div>
        </div>

        <div
          v-else-if="recipeIds.length === 0"
          class="card bg-base-100 border border-base-300"
        >
          <div class="card-body items-center text-center gap-2 py-12">
            <h3 class="text-xl">Nothing here yet</h3>
            <p class="text-base-content/60 max-w-sm">
              When something crosses your mind — a tart, a soup, a cake someone once made you —
              keep it here, and let it travel round its cycle.
            </p>
            <button v-if="newNodeId" class="btn btn-primary mt-2" @click="adding = true">Add a recipe</button>
          </div>
        </div>

        <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <RecipeCard v-for="id in recipeIds" :key="id" :id="id" @open="openRecipe" />
        </div>
      </template>
    </main>

    <!-- The open recipe rides the URL, so a shared link opens it and Back closes it. -->
    <Modal v-if="openId" @close="closeRecipe">
      <div class="modal-box max-w-2xl">
        <RecipeDetail :id="openId" @close="closeRecipe" />
      </div>
      <form method="dialog" class="modal-backdrop"><button>close</button></form>
    </Modal>

    <Modal v-if="adding" @close="adding = false">
      <div class="modal-box max-w-2xl">
        <RecipeForm :node-id="newNodeId" :almanac-id="sub" @close="adding = false" @created="onCreated" />
      </div>
      <form method="dialog" class="modal-backdrop"><button>close</button></form>
    </Modal>
  </div>
</template>
