/**
 * app-chats — an app's chats: each is an orgTree node of the Star, beneath the one `chats` node,
 * and its grants are the people in it. The app's agent holds `admin` on `chats`, so it opens
 * every chat, and nobody else needs a grant there.
 */

import { InvalidArgumentError, isPersonSub, toRecordedClaims } from '@lumenize/mesh/client';
import type { LmzApi } from '@lumenize/mesh';
import type { AuthClaims } from '@lumenize/mesh/auth';
import { debug } from '@lumenize/debug';
import { agentOfStar, APP_CHATS_NODE_ID, CHAT_LABEL, chatKeyOf, peopleOf } from '@lumenize/resources';
import type { GrantedPerson, OrgNodeValue, Resources } from '@lumenize/resources';

/** The `chats` node as the Star hands it to its plane, which writes it wherever it builds a tree,
 *  and puts it right again before each chat opens and before the agent does anything in one. */
export function chatsNodeOf(star: string) {
  return {
    nodeId: APP_CHATS_NODE_ID, slug: 'chats', label: 'Chats',
    grants: [{ sub: agentOfStar(star), permission: 'admin' as const }],
  };
}

/** The people in a chat: each `sub` its orgTree node grants, with the `profileId` beside it. */
export function peopleIn(plane: Resources, chat: string): GrantedPerson[] {
  const node = plane.doRead(chat)?.value as OrgNodeValue | undefined;
  return node ? peopleOf(node) : [];
}

/**
 * The chat of the caller and `others`: the node beneath `chats` that grants exactly those people, or
 * a new one with `write` for each. The look and the create are one synchronous step, so two pages
 * that open one chat at once are answered one node. The agent creates it, so the node's own record
 * names the agent alone, and the log line here is what says who asked (ADR-016).
 *
 * The caller is whoever the claims in hand name: a page's own, or the ones on the post that an agent's
 * call is for.
 *
 * @throws InvalidArgumentError when anyone named, the caller included, is no person: `anyone`, an
 *   agent or a mesh node would be in the chat and never read it.
 */
export function openChat(lmz: LmzApi, plane: Resources, others: string[]): string {
  const opener = toRecordedClaims(lmz.callContext.originAuth?.claims as unknown as AuthClaims);
  if (!Array.isArray(others)) throw new InvalidArgumentError('A chat is opened with a list of the `sub`s of the other people in it');
  const people = new Set([opener.sub, ...others]);
  for (const sub of people) {
    if (!isPersonSub(sub)) throw new InvalidArgumentError(`A chat holds people alone, and ${JSON.stringify(sub)} is no person's \`sub\``);
  }
  // Without the node, or the agent's `admin` on it, no chat opens.
  plane.restoreHostNode();
  const star = lmz.instanceName!;
  const chatKey = chatKeyOf(people);
  return lmz.asAgentPrincipal(agentOfStar(star), () => {
    const tree = plane.requests.orgTree(undefined);
    for (const [nodeId, { value }] of Object.entries(tree.getState())) {
      if (value.parents.includes(APP_CHATS_NODE_ID) && chatKeyOf(Object.keys(value.grants)) === chatKey) return nodeId;
    }
    const nodeId = crypto.randomUUID();
    plane.withProfilesOf([opener], () => tree.ensureNode(nodeId, APP_CHATS_NODE_ID, `chat-${nodeId.slice(-12)}`, CHAT_LABEL,
      [...people].map((sub) => ({ sub, permission: 'write' as const }))));
    debug('nebula.Star.chats').info('chat created', { name: star, nodeId, people: [...people], recordedClaims: opener });
    return nodeId;
  });
}

/** Post in a chat as the app's agent. */
export async function postAsAgent(lmz: LmzApi, plane: Resources, chat: string, content: string): Promise<void> {
  await lmz.asAgentPrincipal(agentOfStar(lmz.instanceName!), () =>
    plane.ensureResources({ [crypto.randomUUID()]: { typeName: '_ChatMessage', nodeId: chat, value: { content } } }));
}
