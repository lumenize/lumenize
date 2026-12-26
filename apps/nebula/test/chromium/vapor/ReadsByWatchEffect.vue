<script setup lang="ts">
// Reads an entry through a `watchEffect` whose input changes.
import { ref, watchEffect } from 'vue';
import { holder, selected } from './release-state';
const title = ref('…');
watchEffect(() => { title.value = holder.store.resources.Todo[selected.value]?.value?.title ?? '…'; });
</script>

<template><p data-testid="by-watch-effect">{{ title }}</p></template>
