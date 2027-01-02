<script setup lang="ts">
// The form the v-memo refusal says to write: the same template with the memo deleted.
import { shown } from './state';
</script>

<template><div><span data-testid="memo-control">{{ shown }}</span></div></template>
