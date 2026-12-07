<script setup lang="ts">
import { computed, getCurrentInstance, onMounted } from 'vue';
import { instanceSeen, tick } from './state';
instanceSeen.setup = getCurrentInstance() !== null;
onMounted(() => { instanceSeen.mounted = getCurrentInstance() !== null; });
// Read again on each change of `tick`, from inside the component's own update.
const probe = computed(() => { instanceSeen.rerender.push(getCurrentInstance() !== null); return tick.value; });
</script>

<template><p data-testid="instance">{{ probe }}</p></template>
