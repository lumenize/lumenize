<script setup lang="ts">
/**
 * The data-use notice — one component, wherever it is shown.
 *
 * It appears where a person COMMITS to something: the signup form, the consent to a membership they
 * asked for themselves (directly under "Only accept if you initiated this signup"), and the universe
 * page's create-app form. Not beside a login — an Account or App owner owns their own tenants' data
 * relationship, and a per-tenant notice is theirs to write, not ours to impose.
 *
 * ⚠️ **Informational, and it stores nothing.** There is no checkbox here and no recorded consent:
 * the consent card's checkbox acknowledges the "only accept if" warning above it, and nothing about
 * this notice is written anywhere. Adding a recorded consent would be schema and ceremony for something
 * that gates nothing — the time to build it is when a customer requires it.
 *
 * ⚠️ **The wording is generic on purpose** — it names Lumenize, never Studio and never the model
 * behind it, so it stays true as the product changes underneath it.
 */
</script>

<template>
  <p class="text-sm opacity-70" data-testid="data-use-notice">
    Your data will only be used to maintain and improve Lumenize.
  </p>
</template>
