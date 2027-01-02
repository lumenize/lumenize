<script setup lang="ts">
// The improved version: each entry's text is joined and lower-cased once, and each letter reads that.
import { computed, ref } from 'vue';
import { store } from './nebula';

const props = defineProps<{ nodeId: string }>();
const query = ref(new URLSearchParams(location.search).get('q') ?? '');
const entries = store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId });

/** Each entry's text in lower case, worked out again only when an entry changes. */
const texts = computed(() => {
  const start = performance.now(); // the experiment's own: it times the work, and changes nothing
  const all = (entries.ids ?? []).map((id) => {
    const { title, ingredients, steps, note } = store.resources.Entry[id].value;
    return { id, text: [title, ...ingredients, ...steps, note].join('\n').toLowerCase() };
  });
  performance.measure('lower', { start });
  return all;
});
const matches = computed(() => {
  const all = texts.value;
  const start = performance.now();
  const word = query.value.trim().toLowerCase();
  const found = all.filter(({ text }) => text.includes(word)).map(({ id }) => id);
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
