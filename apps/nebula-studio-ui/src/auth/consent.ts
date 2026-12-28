/** A membership waiting to be accepted: what its consent card shows, and its acceptance. */
import { answerTo } from './post';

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

/** The card of the membership waiting at `scope`, read behind this browser's session for it. There is
 *  none where the browser holds no such session, or where the membership is accepted already. */
export async function readConsent(scope: string): Promise<Consent | undefined> {
  const { answer } = await answerTo<Omit<Consent, 'scope'> & { accepted: boolean }>('/auth/pending-membership', { scope });
  return answer && !answer.accepted ? { ...answer, scope } : undefined;
}

/** Accept it. The names ride the acceptance itself, in one request, so a person cannot end up enrolled
 *  somewhere while the name everyone will see them by failed to save separately. */
export const acceptMembership = (scope: string, names: AcceptedAs) =>
  answerTo<unknown>('/auth/accept-membership', { scope, ...names });
