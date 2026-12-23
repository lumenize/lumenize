/**
 * app-chats — an app's chats: each is an orgTree node of the Star, beneath the one `chats` node,
 * and its grants are the people in it. The app's agent holds `admin` on `chats`, so it opens
 * every chat, and nobody else needs a grant there.
 */

import { InvalidArgumentError, isPersonSub } from '@lumenize/mesh/client';
import type { RecordedClaims } from '@lumenize/mesh/client';
import type { LmzApi } from '@lumenize/mesh';
import { debug } from '@lumenize/debug';
import { APP_CHATS_NODE_ID } from '@lumenize/resources';
import type { OrgNodeValue, Resources } from '@lumenize/resources';

/** The app a Star belongs to: `acme.groceries` for `acme.groceries.dev`. */
export function appOfStar(star: string): string {
  return star.split('.').slice(0, 2).join('.');
}

/** The agent of the app a Star belongs to: `agent:acme.groceries` for `acme.groceries.dev`. */
export function agentOfStar(star: string): string {
  return `agent:${appOfStar(star)}`;
}

/** The `chats` node as the Star hands it to its plane, which writes it wherever it builds a tree
 *  and puts it right again before each chat opens. */
export function chatsNodeOf(star: string) {
  return {
    nodeId: APP_CHATS_NODE_ID, slug: 'chats', label: 'Chats',
    grants: [{ sub: agentOfStar(star), permission: 'admin' as const }],
  };
}

/** The people in a chat: each `sub` its orgTree node grants, with the `profileId` beside it. */
export function peopleIn(plane: Resources, chat: string): Array<{ sub: string; profileId?: string }> {
  const grants = (plane.doRead(chat)?.value as OrgNodeValue | undefined)?.grants ?? {};
  return Object.entries(grants).filter(([sub]) => isPersonSub(sub)).map(([sub, { profileId }]) => ({ sub, ...(profileId ? { profileId } : {}) }));
}

/**
 * The chat of `opener` and `others`: the node beneath `chats` that grants exactly those people, or
 * a new one with `write` for each. The look and the create are one synchronous step, so two pages
 * that open one chat at once are answered one node. The agent creates it, so the node's own record
 * names the agent alone, and the log line here is what says who asked (ADR-016).
 *
 * `opener` is the claims the request was made under: a page's own, or the ones on the post the
 * agent is answering.
 *
 * @throws InvalidArgumentError when anyone named, the opener included, is no person: `anyone`, an
 *   agent or a mesh node would be in the chat and never read it.
 */
export function openChat(lmz: LmzApi, plane: Resources, opener: RecordedClaims, others: string[]): string {
  if (!Array.isArray(others)) throw new InvalidArgumentError('A chat is opened with a list of the `sub`s of the other people in it');
  const people = new Set([opener.sub, ...others]);
  for (const sub of people) {
    if (!isPersonSub(sub)) throw new InvalidArgumentError(`A chat holds people alone, and ${JSON.stringify(sub)} is no person's \`sub\``);
  }
  // Without the node, or the agent's `admin` on it, no chat opens.
  plane.restoreHostNode();
  const star = lmz.instanceName!;
  return lmz.asAgentPrincipal(agentOfStar(star), () => {
    const tree = plane.requests.orgTree(undefined);
    for (const [nodeId, { value }] of Object.entries(tree.getState())) {
      const granted = Object.keys(value.grants);
      if (value.parents.includes(APP_CHATS_NODE_ID) && granted.length === people.size && granted.every((sub) => people.has(sub))) return nodeId;
    }
    const nodeId = crypto.randomUUID();
    plane.withProfilesOf([opener], () => tree.ensureNode(nodeId, APP_CHATS_NODE_ID, `chat-${nodeId.slice(-12)}`, 'Chat',
      [...people].map((sub) => ({ sub, permission: 'write' as const }))));
    debug('nebula.Star.chats').info('chat created', { name: star, nodeId, people: [...people], recordedClaims: opener });
    return nodeId;
  });
}
