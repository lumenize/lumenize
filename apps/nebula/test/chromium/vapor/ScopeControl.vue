<script setup lang="ts">
// The form the getCurrentInstance refusal says to write for the effect scope: getCurrentScope().
import { getCurrentScope } from 'vue';
import { scopeSeen } from './state';
scopeSeen.setup = getCurrentScope() !== undefined;
</script>

<template><p data-testid="scope-control">scope</p></template>
