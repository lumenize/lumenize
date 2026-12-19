<script setup lang="ts">
// A `computed` whose input changes, beside a template read of an id that does not.
import { computed } from 'vue';
import { fixed, holder, selected } from './release-state';
const store = holder.store;
const switched = computed(() => store.resources.Todo[selected.value]);
</script>

<template>
  <p data-testid="switched">{{ switched?.value?.title ?? '…' }}</p>
  <p data-testid="fixed">{{ store.resources.Todo[fixed]?.value?.title ?? '…' }}</p>
</template>
