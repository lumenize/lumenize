import { client } from './nebula';

/**
 * The signed-in person's name, as their profile holds it, for "written by".
 * Waits for the profile to arrive: a read of store.lmz.profiles from a click handler
 * is not subscribed yet, so it would answer nothing and the entry would say "Me".
 */
export async function myDisplayName(): Promise<string> {
  const sub = client.subscribeProfile(client.claims.profileId);
  try {
    const snap = await sub.snapshot;
    const p = snap?.value as { name?: string; nickname?: string } | undefined;
    return p?.name?.trim() || p?.nickname?.trim() || 'Me';
  } catch {
    return 'Me';
  } finally {
    sub[Symbol.dispose]();
  }
}
