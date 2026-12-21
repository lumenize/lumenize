<script setup lang="ts">
import { computed, ref } from 'vue';
import { isPermissionDeniedError, textMerge, type Stored } from '@lumenize/resources/frontend';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID, type Entry } from './ontology';
import { navigate, query } from './url';
import { STAGES, useMyName } from './almanac';
import SeasonView from './components/SeasonView.vue';
import EntryPage from './components/EntryPage.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import BookOpen from '~icons/lucide/book-open';

// Two tabs typing into one page's notes keep both edits: each stage's notes merge three ways.
client.resources.onTransactionResourceResolution('Entry', (_rid, resolution) => {
  if (resolution.kind !== 'conflict-pending') return;
  const server = resolution.server.value as Stored<Entry>;
  const local = resolution.local.value as Stored<Entry>;
  const base = resolution.base.value as Stored<Entry> | undefined;
  const notes: Stored<Entry>['notes'] = { ...server.notes };
  for (const s of STAGES) {
    notes[s] = textMerge(server.notes?.[s] ?? '', local.notes?.[s] ?? '', base?.notes?.[s] ?? '');
  }
  // The recipe's ingredients and steps merge the same way; its short fields and photo keep the latest typed.
  let recipe = server.recipe;
  if (server.recipe || local.recipe) {
    const s = server.recipe ?? {};
    const l = local.recipe ?? {};
    const b = base?.recipe ?? {};
    recipe = { ...s, ...l };
    for (const f of ['ingredients', 'steps'] as const) {
      const merged = textMerge(s[f] ?? '', l[f] ?? '', b[f] ?? '');
      if (merged) recipe[f] = merged;
      else delete recipe[f];
    }
  }
  return { kind: 'use-this', value: { ...server, title: local.title, notes, ...(recipe ? { recipe } : {}) } };
});

const me = client.claims.sub;
const myName = useMyName();

const treeReady = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) !== undefined);
const canStart = computed(() => {
  const p = client.resources.permissionAt(ALMANACS_NODE_ID);
  return p === 'write' || p === 'admin';
});

/** Every almanac this person may open: their own, and for someone who looks after the app, everyone's. */
const almanacs = computed(() => {
  return Object.entries(store.resources._OrgNode)
    .filter(([id, node]) => !node?.meta?.deleted && node?.value?.parents.includes(ALMANACS_NODE_ID)
      && client.resources.permissionAt(id) != null)
    .map(([id, node]) => ({
      id,
      label: node.value.label || 'An almanac',
      mine: node.value.grants[me] === 'admin',
    }))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label));
});
const mine = computed(() => almanacs.value.find((a) => a.mine));
const selected = computed(() => {
  const wanted = query.value.get('almanac');
  return almanacs.value.find((a) => a.id === wanted)
    ?? mine.value
    ?? (canStart.value ? undefined : almanacs.value[0]);
});

const entries = computed(() =>
  selected.value ? store.queryCurrent({ typeName: 'Entry', nodeId: selected.value.id }) : undefined);
const entryId = computed(() => query.value.get('entry'));
const showSettings = computed(() => query.value.get('settings') === 'seasons');
const canChangeSettings = computed(() => {
  const p = selected.value ? client.resources.permissionAt(selected.value.id) : null;
  return p === 'write' || p === 'admin';
});

function pickAlmanac(ev: Event) {
  const id = (ev.target as HTMLSelectElement).value;
  navigate({ almanac: id || null, entry: null });
}

const starting = ref(false);
const startError = ref('');
async function startAlmanac() {
  starting.value = true;
  startError.value = '';
  const id = crypto.randomUUID();
  try {
    await client.orgTree.ensureNode(
      id, ALMANACS_NODE_ID, `almanac-${id.slice(0, 8)}`,
      myName.value === 'Someone' ? 'My almanac' : `${myName.value}'s almanac`,
      [{ sub: me, permission: 'admin' }],
    );
    navigate({ almanac: id, entry: null });
  } catch (err) {
    startError.value = `Your almanac couldn't be started just now. ${(err as Error).message}`;
  } finally {
    starting.value = false;
  }
}
</script>

<template>
  <div class="min-h-screen bg-base-100 text-base-content">
    <header class="border-b border-base-300 bg-base-200">
      <div class="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <button class="flex items-center gap-2" @click="navigate({ entry: null, season: null, year: null })">
          <BookOpen class="size-6 text-primary" />
          <span class="font-display text-2xl">Gigi Kaizen</span>
        </button>
        <select
          v-if="almanacs.length > 1 || (almanacs.length > 0 && !mine)"
          class="select select-sm max-w-56" aria-label="Whose almanac"
          :value="selected?.id ?? ''" @change="pickAlmanac"
        >
          <option v-if="!selected" value="">Other almanacs…</option>
          <option v-for="a in almanacs" :key="a.id" :value="a.id">{{ a.mine ? 'My almanac' : a.label }}</option>
        </select>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <div v-if="!treeReady" class="flex flex-col gap-4">
        <div class="skeleton mx-auto h-10 w-56"></div>
        <div class="skeleton h-40"></div>
      </div>

      <div v-else-if="!selected" class="card mx-auto max-w-lg border border-base-300 bg-base-200">
        <div class="card-body items-center gap-4 text-center">
          <BookOpen class="size-10 text-primary" />
          <h1 class="text-3xl">Welcome to Gigi Kaizen</h1>
          <template v-if="canStart">
            <p class="text-base-content/70">
              A place for your recipes, plants, adventures and memories, season after season.
              Whenever you like, start an almanac of your own.
            </p>
            <button class="btn btn-primary" :disabled="starting" @click="startAlmanac">Start my almanac</button>
            <p v-if="startError" role="alert" class="text-sm text-error">{{ startError }}</p>
            <template v-if="almanacs.length > 0">
              <div class="divider my-0 text-sm text-base-content/60">or open one you look after</div>
              <div class="flex flex-wrap justify-center gap-2">
                <button
                  v-for="a in almanacs" :key="a.id" class="btn btn-ghost btn-sm border-base-300"
                  @click="navigate({ almanac: a.id, entry: null })"
                >{{ a.label }}</button>
              </div>
            </template>
          </template>
          <p v-else class="text-base-content/70">
            You don't have an almanac here yet. Ask the person who looks after this app to start one for you.
          </p>
        </div>
      </div>

      <template v-else-if="entries">
        <div v-if="isPermissionDeniedError(entries.readError)" role="alert" class="alert alert-warning">
          You can't open {{ selected.label }}. Ask the person who looks after this app to let you in.
        </div>
        <div v-else-if="entries.readError" role="alert" class="alert alert-warning">{{ entries.readError.message }}</div>
        <div v-else-if="entries.ids === undefined" class="flex flex-col gap-4">
          <div class="skeleton mx-auto h-10 w-56"></div>
          <div class="skeleton h-24"></div>
          <div class="skeleton h-24"></div>
        </div>
        <EntryPage v-else-if="entryId" :key="entryId" :id="entryId" :ids="entries.ids" :almanac-id="selected.id" />
        <SeasonView v-else :ids="entries.ids" :almanac-id="selected.id" :mine="selected.mine" :label="selected.label" />
        <SettingsPanel
          v-if="showSettings" :key="selected.id"
          :almanac-id="selected.id" :label="selected.mine ? 'your almanac' : selected.label" :can-change="canChangeSettings"
          @close="navigate({ settings: null })"
        />
      </template>
    </main>
  </div>
</template>
