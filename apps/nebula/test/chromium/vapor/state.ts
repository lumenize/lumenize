/** Module-level state the fixtures read and `vapor-constructs.test.ts` drives, so a test needs no handle on a component. */
import { ref } from 'vue';

export const memoKey = ref(0);
export const shown = ref(0);
/** Plain objects, so a write from inside a render or a hook triggers nothing. */
export const mountedCounts = { element: 0, component: 0, hook: 0 };
export const tick = ref(0);
export const instanceSeen: { setup?: boolean; mounted?: boolean; rerender: boolean[] } = { rerender: [] };
export const scopeSeen: { setup?: boolean } = {};

export function resetState(): void {
  memoKey.value = 0;
  shown.value = 0;
  Object.assign(mountedCounts, { element: 0, component: 0, hook: 0 });
  tick.value = 0;
  instanceSeen.setup = undefined;
  instanceSeen.mounted = undefined;
  instanceSeen.rerender = [];
  scopeSeen.setup = undefined;
}
