<script setup lang="ts">
// The form the Options API refusal says to write: `<script setup>` with `ref()`.
import { ref } from 'vue';
const n = ref(1);
</script>

<template><p data-testid="setup-control">{{ n }}</p></template>
