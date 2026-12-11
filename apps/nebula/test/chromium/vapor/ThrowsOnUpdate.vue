<script setup lang="ts">
// Renders, then throws in the update that `breakIt` turns on.
import { breakIt, updateError } from './error-state';
function check(on: boolean): string {
  if (on) throw updateError;
  return 'fine';
}
</script>

<template><p data-testid="throws-on-update">{{ check(breakIt) }}</p></template>
