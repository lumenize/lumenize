<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { client, store } from '../nebula';
import { plain } from '../plain';
import ImagePlus from '~icons/lucide/image-plus';

/**
 * A photo is an invitation, never a requirement: any entry or plan may carry one,
 * whatever stage it rests in, and one with no photo is complete.
 */
const props = defineProps<{ typeName: 'Entry' | 'Plan'; id: string }>();

/** What the platform keeps for a stored picture. */
type StoredFile = { id: string; name: string; type: string; size: number };

const snap = computed(() => (store.resources as any)[props.typeName]?.[props.id]);
const photo = computed(() => snap.value?.value?.photo as StoredFile | undefined);

const url = ref<string>();
const busy = ref(false);
const error = ref<string>();

watch(
  photo,
  async (file) => {
    url.value = undefined;
    if (!file) return;
    try {
      const answer = await client.resources.files.url(props.id, file);
      url.value = typeof answer === 'string' ? answer : undefined;
    } catch {
      url.value = undefined;
    }
  },
  { immediate: true },
);

const fileInput = ref<HTMLInputElement | null>(null);

function choose() {
  error.value = undefined;
  fileInput.value?.click();
}

/** Write the photo into this entry or plan, keeping every other field as it stands. */
async function writePhoto(file: StoredFile | undefined) {
  const current = snap.value?.value;
  const nodeId = snap.value?.meta?.nodeId;
  if (!current || !nodeId) return;
  const value = plain(current) as Record<string, unknown>;
  if (file) value.photo = file;
  else delete value.photo;
  await client.resources.transaction({
    [props.id]: { op: 'update', typeName: props.typeName, value },
  });
}

async function picked(event: Event) {
  const input = event.target as HTMLInputElement;
  const chosen = input.files?.[0];
  input.value = '';
  if (!chosen || busy.value) return;
  const nodeId = snap.value?.meta?.nodeId;
  if (!nodeId) return;
  busy.value = true;
  error.value = undefined;
  try {
    const uploaded = await client.resources.files.upload(chosen, { nodeId });
    await writePhoto(uploaded as StoredFile);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function removePhoto() {
  if (busy.value) return;
  busy.value = true;
  error.value = undefined;
  try {
    await writePhoto(undefined);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-base-content/60 text-sm">A photo, if you'd like one</p>

    <template v-if="photo">
      <img
        v-if="url"
        :src="url"
        alt="A photo kept with this"
        class="rounded-box border border-base-300 max-h-72 w-full object-cover"
      />
      <div v-else class="skeleton h-32 rounded-box"></div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-sm btn-ghost" :disabled="busy" @click="choose">
          Choose another
        </button>
        <button type="button" class="btn btn-sm btn-ghost" :disabled="busy" @click="removePhoto">
          Remove the photo
        </button>
      </div>
    </template>

    <button v-else type="button" class="btn btn-sm btn-outline self-start" :disabled="busy" @click="choose">
      <ImagePlus class="size-4" />
      Add a photo
    </button>

    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      class="hidden"
      aria-label="Choose a photo"
      @change="picked"
    />

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
  </div>
</template>
