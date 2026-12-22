<script setup lang="ts">
import { ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client } from '../nebula';
import { SEASONS, STAGES, seasonOfToday, type Season, type Stage } from '../almanac';
import { useHemisphere } from '../hemisphere';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const hemisphere = useHemisphere();
const title = ref('');
const season = ref<Season>(seasonOfToday(hemisphere.value));
const stage = ref<Stage>('imagining');
const cameFrom = ref('');
const saving = ref(false);
const error = ref<string | null>(null);

async function keepIt() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — even one word will do.';
    return;
  }
  saving.value = true;
  error.value = null;
  const id = crypto.randomUUID();
  const from = cameFrom.value.trim();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: props.nodeId,
        value: {
          title: name,
          season: season.value,
          stage: stage.value,
          writtenBy: client.claims.profileId,
          journey: [{ stage: stage.value, at: new Date() }],
          ...(from ? { cameFrom: from } : {}),
        },
      },
    });
    emit('created', id);
  } catch {
    error.value = 'That did not save. Try once more?';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box max-w-xl">
      <h3 class="text-2xl">A new entry</h3>
      <p class="mt-1 text-sm text-base-content/70">
        Only a name is needed. The rest can come later, or never.
      </p>

      <form class="mt-5 flex flex-col gap-5" @submit.prevent="keepIt">
        <label class="block">
          <span class="mb-1 block text-xs uppercase tracking-wide text-base-content/50">What is it called?</span>
          <input
            v-model="title"
            class="input input-bordered w-full"
            placeholder="Grandma Rose's tomato sauce"
            autocomplete="off"
          />
        </label>

        <div>
          <span class="mb-2 block text-xs uppercase tracking-wide text-base-content/50">The season it belongs to</span>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="s in SEASONS"
              :key="s.key"
              type="button"
              class="btn btn-sm"
              :class="season === s.key ? 'btn-primary' : 'btn-ghost'"
              @click="season = s.key"
            >
              {{ s.label }}
            </button>
          </div>
        </div>

        <div>
          <span class="mb-2 block text-xs uppercase tracking-wide text-base-content/50">Where it rests for now</span>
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

        <label class="block">
          <span class="mb-1 block text-xs uppercase tracking-wide text-base-content/50">Where it came from</span>
          <input
            v-model="cameFrom"
            class="input input-bordered w-full"
            placeholder="Grandma Rose's kitchen"
            autocomplete="off"
          />
        </label>

        <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

        <div class="modal-action">
          <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? 'Keeping it…' : 'Keep it in the notebook' }}
          </button>
        </div>
      </form>
    </div>
  </Modal>
</template>
