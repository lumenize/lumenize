import { ref } from 'vue';

// What the person is looking at rides the URL: ?almanac=<node>&view=inspiration|season&recipe=<id> (no view = Today).
const read = () => new URLSearchParams(location.search);
export const params = ref(read());
addEventListener('popstate', () => { params.value = read(); });

/** Change the URL's parameters (null removes one) and remember it in history, so Back returns. */
export function go(changes: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.pushState(null, '', url);
  params.value = read();
  scrollTo(0, 0);
}
