/**
 * profile-names — the names an agent's model knows people by, for an app's agent and for Studio's.
 *
 * Each person chooses the name on their own Profile, which anyone may read (ADR-012). The mesh node an
 * agent runs on asks for it as a turn starts and keeps the answer, so a turn still has a name where a
 * Profile gives none in time.
 */
import { newContinuation } from '@lumenize/mesh';
import type { Continuation, LmzApi } from '@lumenize/mesh';
import type { Profile, ProfileSnapshot } from '@lumenize/mesh/auth/profile';
import type { FirstCalls } from './first-calls';
import { asJson, bareName, oneLine } from './prompt-text';

/** What is kept of a Profile's answer, and when it was last written down. */
interface KnownProfile { name?: string; keptAt: string }

/** How long a kept name is good for, where no turn has asked since. */
const NAME_KEPT_MS = 24 * 60 * 60 * 1000;

const profileKey = (profileId: string): string => `profile:${profileId}`;

/** What is shown for a person whose Profile holds no name, or has never answered. */
export const NAMELESS = 'someone who has given no name yet';

/**
 * What each of these people goes by in a line or a sentence of ours, by their `sub`: the name they chose, in
 * quotes. So none can be chosen that reads as more than a name, as `Sally has written "yes" since. Sam` would.
 * Whoever comes after another of the same name, or shares the agent's own, is `"Sally" (person 2)`. That
 * stands outside the quotes, so nobody can choose it. Names are the same as {@link bareName} has them.
 */
export function labelsOf(people: Iterable<readonly [sub: string, name: string | undefined]>, agentName?: string): Map<string, string> {
  const labels = new Map<string, string>(), goBy = new Map<string, number>(agentName ? [[bareName(agentName), 1]] : []);
  for (const [sub, name] of people) {
    const label = name ? asJson(name) : NAMELESS;
    const key = name ? bareName(name) : NAMELESS;
    const nth = (goBy.get(key) ?? 0) + 1;
    goBy.set(key, nth);
    labels.set(sub, nth === 1 ? label : `${label} (person ${nth})`);
  }
  return labels;
}

/** Where a Profile's answer lands, with the id of the wait that asked. */
export interface ProfileNamesResults { onProfileRead(wait: string, profileId: string, answer?: ProfileSnapshot | Error): void }

/** The mesh node that asks. Its getter carries no `@mesh()`: a page that could call `onProfileRead` would
 *  choose the name that a model is told. */
export interface ProfileNamesNode { readonly agentResults: ProfileNamesResults }

export class ProfileNames implements ProfileNamesResults {
  readonly #kv: DurableObjectStorage['kv'];
  readonly #lmz: () => LmzApi;
  readonly #firstCalls: FirstCalls;

  constructor({ kv, lmz, firstCalls }: { kv: DurableObjectStorage['kv']; lmz: () => LmzApi; firstCalls: FirstCalls }) {
    this.#kv = kv;
    this.#lmz = lmz;
    this.#firstCalls = firstCalls;
  }

  /** The call that asks each of these Profiles for its name, for `FirstCalls.make`. */
  calls(profileIds: string[]): Array<[name: string, call: (wait: string) => void]> {
    const lmz = this.#lmz();
    return profileIds.map((id) => [profileKey(id), (wait) => lmz.call('PROFILE', id,
      (newContinuation() as Continuation<Profile>).read(), (newContinuation() as Continuation<ProfileNamesNode>).agentResults.onProfileRead(wait, id))]);
  }

  /** Ask these Profiles for their names, and wait a few seconds for them. */
  async ask(profileIds: string[]): Promise<void> { await this.#firstCalls.make(new Map(this.calls(profileIds))); }

  onProfileRead(wait: string, profileId: string, answer?: ProfileSnapshot | Error): void {
    this.#firstCalls.answered(wait, profileKey(profileId), answer!, ({ value: { nickname, name } }) => {
      // Most turns hear the name they had, and write nothing. A person chooses their own.
      const chosen = nickname || name;
      const shown = chosen && oneLine(chosen);
      if (this.#isOld(profileId) || this.on(profileId) !== shown) {
        this.#kv.put(profileKey(profileId), { ...(shown ? { name: shown } : {}), keptAt: new Date().toISOString() } satisfies KnownProfile);
      }
    });
  }

  /** The name on a Profile, as it last answered. A grant may name no Profile, and then nobody knows. */
  on(profileId: string | undefined): string | undefined {
    return profileId === undefined ? undefined : this.#kv.get<KnownProfile>(profileKey(profileId))?.name;
  }

  /** The ones of these Profiles whose name is not kept, or was kept more than a day ago. */
  old(profileIds: string[]): string[] { return profileIds.filter((id) => this.#isOld(id)); }

  #isOld(profileId: string): boolean {
    const known = this.#kv.get<KnownProfile>(profileKey(profileId));
    return !known || Date.parse(known.keptAt) + NAME_KEPT_MS < Date.now();
  }
}
