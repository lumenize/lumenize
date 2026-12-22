<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { store } from './nebula';
import { ALMANAC_NODE_ID } from './ontology';
import {
  SEASONS,
  SEASON_LABEL,
  type Season,
  SEASON_STYLE,
  previousSeason,
  readHemisphere,
  seasonOn,
  writeHemisphere,
  type Hemisphere,
} from './seasons';
import { KINDS, KIND_WORDS, type EntryRef, type Kind } from './kinds';
import { isFeeling, type Feeling } from './feelings';
import { templateBySlug, type Template } from './inspiration';
import { setUrlParams, urlParam } from './url';
import EntryCard from './components/EntryCard.vue';
import NewEntryForm from './components/NewEntryForm.vue';
import EntryDetail from './components/EntryDetail.vue';
import TodayView from './components/TodayView.vue';
import InspirationView from './components/InspirationView.vue';

// ——— What the person is looking at rides the URL ———
const readEntry = (): EntryRef | null => {
  const raw = urlParam('entry');
  if (!raw) return null;
  const [kind, ...rest] = raw.split(':');
  const id = rest.join(':');
  if (!id || !KINDS.includes(kind as Kind)) return null;
  return { kind: kind as Kind, id };
};
const readState = () => ({
  entry: readEntry(),
  /** Which kind is being kept, when the form is open. */
  adding: urlParam('adding') as Kind | null,
  /** The starting point the form began from, when it began from one. */
  from: urlParam('from'),
  /** The feeling being wandered through on the Inspiration shelf. */
  feeling: isFeeling(urlParam('feeling')) ? (urlParam('feeling') as Feeling) : null,
  season: urlParam('season'),
  settings: urlParam('settings') === '1',
  /** Today is the way in; Inspiration and a season's page are one step beside it. */
  today: urlParam('season') === null && urlParam('inspiration') !== '1',
  inspiration: urlParam('inspiration') === '1',
});
const view = ref(readState());
const onBack = () => {
  view.value = readState();
};
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

function openEntry(ref: EntryRef) {
  setUrlParams({ entry: `${ref.kind}:${ref.id}`, adding: null, from: null });
  view.value = readState();
}
function closeEntry() {
  setUrlParams({ entry: null });
  view.value = readState();
}
function startAdding(kind: Kind = 'Recipe') {
  setUrlParams({ adding: kind, entry: null, from: null });
  view.value = readState();
}
function stopAdding() {
  setUrlParams({ adding: null, from: null });
  view.value = readState();
}
function showSeason(season: Season) {
  setUrlParams({ season, inspiration: null, feeling: null });
  view.value = readState();
}
function showToday() {
  setUrlParams({ season: null, inspiration: null, feeling: null });
  view.value = readState();
}
function showInspiration() {
  setUrlParams({ inspiration: '1', season: null, entry: null });
  view.value = readState();
}
function wander(feeling: Feeling | null) {
  setUrlParams({ inspiration: '1', season: null, feeling });
  view.value = readState();
}
/** Taking a starting point: the form opens already holding it, as the person's own copy. */
function takeTemplate(t: Template) {
  setUrlParams({ adding: t.kind, from: t.slug, entry: null });
  view.value = readState();
}
function openSettings() {
  setUrlParams({ settings: '1' });
  view.value = readState();
}
function closeSettings() {
  setUrlParams({ settings: null });
  view.value = readState();
}

const addingTemplate = computed<Template | undefined>(() => templateBySlug(view.value.from ?? undefined));

// ——— The hemisphere is a setting for this device ———
const hemisphere = ref<Hemisphere>(readHemisphere());
function chooseHemisphere(h: Hemisphere) {
  hemisphere.value = h;
  writeHemisphere(h);
}

const today = new Date();
const thisSeason = computed<Season>(() => seasonOn(today, hemisphere.value));
const lastSeason = computed<Season>(() => previousSeason(thisSeason.value));
/** The season whose page is open: the one asked for, or this one. */
const shownSeason = computed<Season>(() => {
  const asked = view.value.season;
  return asked === 'spring' || asked === 'summer' || asked === 'autumn' || asked === 'winter'
    ? asked
    : thisSeason.value;
});

