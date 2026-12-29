<script setup lang="ts">
/** An app's picture or an account's, or the first letter of its name while it has none. */
defineProps<{ name: string; picture?: string; /** The picture's own `data-testid`. */ testId: string; large?: boolean }>();
</script>

<template>
  <img v-if="picture" :src="picture" alt="" :class="['shrink-0 rounded-field object-cover', large ? 'size-10' : 'size-8']" :data-testid="testId" />
  <span v-else aria-hidden="true" data-testid="scope-initial"
    :class="['grid shrink-0 place-items-center rounded-field bg-secondary font-bold text-secondary-content', large ? 'size-10 text-lg' : 'size-8']"
  >{{ name.trim().charAt(0).toUpperCase() }}</span>
</template>
