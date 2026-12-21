import { ref, watch } from 'vue';
import type { Hemisphere } from './stages';

/* Which half of the world the reader is in — a setting for this one browser, so it lives
   in localStorage and never in a resource. Northern until told otherwise. */
const KEY = 'gigi-kaizen:hemisphere';

function readStored(): Hemisphere {
  try {
    return localStorage.getItem(KEY) === 'south' ? 'south' : 'north';
  } catch {
    return 'north';
  }
}

export const hemisphere = ref<Hemisphere>(readStored());

watch(hemisphere, (value) => {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* a browser that will not keep it simply forgets between visits */
  }
});
