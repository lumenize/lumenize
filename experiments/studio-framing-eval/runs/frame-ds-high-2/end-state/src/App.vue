<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import { client, store } from './nebula';
import { ALMANAC_NODE_ID } from './ontology';
import { SEASON_ORDER, type Season } from './seasons';
import RecipeCard from './components/RecipeCard.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import NewRecipeForm from './components/NewRecipeForm.vue';

const me = client.claims.sub;

// --- What the person is looking at rides the URL, so a shared link lands on the same view.
const readOpen = () => new URLSearchParams(location.search).get('recipe');
const openId = ref<string | null>(readOpen());
const onBack = () => {
  openId.value = readOpen();
};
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

// --- Whose almanac this is. Each person has a node of their own beneath `almanac`,
// and a recipe attaches there, so nobody sees another person's almanac.
const myNodeId = computed(() => {
  const nodes = store.resources._OrgNode ?? {};
  for (const [id, node] of Object.entries(nodes)) {
    const value = (node as { value?: { parents?: string[]; grants?: Record<string, string> } })?.value;
    if (value?.parents?.includes(ALMANAC_NODE_ID) && value.grants?.[me] === 'admin') return id;
  }
  return undefined;
});

// A person who administers the workspace holds no grant and so has no node of their own.
// Their page offers every almanac there is, and can make one for them.
const isWorkspaceAdmin = computed(() => client.resources.permissionAt(ALMANAC_NODE_ID) === 'admin');
const almanacNodes = computed(() => {
  const nodes = store.resources._OrgNode ?? {};
  return Object.entries(nodes)
    .filter(([, node]) => {
      const value = (node as { value?: { parents?: string[] } })?.value;
      return value?.parents?.includes(ALMANAC_NODE_ID);
    })
    .map(([id, node]) => ({ id, label: (node as { value?: { label?: string } })?.value?.label ?? 'Almanac' }));
});

const viewingNodeId = ref<string | undefined>(undefined);
// A workspace admin picks an almanac; until they do, the first one is shown.
const activeNodeId = computed(
  () => myNodeId.value ?? viewingNodeId.value ?? almanacNodes.value[0]?.id,
);

const makingOwn = ref(false);
async function makeMyAlmanac() {
  makingOwn.value = true;
  try {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ALMANAC_NODE_ID, `almanac-${me.slice(0, 8)}`, 'My almanac', [
      { sub: me, permission: 'admin' },
    ]);
    viewingNodeId.value = id;
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    makingOwn.value = false;
  }
}

// --- The recipes in the almanac being shown.
const recipes = computed(() =>
  activeNodeId.value ? store.queryCurrent({ typeName: 'Recipe', nodeId: activeNodeId.value }) : null,
);

const seasonRank = (s: Season | undefined) => SEASON_ORDER.indexOf(s ?? 'spring');

const sortedIds = computed(() => {
  const ids = recipes.value?.ids;
  if (!ids) return undefined;
  return [...ids].sort((a, b) => {
    const ra = store.resources.Recipe[a]?.value;
    const rb = store.resources.Recipe[b]?.value;
    const bySeason = seasonRank(ra?.season) - seasonRank(rb?.season);
    if (bySeason !== 0) return bySeason;
    return (ra?.name ?? '').localeCompare(rb?.name ?? '');
  });
});

