<script setup lang="ts">
/** What stands beside a scope on Home: what pressing its row leads to, or how many it holds. */
import type { RowAction } from './home-logic';

defineProps<{ action: RowAction | undefined; count?: number | string; small?: boolean }>();
</script>

<template>
  <span v-if="action === 'invitation'" class="badge badge-warning" :class="small ? 'badge-xs' : 'badge-sm'">Invitation</span>
  <span v-else-if="action === 'confirm'" class="badge badge-warning" :class="small ? 'badge-xs' : 'badge-sm'">Confirm</span>
  <span v-else-if="action === 'sign-in-to-accept'" class="badge badge-info" :class="small ? 'badge-xs' : 'badge-sm'" data-testid="home-signin-to-accept">Sign in to accept</span>
  <span v-else-if="action === 'sign-in-again'" class="badge badge-info" :class="small ? 'badge-xs' : 'badge-sm'" data-testid="home-relogin">Sign in again</span>
  <span v-else-if="count" class="badge badge-ghost" :class="small ? 'badge-xs' : 'badge-sm'">{{ count }}</span>
</template>
