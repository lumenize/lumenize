<script setup lang="ts">
import { onUnmounted, ref } from 'vue';
import { client, store } from '../nebula';
import { SEASONS, SEASON_LABEL } from '../almanac';
import type { Season } from '../ontology';

const props = defineProps<{ almanacId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const title = ref('');
const writtenBy = ref('');
const cameFrom = ref('');
const season = ref<Season>('summer');
const ingredientsText = ref('');
const method = ref('');
const error = ref<string>();
const saving = ref(false);

// A photo is invited right here, and never required. It is only uploaded when
// the recipe is written down, so nothing is left behind if the person walks away.
const photoFile = ref<File | null>(null);
const photoPreview = ref<string | null>(null);

function choosePhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  if (photoPreview.value) URL.revokeObjectURL(photoPreview.value);
  photoFile.value = file;
  photoPreview.value = file ? URL.createObjectURL(file) : null;
  input.value = '';
}

function takePhotoAway() {
  if (photoPreview.value) URL.revokeObjectURL(photoPreview.value);
  photoFile.value = null;
  photoPreview.value = null;
}

onUnmounted(() => {
  if (photoPreview.value) URL.revokeObjectURL(photoPreview.value);
});

const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);

async function save() {
  if (!title.value.trim()) {
    error.value = 'A recipe wants a name before it can be written down.';
    return;
  }
  const snap = store.resources.Almanac[props.almanacId];
  if (!snap?.value) {
    error.value = 'Your almanac has not arrived yet — try again in a moment.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  const from = cameFrom.value.trim();
  try {
    let photo;
    if (photoFile.value) {
      photo = await client.resources.files.upload(photoFile.value, { nodeId: snap.meta.nodeId });
    }
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Recipe',
        nodeId: snap.meta.nodeId,
        value: {
          title: title.value.trim(),
          stage: 'imagining',
          history: [{ stage: 'imagining', at: new Date() }],
          writtenBy: writtenBy.value.trim(),
          ...(from ? { cameFrom: from } : {}),
          season: season.value,
          ingredients: lines(ingredientsText.value),
          method: method.value,
          ...(photo ? { photo } : {}),
        },
      },
      [props.almanacId]: {
        op: 'update',
        typeName: 'Almanac',
        value: { ...snap.value, entries: [...snap.value.entries, id] },
      },
    });
    emit('created', id);
    emit('close');
  } catch (err) {
    error.value = (err as Error).message || 'That did not save. Try again?';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card bg-base-100 border border-base-300 p-5 pb-0 flex flex-col gap-4" @submit.prevent="save">
    <h2 class="text-xl">A new recipe</h2>

    <label class="flex flex-col gap-1">
      <span class="text-sm opacity-70">What is it called?</span>
      <input v-model="title" class="input w-full" placeholder="Plum cake" />
    </label>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="text-sm opacity-70">Who wrote it down?</span>
        <input v-model="writtenBy" class="input w-full" placeholder="Your name" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm opacity-70">Where did it come from?</span>
        <input v-model="cameFrom" class="input w-full" placeholder="A person, a cookbook, a café…" />
      </label>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm opacity-70">Which season does it belong to?</span>
      <select v-model="season" class="select w-full">
        <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
      </select>
    </label>

    <label class="flex flex-col gap-1">
      <span class="text-sm opacity-70">Ingredients — one to a line</span>
      <textarea v-model="ingredientsText" class="textarea w-full" rows="3" placeholder="500g plums&#10;200g butter"></textarea>
    </label>

    <label class="flex flex-col gap-1">
      <span class="text-sm opacity-70">Method</span>
      <textarea v-model="method" class="textarea w-full" rows="4" placeholder="However you make it, in your own words."></textarea>
    </label>

    <section class="flex flex-col gap-2">
      <span class="text-sm opacity-70">A photo, if you have one — always invited, never required</span>
      <img
        v-if="photoPreview"
        :src="photoPreview"
        alt="The photo you chose"
        class="h-48 w-full object-cover rounded-box"
      />
      <input type="file" accept="image/*" class="file-input w-full" @change="choosePhoto" />
      <button v-if="photoFile" type="button" class="btn btn-ghost btn-sm self-start" @click="takePhotoAway">
        Take the photo away
      </button>
    </section>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <!-- Kept in view at the bottom of the screen, so the save button is never hunted for. -->
    <div
      class="sticky bottom-0 -mx-5 flex flex-wrap items-center gap-2 rounded-b-box border-t border-base-300 bg-base-100 px-5 py-3"
    >
      <button type="submit" class="btn btn-primary" :disabled="saving">
        {{ saving ? 'Writing it down…' : 'Write it down' }}
      </button>
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
    </div>
  </form>
</template>
