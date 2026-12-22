import { computed } from 'vue';
import { client, store } from './nebula';
import type { Hemisphere } from './almanac';

/**
 * This keeper's hemisphere, read from the preferences kept beside their notebook
 * (one per person, keyed by their own sub). Reading it in a component's setup
 * subscribes to it, so flipping the setting reorders the year at once.
 */
export function useHemisphere() {
  const me = client.claims.sub;
  return computed<Hemisphere>(() =>
    store.resources.Preferences?.[me]?.value?.hemisphere === 'southern' ? 'southern' : 'northern',
  );
}
