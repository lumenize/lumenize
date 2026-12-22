<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { client, store } from '../nebula';
import { myAlmanacEntry, mySub } from '../lib/almanac';
import { SEASONS, STAGES, seasonOf, seasonName, stageName, type Season, type Stage } from '../lib/season';

const emit = defineEmits<{ close: []; created: [id: string] }>();

const hemisphere = myAlmanacEntry()?.value?.hemisphere ?? 'northern';

/** The name of the person on this page, read from their profile so it subscribes. */
const profileName = computed(() => store.lmz.profiles[client.claims.profileId]?.value?.name ?? '');

const title = ref('');
const season = ref<Season>(seasonOf(new Date(), hemisphere));
const stage = ref<Stage>('imagining');
const story = ref('');
// Who wrote it down fills in with the person's own name, and can still be changed
// (a recipe copied out of Aunt Rose's book is written down by whoever copies it).
const writtenBy = ref(profileName.value);
// The profile may still be on its way when the form opens; fill the name in when it lands,
// unless the person has already written something of their own there.
watch(profileName, (name) => {
  if (!writtenBy.value.trim()) writtenBy.value = name;
});
const cameFrom = ref('');
const error = ref<string>();
const saving = ref(false);

async function save() {
  const almanac = myAlmanacEntry();
  if (!almanac?.value) {
    error.value = 'Your almanac is still arriving — one moment, then try again.';
    return;
  }
  if (!title.value.trim()) {
    error.value = 'Give it a name first.';
    return;
  }
  saving.value = true;
  error.value = undefined;

  const id = crypto.randomUUID();
  const value: Record<string, unknown> = {
    title: title.value.trim(),
    season: season.value,
    stage: stage.value,
    trail: [{ stage: stage.value, at: new Date().toISOString() }],
  };
  if (story.value.trim()) value.story = story.value.trim();
  // Never left blank: the person's own name stands in if the field was cleared.
  const by = writtenBy.value.trim() || profileName.value.trim();
  if (by) value.writtenBy = by;
  if (cameFrom.value.trim()) value.cameFrom = cameFrom.value.trim();

  try {
    await client.resources.transaction({
      [id]: { op: 'create', typeName: 'Recipe', nodeId: almanac.meta.nodeId, value },
      [mySub]: {
        op: 'update',
        typeName: 'Almanac',
        value: { ...almanac.value, recipes: [id, ...(almanac.value.recipes ?? [])] },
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
  <form class="flex flex-col gap-4" @submit.prevent="save">
    <h3 class="text-xl">A new recipe</h3>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">What is it called?</span>
      <input v-model="title" class="input w-full" placeholder="Plum cake" />
    </label>

    <div class="flex flex-col gap-4 sm:flex-row">
      <label class="flex flex-col gap-1 flex-1 min-w-0">
        <span class="text-sm text-base-content/70">Which season does it belong to?</span>
        <select v-model="season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ seasonName(s) }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1 flex-1 min-w-0">
        <span class="text-sm text-base-content/70">Where does it rest now?</span>
        <select v-model="stage" class="select w-full">
          <option v-for="s in STAGES" :key="s" :value="s">{{ stageName(s) }}</option>
        </select>
      </label>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">The story of where it came from</span>
      <textarea v-model="story" class="textarea w-full" rows="3" placeholder="Aunt Rose always used windfall plums."></textarea>
    </label>

    <div class="flex flex-col gap-4 sm:flex-row">
      <label class="flex flex-col gap-1 flex-1 min-w-0">
        <span class="text-sm text-base-content/70">Who wrote it down?</span>
        <input v-model="writtenBy" class="input w-full" :placeholder="profileName || 'Your name'" />
      </label>
      <label class="flex flex-col gap-1 flex-1 min-w-0">
        <span class="text-sm text-base-content/70">Where did it come from?</span>
        <input v-model="cameFrom" class="input w-full" placeholder="Aunt Rose's kitchen" />
      </label>
    </div>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">Write it in</button>
    </div>
  </form>
</template>
