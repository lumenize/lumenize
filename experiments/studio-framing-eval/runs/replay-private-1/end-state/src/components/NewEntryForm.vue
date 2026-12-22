<script setup lang="ts">
import { computed, ref } from 'vue';
import { client } from '../nebula';
import {
  ARCHETYPES, ARCHETYPE_LABEL, SEASONS, SEASON_LABEL, hemisphere, myAlmanacNodeId,
  seasonOf, type Archetype, type Season,
} from '../almanac';

const emit = defineEmits<{ close: []; created: [id: string] }>();

const now = new Date();
const title = ref('');
const season = ref<Season>(seasonOf(now, hemisphere.value));
const archetype = ref<Archetype>('dream');
const author = ref('');
const source = ref('');
const error = ref<string>();
const saving = ref(false);

const nodeId = computed(() => myAlmanacNodeId.value ?? null);

async function create() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name and it can begin.';
    return;
  }
  const node = nodeId.value;
  if (!node) {
    error.value = 'Your almanac is not ready yet. Try again in a moment.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: node,
        value: {
          title: name,
          stage: 'imagining',
          season: season.value,
          archetype: archetype.value,
          author: author.value.trim() || undefined,
          source: source.value.trim() || undefined,
          moves: [{ stage: 'imagining', at: new Date() }],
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
  <form class="flex flex-col gap-4" @submit.prevent="create">
    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">What is it?</span>
      <input v-model="title" class="input w-full" placeholder="Grandma's plum cake" autofocus />
    </label>

    <div class="flex flex-col gap-4 sm:flex-row">
      <label class="flex min-w-0 flex-1 flex-col gap-1">
        <span class="text-sm text-base-content/70">Season</span>
        <select v-model="season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
        </select>
        <span class="text-xs text-base-content/50">
          Starts at the season it is now. Change it to whenever it belongs.
        </span>
      </label>

      <label class="flex min-w-0 flex-1 flex-col gap-1">
        <span class="text-sm text-base-content/70">Spirit</span>
        <select v-model="archetype" class="select w-full">
          <option v-for="a in ARCHETYPES" :key="a" :value="a">{{ ARCHETYPE_LABEL[a] }}</option>
        </select>
      </label>
    </div>

    <div class="flex flex-col gap-4 sm:flex-row">
      <label class="flex min-w-0 flex-1 flex-col gap-1">
        <span class="text-sm text-base-content/70">Who wrote it</span>
        <input v-model="author" class="input w-full" placeholder="Grandma" />
      </label>
      <label class="flex min-w-0 flex-1 flex-col gap-1">
        <span class="text-sm text-base-content/70">Where it came from</span>
        <input v-model="source" class="input w-full" placeholder="Her recipe tin" />
      </label>
    </div>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Cancel</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">
        {{ saving ? 'Saving…' : 'Begin' }}
      </button>
    </div>
  </form>
</template>
