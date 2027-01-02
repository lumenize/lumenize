/** A membership waiting to be accepted: what its consent card shows, and its acceptance. */
import { answerTo, type Refusal } from './post';

export interface Consent {
  scope: string;
  /** The email the membership is for, which a person with two of them needs to tell. */
  email: string;
  /** Whether someone else put it here. Absent is no. */
  invited?: boolean;
  /** Whatever the inviter typed. */
  invitedByName?: string;
  /** The names already on file, to pre-fill. */
  nickname?: string;
  name?: string;
}

/** What a consent card's Accept sends. */
export interface AcceptedAs { nickname: string; name?: string }

/**
 * What stands between the people signed in at this browser and `scope`'s page. `consent` is the card of
 * the membership whose acceptance would open it. It can be one above: an admin of the account opens
 * every app in it. So the card names its own scope. `noAccess` is everyone signed in here, by email,
 * where none of them has a membership that opens it. There is neither where a fresh login opens it.
 */
export async function readConsent(scope: string): Promise<{ consent?: Consent; noAccess?: string[] }> {
  const { answer, refused } = await answerTo<Omit<Consent, 'scope'> & { universeGalaxyStarId: string; accepted: boolean }>('/auth/pending-membership', { scope });
  if (refused) return { noAccess: (refused as Refusal & { emails?: string[] }).emails };
  return answer.accepted ? {} : { consent: { ...answer, scope: answer.universeGalaxyStarId } };
}

/** Accept it. The names ride the acceptance itself, in one request, so a person cannot end up enrolled
 *  somewhere while the name everyone will see them by failed to save separately. */
export const acceptMembership = (scope: string, names: AcceptedAs) =>
  answerTo<unknown>('/auth/accept-membership', { scope, ...names });
