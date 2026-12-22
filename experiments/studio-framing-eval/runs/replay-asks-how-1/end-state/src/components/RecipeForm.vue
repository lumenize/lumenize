<script setup lang="ts">
import { ref } from 'vue';
import { client, store } from '../nebula';
import {
  ARCHETYPES, ARCHETYPE_LABEL, SEASONS, SEASON_LABEL,
} from '../seasons';
import type { Archetype, Season } from '../ontology';

type StoredFile = {
  id: string; name: string; type: string; size: number;
  display?: { id: string; type: string; size: number };
};

const props = defineProps<{ nodeId: string; almanacId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const title = ref('');
const season = ref<Season>('autumn');
const archetype = ref<Archetype>('gather');
const supporting = ref<Archetype[]>([]);
const serves = ref('');
const writtenBy = ref('');
const cameFrom = ref('');
const notes = ref('');
const photo = ref<StoredFile>();
const uploading = ref(false);
const saving = ref(false);
const error = ref<string>();

function toggleSupporting(a: Archetype) {
  supporting.value = supporting.value.includes(a)
    ? supporting.value.filter((x) => x !== a)
    : [...supporting.value, a];
}

async function pickPhoto(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  uploading.value = true;
  error.value = undefined;
  try {
    photo.value = await client.resources.files.upload(file, { nodeId: props.nodeId });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    uploading.value = false;
  }
}

async function save() {
  const name = title.value.trim();
  if (!name) { error.value = 'Give it a name first.'; return; }
  const almanac = store.resources.Almanac[props.almanacId]?.value;
  if (!almanac) { error.value = 'Your almanac is still arriving. Try again in a moment.'; return; }

  saving.value = true;
  error.value = undefined;
  try {
    const id = crypto.randomUUID();
    const value: Record<string, unknown> = {
      title: name,
      stage: 'imagining',
      season: season.value,
      archetype: archetype.value,
      journey: [{ stage: 'imagining', at: new Date().toISOString() }],
    };
    if (photo.value) value.photo = photo.value;
    if (supporting.value.length) value.supporting = [...supporting.value];
    if (serves.value.trim()) value.serves = serves.value.trim();
    if (writtenBy.value.trim()) value.writtenBy = writtenBy.value.trim();
    if (cameFrom.value.trim()) value.cameFrom = cameFrom.value.trim();
    if (notes.value.trim()) value.notes = notes.value.trim();

    await client.resources.transaction({
      [id]: { op: 'create', typeName: 'Recipe', nodeId: props.nodeId, value },
      [props.almanacId]: {
        op: 'update', typeName: 'Almanac',
        value: { ...almanac, recipes: [...almanac.recipes, id] },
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
  <form class="flex flex-col gap-4" @submit.prevent="save">
    <h2 class="text-2xl">A new recipe</h2>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">What is it called?</span>
      <input v-model="title" class="input w-full" placeholder="Autumn apple tart" />
    </label>

    <div class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">A photo, if you have one</span>
      <input type="file" accept="image/*" class="file-input w-full" @change="pickPhoto" />
      <span v-if="uploading" class="text-sm text-base-content/60">Adding the photo…</span>
      <span v-else-if="photo" class="text-sm text-base-content/60">{{ photo.name }} — added.</span>
    </div>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Season</span>
        <select v-model="season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
        </select>
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Archetype</span>
        <select v-model="archetype" class="select w-full">
          <option v-for="a in ARCHETYPES" :key="a" :value="a">{{ ARCHETYPE_LABEL[a] }}</option>
        </select>
      </label>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">Also a little of… (optional)</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES"
          :key="a"
          type="button"
          :class="['btn btn-sm', supporting.includes(a) ? 'btn-primary' : 'btn-ghost border border-base-300']"
          @click="toggleSupporting(a)"
        >
          {{ ARCHETYPE_LABEL[a] }}
        </button>
      </div>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">How many does it serve? (optional)</span>
      <input v-model="serves" class="input w-full" placeholder="4, or a tableful" />
    </label>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Who wrote it?</span>
        <input v-model="writtenBy" class="input w-full" placeholder="Grandma Rose" />
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Where did it come from?</span>
        <input v-model="cameFrom" class="input w-full" placeholder="the little café in Lyon" />
      </label>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">Notes, if you like</span>
      <textarea v-model="notes" class="textarea w-full" rows="4" placeholder="What you've read, what you tried, what you'd change."></textarea>
    </label>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <div class="flex flex-wrap gap-2 justify-end">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Cancel</button>
      <button type="submit" class="btn btn-primary" :disabled="saving || uploading">
        {{ saving ? 'Saving…' : 'Keep it' }}
      </button>
    </div>
  </form>
</template>
