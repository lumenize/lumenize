/**
 * A new person, brought into a scope as production brings one in: an invite somebody there sends,
 * the email it causes, and Accept on the page the email links to. The link is followed as sent.
 */
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { acceptInviteAndLogin, refreshAccessToken } from '../../test/lib/email-login';
import { invitedLink } from './browser';
import type { DevStack } from './harness';

/**
 * Resolves with the new person's session on `scope`'s own page, for `connectDriver`. `invite` sends
 * the invite to the address it is handed, whichever call the scenario is about.
 */
export async function joinByEmail(
  stack: Pick<DevStack, 'baseUrl'>, testToken: string, scope: string, nickname: string, invite: (email: string) => Promise<unknown>,
): ReturnType<typeof refreshAccessToken> {
  const origin = stack.baseUrl.replace(/\/$/, '');
  const email = uniqueTestEmail();
  const inviteLink = await invitedLink(testToken, email, () => invite(email));
  const { refreshToken } = await acceptInviteAndLogin({ baseUrl: origin, inviteLink, scope, names: { nickname } });
  return refreshAccessToken(origin, { refreshToken, authScope: scope }, scope);
}
