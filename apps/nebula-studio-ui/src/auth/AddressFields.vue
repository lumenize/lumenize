<script setup lang="ts">
/**
 * The two addresses a Universe signup asks for, the account's and its first app's, each shown as
 * the host it spells: `northwind` and `crm` read `northwind.lumenize.dev` and
 * `crm.northwind.lumenize.dev`. Showing the host is what makes the slug's rules and its 30-character
 * cap read as a URL's. An address no host can spell shows "Not a valid address" instead. The names
 * come later, on the account's page and in Studio, which ask for them.
 *
 * Used by both forms that claim a Universe: the login page's "Create a new account" and the signup
 * page a ticket lands on.
 */
import { computed } from 'vue';
import { MAX_SLUG_LENGTH } from '@lumenize/mesh/client';
import { scopeHost } from '../view-state';

const account = defineModel<string>('account', { required: true });
const app = defineModel<string>('app', { required: true });
defineProps<{ autofocus?: boolean }>();

// The host each address spells, with the placeholder's slug standing in for an empty field, and
// `undefined` for an address no host can spell.
const accountSlug = computed(() => account.value.trim() || 'acme');
const accountHost = computed(() => scopeHost(accountSlug.value));
const appHost = computed(() => scopeHost(`${accountSlug.value}.${app.value.trim() || 'crm'}`));
</script>

<template>
  <fieldset class="fieldset">
    <legend class="fieldset-legend" data-testid="signup-account-label">Account address</legend>
    <input
      v-model="account" type="text" required :autofocus="autofocus" :maxlength="MAX_SLUG_LENGTH"
      class="input w-full" placeholder="acme"
    />
    <p class="label" :class="{ 'text-error': !accountHost }" data-testid="signup-account-host">{{ accountHost ?? 'Not a valid address' }}</p>
  </fieldset>
  <fieldset class="fieldset">
    <legend class="fieldset-legend" data-testid="signup-app-label">Your first app's address</legend>
    <input
      v-model="app" type="text" required :maxlength="MAX_SLUG_LENGTH"
      class="input w-full" placeholder="crm"
    />
    <p class="label" :class="{ 'text-error': !appHost }" data-testid="signup-app-host">{{ appHost ?? 'Not a valid address' }}</p>
    <p class="label">Lowercase letters, numbers and hyphens, up to {{ MAX_SLUG_LENGTH }} characters. You name each one once you're in.</p>
  </fieldset>
</template>
