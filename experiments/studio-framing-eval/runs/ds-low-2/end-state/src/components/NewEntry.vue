<script setup lang="ts">
// Starting a new entry. A title and a shelf is all it asks — the rest can be filled in
// later, whenever it comes.
import { ref } from 'vue';
import { client } from '../nebula';
import { ALMANAC_NODE_ID } from '../ontology';
import { STAGES, SEASONS, KINDS } from '../almanac';

const emit = defineEmits<{ close: [] }>();

const title = ref('');
const kind = ref<string>('recipe');
const stage = ref<string>('imagining');
const season = ref<string>('');
const saving = ref(false);
const error = ref<string | null>(null);

async function create() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — even a small one.';
    return;
  }
  saving.value = true;
  error.value = null;
  try {
    await client.resources.transaction({
      [crypto.randomUUID()]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: ALMANAC_NODE_ID,
        value: {
          title: name,
          kind: kind.value,
          stage: stage.value,
          ...(season.value ? { season: season.value } : {}),
        },
      },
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
  <div class="modal-box max-w-lg">
    <h3 class="font-display text-2xl mb-1">Something new</h3>
    <p class="text-base-content/60 text-sm mb-4">It doesn't have to be finished. A name is enough to begin.</p>

    <form class="flex flex-col gap-4" @submit.prevent="create">
      <label class="flex flex-col gap-1">
        <span class="text-xs uppercase tracking-wide text-base-content/50">What is it?</span>
        <input
          v-model="title"
          class="input input-lg w-full"
          placeholder="Sourdough, the fig tree, the walk to the lighthouse…"
          autofocus
        />
      </label>

      <div class="flex flex-col gap-3 sm:flex-row">
        <label class="flex flex-col gap-1 flex-1 min-w-0">
          <span class="text-xs uppercase tracking-wide text-base-content/50">Kind</span>
          <select v-model="kind" class="select w-full">
            <option v-for="k in KINDS" :key="k.id" :value="k.id">{{ k.label }}</option>
          </select>
        </label>
        <label class="flex flex-col gap-1 flex-1 min-w-0">
          <span class="text-xs uppercase tracking-wide text-base-content/50">Stage of the cycle</span>
          <select v-model="stage" class="select w-full">
            <option v-for="s in STAGES" :key="s.id" :value="s.id">{{ s.label }}</option>
          </select>
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-xs uppercase tracking-wide text-base-content/50">Season</span>
        <select v-model="season" class="select w-full">
          <option value="">Not tied to one</option>
          <option v-for="s in SEASONS" :key="s.id" :value="s.id">{{ s.label }}</option>
        </select>
      </label>

      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

      <div class="modal-action">
        <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">
          {{ saving ? 'Adding…' : 'Add it' }}
        </button>
      </div>
    </form>
  </div>
</template>
