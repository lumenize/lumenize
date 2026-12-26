<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import { RECIPES_NODE_ID } from '../ontology';
import { go } from '../route';

// No id: a new recipe. An id: that recipe, copied in once as the form opens.
const props = defineProps<{ id?: string }>();

const existing = computed(() => (props.id ? store.resources.Recipe[props.id] : undefined));

const title = ref(existing.value?.value?.title ?? '');
const ingredientsText = ref((existing.value?.value?.ingredients ?? []).join('\n'));
const stepsText = ref((existing.value?.value?.steps ?? []).join('\n'));
const notes = ref(existing.value?.value?.notes ?? '');
const reflections = ref(existing.value?.value?.reflections ?? '');
const people = ref(existing.value?.value?.people ?? '');
const place = ref(existing.value?.value?.place ?? '');
type Photo = { id: string; name: string; type: string; size: number };
const photos = ref<Photo[]>([...(existing.value?.value?.photos ?? [])]);

// The version the fields were copied from, which Save names.
let copiedFrom = existing.value?.meta.validFrom;
const saving = ref(false);
const uploading = ref(false);
const error = ref<string>();

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);

const nodeId = computed(() => existing.value?.meta.nodeId ?? RECIPES_NODE_ID);

async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  if (files.length === 0) return;
  uploading.value = true;
  error.value = undefined;
  try {
    const added = await Promise.all(files.map((file) => client.resources.files.upload(file, { nodeId: nodeId.value })));
    photos.value = [...photos.value, ...added];
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

function removePhoto(photoId: string) {
  photos.value = photos.value.filter((p) => p.id !== photoId);
}

async function save() {
  saving.value = true;
  error.value = undefined;
  const value = {
    title: title.value.trim(),
    ingredients: lines(ingredientsText.value),
    steps: lines(stepsText.value),
    photos: photos.value,
    notes: notes.value.trim(),
    reflections: reflections.value.trim(),
    people: people.value.trim(),
    place: place.value.trim(),
  };
  try {
    if (props.id) {
      await client.resources.transaction({
        [props.id]: { op: 'update', typeName: 'Recipe', ifUnchangedSince: copiedFrom, value },
      });
      go({ editing: false });
    } else {
      const id = crypto.randomUUID();
      await client.resources.transaction({
        [id]: { op: 'create', typeName: 'Recipe', nodeId: RECIPES_NODE_ID, value },
      });
      go({ creating: false, recipe: id });
    }
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card bg-base-100 shadow-sm" @submit.prevent="save">
    <div class="card-body gap-4">
      <h1 class="font-display text-2xl">{{ id ? 'Edit recipe' : 'A new recipe' }}</h1>

      <label class="form-control w-full">
        <span class="label-text">Title</span>
        <input v-model="title" class="input input-bordered w-full" placeholder="Grandma's apple cake" />
      </label>

      <label class="form-control w-full">
        <span class="label-text">Ingredients — one per line</span>
        <textarea v-model="ingredientsText" class="textarea textarea-bordered min-h-32 w-full" rows="6"></textarea>
      </label>

      <label class="form-control w-full">
        <span class="label-text">Steps — one per line</span>
        <textarea v-model="stepsText" class="textarea textarea-bordered min-h-40 w-full" rows="8"></textarea>
      </label>

      <div class="form-control w-full">
        <span class="label-text">Photos</span>
        <input type="file" accept="image/*" multiple class="file-input file-input-bordered w-full" @change="addPhotos" />
        <span v-if="uploading" class="text-sm opacity-70">Adding your photos…</span>
        <div v-if="photos.length" class="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div v-for="photo in photos" :key="photo.id" class="relative">
            <FileImage
              v-if="id"
              :resource="id"
              :valid-from="existing!.meta.validFrom"
              :file="photo"
              :alt="photo.name"
              class="h-32 w-full rounded-box object-cover"
            />
            <div v-else class="flex h-32 w-full items-center justify-center rounded-box bg-base-200 p-2 text-center text-xs break-all">
              {{ photo.name }}
            </div>
            <button
              type="button"
              class="btn btn-circle btn-xs absolute top-1 right-1"
              aria-label="Remove this photo"
              @click="removePhoto(photo.id)"
            >
              ✕
            </button>
          </div>
        </div>
      </div>

      <label class="form-control w-full">
        <span class="label-text">My notes</span>
        <textarea v-model="notes" class="textarea textarea-bordered w-full" rows="3"></textarea>
      </label>

      <label class="form-control w-full">
        <span class="label-text">Reflections</span>
        <textarea v-model="reflections" class="textarea textarea-bordered w-full" rows="3"></textarea>
      </label>

      <div class="grid gap-4 sm:grid-cols-2">
        <label class="form-control w-full">
          <span class="label-text">People I cooked it with</span>
          <input v-model="people" class="input input-bordered w-full" />
        </label>
        <label class="form-control w-full">
          <span class="label-text">Place</span>
          <input v-model="place" class="input input-bordered w-full" />
        </label>
      </div>

      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

      <div class="card-actions flex-wrap justify-end gap-2">
        <button type="button" class="btn btn-ghost" @click="id ? go({ editing: false }) : go({ creating: false })">
          Cancel
        </button>
        <button type="submit" class="btn btn-primary" :disabled="saving || uploading">
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </div>
  </form>
</template>
