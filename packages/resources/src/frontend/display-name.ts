import type { NebulaStore } from './types';

/**
 * The name to show for whoever a `profileId` names: their nickname, else their full name. It answers
 * `undefined` where there is none to show, so each caller says what stands in for one,
 * `displayNameOf(store, profileId) ?? 'Someone'`. That covers a grant with no `profileId`, a Profile
 * that has not answered yet, and one that holds neither name. Read in a template or a `computed`, it
 * subscribes to the Profile, and what it shows follows the Profile as it changes.
 */
export function displayNameOf(store: NebulaStore, profileId: string | undefined): string | undefined {
  const profile: { name?: string; nickname?: string } | undefined = profileId ? store.lmz.profiles[profileId]?.value : undefined;
  return profile?.nickname || profile?.name || undefined;
}
