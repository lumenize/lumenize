<script setup lang="ts">
import MountedChild from './MountedChild.vue';
import { mountedCounts } from './state';
const onElement = () => { mountedCounts.element++; };
const onComponent = () => { mountedCounts.component++; };
</script>

<template>
  <div>
    <p data-testid="mounted-element" @vue:mounted="onElement">element</p>
    <MountedChild @vue:mounted="onComponent" />
  </div>
</template>
