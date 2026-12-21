<script setup lang="ts">
import { computed, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client } from '../nebula';
import { ACTIVE_KINDS, SEASONS, STAGES, currentSeason, kindLabel, type Kind, type Season, type Stage } from '../almanac';

/* The almanac this entry is written into — the node the page has open. */
const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: [] }>();

const title = ref('');
const kind = ref<Kind>('recipe');
const stage = ref<Stage>('imagining');
const season = ref<Season>(currentSeason());
const year = ref(new Date().getFullYear());
const notes = ref('');
const saving = ref(false);
const error = ref<string>();

const years = computed(() => {
  const now = new Date().getFullYear();
  return [now - 2, now - 1, now, now + 1, now + 2];
});

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — it can be a small one.';
    return;
  }
  saving.value = true;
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
          stage: stage.value,
          season: season.value,
          year: year.value,
          /* Who wrote it down, from the start — so it can be handed on later. */
          writtenBy: client.claims.profileId,
          notes: notes.value,
        },
      },
    });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message || 'Could not write it down just now.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box max-w-xl">
      <h3 class="text-xl mb-1">Something new</h3>
      <p class="text-sm text-base-content/60 mb-5">It can start as just a name. It will grow on its own.</p>

      <form class="flex flex-col gap-4" @submit.prevent="save">
        <label class="flex flex-col gap-2">
          <span class="text-xs uppercase tracking-wide text-base-content/50">Name</span>
          <input
            v-model="title"
            class="input input-bordered w-full"
            placeholder="A soup, a cake, a way with beans…"
            autofocus
          />
        </label>

        <div class="flex flex-wrap gap-3">
          <label class="flex flex-col gap-1 min-w-32 flex-1">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Kind</span>
            <select v-model="kind" class="select select-bordered w-full">
              <option v-for="k in ACTIVE_KINDS" :key="k" :value="k">{{ kindLabel(k) }}</option>
            </select>
          </label>

          <label class="flex flex-col gap-1 min-w-32 flex-1">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Where it stands</span>
            <select v-model="stage" class="select select-bordered w-full">
              <option v-for="s in STAGES" :key="s.key" :value="s.key">{{ s.label }}</option>
            </select>
          </label>
        </div>

        <div class="flex flex-wrap gap-3">
          <label class="flex flex-col gap-1 min-w-32 flex-1">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Season</span>
            <select v-model="season" class="select select-bordered w-full">
              <option v-for="s in SEASONS" :key="s.key" :value="s.key">{{ s.label }}</option>
            </select>
          </label>

          <label class="flex flex-col gap-1 min-w-24 flex-1">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Year</span>
            <select v-model.number="year" class="select select-bordered w-full">
              <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
            </select>
          </label>
        </div>

        <label class="flex flex-col gap-2">
          <span class="text-xs uppercase tracking-wide text-base-content/50">Notes</span>
          <textarea
            v-model="notes"
            class="textarea textarea-bordered w-full min-h-24 leading-relaxed"
            placeholder="Anything you already know about it…"
          ></textarea>
        </label>

        <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

        <div class="modal-action">
          <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? 'Writing…' : 'Write it down' }}
          </button>
        </div>
      </form>
    </div>
  </Modal>
</template>
