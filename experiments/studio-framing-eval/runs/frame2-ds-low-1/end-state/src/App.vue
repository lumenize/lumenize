<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Modal } from '@lumenize/ui';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import Leaf from '~icons/lucide/leaf';
import Plus from '~icons/lucide/plus';
import { client, store } from './nebula';
import { ALMANAC_NODE_ID } from './ontology';
import RecipeCard from './components/RecipeCard.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import NewRecipe from './components/NewRecipe.vue';

/* ---- What the person is looking at rides the URL ---- */
const readParam = (name: string) => new URLSearchParams(location.search).get(name);
const openRecipeId = ref<string | null>(readParam('recipe'));
const isNewOpen = ref(readParam('new') === '1');
const syncFromUrl = () => {
  openRecipeId.value = readParam('recipe');
  isNewOpen.value = readParam('new') === '1';
};
onMounted(() => addEventListener('popstate', syncFromUrl));
onUnmounted(() => removeEventListener('popstate', syncFromUrl));

function openRecipe(id: string) {
  const url = new URL(location.href);
  url.searchParams.delete('new');
  url.searchParams.set('recipe', id);
  history.pushState(null, '', url);
  openRecipeId.value = id;
  isNewOpen.value = false;
}
function closeRecipe() {
  const url = new URL(location.href);
  url.searchParams.delete('recipe');
  history.pushState(null, '', url);
  openRecipeId.value = null;
}
function openNew() {
  const url = new URL(location.href);
  url.searchParams.delete('recipe');
  url.searchParams.set('new', '1');
  history.pushState(null, '', url);
  isNewOpen.value = true;
  openRecipeId.value = null;
}
function closeNew() {
  const url = new URL(location.href);
  url.searchParams.delete('new');
  history.pushState(null, '', url);
  isNewOpen.value = false;
}

/* ---- This person's own almanac ---- */
const me = client.claims.sub;
const treeLoaded = computed(() => client.resources.permissionAt(ALMANAC_NODE_ID) !== undefined);

/** The node under `almanac` that is this person's own — the one they hold a grant on. */
const almanacNodeId = computed<string | null>(() => {
  const nodes = store.resources._OrgNode ?? {};
  for (const [id, node] of Object.entries(nodes)) {
    const v = node?.value;
    if (!v || node?.meta?.deleted) continue;
    if (!v.parents?.includes(ALMANAC_NODE_ID)) continue;
    if (v.grants?.[me]) return id;
  }
  return null;
});

const canMakeOwn = computed(() => ['write', 'admin'].includes(client.resources.permissionAt(ALMANAC_NODE_ID) ?? ''));
const making = ref(false);
const makeError = ref<string | null>(null);

async function makeAlmanac() {
  if (making.value) return;
  making.value = true;
  makeError.value = null;
  try {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ALMANAC_NODE_ID, `almanac-${me.slice(0, 8)}`, 'My almanac');
    await client.orgTree.setPermission(id, me, 'admin');
  } catch (err) {
    makeError.value = (err as Error).message;
  } finally {
    making.value = false;
  }
}

// A person with nothing under `almanac` yet gets one made for them, quietly.
watch(
  [treeLoaded, almanacNodeId, canMakeOwn],
  ([loaded, nodeId, may]) => {
    if (loaded && !nodeId && may && !making.value) void makeAlmanac();
  },
  { immediate: true },
);

/* ---- The recipes in it ---- */
const recipes = computed(() =>
  almanacNodeId.value
    ? store.queryCurrent({ typeName: 'Recipe', nodeId: almanacNodeId.value, allowScan: true })
    : null,
);

/** The recipes, in alphabetical order by title. */
const ordered = computed(() => {
  const ids = recipes.value?.ids;
  if (!ids) return undefined;
  return [...ids].sort((a, b) => {
    const ta = store.resources.Recipe[a]?.value?.title ?? '';
    const tb = store.resources.Recipe[b]?.value?.title ?? '';
    return ta.localeCompare(tb);
  });
});

/** Who to ask for access, when the person cannot read their almanac. */
const askWhom = computed<string[]>(() => {
  const err = recipes.value?.readError;
  if (!err || !isPermissionDeniedError(err)) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  let nodeId: string | undefined = err.nodeId;
  while (nodeId && !seen.has(nodeId)) {
    seen.add(nodeId);
    const node: { label?: string; slug?: string; parents?: string[]; grants?: Record<string, string> } | undefined =
      store.resources._OrgNode?.[nodeId]?.value;
    if (!node) break;
    for (const [sub, permission] of Object.entries(node.grants ?? {})) {
      if (permission === 'admin' && sub !== me) names.push(node.label ?? node.slug ?? 'an admin');
    }
    if (names.length) break;
    nodeId = node.parents?.[0];
  }
  return [...new Set(names)];
});

