<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import BookOpen from '~icons/lucide/book-open';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { readRoute, route, setRoute } from './almanac';
import AlmanacView from './components/AlmanacView.vue';

onMounted(() => addEventListener('popstate', readRoute));
onUnmounted(() => removeEventListener('popstate', readRoute));

const me = client.claims.sub;
const treeReady = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);

/** Every almanac this person may open: the nodes beneath `almanacs` they can read. */
const almanacs = computed(() => {
  return Object.entries(store.resources._OrgNode)
    .filter(([id, n]) => n?.value && !n.meta?.deleted && n.value.parents.includes(ALMANACS_NODE_ID) && client.resources.permissionAt(id))
    .map(([id, n]) => ({ id, label: n.value?.label ?? 'An almanac', mine: n.value?.grants[me] === 'admin' }));
});

const myOwn = computed(() => almanacs.value.find((a) => a.mine));

const current = computed(() => {
  const list = almanacs.value;
  return list.find((a) => a.id === route.almanac) ?? myOwn.value ?? list[0];
});

const canStartOne = computed(() => {
  const p = client.resources.permissionAt(ALMANACS_NODE_ID);
  return p === 'write' || p === 'admin';
});

const myName = computed(() => {
  const v = store.lmz.profiles[client.claims.profileId]?.value;
  return v?.name ?? v?.nickname ?? 'My';
});

const starting = ref(false);
const startError = ref('');
async function startMine() {
  starting.value = true;
  startError.value = '';
  try {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${id.slice(0, 8)}`, `${myName.value}'s almanac`, [
      { sub: me, permission: 'admin' },
    ]);
    setRoute({ almanac: id, entry: null });
  } catch (err) {
    startError.value = (err as Error).message;
  } finally {
    starting.value = false;
  }
}
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <header class="border-b border-base-300 bg-base-100">
      <div class="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
        <BookOpen class="size-6 text-primary" />
        <h1 class="text-xl font-bold">Gigi Kaizen</h1>
        <span class="hidden text-sm text-base-content/60 sm:inline">a seasonal almanac</span>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <select
            v-if="almanacs.length > 1 && current"
            class="select select-sm"
            :value="current.id"
            @change="setRoute({ almanac: ($event.target as HTMLSelectElement).value, entry: null })"
          >
            <option v-for="a in almanacs" :key="a.id" :value="a.id">{{ a.label }}</option>
          </select>
          <button v-if="!myOwn && canStartOne && almanacs.length > 0" class="btn btn-ghost btn-sm" :disabled="starting" @click="startMine">
            Start my own almanac
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 py-6 md:py-8">
      <div v-if="!treeReady" class="skeleton h-40 w-full"></div>

      <AlmanacView v-else-if="current" :key="current.id" :node-id="current.id" :label="current.label" />

      <div v-else class="card mx-auto max-w-lg bg-base-100 shadow-sm">
        <div class="card-body items-center text-center">
          <BookOpen class="size-10 text-primary" />
          <h2 class="card-title">A fresh notebook</h2>
          <template v-if="canStartOne">
            <p class="text-base-content/70">There's no almanac here yet. Open one, and start with whatever this season brings to mind.</p>
            <button class="btn btn-primary" :disabled="starting" @click="startMine">Start my almanac</button>
          </template>
          <p v-else class="text-base-content/70">
            Your almanac hasn't been set out on the table yet. Ask whoever invited you to make one for you.
          </p>
          <p v-if="startError" class="text-sm text-error">{{ startError }}</p>
        </div>
      </div>
    </main>
  </div>
</template>
