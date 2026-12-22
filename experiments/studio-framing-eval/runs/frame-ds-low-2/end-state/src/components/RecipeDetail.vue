<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import { SEASONS, SEASON_BG, SEASON_LABEL, STAGES, formatDay, nextStage, prevStage } from '../almanac';
import type { Season, Stage } from '../ontology';

const props = defineProps<{ id: string; almanacId: string }>();
const emit = defineEmits<{ close: [] }>();

const snap = computed(() => store.resources.Recipe[props.id]);
const recipe = computed(() => snap.value?.value);

const error = ref<string>();
const confirmingDelete = ref(false);

const ingredientsText = computed({
  get: () => (recipe.value?.ingredients ?? []).join('\n'),
  set: (text: string) => {
    const s = snap.value;
    if (s?.value) s.value.ingredients = text.split('\n');
  },
});

async function moveTo(stage: Stage) {
  const s = snap.value;
  if (!s?.value || s.value.stage === stage) return;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: { ...s.value, stage, history: [...s.value.history, { stage, at: new Date() }] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message || 'That did not save. Try again?';
  }
}

async function addPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const s = snap.value;
  if (!file || !s?.value) return;
  error.value = undefined;
  try {
    const uploaded = await client.resources.files.upload(file, { nodeId: s.meta.nodeId });
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...s.value, photo: uploaded } },
    });
  } catch (err) {
    error.value = (err as Error).message || 'That picture did not save. Try again?';
  } finally {
    input.value = '';
  }
}

async function removePhoto() {
  const s = snap.value;
  if (!s?.value) return;
  const { photo: _drop, ...rest } = s.value;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Recipe', value: rest },
    });
  } catch (err) {
    error.value = (err as Error).message || 'That did not save. Try again?';
  }
}

async function deleteRecipe() {
  const almanac = store.resources.Almanac[props.almanacId];
  if (!almanac?.value) return;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'delete', typeName: 'Recipe' },
      [props.almanacId]: {
        op: 'update',
        typeName: 'Almanac',
        value: { ...almanac.value, entries: almanac.value.entries.filter((e) => e !== props.id) },
      },
    });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message || 'That did not delete. Try again?';
  }
}

const historyNewestFirst = computed(() => [...(recipe.value?.history ?? [])].reverse());
</script>

<template>
  <div v-if="snap?.readError" role="alert" class="alert alert-warning">
    {{ snap.readError.message }}
  </div>
  <div v-else-if="!recipe" class="skeleton h-64 w-full"></div>
  <article v-else class="flex flex-col gap-6">
    <button class="btn btn-ghost btn-sm self-start" @click="emit('close')">← Back to the almanac</button>

    <header :class="[SEASON_BG[recipe.season], 'rounded-box p-5 sm:p-7 flex flex-col gap-3']">
      <h1 class="text-3xl sm:text-4xl">{{ recipe.title }}</h1>
      <p class="text-sm">
        <span class="font-semibold">{{ recipe.writtenBy || 'Someone' }}</span>
        <span v-if="recipe.cameFrom"> · from {{ recipe.cameFrom }}</span>
        <span> · {{ SEASON_LABEL[recipe.season] }}</span>
      </p>
    </header>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl">Where it is on the circle</h2>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="stage in STAGES"
          :key="stage"
          class="btn btn-sm"
          :class="recipe.stage === stage ? 'btn-primary' : 'btn-ghost border border-base-300'"
          @click="moveTo(stage)"
        >
          {{ stage }}
        </button>
      </div>
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-sm" @click="moveTo(nextStage(recipe.stage))">
          Turn the circle on to {{ nextStage(recipe.stage) }}
        </button>
        <button class="btn btn-sm btn-ghost" @click="moveTo(prevStage(recipe.stage))">
          Back a step to {{ prevStage(recipe.stage) }}
        </button>
      </div>
      <p class="text-sm opacity-70">It is only ever in one stage at a time, and nothing here is ever finished.</p>
    </section>

    <section class="flex flex-col gap-2">
      <h2 class="text-xl">When it moved</h2>
      <ol class="flex flex-col gap-1 text-sm">
        <li v-for="(move, i) in historyNewestFirst" :key="i" class="flex gap-2">
          <span class="opacity-60">{{ formatDay(move.at) }}</span>
          <span>{{ move.stage }}</span>
        </li>
      </ol>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl">A photo</h2>
      <FileImage
        v-if="recipe.photo && snap"
        :resource="id"
        :valid-from="snap.meta.validFrom"
        :file="recipe.photo"
        :alt="recipe.title"
        class="h-64 w-full object-cover rounded-box"
      />
      <input type="file" accept="image/*" class="file-input w-full" @change="addPhoto" />
      <button v-if="recipe.photo" class="btn btn-ghost btn-sm self-start" @click="removePhoto">Take the photo away</button>
      <p class="text-sm opacity-70">A photo is always invited and never required.</p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl">Ingredients</h2>
      <textarea v-model="ingredientsText" class="textarea w-full" rows="4" placeholder="One to a line"></textarea>
      <ul v-if="recipe.ingredients.filter((i) => i.trim()).length" class="list-disc pl-6 text-sm">
        <li v-for="(item, i) in recipe.ingredients.filter((i) => i.trim())" :key="i">{{ item }}</li>
      </ul>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl">Method</h2>
      <textarea v-model="recipe.method" class="textarea w-full" rows="6" placeholder="In your own words."></textarea>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl">Where it came from</h2>
      <input v-model="recipe.cameFrom" class="input w-full" placeholder="A person, a cookbook, a website, a café on a trip…" />
      <label class="flex flex-col gap-1">
        <span class="text-sm opacity-70">Which season does it belong to?</span>
        <select v-model="recipe.season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm opacity-70">Who wrote it down?</span>
        <input v-model="recipe.writtenBy" class="input w-full" />
      </label>
    </section>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <section class="border-t border-base-300 pt-4">
      <button v-if="!confirmingDelete" class="btn btn-ghost btn-sm" @click="confirmingDelete = true">
        Take this recipe out of the almanac
      </button>
      <div v-else class="flex flex-wrap items-center gap-2">
        <span class="text-sm">Take “{{ recipe.title }}” out of your almanac?</span>
        <button class="btn btn-error btn-sm" @click="deleteRecipe">Yes, take it out</button>
        <button class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
      </div>
    </section>
  </article>
</template>
