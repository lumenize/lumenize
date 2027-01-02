<script setup lang="ts">
// Studio's thread: the outer computed reads the inner one only once there is something to list, so
// the inner one's first run is inside the outer one's re-run.
import { computed } from 'vue';
import { holder, selected } from './release-state';
import { listShown } from './switch-state';
const detail = computed(() => holder.store.resources.Todo[selected.value]?.value?.title);
const list = computed(() => (listShown.value ? [detail.value] : []));
</script>

<template><p v-for="(title, i) in list" :key="i" data-testid="detail">{{ title ?? '…' }}</p></template>
