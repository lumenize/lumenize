<script setup lang="ts">
// Gigi Kaizen — a personal seasonal almanac. One page: the five stages of the cycle an
// entry moves through, and what sits in each. What you're looking at rides the URL
// (?stage=, ?entry=, ?new=1) so a link lands on the same page and Back closes what you opened.
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { store, client } from './nebula';
import { ALMANAC_NODE_ID } from './ontology';
import { STAGES, stageBlurb, stageLabel, seasonLabel, kindLabel, stageFrom, seasonClass, moveStage } from './almanac';
import EntryDetail from './components/EntryDetail.vue';
import CookView from './components/CookView.vue';
import NewEntry from './components/NewEntry.vue';
import { Modal } from '@lumenize/ui';
import Plus from '~icons/lucide/plus';
import Leaf from '~icons/lucide/leaf';
import ArrowLeft from '~icons/lucide/arrow-left';
import ArrowRight from '~icons/lucide/arrow-right';

// ---- what the URL says -------------------------------------------------------------
const readParams = () => new URLSearchParams(location.search);
const stage = ref<string>(readParams().get('stage') ?? 'imagining');
const entryId = ref<string | null>(readParams().get('entry'));
const adding = ref<boolean>(readParams().get('new') === '1');
const cooking = ref<boolean>(readParams().get('cook') === '1');

function syncFromUrl() {
  const p = readParams();
  const s = p.get('stage');
  stage.value = s && STAGES.some((x) => x.id === s) ? s : 'imagining';
  entryId.value = p.get('entry');
  adding.value = p.get('new') === '1';
  cooking.value = p.get('cook') === '1';
}
const onPop = () => syncFromUrl();
onMounted(() => {
  addEventListener('popstate', onPop);
  // A link made before the five were renamed to "cycle" may still carry `?season=`;
  // drop it so the URL says one thing, and put the open stage in its place.
  const url = new URL(location.href);
  const stale = url.searchParams.get('season');
  if (stale && STAGES.some((x) => x.id === stale)) {
    url.searchParams.delete('season');
    if (!url.searchParams.get('stage')) url.searchParams.set('stage', stale);
    history.replaceState(null, '', url);
    syncFromUrl();
  } else if (!url.searchParams.get('stage')) {
    url.searchParams.set('stage', stage.value);
    history.replaceState(null, '', url);
  }
});
onUnmounted(() => removeEventListener('popstate', onPop));

function setParam(key: string, value: string | null) {
  const url = new URL(location.href);
  if (value === null) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  history.pushState(null, '', url);
  syncFromUrl();
}
const openStage = (id: string) => setParam('stage', id);
const openEntry = (id: string) => setParam('entry', id);
const closeEntry = () => {
  const url = new URL(location.href);
  url.searchParams.delete('entry');
  url.searchParams.delete('cook');
  history.pushState(null, '', url);
  syncFromUrl();
};
const openNew = () => setParam('new', '1');
const closeNew = () => setParam('new', null);
// Cooking a recipe: `?entry=<id>&cook=1` — the card held up close, one step at a time.
const openCook = () => setParam('cook', '1');
const closeCook = () => setParam('cook', null);

// ---- the entries ------------------------------------------------------------------
const entries = store.queryCurrent({ typeName: 'Entry', nodeId: ALMANAC_NODE_ID });

// Every entry, newest first — the page holds them all, so it sorts them itself.
const allIds = computed(() => {
  const ids = entries.ids;
  if (!ids) return [];
  return [...ids].sort((a, b) => {
    const ta = store.resources.Entry[a]?.meta?.validFrom ?? '';
    const tb = store.resources.Entry[b]?.meta?.validFrom ?? '';
    return tb.localeCompare(ta);
  });
});

const inStage = computed(() =>
  allIds.value.filter((id) => store.resources.Entry[id]?.value?.stage === stage.value),
);

const countIn = (stageId: string) =>
  allIds.value.filter((id) => store.resources.Entry[id]?.value?.stage === stageId).length;

// The cycle is a circle: after Reflecting comes Imagining, and before Imagining is Reflecting.
const prevStage = computed(() => stageFrom(stage.value, -1));
const nextStage = computed(() => stageFrom(stage.value, 1));

// A gentle way to move an entry one stage round the cycle, either way.
function shift(id: string, direction: 1 | -1) {
  const e = store.resources.Entry[id]?.value;
  if (!e?.stage) return;
  moveStage(e, stageFrom(e.stage, direction).id);
}

const canWrite = computed(() => {
  const p = client.resources.permissionAt(ALMANAC_NODE_ID);
  return p === undefined ? undefined : p === 'write' || p === 'admin';
});

const preview = (id: string) => {
  const notes = store.resources.Entry[id]?.value?.notes?.trim() ?? '';
  return notes.length > 140 ? notes.slice(0, 140).trimEnd() + '…' : notes;
};
</script>

