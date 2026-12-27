<script setup lang="ts">
/**
 * An overlay a person closes. It renders daisyUI's `<dialog class="modal">` around its slot and
 * opens it with `showModal()` once it is in the page, since Chromium sends Escape only to a dialog
 * opened that way: one opened by its `open` attribute or by `modal-open` ignores the key. Its parent
 * mounts it by `v-if` on what the URL says, so it takes no `open` prop, and answers `close` by taking
 * the overlay's parameter out of the URL (ADR-017). A page that takes a `Modal` away fires no
 * `close`, so the parent's handler runs only when the person closed it. Either way focus goes back to
 * what had it before.
 *
 * A screen reader names it by its heading: `<Modal aria-labelledby="deal-title">` around an
 * `<h3 id="deal-title">`. On paper an open one prints alone and in full, over as many pages as it
 * needs. One that is `print:hidden`, or sits in something that is, leaves the page behind to print.
 *
 * Written `<script setup>` with no `vapor`: each app's build compiles it as it compiles its own
 * components, so it matches the tree it sits in.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';

const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
onMounted(() => {
  if (dialog.value && !dialog.value.open) dialog.value.showModal();
});
// The browser gives focus back as a dialog closes, and not when one still open leaves the page. The
// `close` this fires comes after the component is gone, which emits nothing.
onBeforeUnmount(() => dialog.value?.close());
</script>

<template>
  <dialog ref="dialog" class="modal lumenize-modal" @close="emit('close')">
    <slot />
  </dialog>
</template>

<!-- In no `@layer`, so each rule wins over daisyUI's and over a utility class on the `modal-box`. An
app's bundle may hold this ahead of Tailwind's own list of layers, which a layer named here would reorder. -->
<style>
@media (prefers-reduced-motion: reduce) {
  .lumenize-modal,
  .lumenize-modal .modal-box {
    transition: none;
  }
}

@media print {
  /* daisyUI makes the dialog as tall as the window and cuts off the rest. */
  .lumenize-modal {
    position: absolute;
    height: auto;
    max-height: none;
    overflow: visible;
    background: none;
  }
  .lumenize-modal .modal-box {
    width: 100%;
    max-width: none;
    max-height: none;
    overflow: visible;
    box-shadow: none;
  }
  /* What holds the Modal keeps no box of its own on paper, and nothing else on the page prints. */
  .lumenize-modal[open]:not(.print\:hidden, .print\:hidden *) {
    body :has(&) { display: contents; }
    body:has(&) :not(&, & *, :has(&)) { display: none; }
  }
}
</style>
