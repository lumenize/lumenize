<script setup lang="ts">
import { ref } from 'vue';
import { client } from '../nebula';
import { ALMANAC_NODE_ID } from '../ontology';
import { SEASONS, SEASON_LABEL, SEASON_STYLE, type Season } from '../seasons';

const props = defineProps<{ season: Season }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const title = ref('');
const season = ref<Season>(props.season);
const imagining = ref('');
const error = ref<string>();
const saving = ref(false);

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — you can change it later.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Recipe',
        nodeId: ALMANAC_NODE_ID,
        value: {
          title: name,
          season: season.value,
          stage: 'imagining',
          imagining: imagining.value.trim() || undefined,
          history: [{ stage: 'imagining', at: new Date() }],
          writtenBy: client.claims.profileId,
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
    <div class="flex flex-col gap-2">
      <label class="text-sm text-base-content/60" for="new-title">What is it?</label>
      <input
        id="new-title"
        v-model="title"
        class="input input-bordered w-full"
        placeholder="Plum cake"
        autocomplete="off"
      />
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/60">Which season does it belong to?</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-sm"
          :class="season === s ? SEASON_STYLE[s].chip : 'btn-ghost'"
          @click="season = s"
        >
          {{ SEASON_LABEL[s] }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <label class="text-sm text-base-content/60" for="new-imagining">A few words, if you have them</label>
      <textarea
        id="new-imagining"
        v-model="imagining"
        class="textarea textarea-bordered w-full"
        rows="3"
        placeholder="A photo I saw somewhere, a smell I remember…"
      ></textarea>
    </div>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

    <div class="flex flex-wrap gap-2 justify-end">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">
        {{ saving ? 'Keeping it…' : 'Keep it' }}
      </button>
    </div>
  </form>
</template>