const showingForm = ref(false);
function onCreated(id: string) {
  showingForm.value = false;
  openRecipe(id);
}
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <main class="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <header class="flex flex-col gap-1">
        <h1 class="font-display text-3xl font-semibold sm:text-4xl">Gigi Kaizen</h1>
        <p class="text-base-content/60">A seasonal almanac. Take your time.</p>
      </header>

      <!-- Someone who looks after the app holds no almanac of their own until they make one.
           Their page says so plainly, and offers to make one, rather than leaving them
           looking in on somebody else's without knowing why. -->
      <section v-if="isWorkspaceAdmin && !myNodeId" class="card border border-base-300 bg-base-100">
        <div class="card-body items-start gap-3">
          <h2 class="font-display text-xl font-semibold">This is not your almanac yet</h2>
          <p class="text-base-content/70">
            You are the one who looks after this app, so you can look in on anyone's almanac. You
            have not made one of your own — it takes one click, and then this page is yours.
          </p>
          <button type="button" class="btn btn-primary" :disabled="makingOwn" @click="makeMyAlmanac">
            {{ makingOwn ? 'Making it…' : 'Make my own almanac' }}
          </button>
        </div>
      </section>

      <!-- Someone who looks after the app can look in on any almanac there is. -->
      <section v-if="isWorkspaceAdmin && almanacNodes.length > 0" class="flex flex-col gap-2">
        <p class="text-sm text-base-content/60">
          {{ myNodeId ? 'You look after this app, so you can also look in on anyone else’s almanac.' : 'Look in on:' }}
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="n in almanacNodes"
            :key="n.id"
            type="button"
            class="btn btn-sm"
            :class="activeNodeId === n.id ? 'btn-primary' : 'btn-ghost border border-base-300'"
            @click="viewingNodeId = n.id"
          >
            {{ n.label }}
          </button>
        </div>
      </section>

      <!-- The person has no almanac yet and cannot make one. -->
      <section
        v-else-if="!myNodeId && client.resources.permissionAt(ALMANAC_NODE_ID) !== undefined"
        role="alert"
        class="alert alert-warning"
      >
        <span>Your almanac is not set up yet. Whoever looks after this app can make one for you.</span>
      </section>

      <template v-if="activeNodeId">
        <div class="flex flex-wrap items-center gap-2">
          <button class="btn btn-primary" @click="showingForm = !showingForm">
            {{ showingForm ? 'Not now' : 'Something new' }}
          </button>
        </div>

        <NewRecipeForm v-if="showingForm" :node-id="activeNodeId" @close="showingForm = false" @created="onCreated" />

        <!-- The refusal comes first, ahead of the skeleton. -->
        <div v-if="recipes?.readError" role="alert" class="alert alert-warning">
          <span v-if="isPermissionDeniedError(recipes.readError)">
            You cannot see this almanac yet. Someone who looks after it can let you in.
          </span>
          <span v-else>{{ recipes.readError.message }}</span>
        </div>

        <div v-else-if="!sortedIds" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="skeleton h-24"></div>
          <div class="skeleton h-24"></div>
        </div>

        <section v-else-if="sortedIds.length === 0" class="card border border-base-300 bg-base-100">
          <div class="card-body items-start gap-2">
            <h2 class="font-display text-xl font-semibold">Nothing here yet</h2>
            <p class="text-base-content/70">
              When something comes to mind — a soup you would love to make this year — write it down and it will
              start out as something you are imagining.
            </p>
          </div>
        </section>

        <ul v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <li v-for="id in sortedIds" :key="id" class="min-w-0">
            <template v-if="store.resources.Recipe[id]?.value">
              <RecipeCard
                :id="id"
                :name="store.resources.Recipe[id].value.name"
                :season="store.resources.Recipe[id].value.season"
                :stage="store.resources.Recipe[id].value.stage"
                @open="openRecipe(id)"
              />
            </template>
            <div v-else class="skeleton h-24"></div>
          </li>
        </ul>
      </template>

      <div v-else-if="client.resources.permissionAt(ALMANAC_NODE_ID) === undefined" class="skeleton h-24"></div>
    </main>

    <!-- A recipe's own page: opened only by the URL, so a link opens it and Back closes it. -->
    <Modal v-if="openId" @close="closeRecipe">
      <div class="modal-box max-h-[85vh] w-11/12 max-w-2xl overflow-y-auto">
        <RecipeDetail :id="openId" @close="closeRecipe" />
      </div>
    </Modal>
  </div>
</template>