// ——— The almanac: four kinds of thing, all kept the same way ———
const lists = KINDS.map((kind) => ({
  kind,
  list: store.queryCurrent({ typeName: kind, nodeId: ALMANAC_NODE_ID, allowScan: true }),
}));

/** The refusal, ahead of the skeleton. */
const readError = computed(() => lists.find((l) => l.list.readError)?.list.readError);
const loading = computed(() => lists.some((l) => !l.list.ids));

const entries = computed<EntryRef[]>(() =>
  lists.flatMap(({ kind, list }) => (list.ids ?? []).map((id) => ({ kind, id }))),
);

const valueOf = (e: EntryRef) => store.resources[e.kind]?.[e.id]?.value;
const idsIn = (season: Season) => entries.value.filter((e) => valueOf(e)?.season === season);

const inShown = computed(() => idsIn(shownSeason.value));
const inLast = computed(() => idsIn(lastSeason.value));

/** Where closing an entry takes the person back to. */
const backLabel = computed(() =>
  view.value.inspiration
    ? 'Inspiration'
    : view.value.today
      ? 'Today'
      : `this ${SEASON_LABEL[shownSeason.value].toLowerCase()}`,
);
</script>

<template>
  <div class="min-h-screen bg-base-200 text-base-content">
    <div class="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <!-- Masthead -->
      <header class="flex flex-wrap items-end justify-between gap-3">
        <div class="min-w-0">
          <h1 class="font-display text-3xl leading-tight sm:text-4xl">Gigi Kaizen</h1>
          <p class="text-sm text-base-content/60">A seasonal almanac, kept gently.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" @click="openSettings">Settings</button>
      </header>

      <!-- The three ways in, and which season's page is open -->
      <nav class="flex flex-wrap items-center gap-2" aria-label="Ways in">
        <button
          type="button"
          class="btn btn-sm"
          :class="view.today ? 'btn-neutral' : 'btn-ghost'"
          @click="showToday"
        >
          Today
        </button>
        <button
          type="button"
          class="btn btn-sm"
          :class="view.inspiration ? 'btn-neutral' : 'btn-ghost'"
          @click="showInspiration"
        >
          Inspiration
        </button>
        <span class="text-base-content/30" aria-hidden="true">·</span>
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-sm"
          :class="!view.today && !view.inspiration && shownSeason === s ? SEASON_STYLE[s].chip : 'btn-ghost'"
          @click="showSeason(s)"
        >
          {{ SEASON_LABEL[s] }}
          <span v-if="s === thisSeason" class="opacity-70">· now</span>
        </button>
        <button
          v-if="!view.today && !view.inspiration && shownSeason !== thisSeason"
          type="button"
          class="btn btn-ghost btn-sm underline"
          @click="showSeason(thisSeason)"
        >
          Back to this {{ SEASON_LABEL[thisSeason].toLowerCase() }}
        </button>
      </nav>

      <!-- The refusal, ahead of the skeleton -->
      <div v-if="readError" role="alert" class="alert alert-warning">
        <span>You cannot see this almanac yet. {{ readError.message }}</span>
      </div>

      <div v-else-if="loading" class="flex flex-col gap-3">
        <div class="skeleton h-8 w-40"></div>
        <div class="skeleton h-28 w-full"></div>
        <div class="skeleton h-28 w-full"></div>
      </div>

      <InspirationView
        v-else-if="view.inspiration"
        :entries="entries"
        :feeling="view.feeling"
        @open="openEntry"
        @take="takeTemplate"
        @wander="wander"
      />

      <TodayView
        v-else-if="view.today"
        :entries="entries"
        :season="thisSeason"
        :today="today"
        @open="openEntry"
        @add="startAdding('Recipe')"
      />

      <template v-else>
        <!-- This season's page -->
        <section class="flex flex-col gap-4">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="font-display text-2xl">
              {{ shownSeason === thisSeason ? `This ${SEASON_LABEL[shownSeason].toLowerCase()}` : SEASON_LABEL[shownSeason] }}
            </h2>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="k in KINDS"
                :key="k"
                type="button"
                class="btn btn-sm"
                :class="k === 'Recipe' ? 'btn-primary' : 'btn-outline border-base-300'"
                @click="startAdding(k)"
              >
                {{ KIND_WORDS[k].keepButton }}
              </button>
            </div>
          </div>

          <p v-if="inShown.length === 0" class="rounded-box border border-dashed border-base-300 p-6 text-center text-base-content/60">
            Nothing here yet. When something comes to you, write it down — it can rest here as long as it likes.
          </p>
          <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <EntryCard v-for="e in inShown" :key="`${e.kind}:${e.id}`" :kind="e.kind" :id="e.id" @open="openEntry" />
          </div>
        </section>

        <!-- Last season, resting nearby -->
        <section v-if="lastSeason !== shownSeason" class="flex flex-col gap-3">
          <h2 class="font-display text-xl text-base-content/70">
            Last {{ SEASON_LABEL[lastSeason].toLowerCase() }}, resting nearby
          </h2>
          <p v-if="inLast.length === 0" class="text-sm text-base-content/50">
            Nothing from last {{ SEASON_LABEL[lastSeason].toLowerCase() }}.
          </p>
          <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <EntryCard v-for="e in inLast" :key="`${e.kind}:${e.id}`" :kind="e.kind" :id="e.id" @open="openEntry" />
          </div>
        </section>
      </template>

      <footer class="pt-4 text-center text-xs text-base-content/40">
        Nothing here is ever late.
      </footer>
    </div>

    <!-- An entry, opened -->
    <Modal v-if="view.entry" @close="closeEntry">
      <div class="modal-box max-w-2xl max-h-[90vh] overflow-y-auto">
        <button type="button" class="btn btn-ghost btn-sm -ml-2 mb-2" @click="closeEntry">
          ← Back to {{ backLabel }}
        </button>
        <EntryDetail :kind="view.entry.kind" :id="view.entry.id" @close="closeEntry" />
        <form method="dialog" class="modal-action">
          <button class="btn btn-ghost">Close</button>
        </form>
      </div>
    </Modal>

    <!-- Keeping something new -->
    <Modal v-if="view.adding" @close="stopAdding">
      <div class="modal-box max-w-lg max-h-[90vh] overflow-y-auto">
        <h3 class="font-display text-xl">{{ KIND_WORDS[view.adding]?.newHeading ?? 'Something new to keep' }}</h3>
        <p class="mb-4 text-sm text-base-content/60">A few words is plenty to begin.</p>
        <NewEntryForm
          :season="view.today ? thisSeason : shownSeason"
          :kind="view.adding"
          :template="addingTemplate"
          @close="stopAdding"
          @created="openEntry"
        />
      </div>
    </Modal>

    <!-- Settings -->
    <Modal v-if="view.settings" @close="closeSettings">
      <div class="modal-box max-w-md">
        <h3 class="font-display text-xl">Settings</h3>
        <p class="mt-2 text-sm text-base-content/60">Which half of the world are you in?</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-sm"
            :class="hemisphere === 'north' ? 'btn-primary' : 'btn-ghost'"
            @click="chooseHemisphere('north')"
          >
            Northern hemisphere
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="hemisphere === 'south' ? 'btn-primary' : 'btn-ghost'"
            @click="chooseHemisphere('south')"
          >
            Southern hemisphere
          </button>
        </div>
        <p class="mt-3 text-sm text-base-content/60">
          It is {{ SEASON_LABEL[thisSeason].toLowerCase() }} where you are, so that is the season the almanac opens on.
        </p>
        <form method="dialog" class="modal-action">
          <button class="btn btn-ghost">Close</button>
        </form>
      </div>
    </Modal>
  </div>
</template>
