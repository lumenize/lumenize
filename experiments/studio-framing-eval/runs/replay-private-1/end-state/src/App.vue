<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Modal } from '@lumenize/ui';
import Plus from '~icons/lucide/plus';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import {
  SEASON_LABEL, ensureAlmanac, ensureMyAlmanac, hemisphere, myAlmanacNodeId,
  seasonOf, setHemisphere, useEntries,
} from './almanac';
import TodayView from './components/TodayView.vue';
import InspirationView from './components/InspirationView.vue';
import SeasonView from './components/SeasonView.vue';
import EntryDetail from './components/EntryDetail.vue';
import NewEntryForm from './components/NewEntryForm.vue';

type View = 'today' | 'inspiration' | 'season';

const readParam = (k: string) => new URLSearchParams(location.search).get(k);

const view = ref<View>((readParam('view') as View) ?? 'today');
const entryId = ref<string | null>(readParam('entry'));
const creating = ref(readParam('new') === '1');

function sync() {
  view.value = (readParam('view') as View) ?? 'today';
  entryId.value = readParam('entry');
  creating.value = readParam('new') === '1';
}
onMounted(() => addEventListener('popstate', sync));
onUnmounted(() => removeEventListener('popstate', sync));

function go(next: { view?: View; entry?: string | null; new?: boolean }) {
  const url = new URL(location.href);
  if (next.view !== undefined) url.searchParams.set('view', next.view);
  if (next.entry === null) url.searchParams.delete('entry');
  else if (next.entry !== undefined) url.searchParams.set('entry', next.entry);
  if (next.new === false) url.searchParams.delete('new');
  else if (next.new === true) url.searchParams.set('new', '1');
  history.pushState(null, '', url);
  sync();
}

const now = new Date();
const thisSeason = computed(() => seasonOf(now, hemisphere.value));

const { ids, readError } = useEntries();

const needsAlmanac = computed(() => myAlmanacNodeId.value === null);
const mayMakeAlmanac = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) === 'admin');

// The tree arrives a moment after the page mounts, so wait for it before deciding
// whether this person has an almanac of their own yet.
let settingUp = false;
watch(myAlmanacNodeId, async (nodeId) => {
  if (nodeId === undefined || settingUp) return;
  settingUp = true;
  try {
    const mine = nodeId ?? (await ensureMyAlmanac());
    if (mine) await ensureAlmanac(mine);
  } catch (err) {
    store.lmz.toasts.push({ message: 'Your almanac could not be opened just now. Reloading may help.', color: 'error' });
  } finally {
    settingUp = false;
  }
}, { immediate: true });

const tabs: { key: View; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'inspiration', label: 'Inspiration' },
  { key: 'season', label: 'Season' },
];
</script>

<template>
  <div class="min-h-screen bg-base-100 text-base-content">
    <header class="border-b border-base-300 bg-base-200/60">
      <div class="mx-auto max-w-3xl px-4 py-5 md:px-8">
        <div class="flex flex-wrap items-baseline justify-between gap-3">
          <h1 class="text-2xl md:text-3xl">Gigi Kaizen</h1>
          <div class="flex items-center gap-2 text-sm text-base-content/60">
            <span>{{ SEASON_LABEL[thisSeason] }}</span>
            <span aria-hidden="true">·</span>
            <button
              class="link link-hover"
              @click="setHemisphere(hemisphere === 'northern' ? 'southern' : 'northern')"
            >
              {{ hemisphere === 'northern' ? 'Northern' : 'Southern' }} hemisphere
            </button>
          </div>
        </div>

        <nav class="mt-4 flex flex-wrap items-center gap-2">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            class="btn btn-sm"
            :class="view === tab.key && !entryId ? 'btn-primary' : 'btn-ghost'"
            @click="go({ view: tab.key, entry: null })"
          >
            {{ tab.label }}
          </button>
          <button class="btn btn-sm btn-outline ml-auto" @click="go({ new: true, entry: null })">
            <Plus class="size-4" />
            Start something
          </button>
        </nav>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-10">
      <!-- No almanac of their own yet -->
      <div v-if="needsAlmanac && !mayMakeAlmanac" role="alert" class="alert alert-warning">
        <span>You have no almanac of your own here yet. Ask whoever runs this workspace to give you one.</span>
      </div>

      <EntryDetail v-else-if="entryId" :id="entryId" @back="go({ entry: null })" />

      <div v-else-if="readError" role="alert" class="alert alert-warning">
        <span>Your almanac cannot be read right now.</span>
      </div>

      <TodayView v-else-if="view === 'today'" @open="(id) => go({ entry: id })" />
      <InspirationView v-else-if="view === 'inspiration'" @open="(id) => go({ entry: id })" />
      <SeasonView v-else @open="(id) => go({ entry: id })" />
    </main>

    <Modal v-if="creating" @close="go({ new: false })">
      <div class="modal-box max-w-lg">
        <h3 class="text-lg">Something new</h3>
        <p class="mt-1 text-sm text-base-content/60">
          It can start as just a name. You can add the rest whenever you like.
        </p>
        <NewEntryForm
          class="mt-4"
          @close="go({ new: false })"
          @created="(id) => go({ new: false, entry: id })"
        />
      </div>
    </Modal>
  </div>
</template>
