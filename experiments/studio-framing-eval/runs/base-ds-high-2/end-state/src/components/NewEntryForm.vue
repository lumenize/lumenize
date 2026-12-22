<script setup lang="ts">
import { ref, watch } from 'vue';
import { client, store } from '../nebula';
import type { Entry } from '../ontology';
import { SEASON_CHOSEN } from '../seasonColors';
import StageCycle from './StageCycle.vue';
import SeasonIcon from './SeasonIcon.vue';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ created: [id: string]; close: [] }>();

const SEASONS: Entry['season'][] = ['spring', 'summer', 'autumn', 'winter'];

const title = ref('');
const stage = ref<Entry['stage']>('imagining');
const season = ref<Entry['season']>('spring');
const notes = ref('');
const cameFrom = ref('');
const writtenBy = ref(store.lmz.profiles[client.claims.profileId]?.value?.name ?? '');

// The person's own name fills in once their profile arrives, if they have not typed one.
watch(
  () => store.lmz.profiles[client.claims.profileId]?.value?.name,
  (name) => {
    if (name && !writtenBy.value) writtenBy.value = name;
  },
  { immediate: true },
);

const saving = ref(false);
const error = ref<string>();

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'A name helps you find it again.';
    return;
  }
  if (!props.nodeId) {
    error.value = 'Your almanac is not ready yet.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  const firstMoveId = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: props.nodeId,
        value: {
          title: name,
          stage: stage.value,
          season: season.value,
          notes: notes.value,
          writtenBy: writtenBy.value.trim(),
          cameFrom: cameFrom.value.trim(),
        },
      },
      // Where it starts resting, written down like every move after it.
      [firstMoveId]: {
        op: 'create',
        typeName: 'StageMove',
        nodeId: props.nodeId,
        value: { entry: id, stage: stage.value, at: new Date().toISOString() },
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
    <h2 class="text-2xl">Something to keep</h2>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">What is it called?</span>
      <input v-model="title" class="input w-full" placeholder="Grandmother's tomato sauce" />
    </label>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">Which season does it return in?</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-sm capitalize"
          :class="season === s ? SEASON_CHOSEN[s] : 'btn-ghost border border-base-300'"
          @click="season = s"
        >
          <SeasonIcon :season="s" />
          {{ s }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">Where does it rest for now?</span>
      <StageCycle :stage="stage" @change="stage = $event" />
      <p class="text-xs text-base-content/60">
        It can rest anywhere. The cycle turns, and moving back is always fine.
      </p>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">Your notes</span>
      <textarea
        v-model="notes"
        class="textarea min-h-32 w-full"
        placeholder="As much or as little as you like."
      ></textarea>
    </label>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Written by</span>
        <input v-model="writtenBy" class="input w-full" placeholder="Your name" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Where it came from</span>
        <input v-model="cameFrom" class="input w-full" placeholder="Whose hands, which kitchen" />
      </label>
    </div>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">Keep it</button>
    </div>
  </form>
</template>
