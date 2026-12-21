<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { route, go } from './route';
import RecipeShelf from './components/RecipeShelf.vue';
import RecipePage from './components/RecipePage.vue';
import NotebookPen from '~icons/lucide/notebook-pen';

const me = client.claims.sub;

const treeReady = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);

/** Every almanac this person may open: their own, and any an admin or a keeper lets them see. */
const almanacs = computed(() => {
  return Object.entries(store.resources._OrgNode)
    .filter(([id, node]) => {
      if (!node?.value || node.meta?.deleted || !node.value.parents.includes(ALMANACS_NODE_ID)) return false;
      const p = client.resources.permissionAt(id);
      return p !== null && p !== undefined;
    })
    .map(([id, node]) => ({
      id,
      label: node.value.label || 'An almanac',
      mine: node.value.grants[me] === 'admin',
    }))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label));
});

const almanacId = computed(() => {
  const list = almanacs.value;
  if (route.almanac && list.some((a) => a.id === route.almanac)) return route.almanac;
  return (list.find((a) => a.mine) ?? list[0])?.id;
});
const almanacLabel = computed(() => almanacs.value.find((a) => a.id === almanacId.value)?.label);

const canWrite = computed(() => {
  const p = almanacId.value ? client.resources.permissionAt(almanacId.value) : null;
  return p === 'write' || p === 'admin';
});

const hasOwn = computed(() => almanacs.value.some((a) => a.mine));
const mayBegin = computed(() => {
  const p = client.resources.permissionAt(ALMANACS_NODE_ID);
  return !hasOwn.value && (p === 'write' || p === 'admin');
});

const myName = computed(() => store.lmz.profiles[client.claims.profileId]?.value?.name);
const beginning = ref(false);
async function beginAlmanac() {
  if (beginning.value) return;
  beginning.value = true;
  const id = crypto.randomUUID();
  try {
    await client.orgTree.ensureNode(
      id,
      ALMANACS_NODE_ID,
      `almanac-${id.slice(0, 8)}`,
      myName.value ? `${myName.value}'s almanac` : 'My almanac',
      [{ sub: me, permission: 'admin' }],
    );
    go({ almanac: id, recipe: null, page: null });
  } catch (err) {
    store.lmz.toasts.push({ message: `Your almanac could not be started: ${(err as Error).message}`, color: 'error' });
  } finally {
    beginning.value = false;
  }
}

function chooseAlmanac(event: Event) {
  go({ almanac: (event.target as HTMLSelectElement).value, recipe: null, page: null, season: null, round: null });
}
</script>

<template>
  <div class="min-h-screen bg-base-100 text-base-content">
    <main class="mx-auto max-w-5xl p-4 sm:p-6 md:p-8 flex flex-col gap-6">
      <header class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-base-300 pb-4">
        <div class="flex items-center gap-3 min-w-0">
          <NotebookPen class="size-8 text-primary shrink-0" />
          <div class="min-w-0">
            <h1 class="font-display text-2xl sm:text-3xl">Gigi Kaizen</h1>
            <p class="text-sm text-base-content/70 italic break-words">
              {{ almanacLabel ?? 'A seasonal almanac' }}
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <select
            v-if="almanacs.length > 1"
            class="select select-sm w-full sm:w-56"
            aria-label="Almanac"
            :value="almanacId"
            @change="chooseAlmanac"
          >
            <option v-for="a in almanacs" :key="a.id" :value="a.id">{{ a.label }}</option>
          </select>
          <button v-if="mayBegin" type="button" class="btn btn-sm btn-secondary" :disabled="beginning" @click="beginAlmanac">
            Begin my own almanac
          </button>
        </div>
      </header>

      <div v-if="!treeReady" class="flex flex-col gap-3">
        <div class="skeleton h-8 w-48"></div>
        <div class="skeleton h-32 w-full"></div>
      </div>

      <div v-else-if="!almanacId" class="card bg-base-200 border border-base-300">
        <div class="card-body items-center text-center gap-3">
          <NotebookPen class="size-10 text-primary" />
          <h2 class="font-display text-xl">No almanac here yet</h2>
          <p v-if="mayBegin" class="text-base-content/70">
            Start one, and it will be yours alone.
          </p>
          <button v-if="mayBegin" type="button" class="btn btn-primary" :disabled="beginning" @click="beginAlmanac">
            Begin my own almanac
          </button>
          <p v-else class="text-base-content/70">
            Nobody has opened an almanac for you here yet. Ask the person who invited you.
          </p>
        </div>
      </div>

      <RecipePage v-else-if="route.recipe" :key="route.recipe" :id="route.recipe" :can-write="canWrite" />
      <RecipeShelf v-else :key="almanacId" :almanac-id="almanacId" :can-write="canWrite" />
    </main>
  </div>
</template>
