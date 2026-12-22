<script setup lang="ts">
import { ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from '../nebula';
import { SEASONS, SEASON_LABEL, STAGES, STAGE_LABEL, seasonOf, yearChoices } from '../almanac';
import type { Season, Stage } from '../almanac';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const today = new Date();
const title = ref('');
const stage = ref<Stage>('imagining');
const season = ref<Season>(seasonOf(today));
const year = ref(today.getFullYear());
const notes = ref('');
const saving = ref(false);
const error = ref<string>();

const years = yearChoices(today.getFullYear());

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Plan',
        nodeId: props.nodeId,
        value: {
          title: name,
          stage: stage.value,
          season: season.value,
          year: year.value,
          notes: notes.value.trim() || undefined,
          stageHistory: [{ stage: stage.value, at: new Date().toISOString() }],
        },
      },
    });
    emit('created', id);
  } catch (err) {
    error.value = (err as Error).message || 'Could not save that just now.';
    store.lmz.toasts.push({ message: 'Could not save that plan.', color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <form class="modal-box max-w-xl" @submit.prevent="save">
      <h3 class="font-display text-xl mb-1">A new plan</h3>
      <p class="text-sm text-base-content/60 mb-4">
        An occasion — a dinner, a birthday, a long weekend. The recipes and the lists come next.
      </p>

      <div class="flex flex-col gap-3">
        <label class="form-control w-full">
          <span class="label-text text-sm">What is the occasion?</span>
          <input v-model="title" class="input input-bordered w-full" placeholder="Thanksgiving" />
        </label>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="form-control w-full">
            <span class="label-text text-sm">Where it is</span>
            <select v-model="stage" class="select select-bordered w-full">
              <option v-for="s in STAGES" :key="s" :value="s">{{ STAGE_LABEL[s] }}</option>
            </select>
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Season</span>
            <select v-model="season" class="select select-bordered w-full">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
          </label>
        </div>

        <label class="form-control w-full">
          <span class="label-text text-sm">Year</span>
          <select v-model.number="year" class="select select-bordered w-full">
            <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
          </select>
        </label>

        <label class="form-control w-full">
          <span class="label-text text-sm">Notes</span>
          <textarea
            v-model="notes"
            class="textarea textarea-bordered w-full min-h-24"
            placeholder="Whatever you want to remember about it."
          ></textarea>
        </label>

        <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
      </div>

      <div class="modal-action">
        <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">
          {{ saving ? 'Saving…' : 'Write it down' }}
        </button>
      </div>
    </form>
  </Modal>
</template>
