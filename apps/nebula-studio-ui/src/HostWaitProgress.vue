<script setup lang="ts">
/**
 * What a wait for a new app's host says of itself: the seconds so far, or that the setup has gone
 * wrong and where to write. The plain wait (`HostWait.vue`) and the setup page both draw it, so they
 * say the same thing at the same moment.
 */
import type { HostWaitPhase } from './use-host-wait';

/** Where someone writes when their app's setup has gone wrong. */
const SUPPORT_EMAIL = 'support@lumenize.io';

defineProps<{ wait: { readonly phase: HostWaitPhase; readonly seconds: number } }>();
</script>

<template>
  <div v-if="wait.phase === 'overdue'" role="alert" class="alert alert-warning text-left text-sm" data-testid="host-wait-overdue">
    <p>
      Something has gone wrong with setting up this app. Write to
      <a class="link" :href="`mailto:${SUPPORT_EMAIL}`">{{ SUPPORT_EMAIL }}</a> and we'll help. This page keeps
      checking in the meantime.
    </p>
  </div>
  <p v-else class="flex items-center justify-center gap-3" data-testid="host-wait-seconds">
    <span class="loading loading-spinner loading-md"></span>
    <span class="font-mono text-lg">{{ wait.seconds }} s</span>
  </p>
</template>
