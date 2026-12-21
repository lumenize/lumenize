<script setup lang="ts">
import { computed, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import type { Stored } from '@lumenize/resources/frontend';
import Pencil from '~icons/lucide/pencil';
import RotateCw from '~icons/lucide/rotate-cw';
import { client, store } from '../nebula';
import type { Entry } from '../ontology';
import {
  KINDS, RECIPE_PROMPTS, SEASONS, STAGES, formatDay, linesOf, nextTimeRound, seasonLabel, seasonMonths, setRoute, shrinkPhoto, stageLabel,
  type Hemisphere, type Season, type SeasonYear, type Stage,
} from '../almanac';
import PhotoSpot from './PhotoSpot.vue';

const props = defineProps<{ id: string; canWrite: boolean; shown: SeasonYear; hemisphere: Hemisphere }>();

const entry = computed(() => store.resources.Entry[props.id]);
const close = () => setRoute({ entry: null });

const lastIndex = computed(() => (entry.value?.value?.turns.length ?? 1) - 1);
const earlier = computed(() => (entry.value?.value?.turns ?? []).slice(0, -1).map((t, i) => ({ t, i })).reverse());

const error = ref('');

async function save(next: Stored<Entry>) {
  error.value = '';
  try {
    await client.resources.transaction({ [props.id]: { op: 'update', typeName: 'Entry', value: next } });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

/** Move the current turn to a stage, leaving a pencil mark in the margin. */
function moveTo(stage: Stage) {
  const e = entry.value?.value;
  if (!e || e.stage === stage) return;
  const turns = e.turns.map((t, i) =>
    i === e.turns.length - 1 ? { ...t, marks: [...t.marks, { stage, at: new Date().toISOString() }] } : t);
  save({ ...e, stage, turns });
}

// Beginning another turn
const beginning = ref(false);
const nextSeason = ref<Season>(props.shown.season);
const nextYear = ref<number>(props.shown.year);
/** Open the "coming round again" form, suggesting the next time this page's own season comes round. */
function startBeginning() {
  const e = entry.value?.value;
  const last = e?.turns[e.turns.length - 1];
  const next = last ? nextTimeRound({ season: last.season, year: last.year }, props.hemisphere) : props.shown;
  nextSeason.value = next.season;
  nextYear.value = next.year;
  beginning.value = true;
}
function beginTurn() {
  const e = entry.value?.value;
  if (!e || !Number.isInteger(nextYear.value)) return;
  const turn = {
    season: nextSeason.value, year: nextYear.value, notes: '',
    marks: [{ stage: 'imagining' as const, at: new Date().toISOString() }],
  };
  save({ ...e, stage: 'imagining', turns: [...e.turns, turn] });
  beginning.value = false;
}

// The recipe itself: written on the page, not on a turn.
type RecipeField = 'makes' | 'ingredients' | 'method';
function setRecipe(field: RecipeField, text: string) {
  const e = entry.value?.value;
  if (!e) return;
  if (e.recipe) e.recipe[field] = text;
  else e.recipe = { [field]: text };
}
const isRecipe = computed(() => entry.value?.value?.kind === 'recipe');
const notesPrompt = computed(() => {
  const e = entry.value?.value;
  if (!e) return '';
  return e.kind === 'recipe'
    ? RECIPE_PROMPTS[e.stage]
    : "Notes for this turn: what you're dreaming of, what you learned, how it went…";
});

// A photo for the current turn: its own Photo resource on the page's node.
const photoBusy = ref(false);
async function pickPhoto(file: File) {
  const snap = entry.value;
  const e = snap?.value;
  const nodeId = snap?.meta?.nodeId;
  if (!e || !nodeId) return;
  error.value = '';
  photoBusy.value = true;
  try {
    const image = await shrinkPhoto(file);
    if (!image) { error.value = "That file doesn't look like a picture I can read. Try a JPEG or PNG."; return; }
    const photoId = crypto.randomUUID();
    const old = e.turns[e.turns.length - 1].photo;
    const turns = e.turns.map((t, i) => (i === e.turns.length - 1 ? { ...t, photo: photoId } : t));
    await client.resources.transaction({
      [photoId]: { op: 'create', typeName: 'Photo', nodeId, value: { image } },
      [props.id]: { op: 'update', typeName: 'Entry', value: { ...e, turns } },
      ...(old && store.resources.Photo[old]?.meta ? { [old]: { op: 'delete' as const, typeName: 'Photo' } } : {}),
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    photoBusy.value = false;
  }
}
async function removePhoto() {
  const e = entry.value?.value;
  const old = e?.turns[e.turns.length - 1].photo;
  if (!e || !old) return;
  error.value = '';
  const turns = e.turns.map((t, i) => {
    if (i !== e.turns.length - 1) return t;
    const { photo: _drop, ...rest } = t;
    return rest;
  });
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: { ...e, turns } },
      ...(store.resources.Photo[old]?.meta ? { [old]: { op: 'delete' as const, typeName: 'Photo' } } : {}),
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

const confirmingDelete = ref(false);
async function remove() {
  const photos = (entry.value?.value?.turns ?? []).map((t) => t.photo).filter((p): p is string => !!p && !!store.resources.Photo[p]?.meta);
  try {
    await client.resources.transaction({
      [props.id]: { op: 'delete', typeName: 'Entry' },
      ...Object.fromEntries(photos.map((p) => [p, { op: 'delete' as const, typeName: 'Photo' }])),
    });
    close();
  } catch (err) {
    error.value = (err as Error).message;
  }
}
</script>

<template>
  <Modal @close="close">
    <div class="modal-box max-w-2xl">
      <div v-if="entry?.readError" role="alert" class="alert alert-warning">This page isn't yours to read.</div>
      <p v-else-if="entry === null || entry?.meta?.deleted" class="text-base-content/70">This page is no longer in the almanac.</p>
      <div v-else-if="!entry?.value" class="skeleton h-48"></div>

      <div v-else class="flex flex-col gap-5">
        <!-- Heading -->
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <select v-if="canWrite" v-model="entry.value.kind" class="select select-sm w-36">
              <option v-for="k in KINDS" :key="k.value" :value="k.value">{{ k.label }}</option>
            </select>
          </div>
          <input v-if="canWrite" v-model="entry.value.title" class="input input-ghost w-full px-1 text-2xl font-bold" aria-label="Title" />
          <h3 v-else class="text-2xl font-bold break-words">{{ entry.value.title }}</h3>
          <p class="text-sm text-base-content/60">
            Written by {{ entry.value.writtenBy.name }}<template v-if="entry.value.cameFrom">,
              passed down from {{ entry.value.cameFrom.almanac }}<template v-if="entry.value.cameFrom.passedOn"> on {{ formatDay(entry.value.cameFrom.passedOn) }}</template></template>
          </p>
        </div>

        <!-- The recipe itself -->
        <div v-if="isRecipe" class="rounded-box border border-base-300 bg-base-100 p-4 shadow-sm">
          <h4 class="font-semibold">The recipe</h4>
          <template v-if="canWrite">
            <input
              :value="entry.value.recipe?.makes ?? ''"
              class="input input-ghost input-sm mt-1 w-full px-1 italic"
              placeholder="What it makes: one 9-inch cake, serves 8…"
              aria-label="What it makes"
              @input="setRecipe('makes', ($event.target as HTMLInputElement).value)"
            />
            <div class="mt-3 grid grid-cols-1 gap-4 md:grid-cols-5">
              <label class="flex flex-col gap-1 md:col-span-2">
                <span class="text-sm text-base-content/70">Ingredients</span>
                <textarea
                  :value="entry.value.recipe?.ingredients ?? ''"
                  class="textarea min-h-40 w-full"
                  placeholder="One to a line&#10;250 g plums&#10;2 eggs&#10;a pinch of cinnamon"
                  @input="setRecipe('ingredients', ($event.target as HTMLTextAreaElement).value)"
                ></textarea>
              </label>
              <label class="flex flex-col gap-1 md:col-span-3">
                <span class="text-sm text-base-content/70">Method</span>
                <textarea
                  :value="entry.value.recipe?.method ?? ''"
                  class="textarea min-h-40 w-full"
                  placeholder="One step to a line&#10;Halve and stone the plums.&#10;Cream the butter and sugar…"
                  @input="setRecipe('method', ($event.target as HTMLTextAreaElement).value)"
                ></textarea>
              </label>
            </div>
          </template>
          <template v-else>
            <p v-if="entry.value.recipe?.makes" class="mt-1 italic text-base-content/70">{{ entry.value.recipe.makes }}</p>
            <div class="mt-3 grid grid-cols-1 gap-4 md:grid-cols-5">
              <div class="md:col-span-2">
                <p class="text-sm text-base-content/70">Ingredients</p>
                <ul v-if="linesOf(entry.value.recipe?.ingredients).length" class="mt-1 list-disc pl-5">
                  <li v-for="(l, k) in linesOf(entry.value.recipe?.ingredients)" :key="k">{{ l }}</li>
                </ul>
                <p v-else class="mt-1 text-sm italic text-base-content/50">Not written down yet.</p>
              </div>
              <div class="md:col-span-3">
                <p class="text-sm text-base-content/70">Method</p>
                <ol v-if="linesOf(entry.value.recipe?.method).length" class="mt-1 list-decimal pl-5">
                  <li v-for="(l, k) in linesOf(entry.value.recipe?.method)" :key="k" class="mb-1">{{ l }}</li>
                </ol>
                <p v-else class="mt-1 text-sm italic text-base-content/50">Not written down yet.</p>
              </div>
            </div>
          </template>
        </div>

        <!-- This turn -->
        <div class="rounded-box border border-base-300 bg-base-200/50 p-4">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h4 class="font-semibold">
              {{ seasonLabel(entry.value.turns[lastIndex].season) }} {{ entry.value.turns[lastIndex].year }}
              <span v-if="entry.value.turns.length > 1" class="text-sm font-normal text-base-content/60">· turn {{ entry.value.turns.length }}</span>
            </h4>
            <span class="text-sm text-base-content/60">now {{ stageLabel(entry.value.stage).toLowerCase() }}</span>
          </div>

          <div class="mt-3 flex flex-wrap gap-1">
            <button
              v-for="s in STAGES"
              :key="s.value"
              class="btn btn-sm"
              :class="entry.value.stage === s.value ? 'btn-primary' : 'btn-ghost'"
              :disabled="!canWrite"
              @click="moveTo(s.value)"
            >{{ s.label }}</button>
          </div>

          <textarea
            v-if="canWrite"
            v-model="entry.value.turns[lastIndex].notes"
            class="textarea mt-3 min-h-32 w-full"
            :placeholder="notesPrompt"
          ></textarea>
          <p v-else class="mt-3 whitespace-pre-wrap">{{ entry.value.turns[lastIndex].notes }}</p>

          <div class="mt-3">
            <PhotoSpot
              :photo-id="entry.value.turns[lastIndex].photo"
              :can-write="canWrite"
              :busy="photoBusy"
              @pick="pickPhoto"
              @remove="removePhoto"
            />
          </div>

          <ul class="mt-3 flex flex-col gap-1 border-l-2 border-base-300 pl-3 text-xs italic text-base-content/60">
            <li v-for="(m, k) in entry.value.turns[lastIndex].marks" :key="k" class="flex items-center gap-1">
              <Pencil class="size-3" /> {{ stageLabel(m.stage).toLowerCase() }} · {{ formatDay(m.at) }}
            </li>
          </ul>
        </div>

        <!-- Another turn -->
        <div v-if="canWrite">
          <button v-if="!beginning" class="btn btn-outline btn-sm" @click="startBeginning">
            <RotateCw class="size-4" /> Coming round again
          </button>
          <form v-else class="flex flex-wrap items-end gap-2" @submit.prevent="beginTurn">
            <label class="flex flex-col gap-1 text-sm">Season
              <select v-model="nextSeason" class="select select-sm w-32">
                <option v-for="s in SEASONS" :key="s" :value="s">{{ seasonLabel(s) }} ({{ seasonMonths(s, hemisphere) }})</option>
              </select>
            </label>
            <label class="flex flex-col gap-1 text-sm">Year
              <input v-model.number="nextYear" type="number" class="input input-sm w-24" />
            </label>
            <button type="submit" class="btn btn-primary btn-sm">Begin a new turn</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="beginning = false">Not yet</button>
          </form>
        </div>

        <!-- Earlier turns -->
        <div v-if="earlier.length > 0" class="flex flex-col gap-3">
          <h4 class="font-semibold">Earlier turns</h4>
          <div v-for="{ t, i } in earlier" :key="i" class="rounded-box border border-base-300 p-3">
            <p class="text-sm font-semibold">{{ seasonLabel(t.season) }} {{ t.year }}</p>
            <p v-if="t.notes" class="mt-1 whitespace-pre-wrap text-sm">{{ t.notes }}</p>
            <img
              v-if="t.photo && store.resources.Photo[t.photo]?.value?.image"
              :src="store.resources.Photo[t.photo]?.value?.image"
              :alt="`A photo from ${seasonLabel(t.season)} ${t.year}`"
              class="mt-2 max-h-40 rounded-box border border-base-300 object-cover p-1"
            />
            <p class="mt-2 text-xs italic text-base-content/60">
              <template v-for="(m, k) in t.marks" :key="k">{{ k > 0 ? ' → ' : '' }}{{ stageLabel(m.stage).toLowerCase() }} {{ formatDay(m.at) }}</template>
            </p>
          </div>
        </div>

        <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

        <div class="flex flex-wrap justify-between gap-2">
          <div v-if="canWrite">
            <button v-if="!confirmingDelete" class="btn btn-ghost btn-sm text-error" @click="confirmingDelete = true">Remove this page</button>
            <span v-else class="flex flex-wrap items-center gap-2 text-sm">
              Remove it for good?
              <button class="btn btn-error btn-sm" @click="remove">Remove</button>
              <button class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
            </span>
          </div>
          <form method="dialog" class="ml-auto"><button class="btn">Close</button></form>
        </div>
      </div>
      <form v-if="!entry?.value" method="dialog" class="modal-action"><button class="btn">Close</button></form>
    </div>
  </Modal>
</template>
