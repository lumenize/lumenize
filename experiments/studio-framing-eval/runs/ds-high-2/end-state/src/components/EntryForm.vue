<script setup lang="ts">
import { ref } from 'vue';
import { client } from '../nebula';
import { STAGES, STAGE_LABEL, KINDS, KIND_LABEL, SEASONS, SEASON_LABEL } from '../words';
import type { Stage, Kind, Season } from '../words';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: [] }>();

const title = ref('');
const kind = ref<Kind>('recipe');
const season = ref<Season>('spring');
const stage = ref<Stage>('imagining');
const notes = ref('');
const busy = ref(false);
const error = ref<string>();

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — even one word will do.';
    return;
  }
  busy.value = true;
  error.value = undefined;
  try {
    const id = crypto.randomUUID();
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: props.nodeId,
        value: {
          title: name,
          kind: kind.value,
          season: season.value,
          stage: stage.value,
          notes: notes.value,
          trail: [{ stage: stage.value, at: new Date() }],
        },
      },
    });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="modal-box max-w-xl">
    <h3 class="font-display text-xl text-primary mb-4">A new entry</h3>

    <form class="flex flex-col gap-4" @submit.prevent="save">
      <label class="form-control">
        <span class="label-text text-base-content/60 text-sm mb-1">What is it?</span>
        <input
          v-model="title"
          class="input w-full"
          placeholder="Sourdough, the fig tree, a walk along the ridge…"
          autofocus
        />
      </label>

      <div class="flex flex-col sm:flex-row gap-3">
        <label class="form-control flex-1 min-w-0">
          <span class="label-text text-base-content/60 text-sm mb-1">Kind</span>
          <select v-model="kind" class="select w-full">
            <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
          </select>
        </label>
        <label class="form-control flex-1 min-w-0">
          <span class="label-text text-base-content/60 text-sm mb-1">Season</span>
          <select v-model="season" class="select w-full">
            <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
          </select>
        </label>
      </div>

      <label class="form-control">
        <span class="label-text text-base-content/60 text-sm mb-1">Where it starts in the cycle</span>
        <select v-model="stage" class="select w-full">
          <option v-for="s in STAGES" :key="s" :value="s">{{ STAGE_LABEL[s] }}</option>
        </select>
      </label>

      <label class="form-control">
        <span class="label-text text-base-content/60 text-sm mb-1">Notes</span>
        <textarea
          v-model="notes"
          class="textarea textarea-bordered w-full min-h-24"
          placeholder="Anything you want to remember about it…"
        ></textarea>
      </label>

      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

      <div class="modal-action">
        <button type="submit" class="btn btn-primary" :disabled="busy">Keep it</button>
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="emit('close')">Cancel</button>
      </div>
    </form>
  </div>
</template>
