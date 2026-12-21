<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { ROOT_NODE_ID, isPermissionDeniedError } from '@lumenize/resources/frontend';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { SEASONS, SEASON_LABEL, readSeason } from './almanac';
import RecipeCard from './components/RecipeCard.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import NewRecipe from './components/NewRecipe.vue';
import BookOpen from '~icons/lucide/book-open';
import Plus from '~icons/lucide/plus';

/* What the person is looking at rides the URL: the season filter, the open recipe,
   the new-recipe form, and whose almanac they are looking at. */
const readParam = (key: string) => new URLSearchParams(location.search).get(key);
const season = ref(readSeason(readParam('season')));
const openId = ref(readParam('recipe'));
const writing = ref(readParam('new') !== null);
const viewNodeId = ref(readParam('almanac'));

function syncFromUrl() {
  season.value = readSeason(readParam('season'));
  openId.value = readParam('recipe');
  writing.value = readParam('new') !== null;
  viewNodeId.value = readParam('almanac');
}
onMounted(() => addEventListener('popstate', syncFromUrl));
onUnmounted(() => removeEventListener('popstate', syncFromUrl));

function pushUrl(mutate: (url: URL) => void) {
  const url = new URL(location.href);
  mutate(url);
  history.pushState(null, '', url);
  syncFromUrl();
}

function pickSeason(s: string | null) {
  pushUrl((url) => {
    if (s) url.searchParams.set('season', s);
    else url.searchParams.delete('season');
  });
}
function openRecipe(id: string) {
  pushUrl((url) => {
    url.searchParams.delete('new');
    url.searchParams.set('recipe', id);
  });
}
function beginRecipe() {
  pushUrl((url) => {
    url.searchParams.delete('recipe');
    url.searchParams.set('new', '1');
  });
}
function closeOverlay() {
  pushUrl((url) => {
    url.searchParams.delete('recipe');
    url.searchParams.delete('new');
  });
}
function pickAlmanac(id: string | null) {
  pushUrl((url) => {
    url.searchParams.delete('recipe');
    url.searchParams.delete('new');
    url.searchParams.delete('season');
    if (id) url.searchParams.set('almanac', id);
    else url.searchParams.delete('almanac');
  });
}

/* This person's own almanac: the node under `almanacs` they were granted `admin` on.
   An admin of the workspace holds no grant and may act anywhere, so the almanac they
   opened for themself is the one under `almanacs` that nobody was granted. */
const me = client.claims.sub;
const isWorkspaceAdmin = computed(() => client.resources.permissionAt(ROOT_NODE_ID) === 'admin');
const almanacNodes = computed(() =>
  Object.entries(store.resources._OrgNode ?? {}).filter(([, node]) =>
    node?.value?.parents?.includes(ALMANACS_NODE_ID),
  ),
);
const myNodeId = computed(() => {
  const mine = almanacNodes.value.find(([, node]) => node?.value?.grants?.[me] === 'admin')?.[0];
  if (mine) return mine;
  if (!isWorkspaceAdmin.value) return undefined;
  return almanacNodes.value.find(([, node]) => Object.keys(node?.value?.grants ?? {}).length === 0)?.[0];
});

const treeLoaded = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);
/** Whether this person may open an almanac of their own here. */
const mayOpenOne = computed(() =>
  ['write', 'admin'].includes(client.resources.permissionAt(ALMANACS_NODE_ID) ?? ''),
);
const makingAlmanac = ref(false);
const almanacError = ref('');

