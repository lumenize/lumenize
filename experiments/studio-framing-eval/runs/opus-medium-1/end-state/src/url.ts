// What the person is looking at rides the URL: ?almanac=<nodeId>&recipe=<id>.
import { ref } from 'vue';

export const params = ref(new URLSearchParams(location.search));

addEventListener('popstate', () => {
  params.value = new URLSearchParams(location.search);
});

/** Go to a view: each key set to a string is set, each set to null is removed. */
export function go(changes: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.pushState(null, '', url);
  params.value = new URLSearchParams(url.search);
  window.scrollTo(0, 0);
}
