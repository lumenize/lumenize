<script setup lang="ts">
/**
 * The line under the last post of a chat while a turn runs. The page says what it reads, whether its
 * dot pulses, and what its clock shows. Leave `clock` out for a turn that is over, and the dot goes
 * with it.
 */
defineProps<{ says: string; pulsing: boolean; clock?: string }>();
</script>

<template>
  <div class="flex items-center gap-2 pl-12 text-sm opacity-70">
    <span v-if="clock" :class="['size-2 shrink-0 rounded-full bg-primary', pulsing ? 'animate-pulse' : 'opacity-30']" aria-hidden="true" data-testid="turn-pulse"></span>
    <span role="status" data-testid="turn-line">{{ says }}</span>
    <span v-if="clock" class="tabular-nums opacity-70" aria-hidden="true" data-testid="turn-clock">{{ clock }}</span>
  </div>
</template>
