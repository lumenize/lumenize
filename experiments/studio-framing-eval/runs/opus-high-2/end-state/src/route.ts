// What the person is looking at rides the URL: the almanac, the open recipe, the page of it,
// and the season filter. Back and forward move through them.
import { reactive } from 'vue';

export interface Route {
  almanac: string | null;
  recipe: string | null;
  page: string | null;
  season: string | null;
  /** The earlier round of the open recipe laid beside this one, by its year and season, as "2026-autumn". */
  round: string | null;
}

function read(): Route {
  const p = new URLSearchParams(location.search);
  return {
    almanac: p.get('almanac'),
    recipe: p.get('recipe'),
    page: p.get('page'),
    season: p.get('season'),
    round: p.get('round'),
  };
}

export const route = reactive<Route>(read());

addEventListener('popstate', () => Object.assign(route, read()));

function urlFor(patch: Partial<Route>): URL {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(patch)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  return url;
}

export function hrefFor(patch: Partial<Route>): string {
  const url = urlFor(patch);
  return url.pathname + url.search;
}

export function go(patch: Partial<Route>): void {
  history.pushState(null, '', urlFor(patch));
  Object.assign(route, read());
  window.scrollTo({ top: 0 });
}
