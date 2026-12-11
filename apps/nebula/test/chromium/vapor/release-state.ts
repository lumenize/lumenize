/** What `store-read-release.test.ts` hands the reading fixtures: the store, and the ids they read. */
import { ref } from 'vue';

export const holder: { store?: any } = {};
export const selected = ref('');
export const fixed = ref('');
