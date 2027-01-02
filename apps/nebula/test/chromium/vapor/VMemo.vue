<script setup lang="ts">
import { memoKey, shown } from './state';
</script>

<template><div v-memo="[memoKey]"><span data-testid="memo-shown">{{ shown }}</span></div></template>
