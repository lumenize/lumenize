<script setup lang="ts">
// The form the @vue: refusal says to write: a template ref, and the hook in <script setup>.
import { onMounted, useTemplateRef } from 'vue';
import { mountedCounts } from './state';
const el = useTemplateRef<HTMLParagraphElement>('el');
onMounted(() => { if (el.value) mountedCounts.hook++; });
</script>

<template><p ref="el" data-testid="hook-control">hook</p></template>
