<script setup lang="ts">
// Renders a computed made outside any component, as a module of the app's would make it. The
// template unwraps it, so `shared` there is the entry.
import { outside } from './switch-state';
const shared = outside.computed!;
</script>

<template><p data-testid="shared">{{ shared?.value?.title ?? '…' }}</p></template>
