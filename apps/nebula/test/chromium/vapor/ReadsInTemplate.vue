<script setup lang="ts">
// Reads an entry in its template, by an id that changes.
import { holder, selected } from './release-state';
const store = holder.store;
</script>

<template><p data-testid="in-template">{{ store.resources.Todo[selected]?.value?.title ?? '…' }}</p></template>
