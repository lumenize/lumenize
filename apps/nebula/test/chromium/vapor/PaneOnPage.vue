<script setup lang="ts">
// A page that stays, and a pane on it that reads through a `computed` and can go.
import ReadsByComputed from './ReadsByComputed.vue';
import { paneShown } from './switch-state';
</script>

<template>
  <p data-testid="page">page</p>
  <ReadsByComputed v-if="paneShown" />
</template>