function onCreated(id: string) {
  closeNew();
  openRecipe(id);
}
</script>

<template>
  <div class="min-h-screen bg-base-100 text-base-content">
    <header class="border-b border-base-300 bg-base-200/60">
      <div class="mx-auto max-w-3xl px-4 py-6 sm:px-6 flex flex-wrap items-center gap-4 justify-between">
        <div class="flex items-center gap-3 min-w-0">
          <Leaf class="size-7 text-primary shrink-0" />
          <div class="min-w-0">
            <h1 class="font-display text-2xl sm:text-3xl leading-tight">Gigi Kaizen</h1>
            <p class="text-sm text-base-content/60">A seasonal almanac</p>
          </div>
        </div>
        <button
          v-if="almanacNodeId"
          type="button"
          class="btn btn-primary gap-2"
          @click="openNew"
        >
          <Plus class="size-4" />
          Write down a recipe
        </button>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-8 sm:px-6 flex flex-col gap-8">
      <!-- The tree has not arrived yet -->
      <div v-if="!treeLoaded" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div class="skeleton h-40 w-full"></div>
        <div class="skeleton h-40 w-full"></div>
      </div>

      <!-- The person may do nothing under `almanac` -->
      <div v-else-if="!almanacNodeId && !canMakeOwn" role="alert" class="alert alert-warning">
        <span>
          You cannot see an almanac yet. Ask an admin of this workspace to give you access.
        </span>
      </div>

      <!-- Making their own almanac for the first time -->
      <div v-else-if="!almanacNodeId" class="flex flex-col gap-3 items-start">
        <p class="text-base-content/70">Making your almanac…</p>
        <div class="skeleton h-40 w-full"></div>
        <p v-if="makeError" role="alert" class="text-error text-sm">{{ makeError }}</p>
      </div>

      <!-- The recipes -->
      <template v-else>
        <div v-if="recipes?.readError" role="alert" class="alert alert-warning flex-col items-start gap-2">
          <span>You cannot see the recipes in this almanac.</span>
          <span v-if="askWhom.length" class="text-sm">
            Ask {{ askWhom.join(', ') }} for access.
          </span>
        </div>

        <div v-else-if="!ordered" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="skeleton h-40 w-full"></div>
          <div class="skeleton h-40 w-full"></div>
        </div>

        <div v-else-if="ordered.length === 0" class="card bg-base-200 border border-base-300">
          <div class="card-body items-center text-center gap-3 py-12">
            <Leaf class="size-8 text-primary/70" />
            <h2 class="font-display text-xl">Nothing written down yet</h2>
            <p class="text-base-content/70 max-w-sm">
              When something catches your eye — a tart, a soup, a cake someone made you — write it down
              here. It can rest in Imagine for as long as you like.
            </p>
            <button type="button" class="btn btn-primary mt-2 gap-2" @click="openNew">
              <Plus class="size-4" />
              Write down a recipe
            </button>
          </div>
        </div>

        <section v-else class="flex flex-col gap-4">
          <h2 class="font-display text-lg text-base-content/70">
            {{ ordered.length }} {{ ordered.length === 1 ? 'recipe' : 'recipes' }}
          </h2>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <RecipeCard v-for="id in ordered" :key="id" :id="id" @open="openRecipe(id)" />
          </div>
        </section>
      </template>
    </main>

    <!-- A recipe, open -->
    <Modal v-if="openRecipeId" @close="closeRecipe">
      <div class="modal-box max-w-2xl max-h-[90vh] overflow-y-auto">
        <RecipeDetail :id="openRecipeId" @close="closeRecipe" />
      </div>
    </Modal>

    <!-- Writing a new one down -->
    <Modal v-if="isNewOpen && almanacNodeId" @close="closeNew">
      <div class="modal-box max-w-xl max-h-[90vh] overflow-y-auto">
        <h2 class="font-display text-2xl mb-1">Write down a recipe</h2>
        <p class="text-sm text-base-content/60 mb-5">
          Only a name is needed. Everything else can come later, or never.
        </p>
        <NewRecipe :node-id="almanacNodeId" @close="closeNew" @created="onCreated" />
      </div>
    </Modal>
  </div>
</template>
