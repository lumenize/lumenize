<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import {
  SEASONS, formatDay, seasonDot, seasonName, seasonTint, stageName, stageNoteOf,
  type Stage,
} from '../lib/season';
import StageCircle from './StageCircle.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const recipe = computed(() => entry.value?.value);
/** The name of the person on this page, offered as the placeholder for who wrote it. */
const profileName = computed(() => store.lmz.profiles[client.claims.profileId]?.value?.name ?? '');
const uploading = ref(false);
const photoError = ref<string>();

/** The trail, newest first, so the turning reads back from now. */
const trail = computed(() => [...(recipe.value?.trail ?? [])].reverse());

/** Move the thing to another part of the cycle, and remember when it turned. */
async function moveTo(stage: Stage) {
  const e = entry.value;
  if (!e?.value || e.value.stage === stage) return;
  const next = {
    ...e.value,
    stage,
    trail: [...(e.value.trail ?? []), { stage, at: new Date().toISOString() }],
  };
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Recipe', value: next },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}

async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const e = entry.value;
  if (files.length === 0 || !e?.value) return;
  uploading.value = true;
  photoError.value = undefined;
  try {
    const uploaded = await Promise.all(
      files.map((file) => client.resources.files.upload(file, { nodeId: e.meta.nodeId })),
    );
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: { ...e.value, photos: [...(e.value.photos ?? []), ...uploaded] },
      },
    });
  } catch (err) {
    photoError.value = (err as Error).message;
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function removePhoto(fileId: string) {
  const e = entry.value;
  if (!e?.value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: { ...e.value, photos: (e.value.photos ?? []).filter((p) => p.id !== fileId) },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}
</script>

<template>
  <div v-if="entry?.readError" role="alert" class="alert alert-warning">
    You cannot see this recipe.
  </div>

  <div v-else-if="!recipe" class="flex flex-col gap-4">
    <div class="skeleton h-8 w-48"></div>
    <div class="skeleton h-24 w-full"></div>
    <div class="skeleton h-24 w-full"></div>
  </div>

  <div v-else class="flex flex-col gap-5">
    <div class="flex flex-col gap-2 border-2 rounded-box p-4" :class="seasonTint[recipe.season] ?? 'bg-base-100 border-base-300'">
      <span class="flex items-center gap-2 text-xs uppercase tracking-wide text-base-content/60">
        <span class="inline-block size-2.5 rounded-full" :class="seasonDot[recipe.season] ?? 'bg-base-300'"></span>
        {{ seasonName(recipe.season) }}
      </span>
      <input
        v-model="recipe.title"
        class="input input-ghost w-full font-display text-2xl px-0"
        aria-label="Title"
      />
      <p class="text-sm text-base-content/70">{{ stageNoteOf(recipe.stage) }}</p>
      <!-- Who wrote it and where it came from, in view from the first day, so it can be handed on. -->
      <dl class="flex flex-col gap-1 text-sm border-t border-base-300/60 pt-3">
        <div class="flex flex-wrap gap-x-2">
          <dt class="text-base-content/60">Written down by</dt>
          <dd class="break-words">{{ recipe.writtenBy || '—' }}</dd>
        </div>
        <div class="flex flex-wrap gap-x-2">
          <dt class="text-base-content/60">Came from</dt>
          <dd class="break-words">{{ recipe.cameFrom || '—' }}</dd>
        </div>
      </dl>
    </div>

    <section class="flex flex-col gap-2">
      <h4 class="text-sm uppercase tracking-wide text-base-content/60">Where it rests now</h4>
      <StageCircle :stage="recipe.stage" @move="moveTo" />
      <details v-if="trail.length > 0" class="collapse collapse-arrow bg-base-200/60">
        <summary class="collapse-title text-sm">The turning of the cycle</summary>
        <ul class="collapse-content text-sm flex flex-col gap-1">
          <li v-for="(step, i) in trail" :key="i" class="flex flex-wrap gap-x-2">
            <span class="font-semibold">{{ stageName(step.stage) }}</span>
            <span class="text-base-content/60">{{ formatDay(step.at) }}</span>
          </li>
        </ul>
      </details>
    </section>

    <section class="flex flex-col gap-2">
      <h4 class="text-sm uppercase tracking-wide text-base-content/60">Photos</h4>
      <div v-if="(recipe.photos ?? []).length > 0" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <figure v-for="photo in recipe.photos" :key="photo.id" class="flex flex-col gap-1 min-w-0">
          <FileImage
            :resource="id"
            :valid-from="entry.meta.validFrom"
            :file="photo"
            :alt="photo.name"
            class="h-48 w-full object-cover rounded-box"
          />
          <button type="button" class="btn btn-ghost btn-xs self-start" @click="removePhoto(photo.id)">
            Take it out
          </button>
        </figure>
      </div>
      <p v-else class="text-sm text-base-content/60">No picture yet — and none needed.</p>
      <input
        type="file"
        accept="image/*"
        multiple
        class="file-input w-full"
        :disabled="uploading"
        @change="addPhotos"
      />
      <p v-if="uploading" class="text-sm text-base-content/60">Adding your picture…</p>
      <p v-if="photoError" role="alert" class="text-error text-sm">{{ photoError }}</p>
    </section>

    <section class="flex flex-col gap-4">
      <label class="flex flex-col gap-1">
        <span class="text-sm uppercase tracking-wide text-base-content/60">Which season does it belong to?</span>
        <select v-model="recipe.season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ seasonName(s) }}</option>
        </select>
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm uppercase tracking-wide text-base-content/60">The story of where it came from</span>
        <textarea
          v-model="recipe.story"
          class="textarea w-full"
          rows="3"
          placeholder="Aunt Rose always used windfall plums."
        ></textarea>
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm uppercase tracking-wide text-base-content/60">Ingredients</span>
        <textarea
          v-model="recipe.ingredients"
          class="textarea w-full"
          rows="5"
          placeholder="One for each line, as you would write them."
        ></textarea>
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm uppercase tracking-wide text-base-content/60">How to make it</span>
        <textarea
          v-model="recipe.method"
          class="textarea w-full"
          rows="6"
          placeholder="As you would tell someone at the kitchen table."
        ></textarea>
      </label>
    </section>

    <section class="flex flex-col gap-4">
      <label class="flex flex-col gap-1">
        <span class="text-sm uppercase tracking-wide text-base-content/60">Who wrote it down?</span>
        <input v-model="recipe.writtenBy" class="input w-full" :placeholder="profileName || 'Your name'" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm uppercase tracking-wide text-base-content/60">Where did it come from?</span>
        <input v-model="recipe.cameFrom" class="input w-full" placeholder="Aunt Rose's kitchen" />
      </label>
    </section>

    <form method="dialog" class="modal-action">
      <button class="btn">Close</button>
    </form>
  </div>
</template>
