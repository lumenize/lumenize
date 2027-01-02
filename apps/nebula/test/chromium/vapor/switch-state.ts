/** What `store-getter-switch.test.ts` hands its fixtures, beside `release-state.ts`'s store and id. */
import { ref } from 'vue';
import type { ComputedRef, EffectScope } from 'vue';

/** Whether `PaneOnPage` shows its pane. */
export const paneShown = ref(true);
/** Whether `DetailThroughList` has anything to list. */
export const listShown = ref(false);
/** Each value `SwitchByWatch`'s watcher saw. */
export const seen: unknown[] = [];
/** The profile `ProfileBadge` reads, once there is one. */
export const profileId = ref<string | undefined>(undefined);
/** A computed the test makes outside any component, which `ShowsShared` renders. */
export const outside: { computed?: ComputedRef<{ value?: { title?: string } } | undefined> } = {};
/** The scope `NestedScope` reads in, which the test stops while the component stays. */
export const branch: { scope?: EffectScope } = {};
