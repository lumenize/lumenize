<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import { SEASONS, SEASON_LABEL, STAGE_LABEL } from '../almanac';
import type { Season } from '../ontology';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

/** The season it is right now, so a new recipe starts where the year is. */
function seasonNow(): Season {
  const month = new Date().getMonth();
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

const title = ref('');
const season = ref<Season>(seasonNow());
const cameFrom = ref('');
const fromWhom = ref('');
const notes = ref('');
const saving = ref(false);
const error = ref('');

const myName = computed(() => {
  const profile = store.lmz.profiles[client.claims.profileId]?.value;
  return profile?.name ?? profile?.nickname ?? '';
});

/** The name to write this recipe down under. Every entry remembers who wrote it, so
 *  when the profile has not arrived yet, wait for it rather than leave it blank. */
async function nameToWrite(): Promise<string> {
  if (myName.value) return myName.value;
  try {
    const sub = client.subscribeProfile(client.claims.profileId);
    const snap = await sub.snapshot;
    sub[Symbol.dispose]();
    const value = snap?.value as { name?: string; nickname?: string } | undefined;
    return value?.name ?? value?.nickname ?? '';
  } catch {
    return '';
  }
}

async function save() {
  const clean = title.value.trim();
  if (!clean) {
    error.value = 'Give it a name first — whatever you would call it.';
    return;
  }
  saving.value = true;
  error.value = '';

  const value: Record<string, unknown> = {
    title: clean,
    season: season.value,
    stage: 'imagining',
    journey: [{ stage: 'imagining', season: season.value }],
  };
  if (cameFrom.value.trim()) value.cameFrom = cameFrom.value.trim();
  if (fromWhom.value.trim()) value.fromWhom = fromWhom.value.trim();
  if (notes.value.trim()) value.notes = notes.value.trim();
  const writtenBy = await nameToWrite();
  if (writtenBy) value.writtenBy = writtenBy;

  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: { op: 'create', typeName: 'Recipe', nodeId: props.nodeId, value },
    });
    emit('created', id);
  } catch (err) {
    error.value = (err as Error).message || 'That could not be saved just now. Try again?';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="modal-box max-w-xl">
    <h3 class="mb-4 text-2xl font-semibold">Begin a recipe</h3>

    <form class="flex flex-col gap-4" @submit.prevent="save">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Title</span>
        <input v-model="title" class="input w-full" placeholder="Grandma's apple cake" />
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Season</span>
        <select v-model="season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
        </select>
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">From whom</span>
        <input v-model="fromWhom" class="input w-full" placeholder="Grandma, an aunt, a friend…" />
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Where it came from</span>
        <input v-model="cameFrom" class="input w-full" placeholder="Grandma's kitchen, a friend, a book…" />
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Notes</span>
        <textarea v-model="notes" class="textarea min-h-24 w-full" placeholder="Anything worth remembering."></textarea>
      </label>

      <p class="text-sm text-base-content/60">It starts out {{ STAGE_LABEL.imagining.toLowerCase() }}.</p>

      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

      <div class="modal-action">
        <button type="submit" class="btn btn-primary" :disabled="saving">Keep it</button>
        <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      </div>
    </form>
  </div>
</template>
