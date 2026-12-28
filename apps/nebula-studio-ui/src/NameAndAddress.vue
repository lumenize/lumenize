<script setup lang="ts">
/**
 * The name of an account or an app that is about to be made, and the address it will live at. The
 * address follows the name as it is typed (`slugFromName`) until the person edits it themselves. It
 * is shown as the whole host it spells, `inventory-counts.acme.lumenize.dev`, which is what makes
 * its rules read as a URL's. The server is the judge of its shape.
 *
 * Mounted fresh each time a form opens, so an address edited in one form follows the name in the next.
 */
import { computed, watch } from 'vue';
import { MAX_SLUG_LENGTH } from '@lumenize/mesh/client';
import { scopeHost } from './view-state';
import { slugFromName } from './slug-from-name';

const name = defineModel<string>('name', { required: true });
const slug = defineModel<string>('slug', { required: true });
const props = defineProps<{
  /** The account an app's host sits under. An account's own form leaves it out. */
  account?: string;
  /** What the empty fields show. The slug also stands in for an empty address in the host. */
  example: { name: string; slug: string };
  /** What is wrong with each field, shown beneath it. */
  nameError?: string;
  slugError?: string;
  /** Every test id here starts with it: `create-name`, `create-slug`, `create-host`. */
  testId: string;
  /** The name must be given. */
  required?: boolean;
  autofocus?: boolean;
  disabled?: boolean;
}>();

let edited = false;
watch(name, (typed) => { if (!edited) slug.value = slugFromName(typed); });
function edit(event: Event) {
  edited = true;
  slug.value = (event.target as HTMLInputElement).value;
}

/** The host the address spells, or `null` when none can. */
const host = computed(() => {
  const label = slug.value.trim() || props.example.slug;
  return scopeHost(props.account === undefined ? label : `${props.account}.${label}`);
});
</script>

<template>
  <fieldset class="fieldset">
    <legend class="fieldset-legend">Name</legend>
    <input v-model="name" type="text" class="input w-full" :placeholder="example.name" :required="required"
      :autofocus="autofocus" :disabled="disabled" :data-testid="`${testId}-name`" />
    <p v-if="nameError" class="text-sm text-error" role="alert" :data-testid="`${testId}-name-error`">{{ nameError }}</p>
  </fieldset>
  <fieldset class="fieldset">
    <legend class="fieldset-legend">Address</legend>
    <input :value="slug" type="text" class="input w-full" :placeholder="example.slug" :required="required"
      :maxlength="MAX_SLUG_LENGTH" :disabled="disabled" :data-testid="`${testId}-slug`" @input="edit" />
    <p v-if="slugError" class="text-sm text-error" role="alert" :data-testid="`${testId}-slug-error`">{{ slugError }}</p>
    <!-- What to do about the address, where there is more to say than what is wrong with it. -->
    <slot />
    <p class="label" :class="{ 'text-error': !host }" :data-testid="`${testId}-host`">{{ host ?? 'Not a valid address' }}</p>
    <p class="label whitespace-normal">Lowercase letters, numbers and hyphens, up to {{ MAX_SLUG_LENGTH }} characters. It cannot be changed later.</p>
  </fieldset>
</template>
