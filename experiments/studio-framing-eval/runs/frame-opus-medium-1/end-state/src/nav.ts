// What the person is looking at rides the URL: ?recipe=<id> or ?round=<id>.
import { ref } from 'vue';

type Route = { recipe: string | null; round: string | null };

function readRoute(): Route {
  const p = new URLSearchParams(location.search);
  return { recipe: p.get('recipe'), round: p.get('round') };
}

export const route = ref<Route>(readRoute());
addEventListener('popstate', () => { route.value = readRoute(); });

export function go(to: { recipe?: string; round?: string }) {
  const url = new URL(location.href);
  url.search = '';
  if (to.recipe) url.searchParams.set('recipe', to.recipe);
  if (to.round) url.searchParams.set('round', to.round);
  history.pushState(null, '', url);
  route.value = readRoute();
  scrollTo(0, 0);
}