async function makeMyAlmanac() {
  makingAlmanac.value = true;
  almanacError.value = '';
  try {
    const id = crypto.randomUUID();
    const label = store.lmz.profiles[client.claims.profileId]?.value?.name ?? 'My almanac';
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${me.slice(0, 8)}`, label);
  } catch (err) {
    almanacError.value = (err as Error).message || 'That could not be made just now. Try again?';
  } finally {
    makingAlmanac.value = false;
  }
}

/* Whose almanac is on the table. Someone who looks after the whole workspace may look
   into any almanac; a keeper only ever has their own. */
const viewedNodeId = computed(() => {
  const asked = viewNodeId.value;
  if (asked && asked !== myNodeId.value && store.resources._OrgNode?.[asked]?.value) return asked;
  return myNodeId.value;
});
const viewingOther = computed(() => !!viewedNodeId.value && viewedNodeId.value !== myNodeId.value);
const viewedLabel = computed(() => store.resources._OrgNode?.[viewedNodeId.value ?? '']?.value?.label ?? 'this almanac');
/** What this person may do at the almanac on the table — an admin may do everything. */
const canEdit = computed(() =>
  ['write', 'admin'].includes(client.resources.permissionAt(viewedNodeId.value ?? '') ?? ''),
);

/** The almanacs this person may look into — more than one only for a workspace admin. */
const visibleAlmanacs = computed(() =>
  almanacNodes.value.filter(([id]) => client.resources.permissionAt(id)),
);

/* The recipes, read at the almanac on the table. */
const recipes = computed(() => {
  const nodeId = viewedNodeId.value;
  if (!nodeId) return null;
  return store.queryCurrent({ typeName: 'Recipe', nodeId });
});

const shown = computed(() => {
  const ids = recipes.value?.ids;
  if (!ids) return undefined;
  const list = season.value
    ? ids.filter((id) => store.resources.Recipe[id]?.value?.season === season.value)
    : [...ids];
  return list.sort((a, b) =>
    (store.resources.Recipe[a]?.value?.title ?? '').localeCompare(store.resources.Recipe[b]?.value?.title ?? ''),
  );
});

const countFor = (s: string) =>
  (recipes.value?.ids ?? []).filter((id) => store.resources.Recipe[id]?.value?.season === s).length;

const askWhom = computed(() => {
  const err = recipes.value?.readError;
  if (!isPermissionDeniedError(err)) return [];
  return Object.entries(store.resources._OrgNode?.[err.nodeId]?.value?.grants ?? {})
    .filter(([, permission]) => permission === 'admin')
    .map(([sub]) => sub);
});
</script>

<template>
  <main class="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 md:py-12">
    <header class="flex flex-col gap-2">
      <div class="flex items-center gap-2 text-primary">
        <BookOpen class="size-6" />
        <span class="font-display text-sm tracking-wide uppercase">Gigi Kaizen</span>
      </div>
      <h1 class="text-3xl font-semibold sm:text-4xl">{{ viewingOther ? viewedLabel : 'Your almanac' }}</h1>
      <p v-if="viewingOther" class="text-base-content/70">
        You are looking into {{ viewedLabel }}.
        {{ canEdit ? 'You look after every almanac here, so you may change it too.' : 'It is someone else\u2019s, so it is here to read, not to change.' }}
      </p>
      <p v-else class="text-base-content/70">Recipes, kept season by season. Nothing here is ever behind.</p>
    </header>

    <!-- The tree has not arrived yet -->
    <div v-if="!treeLoaded" class="skeleton h-32 w-full"></div>

    <!-- This person has no almanac of their own yet -->
    <div v-else-if="!myNodeId && mayOpenOne" class="card bg-base-100 shadow-sm">
      <div class="card-body gap-3">
        <h2 class="card-title text-xl">Your almanac is waiting to be opened</h2>
        <p class="text-base-content/70">
          This is where your own recipes will live, and nobody else's. Open it and it is yours.
        </p>
        <p v-if="almanacError" role="alert" class="text-sm text-error">{{ almanacError }}</p>
        <button class="btn btn-primary self-start" :disabled="makingAlmanac" @click="makeMyAlmanac">
          Open my almanac
        </button>
      </div>
    </div>

    <!-- Someone who has not been given an almanac at all -->
    <div v-else-if="!myNodeId" role="alert" class="alert alert-warning">
      <span>You don't have an almanac here yet. Someone who looks after this workspace can open one for you.</span>
    </div>

    <template v-else>
      <!-- Whose almanac, for someone who looks after them all -->
      <div v-if="visibleAlmanacs.length > 1" class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-base-content/70">Looking at</span>
        <button
          v-for="[id, node] in visibleAlmanacs"
          :key="id"
          class="btn btn-sm"
          :class="viewedNodeId === id ? 'btn-primary' : 'btn-ghost'"
          @click="pickAlmanac(id === myNodeId ? null : id)"
        >
          {{ node?.value?.label ?? 'Almanac' }}
        </button>
      </div>

      <!-- Season filter -->
      <div class="flex flex-wrap items-center gap-2">
        <button
          class="btn btn-sm"
          :class="season === null ? 'btn-primary' : 'btn-ghost'"
          @click="pickSeason(null)"
        >
          All seasons
        </button>
        <button
          v-for="s in SEASONS"
          :key="s"
          class="btn btn-sm"
          :class="season === s ? 'btn-primary' : 'btn-ghost'"
          @click="pickSeason(s)"
        >
          {{ SEASON_LABEL[s] }}
          <span v-if="countFor(s)" class="text-xs opacity-70">{{ countFor(s) }}</span>
        </button>
        <button v-if="canEdit" class="btn btn-sm btn-secondary ml-auto" @click="beginRecipe">
          <Plus class="size-4" />
          Begin a recipe
        </button>
      </div>

      <!-- Refused -->
      <div v-if="isPermissionDeniedError(recipes?.readError)" role="alert" class="alert alert-warning">
        <span>
          You can't see {{ store.resources._OrgNode[recipes.readError.nodeId]?.value?.label ?? 'this almanac' }} just now.
        </span>
        <span v-if="askWhom.length > 0" class="text-sm">Ask {{ askWhom.length }} person(s) who look after it.</span>
      </div>
      <div v-else-if="recipes?.readError" role="alert" class="alert alert-error">
        {{ recipes.readError.message }}
      </div>

      <!-- Loading -->
      <div v-else-if="shown === undefined" class="flex flex-col gap-3">
        <div class="skeleton h-24 w-full"></div>
        <div class="skeleton h-24 w-full"></div>
      </div>

      <!-- Nothing yet -->
      <div v-else-if="shown.length === 0" class="card bg-base-100 shadow-sm">
        <div class="card-body items-start gap-3">
          <h2 class="card-title text-xl">
            {{ season ? `Nothing in ${SEASON_LABEL[season].toLowerCase()} yet` : 'Nothing written down yet' }}
          </h2>
          <p class="text-base-content/70">
            Whenever something comes to mind — a dish someone made, a recipe to try one day — begin it here.
            It can rest as long as it likes.
          </p>
          <button v-if="canEdit" class="btn btn-primary" @click="beginRecipe">
            <Plus class="size-4" />
            Begin a recipe
          </button>
        </div>
      </div>

      <!-- The recipes -->
      <ul v-else class="flex flex-col gap-3">
        <li v-for="id in shown" :key="id">
          <RecipeCard :id="id" @open="openRecipe(id)" />
        </li>
      </ul>
    </template>

    <!-- A recipe, open. `key` makes a second recipe a fresh detail panel. -->
    <Modal v-if="openId" @close="closeOverlay">
      <RecipeDetail :key="openId" :id="openId" :read-only="!canEdit" @close="closeOverlay" />
    </Modal>

    <!-- Beginning a new recipe -->
    <Modal v-if="writing && viewedNodeId && canEdit" @close="closeOverlay">
      <NewRecipe :node-id="viewedNodeId" @close="closeOverlay" @created="openRecipe" />
    </Modal>
  </main>
</template>
