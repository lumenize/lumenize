<script setup lang="ts">
/**
 * An overlay a person closes. It renders daisyUI's `<dialog class="modal">` around its slot and
 * opens it with `showModal()` once it is in the page, since Chromium sends Escape only to a dialog
 * opened that way: one opened by its `open` attribute or by `modal-open` ignores the key. Its parent
 * mounts it by `v-if` on what the URL says, so it takes no `open` prop, and answers `close` by taking
 * the overlay's parameter out of the URL (ADR-017). A page that takes a `Modal` away fires no
 * `close`, so the parent's handler runs only when the person closed it.
 *
 * Written `<script setup>` with no `vapor`: each app's build compiles it as it compiles its own
 * components, so it matches the tree it sits in.
 */
import { onMounted, ref } from 'vue';

const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
onMounted(() => {
  if (dialog.value && !dialog.value.open) dialog.value.showModal();
});
</script>

<template>
  <dialog ref="dialog" class="modal" @close="emit('close')">
    <slot />
  </dialog>
</template>
