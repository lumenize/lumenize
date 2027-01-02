<script setup lang="ts">
// Reads an entry through a `computed` whose input changes.
import { computed } from 'vue';
import { holder, selected } from './release-state';
const todo = computed(() => holder.store.resources.Todo[selected.value]);
</script>

<template><p data-testid="by-computed">{{ todo?.value?.title ?? '…' }}</p></template>
