<script setup lang="ts">
// Studio's own profile badge: its first run reads no store path, since there is no profile yet.
import { computed } from 'vue';
import { holder } from './release-state';
import { profileId } from './switch-state';
const mine = computed(() => (profileId.value ? holder.store.lmz.profiles[profileId.value]?.value : undefined));
</script>

<template><p data-testid="badge">{{ mine?.name ?? '…' }}</p></template>
