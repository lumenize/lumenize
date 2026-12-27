<!-- SearchEntries.vue — searches all of an entry's text as the person types -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { store } from './nebula';
import { ENTRIES_NODE_ID } from './ontology';

const entries = store.queryCurrent({ typeName: 'Entry', nodeId: ENTRIES_NODE_ID });
// The word rides the URL, so a shared link opens the same list and Back returns to it.
const readWord = () => new URLSearchParams(location.search).get('q') ?? '';
const query = ref(readWord());
const onBack = () => { query.value = readWord(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));
watch(query, (word) => {
  const url = new URL(location.href);
  if (word) url.searchParams.set('q', word);
  else url.searchParams.delete('q');
  history.replaceState(null, '', url);
});
const texts = computed(() => (entries.ids ?? []).map((id) => {
  const { title, ingredients, steps, note } = store.resources.Entry[id].value;
  return { id, text: [title, ...ingredients, ...steps, note].join('\n').toLowerCase() };
}));
const matches = computed(() => {
  const word = query.value.trim().toLowerCase();
  return texts.value.filter(({ text }) => text.includes(word)).map(({ id }) => id);
});
const shown = computed(() => matches.value.slice(0, 50));
</script>

<template>
  <input v-model="query" type="search" aria-label="Search the entries" class="input w-full" />
  <div v-if="entries.readError" role="alert" class="alert alert-warning">{{ entries.readError.message }}</div>
  <p v-else-if="!entries.ids">Loading entries…</p>
  <template v-else>
    <p>{{ matches.length }} found</p>
    <ul><li v-for="id in shown" :key="id">{{ store.resources.Entry[id].value.title }}</li></ul>
  </template>
</template>
