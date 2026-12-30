/**
 * Who is in an app's chats, and what a page shows of each: read from the orgTree the page holds, and
 * from the Profiles its grants name.
 */
import { agentOfStar, APP_CHATS_NODE_ID, CHAT_LABEL, chatKeyOf, displayNameOf, isAgentSub, NEW_AGENT_NAME, peopleOf, picturePath } from '@lumenize/resources/frontend';
import type { GrantedPerson, NebulaStore, OrgTreeView } from '@lumenize/resources/frontend';

/**
 * What a page shows of a person or an agent. `picture` is absent where their Profile has none.
 * `fullName` shows when the pointer is over the picture, in place of `name`.
 */
export interface Shown { name: string; agent: boolean; picture?: string; fullName?: string }

/** One of an app's chats. It has no orgTree node until something is stored in it. */
export interface Chat {
  /** Which chat it is ({@link chatKeyOf}), the same before and after it has a node. */
  key: string;
  people: GrantedPerson[];
  /** A name someone gave it. */
  label?: string;
  nodeId?: string;
}

/** A chat that has its node, and when the tree last changed it. */
export interface StoredChat extends Chat { nodeId: string; validFrom: string }

/** The chat of exactly these people, before it has a node. */
export function chatWith(people: GrantedPerson[]): Chat {
  return { key: chatKeyOf(people.map(({ sub }) => sub)), people };
}

/** Every chat the tree holds, by its node's id. */
export function chatsIn(tree: OrgTreeView): Map<string, StoredChat> {
  return new Map([...tree.childrenByParent.get(APP_CHATS_NODE_ID) ?? []].flatMap((nodeId): Array<[string, StoredChat]> => {
    const node = tree.nodes[nodeId];
    if (!node) return [];
    const { label, grants } = node.value;
    return [[nodeId, {
      nodeId, key: chatKeyOf(Object.keys(grants)), people: peopleOf(node.value),
      ...(label === CHAT_LABEL ? {} : { label }), validFrom: node.meta?.validFrom ?? '',
    }]];
  }));
}

/**
 * What to show of whoever a `sub` names. Reading it in a template subscribes to the Profile, so a
 * new name shows at once. A Profile that has answered with no name is a person who was invited and
 * has not come yet, and one that has not answered shows nothing for a moment.
 */
export function shownOf(store: NebulaStore, { sub, profileId }: GrantedPerson): Shown {
  const entry = profileId ? store.lmz.profiles[profileId] as { value?: { picture?: string; name?: string } } | undefined : undefined;
  const known = picturePath(entry?.value?.picture);
  const agent = isAgentSub(sub);
  const shown = displayNameOf(store, profileId);
  const fullName = entry?.value?.name;
  return {
    name: shown ?? (!profileId ? 'Someone' : !entry?.value ? '' : agent ? NEW_AGENT_NAME : 'Invited'),
    agent, ...(known ? { picture: known } : {}), ...(fullName && fullName !== shown ? { fullName } : {}),
  };
}

/** The agent of the app this page belongs to, whose `sub` names its Profile too. */
export function agentOn(scope: string): GrantedPerson {
  const agent = agentOfStar(scope);
  return { sub: agent, profileId: agent };
}
