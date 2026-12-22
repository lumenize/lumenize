<script setup lang="ts">
import { computed, ref } from 'vue';
import BookHeart from '~icons/lucide/book-heart';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { params, go } from './url';
import { myDisplayName } from './me';
import AlmanacHome from './components/AlmanacHome.vue';
import RecipeDetail from './components/RecipeDetail.vue';

const me = client.claims.sub;
const node = (id: string) => {
  const entry = store.resources._OrgNode[id];
  return entry?.value && !entry.meta?.deleted ? entry.value : undefined;
};

/** Every almanac's node: the live children of the `almanacs` node. */
const almanacNodes = computed(() =>
  Object.keys(store.resources._OrgNode).filter((id) => node(id)?.parents.includes(ALMANACS_NODE_ID)));
const labelOf = (id: string) => node(id)?.label ?? 'An almanac';

/** My own almanac: the one whose node grants me admin. */
const myNode = computed(() => almanacNodes.value.find((id) => node(id)?.grants[me] === 'admin'));
/** Almanacs I can open that are not my own (an admin of the space sees every one). */
const otherNodes = computed(() => almanacNodes.value.filter((id) => id !== myNode.value && client.resources.permissionAt(id)));

const selected = computed(() => params.value.get('almanac') ?? myNode.value);
const recipeId = computed(() => params.value.get('recipe'));

const parentPermission = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID));
const canStart = computed(() => parentPermission.value === 'admin' || parentPermission.value === 'write');


const starting = ref(false);
const startError = ref<string>();
async function startAlmanac() {
  starting.value = true;
  startError.value = undefined;
  try {
    const nodeId = crypto.randomUUID();
    const name = await myDisplayName();
    const grants = parentPermission.value === 'admin' ? [{ sub: me, permission: 'admin' as const }] : undefined;
    await client.orgTree.ensureNode(nodeId, ALMANACS_NODE_ID, `almanac-${nodeId.slice(0, 8)}`, `${name}'s almanac`, grants);
    await client.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'Almanac', nodeId, value: { title: `${name}'s almanac`, hemisphere: 'northern' } },
    });
    go({ almanac: nodeId, recipe: null });
  } catch (err) {
    startError.value = (err as Error).message;
  } finally {
    starting.value = false;
  }
}

function switchTo(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  go({ almanac: value === myNode.value ? null : value, recipe: null, view: null });
}
</script>

<template>
  <div class="min-h-screen bg-base-200">
    <header class="border-b border-base-300 bg-base-100">
      <div class="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-4">
        <button class="flex items-center gap-2 text-left" @click="go({ recipe: null, view: null })">
          <BookHeart class="size-7 text-primary" />
          <span class="font-display text-2xl font-semibold">Gigi Kaizen</span>
        </button>
        <select
          v-if="otherNodes.length > 0"
          class="select select-sm ml-auto w-auto max-w-full"
          :value="selected ?? ''"
          @change="switchTo"
        >
          <option v-if="!selected" value="" disabled>Choose an almanac</option>
          <option v-if="myNode" :value="myNode">My almanac</option>
          <option v-for="id in otherNodes" :key="id" :value="id">{{ labelOf(id) }}</option>
        </select>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <div v-if="parentPermission === undefined" class="skeleton h-40 w-full"></div>

      <template v-else-if="selected">
        <RecipeDetail v-if="recipeId" :id="recipeId" :node-id="selected" />
        <AlmanacHome v-else :node-id="selected" />
      </template>

      <section v-else class="card bg-base-100 shadow-sm">
        <div class="card-body items-center text-center gap-4">
          <BookHeart class="size-12 text-primary" />
          <h1 class="font-display text-2xl">Welcome to your almanac</h1>
          <p class="max-w-md text-base-content/70">
            A quiet place for the recipes you return to, season after season.
          </p>
          <template v-if="canStart">
            <button class="btn btn-primary" :disabled="starting" @click="startAlmanac">
              {{ starting ? 'Opening the first page…' : 'Start my almanac' }}
            </button>
            <p v-if="startError" role="alert" class="text-error text-sm">{{ startError }}</p>
          </template>
          <p v-else class="text-base-content/70">
            There is no almanac here for you yet. The person who looks after this space can make one for you.
          </p>
        </div>
      </section>
    </main>
  </div>
</template>
