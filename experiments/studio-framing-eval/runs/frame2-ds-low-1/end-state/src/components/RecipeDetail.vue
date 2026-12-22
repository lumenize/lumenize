<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import { ARCHETYPES, SEASONS, SEASON_BG, SEASON_TINT, STAGES, cap, formatDate, nextStage, prevStage, stageLabel } from '../labels';
import type { Archetype, Season, Stage } from '../ontology';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const recipe = computed(() => entry.value?.value);

const busy = ref(false);
const error = ref<string | null>(null);

/**
 * Its history, split into rounds. Nothing is ever removed from `moves`, so every
 * past round stays; each time it comes back round to imagining, a new round begins.
 */
const rounds = computed(() => {
  const out: { stage: Stage; at: Date | string }[][] = [];
  (recipe.value?.moves ?? []).forEach((m, i) => {
    if (i === 0 || m.stage === 'imagining') out.push([]);
    out[out.length - 1].push({ stage: m.stage as Stage, at: m.at });
  });
  return out;
});

/** Move the recipe to another stage, remembering when it moved. */
async function moveTo(stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting') {
  const snap = entry.value;
  if (!snap?.value || snap.value.stage === stage) return;
  busy.value = true;
  error.value = null;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: {
          ...snap.value,
          stage,
          moves: [...snap.value.moves, { stage, at: new Date() }],
        },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

function toggleSupporting(a: Archetype) {
  const snap = entry.value;
  if (!snap?.value) return;
  const supporting = snap.value.supporting ?? [];
  const next = supporting.includes(a) ? supporting.filter((x) => x !== a) : [...supporting, a];
  store.resources.Recipe[props.id].value.supporting = next;
}

function setSeason(s: Season) {
  if (entry.value?.value) store.resources.Recipe[props.id].value.season = s;
}

async function addPhoto(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  const snap = entry.value;
  if (!file || !snap?.value) return;
  busy.value = true;
  error.value = null;
  try {
    const photo = await client.resources.files.upload(file, { nodeId: snap.meta.nodeId });
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...snap.value, photo } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="entry?.readError" role="alert" class="alert alert-warning">
    {{ entry.readError.message }}
  </div>

  <div v-else-if="!recipe" class="flex flex-col gap-4">
    <div class="skeleton h-8 w-2/3"></div>
    <div class="skeleton h-48 w-full"></div>
    <div class="skeleton h-24 w-full"></div>
  </div>

  <article v-else class="flex flex-col gap-6">
    <!-- The season's colour, as a quiet wash behind the title -->
    <header :class="['rounded-box p-5 flex flex-col gap-3', SEASON_TINT[recipe.season]]">
      <div :class="['h-1.5 w-16 rounded-full', SEASON_BG[recipe.season]]"></div>
      <template v-if="entry?.value">
        <input
          v-model="store.resources.Recipe[id].value.title"
          class="input input-lg w-full font-display bg-base-100/60 border-none px-0 focus:outline-none"
          aria-label="Title"
        />
      </template>
      <p class="text-sm text-base-content/70">
        {{ stageLabel(recipe.stage) }}
        <template v-if="recipe.author"> · written down by {{ recipe.author }}</template>
      </p>
    </header>

    <!-- Photo -->
    <section class="flex flex-col gap-3">
      <FileImage
        v-if="recipe.photo && entry"
        :resource="id"
        :valid-from="entry.meta.validFrom"
        :file="recipe.photo"
        :alt="recipe.title"
        class="h-64 w-full object-cover rounded-box"
      />
      <label class="text-sm text-base-content/70">
        {{ recipe.photo ? 'A different photo' : 'Add a photo, if you have one' }}
        <input type="file" accept="image/*" class="file-input file-input-sm w-full mt-1" @change="addPhoto" />
      </label>
    </section>

    <!-- The cycle -->
    <section class="flex flex-col gap-3">
      <h2 class="font-display text-lg">Where it is in its round</h2>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="s in STAGES"
          :key="s"
          type="button"
          :class="['btn btn-sm', recipe.stage === s ? 'btn-primary' : 'btn-ghost border border-base-300']"
          :disabled="busy"
          @click="moveTo(s)"
        >
          {{ stageLabel(s) }}
        </button>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-sm btn-outline" :disabled="busy" @click="moveTo(nextStage(recipe.stage))">
          On to {{ stageLabel(nextStage(recipe.stage)) }}
        </button>
        <button type="button" class="btn btn-sm btn-ghost" :disabled="busy" @click="moveTo(prevStage(recipe.stage))">
          Back to {{ stageLabel(prevStage(recipe.stage)) }}
        </button>
      </div>
      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
    </section>

    <!-- Season and archetypes -->
    <section class="flex flex-col gap-4">
      <div class="flex flex-col gap-2">
        <h2 class="font-display text-lg">Its season</h2>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in SEASONS"
            :key="s"
            type="button"
            :class="['btn btn-sm', recipe.season === s ? 'btn-primary' : 'btn-ghost border border-base-300']"
            @click="setSeason(s)"
          >
            <span :class="['inline-block size-2.5 rounded-full', SEASON_BG[s]]"></span>
            {{ cap(s) }}
          </button>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <h2 class="font-display text-lg">Its archetype</h2>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="a in ARCHETYPES"
            :key="a"
            type="button"
            :class="['btn btn-sm', recipe.archetype === a ? 'btn-primary' : 'btn-ghost border border-base-300']"
            @click="entry?.value && (store.resources.Recipe[id].value.archetype = a)"
          >
            {{ cap(a) }}
          </button>
        </div>
        <p class="text-sm text-base-content/60 mt-1">And a few supporting ones, if you like</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="a in ARCHETYPES.filter((x) => x !== recipe.archetype)"
            :key="a"
            type="button"
            :class="[
              'btn btn-xs',
              recipe.supporting?.includes(a) ? 'btn-secondary' : 'btn-ghost border border-base-300',
            ]"
            @click="toggleSupporting(a)"
          >
            {{ cap(a) }}
          </button>
        </div>
      </div>
    </section>

    <!-- Where it came from -->
    <section class="flex flex-col gap-3">
      <h2 class="font-display text-lg">Where it came from</h2>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div class="flex flex-col gap-1">
          <label class="text-sm text-base-content/70" for="d-author">Whose hands wrote it down</label>
          <template v-if="entry?.value">
            <input
              id="d-author"
              v-model="store.resources.Recipe[id].value.author"
              class="input w-full"
              placeholder="Grandma Rose"
            />
          </template>
        </div>
        <div class="flex flex-col gap-1">
          <label class="text-sm text-base-content/70" for="d-from">Where it came from</label>
          <template v-if="entry?.value">
            <input
              id="d-from"
              v-model="store.resources.Recipe[id].value.from"
              class="input w-full"
              placeholder="the little café in Lyon"
            />
          </template>
        </div>
      </div>
      <div class="flex flex-col gap-1">
        <label class="text-sm text-base-content/70" for="d-fromnote">A little more about that, if you like</label>
        <template v-if="entry?.value">
          <textarea
            id="d-fromnote"
            v-model="store.resources.Recipe[id].value.fromNote"
            class="textarea w-full"
            rows="2"
            placeholder="She wrote it on the back of an envelope, in pencil."
          ></textarea>
        </template>
      </div>
    </section>

    <!-- Notes -->
    <section class="flex flex-col gap-2">
      <h2 class="font-display text-lg">Notes</h2>
      <template v-if="entry?.value">
        <textarea
          v-model="store.resources.Recipe[id].value.notes"
          class="textarea w-full min-h-32"
          placeholder="What worked, what you'd do differently, what it tasted like…"
        ></textarea>
      </template>
    </section>

    <!-- Its history -->
    <section class="flex flex-col gap-2">
      <h2 class="font-display text-lg">Its round so far</h2>
      <p v-if="rounds.length > 1" class="text-sm text-base-content/60">
        It has come round {{ rounds.length }} times. Every round stays here.
      </p>
      <div class="flex flex-col gap-4">
        <div v-for="(round, r) in rounds" :key="r" class="flex flex-col gap-1">
          <h3 v-if="rounds.length > 1" class="text-xs uppercase tracking-wide text-base-content/40">
            Round {{ r + 1 }}
          </h3>
          <ol class="flex flex-col gap-1 text-sm text-base-content/70">
            <li v-for="(m, i) in round" :key="i" class="flex items-baseline gap-2">
              <span class="text-base-content/40">·</span>
              <span>{{ stageLabel(m.stage) }}</span>
              <span class="text-base-content/40">{{ formatDate(m.at) }}</span>
            </li>
          </ol>
        </div>
      </div>
    </section>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Close</button>
    </div>
  </article>
</template>
