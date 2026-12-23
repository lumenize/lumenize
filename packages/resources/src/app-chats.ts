/**
 * An app's chats, for the two ends that must agree on them: the Star that runs the agent's turns,
 * and a page that shows a chat.
 */
import type { QueryDescriptor } from './query-hash';
import type { SnapshotMeta } from './snapshots';

/**
 * The query for the posts of the chat at the orgTree node `chatNodeId`. A piece of a running turn
 * goes only to a page whose subscription is this exact query, so both ends build it here.
 *
 * It names the node in its filter too, since a query reads what is beneath its node as well, and a
 * post on a node beneath the chat's is none of the chat's. No index has a post's node, so the query
 * scans, over the posts of this one chat.
 */
export function postsOf(chatNodeId: string): QueryDescriptor {
  return { typeName: '_ChatMessage', nodeId: chatNodeId, filter: { 'meta.nodeId': chatNodeId }, allowScan: true };
}

/**
 * Whether an agent wrote a snapshot as itself, and not a person. An agent that acts for someone
 * keeps that person's `sub`, with its own in `act`, so what it writes that way is the person's.
 */
export function writtenByAgent(meta: Pick<SnapshotMeta, 'recordedClaims'>): boolean {
  return isAgentPrincipal(meta.recordedClaims.sub);
}

/** Whether `sub` names an agent principal, such as `agent:acme.groceries` (ADR-025). */
export function isAgentPrincipal(sub: string): boolean {
  return sub.startsWith('agent:');
}
