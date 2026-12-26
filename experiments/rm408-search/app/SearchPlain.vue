<script setup lang="ts">
// The plain version: each letter reads every entry from the store.
import { computed, ref } from 'vue';
import { store } from './nebula';

const props = defineProps<{ nodeId: string }>();
const query = ref(new URLSearchParams(location.search).get('q') ?? '');
const entries = store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId });

/** Whether an entry holds the word, in its title, an ingredient, a step or its note. */
function holds(id: string, word: string): boolean {
  const { title, ingredients, steps, note } = store.resources.Entry[id].value;
  return [title, ...ingredients, ...steps, note].some((text) => text.toLowerCase().includes(word));
}
const matches = computed(() => {
  const start = performance.now(); // the experiment's own: it times the search, and changes nothing
  const word = query.value.trim().toLowerCase();
  const found = (entries.ids ?? []).filter((id) => holds(id, word));
  performance.measure('search', { start });
  return found;
});
const shown = computed(() => matches.value.slice(0, 50));
</script>

<template>
  <input v-model="query" type="search" placeholder="Search…" class="input mb-4 w-full" />
  <div v-if="entries.readError" role="alert" class="alert alert-warning">{{ entries.readError.message }}</div>
  <div v-else-if="!entries.ids" class="skeleton h-24"></div>
  <template v-else>
    <p class="mb-2" data-testid="count">{{ matches.length }} found</p>
    <ul class="flex flex-col gap-3">
      <li v-for="id in shown" :key="id" :data-id="id" class="card bg-base-200 p-4">
        <h2 class="font-bold">{{ store.resources.Entry[id]?.value?.title }}</h2>
        <p class="text-sm">{{ store.resources.Entry[id]?.value?.ingredients.join(", ") }}</p>
        <p class="text-sm">{{ store.resources.Entry[id]?.value?.note }}</p>
      </li>
    </ul>
  </template>
</template>
