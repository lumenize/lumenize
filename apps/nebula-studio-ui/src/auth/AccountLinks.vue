<script setup lang="ts">
/** The accounts a person already has, each a link to its page: "acme.lumenize.dev, globex.lumenize.dev". */
import { scopeHost, scopeUrl } from '../view-state';

defineProps<{ accounts: readonly string[] }>();
</script>

<template>
  <template v-for="(account, i) in accounts" :key="account">{{ i ? ', ' : '' }}<a class="link" :href="scopeUrl(account)" data-testid="signup-account-link">{{ scopeHost(account) }}</a></template>
</template>
