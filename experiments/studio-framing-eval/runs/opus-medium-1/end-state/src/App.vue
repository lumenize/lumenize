<script setup lang="ts">
import { computed, ref } from 'vue';
import { ROOT_NODE_ID } from '@lumenize/resources/frontend';
import BookHeart from '~icons/lucide/book-heart';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { params, go } from './url';
import { registerRecipeMerge } from './recipes';
import AlmanacHome from './components/AlmanacHome.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import TodayPage from './components/TodayPage.vue';

registerRecipeMerge();

const me = client.claims.sub;
const treeReady = computed(() => client.resources.permissionAt(ROOT_NODE_ID) !== undefined);

// Every almanac this person may open: the nodes under `almanacs` they can read.
const almanacs = computed(() => {
  return Object.entries(store.resources._OrgNode)
    .filter(([id, node]) => node?.value && !node.meta?.deleted
      && node.value.parents.includes(ALMANACS_NODE_ID) && client.resources.permissionAt(id))
    .map(([id, node]) => ({
      id,
      label: node.value.label || 'An almanac',
      mine: node.value.grants[me] === 'admin',
    }))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label));
});
const myAlmanac = computed(() => almanacs.value.find((a) => a.mine));

const openAlmanacId = computed(() => {
  const asked = params.value.get('almanac');
  if (asked && almanacs.value.some((a) => a.id === asked)) return asked;
  return myAlmanac.value?.id ?? almanacs.value[0]?.id;
});
const openAlmanac = computed(() => almanacs.value.find((a) => a.id === openAlmanacId.value));
const recipeId = computed(() => params.value.get('recipe'));
// The app opens on Today; the stages list is one click away at ?view=stages.
const showStages = computed(() => params.value.get('view') === 'stages');

// Someone who administers the app holds no almanac of their own until they start one.
const canStartOwn = computed(() => !myAlmanac.value && client.resources.permissionAt(ALMANACS_NODE_ID) === 'admin');
const starting = ref(false);
const startError = ref<string>();
async function startMyAlmanac() {
  starting.value = true;
  startError.value = undefined;
  try {
    const profile = store.lmz.profiles[client.claims.profileId]?.value;
    const name = profile?.name ?? profile?.nickname;
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${id.slice(0, 8)}`,
      name ? `${name}'s almanac` : 'My almanac', [{ sub: me, permission: 'admin' }]);
    go({ almanac: id, recipe: null });
  } catch (err) {
    startError.value = (err as Error).message;
  } finally {
    starting.value = false;
  }
}

function pickAlmanac(e: Event) {
  go({ almanac: (e.target as HTMLSelectElement).value, recipe: null });
}
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <header class="border-b border-base-300 bg-base-100">
      <div class="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-4">
        <a href="?" class="flex items-center gap-2" @click.prevent="go({ recipe: null })">
          <BookHeart class="size-7 text-primary" />
          <span class="text-xl font-bold">Gigi Kaizen</span>
        </a>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <select v-if="almanacs.length > 1" class="select select-sm" :value="openAlmanacId" @change="pickAlmanac">
            <option v-for="a in almanacs" :key="a.id" :value="a.id">{{ a.label }}</option>
          </select>
          <span v-else-if="openAlmanac" class="text-sm text-base-content/70">{{ openAlmanac.label }}</span>
          <button v-if="canStartOwn" class="btn btn-sm btn-ghost" :disabled="starting" @click="startMyAlmanac">
            Start my own almanac
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <p v-if="startError" role="alert" class="alert alert-warning mb-4">{{ startError }}</p>

      <div v-if="!treeReady" class="skeleton h-40 w-full"></div>

      <div v-else-if="!openAlmanacId" class="card bg-base-100">
        <div class="card-body items-center text-center">
          <BookHeart class="size-10 text-primary" />
          <h1 class="card-title">Your almanac isn't here yet</h1>
          <p class="text-base-content/70">
            <template v-if="canStartOwn">Start your own almanac whenever you're ready.</template>
            <template v-else>Ask whoever looks after Gigi Kaizen to give you an almanac of your own.</template>
          </p>
          <button v-if="canStartOwn" class="btn btn-primary" :disabled="starting" @click="startMyAlmanac">
            Start my own almanac
          </button>
        </div>
      </div>

      <RecipeDetail v-else-if="recipeId" :key="recipeId" :id="recipeId" />
      <template v-else>
        <div role="tablist" class="tabs tabs-box mb-6 w-fit">
          <a role="tab" href="?" class="tab" :class="{ 'tab-active': !showStages }" @click.prevent="go({ view: null })">Today</a>
          <a role="tab" href="?view=stages" class="tab" :class="{ 'tab-active': showStages }" @click.prevent="go({ view: 'stages' })">By stage</a>
        </div>
        <TodayPage v-if="!showStages" :key="`today-${openAlmanacId}`" :node-id="openAlmanacId" :mine="!!openAlmanac?.mine" :label="openAlmanac?.label ?? ''" />
        <AlmanacHome v-else :key="`stages-${openAlmanacId}`" :node-id="openAlmanacId" :mine="!!openAlmanac?.mine" :label="openAlmanac?.label ?? ''" />
      </template>
    </main>
  </div>
</template>
