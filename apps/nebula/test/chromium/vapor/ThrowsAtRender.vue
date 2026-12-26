<script setup lang="ts">
// Throws in its first render, as an app's template would on a value it cannot use.
import { renderError } from './error-state';
function boom(): string { throw renderError; }
</script>

<template><p data-testid="throws-at-render">{{ boom() }}</p></template>
