<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { client, store } from '../nebula';
import { SEASON, SEASON_ORDER, type Season } from '../seasons';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const name = ref('');
const season = ref<Season>('autumn');
const cameFrom = ref('');
const writtenBy = ref('');
const saving = ref(false);
const error = ref<string | undefined>();

// Whose words these are: the person's own name, once their profile has arrived.
const myName = computed(() => {
  const profile = store.lmz.profiles[client.claims.profileId]?.value;
  return profile?.name ?? profile?.nickname ?? '';
});
watch(
  myName,
  (n) => {
    if (!writtenBy.value) writtenBy.value = n;
  },
  { immediate: true },
);

async function save() {
  const title = name.value.trim();
  if (!title) {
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
        typeName: 'Recipe',
        nodeId: props.nodeId,
        value: {
          name: title,
          stage: 'imagining',
          season: season.value,
          notes: '',
          writtenBy: writtenBy.value.trim(),
          cameFrom: cameFrom.value.trim(),
          photos: [],
          history: [{ stage: 'imagining', season: season.value, at: new Date() }],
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
  <form class="card border border-base-300 bg-base-200/60" @submit.prevent="save">
    <div class="card-body gap-4 p-4">
      <h3 class="font-display text-lg font-semibold">Something new to imagine</h3>

      <label class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-base-content/70">What is it called?</span>
        <input v-model="name" class="input w-full" placeholder="Pumpkin soup" />
      </label>

      <div class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-base-content/70">Which season does it belong to?</span>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in SEASON_ORDER"
            :key="s"
            type="button"
            class="btn btn-sm border"
            :class="season === s ? SEASON[s].chip : 'border-base-300 bg-transparent text-base-content/60'"
            @click="season = s"
          >
            {{ SEASON[s].label }}
          </button>
        </div>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-base-content/70">Where did it come from?</span>
        <input v-model="cameFrom" class="input w-full" placeholder="A person, a book, a kitchen" />
      </label>

      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

      <div class="flex flex-wrap gap-2">
        <button type="submit" class="btn btn-primary" :disabled="saving">
          {{ saving ? 'Writing it down…' : 'Write it down' }}
        </button>
        <button type="button" class="btn btn-ghost" :disabled="saving" @click="emit('close')">Cancel</button>
      </div>
    </div>
  </form>
</template>
