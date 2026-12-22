<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import {
  SEASON,
  SEASON_ORDER,
  STAGE,
  STAGE_ORDER,
  formatDate,
  nextStage,
  type Season,
  type Stage,
} from '../seasons';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const recipe = computed(() => entry.value?.value);
const seasonInfo = computed(() => SEASON[recipe.value?.season ?? 'spring'] ?? SEASON.spring);
const next = computed(() => (recipe.value ? nextStage(recipe.value.stage) : 'learning'));

const busy = ref(false);
const error = ref<string | undefined>();

async function update(patch: Record<string, unknown>) {
  const value = recipe.value;
  if (!value) return;
  busy.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...value, ...patch } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

/** Move it on to a stage. The history remembers the moment it moved. */
function moveTo(stage: Stage) {
  const value = recipe.value;
  if (!value || value.stage === stage) return;
  return update({
    stage,
    history: [...value.history, { stage, season: value.season, at: new Date() }],
  });
}

/** Change the season it belongs to. The history remembers it used to be another. */
function changeSeason(season: Season) {
  const value = recipe.value;
  if (!value || value.season === season) return;
  return update({
    season,
    history: [...value.history, { stage: value.stage, season, at: new Date() }],
  });
}

async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const value = recipe.value;
  const snap = entry.value;
  if (files.length === 0 || !value || !snap) return;
  busy.value = true;
  error.value = undefined;
  try {
    const uploaded = await Promise.all(
      files.map((file) => client.resources.files.upload(file, { nodeId: snap.meta.nodeId })),
    );
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: { ...value, photos: [...(value.photos ?? []), ...uploaded] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
    input.value = '';
  }
}
</script>

<template>
  <div v-if="entry?.readError" role="alert" class="alert alert-warning">
    {{ entry.readError.message }}
  </div>

  <div v-else-if="!recipe" class="flex flex-col gap-3">
    <div class="skeleton h-8 w-2/3"></div>
    <div class="skeleton h-24 w-full"></div>
    <div class="skeleton h-32 w-full"></div>
  </div>

  <div v-else class="flex flex-col gap-6">
    <!-- Name and season -->
    <header class="flex flex-col gap-3">
      <input
        v-model="recipe.name"
        class="input input-lg w-full border-0 bg-transparent px-0 font-display text-2xl font-semibold focus:outline-none"
        aria-label="Name"
      />
      <div class="flex flex-wrap items-center gap-2">
        <span class="badge border" :class="seasonInfo.chip">{{ seasonInfo.label }}</span>
        <span class="text-sm text-base-content/60">{{ STAGE[recipe.stage].blurb }}</span>
      </div>
    </header>

    <!-- The circle -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg font-semibold">The circle</h3>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in STAGE_ORDER"
          :key="s"
          type="button"
          class="btn btn-sm border"
          :class="
            recipe.stage === s
              ? seasonInfo.chip + ' font-semibold'
              : 'border-base-300 bg-transparent text-base-content/60'
          "
          :disabled="busy"
          @click="moveTo(s)"
        >
          {{ STAGE[s].label }}
        </button>
      </div>
      <button type="button" class="btn btn-primary w-fit" :disabled="busy" @click="moveTo(next)">
        Move on to {{ STAGE[next].label }}
      </button>
      <p class="text-sm text-base-content/60">
        It is a circle, not a list of steps to finish. Nothing here is ever done.
      </p>
    </section>

    <!-- History, right under the circle: it is the story of the circle, and it was
         below the fold at the bottom of the page where nobody found it. -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg font-semibold">How it has gone round</h3>
      <p v-if="recipe.history.length === 0" class="text-sm text-base-content/60">
        Every time it moves on, or its season changes, the moment is written down here.
      </p>
      <ol v-else class="flex flex-col gap-2">
        <li
          v-for="(h, i) in recipe.history"
          :key="i"
          class="flex flex-wrap items-center gap-2 text-sm text-base-content/70"
        >
          <span class="size-2 rounded-full" :class="SEASON[h.season]?.dot ?? 'bg-base-300'"></span>
          <span class="font-semibold">{{ STAGE[h.stage]?.label ?? h.stage }}</span>
          <span>· {{ SEASON[h.season]?.label ?? h.season }}</span>
          <span class="text-base-content/50">{{ formatDate(h.at) }}</span>
        </li>
      </ol>
    </section>

    <!-- Season -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg font-semibold">Its season</h3>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASON_ORDER"
          :key="s"
          type="button"
          class="btn btn-sm border"
          :class="
            recipe.season === s
              ? SEASON[s].chip + ' font-semibold'
              : 'border-base-300 bg-transparent text-base-content/60'
          "
          :disabled="busy"
          @click="changeSeason(s)"
        >
          {{ SEASON[s].label }}
        </button>
      </div>
      <p class="text-sm text-base-content/60">
        When its season comes round again, it comes back to you.
      </p>
    </section>

    <!-- Notes -->
    <section class="flex flex-col gap-2">
      <h3 class="font-display text-lg font-semibold">Notes</h3>
      <textarea
        v-model="recipe.notes"
        class="textarea min-h-32 w-full"
        :placeholder="STAGE[recipe.stage].prompt"
      ></textarea>
    </section>

    <!-- Where it came from -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg font-semibold">Where it came from</h3>
      <label class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-base-content/70">Written by</span>
        <input v-model="recipe.writtenBy" class="input w-full" placeholder="Whose words these are" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-base-content/70">Came from</span>
        <input v-model="recipe.cameFrom" class="input w-full" placeholder="A person, a book, a kitchen" />
      </label>
    </section>

    <!-- Photos -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg font-semibold">Photos</h3>
      <p v-if="(recipe.photos ?? []).length === 0" class="text-sm text-base-content/60">
        A photo is never required. Add one if you like.
      </p>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FileImage
          v-for="photo in recipe.photos"
          :key="photo.id"
          :resource="id"
          :valid-from="entry!.meta.validFrom"
          :file="photo"
          :alt="photo.name"
          class="h-48 w-full rounded-box object-cover"
        />
      </div>
      <input
        type="file"
        accept="image/*"
        multiple
        class="file-input w-full"
        :disabled="busy"
        @change="addPhotos"
      />
    </section>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <form method="dialog" class="flex justify-end">
      <button class="btn btn-ghost" @click="emit('close')">Close</button>
    </form>
  </div>
</template>
