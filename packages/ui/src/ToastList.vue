<script setup vapor lang="ts">
/**
 * Shows `store.lmz.toasts` in daisyUI's `toast` container, each as an `alert`. It is mounted as an
 * app of its own, beside the page's, so a throw in the page's render leaves it standing; that is
 * why it is Vapor, since Studio's page is a pure Vapor app.
 *
 * A toast leaves when the person clears it or its `timeoutMs` runs out, and either removes the toast
 * the list rendered, found by identity. An index goes stale as soon as an earlier toast leaves, and
 * the store hands out its wrapper by index, so the identity compared is the object beneath it.
 *
 * Identity does not survive every removal. The store holds values, and skips a write whose value
 * equals the one already there, so a `splice` past two equal toasts keeps the first object and drops
 * its twin. A toast not found by identity is then removed by value: two equal toasts look alike, so
 * either one may go.
 */
import { toRaw, watchEffect } from 'vue';
import type { NebulaStore, Toast } from '@lumenize/resources/frontend';

const props = defineProps<{ store: NebulaStore }>();
const toasts = (): Toast[] => props.store.lmz.toasts;

function sameToast(a: Toast, b: Toast): boolean {
  return a.message === b.message && a.color === b.color && a.timeoutMs === b.timeoutMs && a.reload === b.reload;
}

function remove(toast: Toast): void {
  const raw = toRaw(toast);
  const list = toasts();
  let i = list.findIndex((t) => toRaw(t) === raw);
  if (i < 0) i = list.findIndex((t) => sameToast(t, raw));
  if (i >= 0) list.splice(i, 1);
}

function clearAll(): void {
  toasts().splice(0);
}

function reload(): void {
  location.reload();
}

const timed = new WeakSet<object>();
watchEffect(() => {
  for (const toast of toasts()) {
    const raw = toRaw(toast);
    if (toast.timeoutMs === undefined || timed.has(raw)) continue;
    timed.add(raw);
    setTimeout(() => remove(toast), toast.timeoutMs);
  }
});
</script>

<template>
  <div v-if="store.lmz.toasts.length" class="toast toast-end z-50 print:hidden" data-testid="toasts">
    <div
      v-for="toast in store.lmz.toasts"
      role="alert"
      class="alert"
      :class="{ 'alert-info': toast.color === 'info', 'alert-success': toast.color === 'success', 'alert-warning': toast.color === 'warning', 'alert-error': toast.color === 'error' }"
      data-testid="toast"
    >
      <span data-testid="toast-message">{{ toast.message }}</span>
      <button v-if="toast.reload" type="button" class="btn btn-sm" data-testid="toast-reload" @click="reload">Reload</button>
      <button type="button" class="btn btn-sm btn-ghost" aria-label="Clear" data-testid="toast-clear" @click="remove(toast)">✕</button>
    </div>
    <button v-if="store.lmz.toasts.length > 3" type="button" class="btn btn-sm" data-testid="toasts-clear-all" @click="clearAll">Clear all</button>
  </div>
</template>
