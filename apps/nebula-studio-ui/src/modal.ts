import { watch, type Ref } from "vue";

/**
 * Shows the `<dialog>` in `dialog` with `showModal()` each time it enters the page. Chromium sends
 * Escape only to a dialog opened that way: Escape closes it and fires its `close`, and a dialog
 * opened by its `open` attribute hears no Escape at all. Every dialog here is an overlay the URL
 * opens, so its template answers `close` with the overlay's own closer, which goes through
 * `navigate` (ADR-017). A page that takes a dialog away fires no `close`, so the closer runs only
 * when the person closed it. Preventing `cancel` does not keep a dialog open: Chromium closes it on
 * the next Escape anyway.
 */
export function showAsModal(dialog: Readonly<Ref<HTMLDialogElement | null>>): void {
  watch(dialog, (el) => {
    if (el && !el.open) el.showModal();
  }, { flush: "post" });
}