<template>
  <div class="min-h-screen bg-base-200">
    <div class="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <!-- the notebook's cover -->
      <header class="mb-8 sm:mb-12">
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <p class="text-xs uppercase tracking-[0.2em] text-primary/70 mb-1">A seasonal almanac</p>
            <h1 class="font-display text-4xl sm:text-5xl leading-tight text-base-content">Gigi Kaizen</h1>
            <p class="mt-2 text-base-content/60 max-w-md">
              Recipes, plants, adventures and memories — kept gently, stage by stage round the cycle.
            </p>
          </div>
          <Leaf class="size-8 shrink-0 text-secondary/70 hidden sm:block" />
        </div>
      </header>

      <!-- the five stages of the cycle, as tabs -->
      <nav class="flex flex-wrap gap-2 mb-6" aria-label="Stages of the cycle">
        <button
          v-for="s in STAGES"
          :key="s.id"
          type="button"
          class="btn btn-sm sm:btn-md rounded-full"
          :class="s.id === stage ? 'btn-primary' : 'btn-ghost bg-base-100'"
          @click="openStage(s.id)"
        >
          {{ s.label }}
          <span
            v-if="entries.ids && countIn(s.id) > 0"
            class="badge badge-sm"
            :class="s.id === stage ? 'badge-neutral' : 'badge-ghost'"
          >{{ countIn(s.id) }}</span>
        </button>
      </nav>

      <!-- the open stage -->
      <section class="mb-6">
        <div class="flex items-baseline justify-between gap-3 flex-wrap">
          <h2 class="font-display text-2xl sm:text-3xl">{{ stageLabel(stage) }}</h2>
          <button
            v-if="canWrite"
            type="button"
            class="btn btn-primary btn-sm sm:btn-md"
            @click="openNew"
          >
            <Plus class="size-4" /> Something new
          </button>
        </div>
        <p class="text-base-content/60 mt-1">{{ stageBlurb(stage) }}</p>
      </section>

      <!-- the refusal, where the entries would be -->
      <div v-if="entries.readError" role="alert" class="alert alert-warning">
        <span>You can't open the almanac yet — you have no access to it.</span>
      </div>

      <!-- waiting -->
      <div v-else-if="!entries.ids" class="flex flex-col gap-3">
        <div class="skeleton h-24 w-full rounded-box"></div>
        <div class="skeleton h-24 w-full rounded-box"></div>
      </div>

      <!-- nothing here yet -->
      <div
        v-else-if="inStage.length === 0"
        class="card bg-base-100 border border-base-300 border-dashed"
      >
        <div class="card-body items-center text-center py-10">
          <p class="text-base-content/70 max-w-sm">
            Nothing in <span class="font-medium">{{ stageLabel(stage).toLowerCase() }}</span> just now.
            That's alright — seasons are quiet sometimes.
          </p>
          <button
            v-if="canWrite"
            type="button"
            class="btn btn-ghost btn-sm mt-2"
            @click="openNew"
          >
            <Plus class="size-4" /> Begin something here
          </button>
        </div>
      </div>

      <!-- the entries of this stage -->
      <ul v-else class="flex flex-col gap-3">
        <li v-for="id in inStage" :key="id">
          <article
            class="card bg-base-100 border border-base-300 shadow-sm hover:shadow transition-shadow"
            :class="seasonClass(store.resources.Entry[id]?.value?.season)"
          >
            <div class="card-body p-4 sm:p-5 gap-2">
              <div class="flex items-start justify-between gap-3">
                <button
                  type="button"
                  class="text-left min-w-0 flex-1"
                  @click="openEntry(id)"
                >
                  <h3 class="font-display text-xl leading-snug break-words">
                    {{ store.resources.Entry[id]?.value?.title || 'Untitled' }}
                  </h3>
                </button>
                <span class="flex flex-wrap items-center gap-1 justify-end shrink-0">
                  <span
                    v-if="store.resources.Entry[id]?.value?.season"
                    class="badge badge-outline badge-sm season-badge"
                    :class="seasonClass(store.resources.Entry[id]?.value?.season)"
                  >{{ seasonLabel(store.resources.Entry[id]?.value?.season) }}</span>
                  <span class="badge badge-outline badge-sm">
                    {{ kindLabel(store.resources.Entry[id]?.value?.kind) }}
                  </span>
                </span>
              </div>

              <p
                v-if="preview(id)"
                class="text-sm text-base-content/70 whitespace-pre-line break-words"
              >{{ preview(id) }}</p>

              <div v-if="canWrite" class="flex items-center gap-1 mt-1 -ml-2">
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  :title="'Back to ' + stageFrom(store.resources.Entry[id]?.value?.stage, -1).label"
                  @click="shift(id, -1)"
                >
                  <ArrowLeft class="size-3.5" /> earlier
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  :title="'On to ' + stageFrom(store.resources.Entry[id]?.value?.stage, 1).label"
                  @click="shift(id, 1)"
                >
                  onward <ArrowRight class="size-3.5" />
                </button>
              </div>
            </div>
          </article>
        </li>
      </ul>

      <!-- moving round the cycle -->
      <div class="flex items-center justify-between gap-3 mt-10 pt-6 border-t border-base-300">
        <button type="button" class="btn btn-ghost btn-sm" @click="openStage(prevStage.id)">
          <ArrowLeft class="size-4" /> {{ prevStage.label }}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" @click="openStage(nextStage.id)">
          {{ nextStage.label }} <ArrowRight class="size-4" />
        </button>
      </div>
    </div>

    <!-- one entry, opened from the URL -->
    <Modal v-if="entryId && !cooking" @close="closeEntry">
      <EntryDetail :id="entryId" @close="closeEntry" @cook="openCook" />
    </Modal>

    <!-- the recipe held up close, one step at a time -->
    <Modal v-if="entryId && cooking" @close="closeCook">
      <CookView :id="entryId" @close="closeCook" />
    </Modal>

    <!-- something new -->
    <Modal v-if="adding" @close="closeNew">
      <NewEntry @close="closeNew" />
    </Modal>
  </div>
</template>
