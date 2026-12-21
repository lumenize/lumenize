<script setup lang="ts">
import CookingPot from '~icons/lucide/cooking-pot';
import Sprout from '~icons/lucide/sprout';
import Compass from '~icons/lucide/compass';
import Heart from '~icons/lucide/heart';

defineProps<{ kind: string; iconClass?: string }>();
</script>

<template>
  <CookingPot v-if="kind === 'recipe'" :class="iconClass" />
  <Sprout v-else-if="kind === 'plant'" :class="iconClass" />
  <Compass v-else-if="kind === 'adventure'" :class="iconClass" />
  <Heart v-else :class="iconClass" />
</template>
