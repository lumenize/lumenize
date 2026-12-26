<script setup lang="ts">
// A component that reads the selected entry in a scope of its own, inside the component's.
import { effectScope, watchEffect } from 'vue';
import { holder, selected } from './release-state';
import { branch } from './switch-state';
branch.scope = effectScope();
branch.scope.run(() => {
  watchEffect(() => { void holder.store.resources.Todo[selected.value]; });
});
</script>

<template><p data-testid="nested">nested</p></template>
