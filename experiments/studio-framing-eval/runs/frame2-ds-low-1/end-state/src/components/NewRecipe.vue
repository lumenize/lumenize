<script setup lang="ts">
import { ref } from 'vue';
import { client } from '../nebula';
import { ARCHETYPES, SEASONS, SEASON_BG, cap, currentSeason } from '../labels';
import type { Archetype, Season } from '../ontology';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const title = ref('');
const author = ref('');
const from = ref('');
const notes = ref('');
const season = ref<Season>(currentSeason());
const archetype = ref<Archetype>('dream');
const photoFile = ref<File | null>(null);
const saving = ref(false);
const error = ref<string | null>(null);

function pickPhoto(event: Event) {
  photoFile.value = (event.target as HTMLInputElement).files?.[0] ?? null;
}

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — even a few words will do.';
    return;
  }
  saving.value = true;
  error.value = null;
  try {
    const photo = photoFile.value
      ? await client.resources.files.upload(photoFile.value, { nodeId: props.nodeId })
      : undefined;

    const id = crypto.randomUUID();
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Recipe',
        nodeId: props.nodeId,
        value: {
          title: name,
          season: season.value,
          archetype: archetype.value,
          stage: 'imagining',
          moves: [{ stage: 'imagining', at: new Date() }],
          ...(photo ? { photo } : {}),
          ...(author.value.trim() ? { author: author.value.trim() } : {}),
          ...(from.value.trim() ? { from: from.value.trim() } : {}),
          ...(notes.value.trim() ? { notes: notes.value.trim() } : {}),
        },
      },
    });
    emit('created', id);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-5" @submit.prevent="save">
    <div class="flex flex-col gap-1">
      <label class="text-sm text-base-content/70" for="new-title">What is it called?</label>
      <input
        id="new-title"
        v-model="title"
        class="input input-lg w-full font-display"
        placeholder="Autumn apple tart"
        autocomplete="off"
      />
    </div>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div class="flex flex-col gap-1">
        <label class="text-sm text-base-content/70" for="new-author">Whose hands wrote it down?</label>
        <input id="new-author" v-model="author" class="input w-full" placeholder="Grandma Rose" autocomplete="off" />
      </div>
      <div class="flex flex-col gap-1">
        <label class="text-sm text-base-content/70" for="new-from">Where did it come from?</label>
        <input
          id="new-from"
          v-model="from"
          class="input w-full"
          placeholder="the little café in Lyon"
          autocomplete="off"
        />
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">Which season does it belong to?</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          :class="['btn btn-sm', season === s ? 'btn-primary' : 'btn-ghost border border-base-300']"
          @click="season = s"
        >
          <span :class="['inline-block size-2.5 rounded-full', SEASON_BG[s]]"></span>
          {{ cap(s) }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">What kind of thing is it?</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES"
          :key="a"
          type="button"
          :class="['btn btn-sm', archetype === a ? 'btn-primary' : 'btn-ghost border border-base-300']"
          @click="archetype = a"
        >
          {{ cap(a) }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-1">
      <label class="text-sm text-base-content/70" for="new-notes">A few notes, if you like</label>
      <textarea
        id="new-notes"
        v-model="notes"
        class="textarea w-full"
        rows="3"
        placeholder="What caught your eye about it?"
      ></textarea>
    </div>

    <div class="flex flex-col gap-1">
      <label class="text-sm text-base-content/70" for="new-photo">A photo, if you have one</label>
      <input id="new-photo" type="file" accept="image/*" class="file-input w-full" @change="pickPhoto" />
    </div>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">
        {{ saving ? 'Writing it down…' : 'Write it down' }}
      </button>
    </div>
  </form>
</template>
