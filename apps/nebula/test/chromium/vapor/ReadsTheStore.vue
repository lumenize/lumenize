<script setup lang="ts">
// Reads the selected entry from the store in setup, which the store subscribes for it.
import { holder, selected } from './release-state';
void holder.store.resources.todo[selected.value];
</script>

<template><p data-testid="reads-the-store">store</p></template>
