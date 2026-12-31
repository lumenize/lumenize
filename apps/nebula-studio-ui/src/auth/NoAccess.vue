<script setup lang="ts">
/** Tells someone who followed a link to `scope`'s page that none of `emails`, all theirs, opens it, and what to do. */
import { scopeHost } from '../view-state';

defineProps<{ scope: string; emails: readonly string[] }>();
</script>

<template>
  <p data-testid="no-access">
    You don't have access to <span class="font-medium">{{ scopeHost(scope) }}</span> as
    <template v-for="(email, i) in emails" :key="email">{{ i ? ' or ' : '' }}<span class="font-medium">{{ email }}</span></template>.
    Ask whoever sent you the link to invite you.
  </p>
</template>
