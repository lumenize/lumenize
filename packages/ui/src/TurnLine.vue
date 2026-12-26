<script setup lang="ts">
/**
 * The line under the last post of a chat while a turn runs. The page says what it reads, whether its
 * dot pulses, and what its clock shows. Leave `clock` out for a turn that is over, and the dot goes
 * with it. A page may also show how many `steps` the turn has taken, and `latest`, the last of what
 * it wrote. With `opens`, which says what a click on the line opens, the line is a button that emits
 * `open`.
 */
defineProps<{ says: string; pulsing: boolean; clock?: string; steps?: number; latest?: string; opens?: string }>();
defineEmits<{ open: [] }>();
</script>

<template>
  <component
    :is="opens ? 'button' : 'div'" :type="opens ? 'button' : undefined" :title="opens"
    :class="['flex items-center gap-2 pl-12 text-sm opacity-70', opens ? 'w-full min-w-0 cursor-pointer text-left hover:opacity-100' : '']"
    @click="opens && $emit('open')"
  >
    <span v-if="clock" :class="['size-2 shrink-0 rounded-full bg-primary', pulsing ? 'animate-pulse' : 'opacity-30']" aria-hidden="true" data-testid="turn-pulse"></span>
    <span role="status" :class="latest ? 'shrink-0' : ''" data-testid="turn-line">{{ says }}</span>
    <span v-if="clock" class="tabular-nums opacity-70" aria-hidden="true" data-testid="turn-clock">{{ clock }}</span>
    <span v-if="steps" class="badge badge-ghost badge-sm shrink-0" data-testid="turn-steps">{{ steps }} {{ steps === 1 ? 'step' : 'steps' }}</span>
    <span v-if="latest" class="truncate font-mono text-xs" data-testid="turn-latest">{{ latest }}</span>
  </component>
</template>
