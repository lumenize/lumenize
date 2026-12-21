<script setup lang="ts">
import { computed, ref } from 'vue';
import BookOpen from '~icons/lucide/book-open';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { route, go } from './route';
import AlmanacView from './components/AlmanacView.vue';

const me = client.claims.sub;

/** Every almanac node this person may open: the nodes beneath `almanacs` they can read. */
const almanacs = computed(() => {
  return Object.entries(store.resources._OrgNode)
    .filter(([id, entry]) => !entry?.meta?.deleted && entry?.value?.parents.includes(ALMANACS_NODE_ID) && client.resources.permissionAt(id))
    .map(([id, entry]) => ({ id, label: entry.value.label, mine: entry.value.grants[me] === 'admin' }));
});

const treeReady = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);
const canStartOne = computed(() => ['write', 'admin'].includes(client.resources.permissionAt(ALMANACS_NODE_ID) ?? ''));
const hasOwn = computed(() => almanacs.value.some((a) => a.mine));

const selected = computed(() => {
  const list = almanacs.value;
  return list.find((a) => a.id === route.almanac) ?? list.find((a) => a.mine) ?? list[0];
});

const starting = ref(false);
const startError = ref<string>();
async function startMyOwn() {
  starting.value = true;
  startError.value = undefined;
  const id = crypto.randomUUID();
  try {
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${id.slice(0, 8)}`, 'My almanac', [
      { sub: me, permission: 'admin' },
    ]);
    go({ almanac: id, season: null, recipe: null, panel: null });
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
        <h1 class="text-xl font-semibold tracking-wide">Gigi Kaizen</h1>
        <span class="hidden text-sm italic text-base-content/60 sm:inline">a seasonal almanac</span>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <select
            v-if="almanacs.length > 1 && selected"
            class="select select-sm w-auto max-w-56"
            :value="selected.id"
            @change="go({ almanac: ($event.target as HTMLSelectElement).value, recipe: null, panel: null })"
          >
            <option v-for="a in almanacs" :key="a.id" :value="a.id">{{ a.label }}{{ a.mine ? ' (yours)' : '' }}</option>
          </select>
          <button v-if="canStartOne && !hasOwn" class="btn btn-ghost btn-sm" :disabled="starting" @click="startMyOwn">
            Start an almanac of my own
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 py-6 md:py-10">
      <p v-if="startError" role="alert" class="alert alert-warning mb-4">{{ startError }}</p>
      <div v-if="!treeReady" class="skeleton h-40 w-full"></div>
      <AlmanacView v-else-if="selected" :key="selected.id" :node-id="selected.id" />
      <div v-else class="card mx-auto max-w-lg bg-base-100">
        <div class="card-body items-center text-center">
          <BookOpen class="size-10 text-primary" />
          <h2 class="card-title text-2xl">Your almanac isn't ready yet</h2>
          <p class="text-base-content/70">
            The person who looks after this place hasn't opened an almanac for you yet. Once they do, it will be waiting here.
          </p>
          <button v-if="canStartOne" class="btn btn-primary mt-2" :disabled="starting" @click="startMyOwn">
            Start an almanac of my own
          </button>
        </div>
      </div>
    </main>
  </div>
</template>
