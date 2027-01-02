<script setup lang="ts">
// A `watch` whose getter reads the entry the selected id names.
import { watch } from 'vue';
import { holder, selected } from './release-state';
import { seen } from './switch-state';
watch(() => holder.store.resources.Todo[selected.value], (v: unknown) => { seen.push(v); }, { immediate: true });
</script>

<template><p data-testid="by-watch">watching</p></template>
