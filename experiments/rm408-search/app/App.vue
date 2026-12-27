<script setup lang="ts">
// Picks what the experiment measures: ?set= names the entries, ?version= the search, ?q= the first word.
import SearchPlain from './SearchPlain.vue';
import SearchLowered from './SearchLowered.vue';
import { SETS } from './ontology';

const params = new URLSearchParams(location.search);
const nodeId = SETS[(params.get('set') ?? '5000x2k') as keyof typeof SETS];
const lowered = params.get('version') === 'lowered';
</script>

<template>
  <main class="mx-auto max-w-3xl p-4">
    <h1 class="mb-4 text-2xl font-bold">Almanac</h1>
    <SearchLowered v-if="lowered" :node-id="nodeId" />
    <SearchPlain v-else :node-id="nodeId" />
  </main>
</template>
