import { onMounted, onUnmounted, ref, type Ref } from 'vue';

/**
 * What the person is looking at rides the URL, so a shared link lands on the same
 * view and Back closes what it opened.
 */
export function useUrlParam(name: string): { value: Ref<string | null>; set: (next: string | null) => void } {
  const read = () => new URLSearchParams(location.search).get(name);
  const value = ref<string | null>(read());
  const sync = () => { value.value = read(); };

  onMounted(() => addEventListener('popstate', sync));
  onUnmounted(() => removeEventListener('popstate', sync));

  function set(next: string | null) {
    const url = new URL(location.href);
    if (next === null) url.searchParams.delete(name);
    else url.searchParams.set(name, next);
    history.pushState(null, '', url);
    value.value = next;
  }

  return { value, set };
}
