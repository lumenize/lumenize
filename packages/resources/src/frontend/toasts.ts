/**
 * A toast in `store.lmz.toasts`: a message the page shows in daisyUI's `toast` container until the
 * person clears it, or until `timeoutMs` runs out. An app adds one with a plain `push`.
 */
export interface Toast {
  message: string;
  /** daisyUI's word for an alert's kind. */
  color: 'info' | 'success' | 'warning' | 'error';
  /** Left out, the toast stays until the person clears it. */
  timeoutMs?: number;
  /** Shows a button that reloads the page. */
  reload?: true;
}

/**
 * How the platform's own sources add a toast. It adds nothing when a toast with the same `message`
 * and `color` is already in the list, since a source can fire once per row or once per keystroke
 * and these toasts stay until cleared; so a platform message names the kind of failure, never a row
 * or a value. Otherwise it pushes the toast and logs `[lumenize] toast <message>`, the line a
 * scenario reads. An app's own `push` is not checked.
 */
export function addPlatformToast(store: { lmz: { toasts: Toast[] } }, toast: Toast): void {
  const toasts = store.lmz.toasts;
  if (toasts.some((t) => t.message === toast.message && t.color === toast.color)) return;
  toasts.push(toast);
  console.warn(`[lumenize] toast ${toast.message}`);
}
