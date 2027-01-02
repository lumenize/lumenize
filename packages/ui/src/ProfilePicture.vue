<script setup lang="ts">
/** A person's picture or an agent's, or the first letter of its name where its Profile has none. */
import type { Shown } from './chat-people';

defineProps<{ shown: Shown; small?: boolean }>();
</script>

<template>
  <img v-if="shown.picture" :src="shown.picture" :alt="shown.name" :title="shown.fullName ?? shown.name" :class="['shrink-0 rounded-full bg-base-200 object-cover', small ? 'size-6' : 'size-8']" data-testid="profile-picture" />
  <span v-else :title="shown.fullName ?? shown.name" aria-hidden="true"
    :class="['grid shrink-0 place-items-center rounded-full text-xs font-semibold', small ? 'size-6' : 'size-8', shown.agent ? 'bg-primary text-primary-content' : 'bg-neutral text-neutral-content']"
  >{{ shown.name.trim().charAt(0).toUpperCase() }}</span>
</template>
