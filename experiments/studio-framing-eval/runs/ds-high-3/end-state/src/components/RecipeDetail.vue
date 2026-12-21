<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import { STAGES, SEASONS } from '../stages';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const confirming = ref(false);
const error = ref<string>();

// A season is a choice with "none" in it, so an empty choice writes no season at all.
const seasonChoice = computed({
  get: () => store.resources.Recipe?.[props.id]?.value?.season ?? '',
  set: (choice: string) => {
    const snap = store.resources.Recipe?.[props.id];
    if (!snap?.value) return;
    snap.value.season = choice === '' ? undefined : (choice as 'spring' | 'summer' | 'autumn' | 'winter');
  },
});

// A year is typed by hand, so a half-typed or empty box writes no year rather than a bad number.
const yearText = computed({
  get: () => String(store.resources.Recipe?.[props.id]?.value?.year ?? ''),
  set: (raw: string) => {
    const snap = store.resources.Recipe?.[props.id];
    if (!snap?.value) return;
    const trimmed = raw.trim();
    const n = Number(trimmed);
    snap.value.year = trimmed === '' || !Number.isFinite(n) ? undefined : Math.trunc(n);
  },
});

async function letGo() {
  error.value = undefined;
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Recipe' } });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  }
}
</script>

<template>
  <div v-if="store.resources.Recipe?.[id]?.readError" role="alert" class="alert alert-warning">
    You can't see this recipe.
  </div>
  <div v-else-if="!store.resources.Recipe?.[id]?.value" class="skeleton h-48"></div>
  <template v-else>
    <div class="flex items-start justify-between gap-3">
      <h3 class="text-xl font-semibold">Recipe</h3>
      <form method="dialog">
        <button class="btn btn-sm btn-ghost">Close</button>
      </form>
    </div>

    <div class="flex flex-col gap-4 mt-4">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">Title</span>
        <input v-model="store.resources.Recipe[id].value.title" class="input w-full" />
      </label>

      <div class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">Where it rests</span>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in STAGES"
            :key="s.key"
            type="button"
            class="btn btn-sm"
            :class="store.resources.Recipe[id].value.stage === s.key ? 'btn-primary' : 'btn-ghost'"
            @click="store.resources.Recipe[id].value.stage = s.key"
          >
            {{ s.label }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/60">Season</span>
          <select v-model="seasonChoice" class="select w-full">
            <option value="">any season</option>
            <option v-for="s in SEASONS" :key="s.key" :value="s.key">{{ s.label }}</option>
          </select>
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/60">Year</span>
          <input v-model="yearText" class="input w-full" inputmode="numeric" placeholder="e.g. 2024" />
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">Notes</span>
        <textarea v-model="store.resources.Recipe[id].value.notes" class="textarea w-full min-h-32" rows="5"></textarea>
      </label>

      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/60">Written by</span>
          <input v-model="store.resources.Recipe[id].value.writtenBy" class="input w-full" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/60">Came from</span>
          <input v-model="store.resources.Recipe[id].value.cameFrom" class="input w-full" placeholder="a person, a kitchen, a book" />
        </label>
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-3 border-t border-base-300">
        <button v-if="!confirming" type="button" class="btn btn-ghost btn-sm" @click="confirming = true">
          Let this one go
        </button>
        <template v-else>
          <span class="text-sm text-base-content/70">Let it go for good?</span>
          <button type="button" class="btn btn-error btn-sm" @click="letGo">Yes, let it go</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="confirming = false">Keep it</button>
        </template>
      </div>
      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
    </div>
  </template>
</template>
