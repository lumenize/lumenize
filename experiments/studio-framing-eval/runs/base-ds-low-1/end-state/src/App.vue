<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { isPermissionDeniedError, isNodeNotFoundError } from '@lumenize/resources/frontend';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { SEASON_LABEL, STAGES, STAGE_LABEL, almanacNodeId, almanacSlug, seasonOf } from './almanac';
import type { Stage } from './almanac';
import AlmanacList from './components/AlmanacList.vue';
import StageRing from './components/StageRing.vue';
import EntryForm from './components/EntryForm.vue';
import EntryDetail from './components/EntryDetail.vue';
import PlanForm from './components/PlanForm.vue';
import PlanDetail from './components/PlanDetail.vue';

// ---- what the person is looking at rides the URL ----
const readUrl = () => {
  const p = new URLSearchParams(location.search);
  const stage = p.get('stage');
  return {
    entry: p.get('entry'),
    plan: p.get('plan'),
    stage: stage && (STAGES as readonly string[]).includes(stage) ? (stage as Stage) : null,
    composing: p.get('new') === '1',
    planning: p.get('newplan') === '1',
  };
};
const url = ref(readUrl());
const onBack = () => { url.value = readUrl(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

function pushParams(mutate: (p: URLSearchParams) => void) {
  const u = new URL(location.href);
  mutate(u.searchParams);
  history.pushState(null, '', u);
  url.value = readUrl();
}
const openEntry = (id: string) => pushParams((p) => { p.delete('new'); p.delete('plan'); p.set('entry', id); });
const closeEntry = () => pushParams((p) => p.delete('entry'));
const openPlan = (id: string) => pushParams((p) => { p.delete('newplan'); p.delete('entry'); p.set('plan', id); });
const closePlan = () => pushParams((p) => p.delete('plan'));
const startComposing = () => pushParams((p) => { p.delete('newplan'); p.set('new', '1'); });
const stopComposing = () => pushParams((p) => p.delete('new'));
const startPlanning = () => pushParams((p) => { p.delete('new'); p.set('newplan', '1'); });
const stopPlanning = () => pushParams((p) => p.delete('newplan'));
const setStage = (s: Stage | null) => pushParams((p) => (s ? p.set('stage', s) : p.delete('stage')));

// ---- this person's own almanac ----
const myNodeId = ref<string>();
const setupError = ref<string>();

onMounted(async () => {
  const id = await almanacNodeId(client.claims.sub);
  myNodeId.value = id;
  // An admin of the workspace holds `admin` at every node, so this makes their own almanac on
  // first visit. Anyone else's almanac is made for them (see docs/personas.md), and the call is
  // refused — which is fine, the node is already there.
  try {
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, almanacSlug(id), 'My almanac');
  } catch (err) {
    if (!isPermissionDeniedError(err) && !isNodeNotFoundError(err)) setupError.value = (err as Error).message;
  }
});

const now = new Date();
const thisSeason = seasonOf(now);
const greeting = computed(() => `${SEASON_LABEL[thisSeason]} ${now.getFullYear()}`);

// The list's own refusal, so the page can say plainly when this person has no almanac yet.
const probe = computed(() => (myNodeId.value ? store.queryCurrent({ typeName: 'Entry', nodeId: myNodeId.value }) : null));
const noAlmanac = computed(() => {
  const err = probe.value?.readError;
  return !!err && (isNodeNotFoundError(err) || isPermissionDeniedError(err));
});
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <header class="border-b border-base-300 bg-base-100">
      <div class="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <p class="text-xs uppercase tracking-[0.2em] text-base-content/50">{{ greeting }}</p>
        <h1 class="font-display text-3xl sm:text-4xl mt-1">Gigi Kaizen</h1>
        <p class="text-base-content/60 mt-1">A seasonal almanac. Nothing here is due.</p>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-6">
      <!-- The cycle, as a way of reading the almanac: a ring, not a row of steps. No counts, no badges. -->
      <nav class="flex flex-col items-center gap-2" aria-label="Read by stage">
        <StageRing compact :selected="url.stage" @pick="(s) => setStage(url.stage === s ? null : s)" />
        <button
          class="btn btn-sm"
          :class="url.stage === null ? 'btn-primary' : 'btn-ghost'"
          @click="setStage(null)"
        >
          Everything
        </button>
      </nav>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-display text-xl">
          {{ url.stage ? STAGE_LABEL[url.stage] : 'The almanac' }}
        </h2>
        <div v-if="myNodeId && !noAlmanac" class="flex flex-wrap items-center gap-2">
          <button class="btn btn-primary" @click="startComposing">
            Write a new page
          </button>
          <button class="btn btn-secondary" @click="startPlanning">
            Plan an occasion
          </button>
        </div>
      </div>

      <div v-if="!myNodeId" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div v-for="n in 3" :key="n" class="card skeleton h-32"></div>
      </div>

      <div v-else-if="noAlmanac" role="alert" class="alert alert-warning">
        <span>
          Your almanac isn't set up yet. Ask whoever looks after this workspace to make one for you,
          and it will be waiting here when you come back.
        </span>
      </div>

      <AlmanacList
        v-else
        :node-id="myNodeId"
        :stage-filter="url.stage"
        @open="openEntry"
        @open-plan="openPlan"
      />

      <p v-if="setupError" class="text-xs text-base-content/50">{{ setupError }}</p>
    </main>

    <EntryForm v-if="url.composing && myNodeId" :node-id="myNodeId" @close="stopComposing" @created="openEntry" />
    <PlanForm v-if="url.planning && myNodeId" :node-id="myNodeId" @close="stopPlanning" @created="openPlan" />
    <EntryDetail v-if="url.entry" :id="url.entry" @close="closeEntry" />
    <PlanDetail v-if="url.plan" :id="url.plan" @close="closePlan" @open="openEntry" @open-plan="openPlan" />
  </div>
</template>
