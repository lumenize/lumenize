// What the person is looking at rides the URL: the almanac, the season, the open page.
import { ref } from 'vue';

export const query = ref(new URLSearchParams(location.search));

addEventListener('popstate', () => {
  query.value = new URLSearchParams(location.search);
});

/** Set or remove URL parameters (null removes), and push a history entry so Back returns. */
export function navigate(updates: Record<string, string | null>, replace = false): void {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  query.value = new URLSearchParams(url.search);
  window.scrollTo({ top: 0 });
}
