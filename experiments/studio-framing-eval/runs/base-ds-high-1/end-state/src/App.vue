<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { useUrlParam } from './url';
import Notebook from './components/Notebook.vue';
import HemisphereSetting from './components/HemisphereSetting.vue';
import NewEntry from './components/NewEntry.vue';
import EntryDetail from './components/EntryDetail.vue';

const me = client.claims.sub;

// What the person is looking at rides the URL: the view, the open entry, the open form.
const viewParam = useUrlParam('view');
const entryParam = useUrlParam('entry');
const newParam = useUrlParam('new');

const view = computed<'seasons' | 'stages'>(() => (viewParam.value.value === 'stages' ? 'stages' : 'seasons'));
const openEntryId = computed(() => entryParam.value.value);
const composing = computed(() => newParam.value.value === '1');

// The keeper's own almanac: the node beneath `almanacs` granted to them. Read from
// the grant, never from `permissionAt`, which answers 'admin' at every node for
// whoever administers the workspace — they would be handed someone else's notebook.
const myNodeId = computed<string | null>(() => {
  const nodes = store.resources._OrgNode ?? {};
  for (const [id, node] of Object.entries(nodes)) {
    const value = node?.value;
    if (value?.parents?.includes(ALMANACS_NODE_ID) && value.grants?.[me] === 'admin') return id;
  }
  return null;
});

const treeKnown = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);
const mayBegin = computed(() => ['write', 'admin'].includes(client.resources.permissionAt(ALMANACS_NODE_ID) ?? ''));

const starting = ref(false);
const startError = ref<string | null>(null);

async function beginAlmanac() {
  starting.value = true;
  startError.value = null;
  const id = crypto.randomUUID();
  const name = store.lmz.profiles[client.claims.profileId]?.value?.name;
  try {
    await client.orgTree.ensureNode(
      id,
      ALMANACS_NODE_ID,
      `almanac-${me.slice(0, 8)}`,
      name ? `${name}'s almanac` : 'My almanac',
      [{ sub: me, permission: 'admin' }],
    );
  } catch {
    startError.value = 'That did not work just now. Try once more?';
  } finally {
    starting.value = false;
  }
}

function showView(next: 'seasons' | 'stages') {
  viewParam.set(next === 'stages' ? 'stages' : null);
}

function onCreated(id: string) {
  newParam.set(null);
  entryParam.set(id);
}
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <div class="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <header class="mb-8 flex flex-col gap-5 sm:mb-12 sm:flex-row sm:items-end sm:justify-between">
        <div class="min-w-0">
          <h1 class="text-4xl leading-tight sm:text-5xl">Gigi Kaizen</h1>
          <p class="mt-2 text-base italic text-base-content/70">
            A seasonal almanac — kept slowly, by the window.
          </p>
        </div>

        <div v-if="myNodeId" class="flex flex-wrap items-center gap-2">
          <div class="join">
            <button
              type="button"
              class="btn btn-sm join-item"
              :class="view === 'seasons' ? 'btn-primary' : 'btn-ghost bg-base-100'"
              @click="showView('seasons')"
            >
              By season
            </button>
            <button
              type="button"
              class="btn btn-sm join-item"
              :class="view === 'stages' ? 'btn-primary' : 'btn-ghost bg-base-100'"
              @click="showView('stages')"
            >
              By stage
            </button>
          </div>
          <button type="button" class="btn btn-sm btn-primary" @click="newParam.set('1')">
            A new entry
          </button>
        </div>
      </header>

      <div v-if="myNodeId" class="mb-8 flex flex-col gap-2 sm:mb-10 sm:flex-row sm:items-center sm:gap-3">
        <span class="text-xs uppercase tracking-wide text-base-content/50">The seasons follow</span>
        <HemisphereSetting :node-id="myNodeId" />
      </div>

      <div v-if="!treeKnown" class="flex flex-col gap-4">
        <div class="skeleton h-28"></div>
        <div class="skeleton h-28"></div>
      </div>

      <div v-else-if="!myNodeId" class="card bg-base-100 shadow-sm">
        <div class="card-body items-start gap-3">
          <h2 class="card-title text-2xl">Your notebook is waiting</h2>
          <p class="text-base-content/70">
            An almanac of your own, private to you — nothing here is shared with anyone.
          </p>
          <button
            v-if="mayBegin"
            type="button"
            class="btn btn-primary"
            :disabled="starting"
            @click="beginAlmanac"
          >
            {{ starting ? 'Opening it…' : 'Open my almanac' }}
          </button>
          <p v-else class="text-sm text-base-content/60">
            Ask whoever looks after this workspace to open one for you.
          </p>
          <p v-if="startError" role="alert" class="text-sm text-error">{{ startError }}</p>
        </div>
      </div>

      <Notebook v-else :node-id="myNodeId" :view="view" @open="entryParam.set($event)" />

      <footer class="mt-16 text-center text-xs text-base-content/40">
        Nothing here is ever overdue.
      </footer>
    </div>

    <NewEntry v-if="composing && myNodeId" :node-id="myNodeId" @close="newParam.set(null)" @created="onCreated" />
    <EntryDetail v-if="openEntryId" :id="openEntryId" @close="entryParam.set(null)" />
  </div>
</template>
