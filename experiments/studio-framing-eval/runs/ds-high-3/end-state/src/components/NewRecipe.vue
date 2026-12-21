<script setup lang="ts">
import { ref } from 'vue';
import { client, store } from '../nebula';
import { STAGES, SEASONS } from '../stages';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: [] }>();

const title = ref('');
const stage = ref<string>('imagining');
const season = ref('');
const notes = ref('');
const cameFrom = ref('');
// Whoever is writing this down, by the name they go by here.
const writtenBy = ref(store.lmz.profiles[client.claims.profileId]?.value?.name ?? '');
const error = ref<string>();
const saving = ref(false);

async function write() {
  const t = title.value.trim();
  if (!t) {
    error.value = 'A title, even a few words, is all it needs.';
    return;
  }
  error.value = undefined;
  saving.value = true;
  const id = crypto.randomUUID();
  const value: Record<string, unknown> = { title: t, stage: stage.value };
  if (notes.value.trim()) value.notes = notes.value.trim();
  if (season.value) value.season = season.value;
  if (cameFrom.value.trim()) value.cameFrom = cameFrom.value.trim();
  if (writtenBy.value.trim()) value.writtenBy = writtenBy.value.trim();
  try {
    await client.resources.transaction({
      [id]: { op: 'create', typeName: 'Recipe', nodeId: props.nodeId, value },
    });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="flex items-start justify-between gap-3">
    <h3 class="text-xl font-semibold">A new recipe</h3>
    <form method="dialog">
      <button class="btn btn-sm btn-ghost">Close</button>
    </form>
  </div>

  <form class="flex flex-col gap-4 mt-4" @submit.prevent="write">
    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/60">Title</span>
      <input v-model="title" class="input w-full" placeholder="Grandma's plum cake" />
    </label>

    <div class="flex flex-col gap-1">
      <span class="text-sm text-base-content/60">Where it rests just now</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in STAGES"
          :key="s.key"
          type="button"
          class="btn btn-sm"
          :class="stage === s.key ? 'btn-primary' : 'btn-ghost'"
          @click="stage = s.key"
        >
          {{ s.label }}
        </button>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">Season</span>
        <select v-model="season" class="select w-full">
          <option value="">any season</option>
          <option v-for="s in SEASONS" :key="s.key" :value="s.key">{{ s.label }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">Written by</span>
        <input v-model="writtenBy" class="input w-full" />
      </label>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/60">Came from</span>
      <input v-model="cameFrom" class="input w-full" placeholder="a person, a kitchen, a book" />
    </label>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/60">Notes</span>
      <textarea v-model="notes" class="textarea w-full min-h-32" rows="4" placeholder="How it goes, what to remember."></textarea>
    </label>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <div class="flex flex-wrap gap-2 justify-end">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">Write it down</button>
    </div>
  </form>
</template>
