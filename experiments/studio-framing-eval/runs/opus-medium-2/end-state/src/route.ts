// What the person is looking at rides the URL, so a shared link lands on the same view.
import { reactive } from 'vue';

// `view` is which way into the almanac: absent = Today, or 'inspiration' / 'season'.
type Key = 'almanac' | 'view' | 'season' | 'recipe' | 'panel';
const KEYS: Key[] = ['almanac', 'view', 'season', 'recipe', 'panel'];

function read(): Record<Key, string | null> {
  const p = new URLSearchParams(location.search);
  return { almanac: p.get('almanac'), view: p.get('view'), season: p.get('season'), recipe: p.get('recipe'), panel: p.get('panel') };
}

export const route = reactive(read());
addEventListener('popstate', () => Object.assign(route, read()));

/** Changes the URL's parameters (null removes one) and follows it. */
export function go(changes: Partial<Record<Key, string | null>>, replace = false): void {
  const url = new URL(location.href);
  for (const k of KEYS) {
    if (!(k in changes)) continue;
    const v = changes[k];
    if (v == null) url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  Object.assign(route, read());
}
