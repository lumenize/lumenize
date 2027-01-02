/**
 * An app's chats, for the two ends that must agree on them: the Star that runs the agent's turns,
 * and a page that shows a chat.
 */
import { isAgentSub, isPersonSub } from '@lumenize/mesh/client';
import type { RecordedClaims } from '@lumenize/mesh/client';
import { getNodeAncestors, getNodeDescendants, grantIn, ROOT_NODE_ID } from './org-ops';
import type { OrgNodeValue, OrgTreeView } from './org-ops';
import type { QueryDescriptor } from './query-hash';
import type { SnapshotMeta } from './snapshots';

/** The app a Star belongs to: `acme.groceries` for `acme.groceries.dev`. */
export function appOfStar(star: string): string {
  return star.split('.').slice(0, 2).join('.');
}

/** The agent of the app a Star belongs to: `agent:acme.groceries` for `acme.groceries.dev`. It is
 *  the agent's `sub` in the Star's orgTree and the `profileId` of its Profile alike. */
export function agentOfStar(star: string): string {
  return `agent:${appOfStar(star)}`;
}

/** What an app's agent is called until the app's admin names it. */
export const NEW_AGENT_NAME = 'Agent';

/** The id of an app's one `_AgentSettings`, which its Galaxy writes empty as it is created. */
export const AGENT_SETTINGS_ID = '00000000-0000-4000-8000-000000000006';

/**
 * The line a chat with one person begins with. It is no post, so the page shows it and the Star
 * puts it ahead of that person's first post in what the model is sent. `openingLine` is the app's
 * own, from its `_AgentSettings`.
 */
export function openingLineOf(agentName: string, openingLine?: string): string {
  return `I'm ${agentName}. ${openingLine?.trim() || 'What can I do for you?'}`;
}

/** The label a chat's orgTree node is created with, which names no chat in particular. */
export const CHAT_LABEL = 'Chat';

/** A person as a grant names them. */
export interface GrantedPerson { sub: string; profileId?: string }

/** The people an orgTree node grants, each with the `profileId` beside the grant. */
export function peopleOf({ grants }: Pick<OrgNodeValue, 'grants'>): GrantedPerson[] {
  return Object.entries(grants).filter(([sub]) => isPersonSub(sub)).map(([sub, { profileId }]) => ({ sub, ...(profileId ? { profileId } : {}) }));
}

/**
 * The people to offer `viewer` for a chat, once each: everyone granted an orgTree node that the viewer
 * is granted too, or one above it or beneath it. In a wedding planner's app a bride is offered her
 * groom and the planner who has every wedding, and nobody from another wedding. The viewer is in the
 * list. One with dominion over the mesh node, who may hold no grant, is offered everyone.
 *
 * `from` names an orgTree node to start at instead of the viewer's own.
 *
 * It decides who is offered and hides nobody, since every member may read the whole tree (ADR-008).
 */
export function peopleToOffer(tree: OrgTreeView, viewer: { sub: string; dominion: boolean }, from?: string): GrantedPerson[] {
  const starts = from !== undefined ? [from] : viewer.dominion ? [ROOT_NODE_ID]
    : Object.keys(tree.nodes).filter((nodeId) => grantIn(tree.nodes[nodeId]!.value.grants, viewer.sub));
  const shared = new Set(starts.flatMap((nodeId) => [nodeId, ...getNodeAncestors(tree, nodeId), ...getNodeDescendants(tree, nodeId)]));
  const people = new Map<string, GrantedPerson>();
  for (const [nodeId, { value }] of Object.entries(tree.nodes)) {
    if (!shared.has(nodeId)) continue;
    for (const person of peopleOf(value)) if (!people.get(person.sub)?.profileId) people.set(person.sub, person);
  }
  return [...people.values()];
}

/**
 * Which chat it is that grants exactly these `sub`s, as one string. Give it every `sub` a chat's
 * node grants, and not its people alone: a node that `anyone` may read too is another chat than the
 * one of the same two people.
 */
export function chatKeyOf(subs: Iterable<string>): string {
  return [...subs].sort().join(' ');
}

/** Orders posts as they were written, and by id where one transaction wrote several. */
export function byMoment(a: { id: string; validFrom: string }, b: { id: string; validFrom: string }): number {
  return a.validFrom < b.validFrom ? -1 : a.validFrom > b.validFrom ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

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
  return isAgentSub(meta.recordedClaims.sub);
}

/** A party to a snapshot: `agent` when an agent wrote it as itself, else `human`. */
export type ParticipantKind = 'agent' | 'human';

/** One rendered party: the id display resolves through (`store.lmz.profiles[profileId]`). */
export interface ParticipantRef {
  sub: string;
  kind: ParticipantKind;
  /** The party's PUBLIC profile address (ADR-012/013 — display-only, stamped at write time).
   *  Absent only on pre-stamp cold records (pre-alpha degrades to the bare `sub`). */
  profileId?: string;
}

/**
 * `kind` from the stamp: a message is an agent's when its recorded SUBJECT is one, which posts as
 * itself and with no `act`. A person's write an agent made for them records the person as subject
 * and the agent as `act`, and is that person's. No client can write an agent as a subject: only the
 * host's own code runs under an agent's claims.
 */
export function deriveKind(recordedClaims: Pick<RecordedClaims, 'sub'>): ParticipantKind {
  return isAgentSub(recordedClaims.sub) ? 'agent' : 'human';
}

/**
 * Every party to a record, BYLINE ORDER — the whole chain top-down (`{actor} for
 * {principal}`), every party deliberately shown: the outermost actor first, any deeper actors
 * next (a coach who was impersonating), the SUBJECT last. A subject-only record yields one
 * entry, as an agent message does, and a person's own post. The byline renders each entry's
 * name (resolved via its `profileId`) joined with " for " — *{coach} for {user}* on an
 * impersonated post, no parentheses.
 */
export function deriveParticipants(recordedClaims: RecordedClaims): ParticipantRef[] {
  const party = (p: { sub: string; profileId?: string }): ParticipantRef => ({
    sub: p.sub,
    kind: deriveKind(p),
    ...(p.profileId ? { profileId: p.profileId } : {}),
  });
  const parties: ParticipantRef[] = [];
  for (let a = recordedClaims.act; a; a = a.act) parties.push(party(a));
  parties.push(party(recordedClaims));
  return parties;
}

/** What the answered check reads of one message in a thread: its id, who its current snapshot
 *  records as its writer, and the posts its value says it answers. */
export interface ThreadMessage {
  id: string;
  /** The recorded SUBJECT of the message's current snapshot. */
  sub: string;
  answers?: readonly string[];
}

/**
 * The posts of `thread` that are answered. This is the one place that decides it, for Studio's
 * agent, for an app's, and for the pages of both: a post is answered when a message whose recorded
 * subject is an agent names it in `answers`. A person's message naming a post answers nothing, and
 * neither does an agent message a person has since edited, whose current snapshot records that
 * person, so nobody can silence someone else's post. A later agent message that does not name a post
 * leaves it waiting: *Done, Jennifer* follows Austen's post and does not answer it.
 */
export function answeredPosts(thread: readonly ThreadMessage[]): Set<string> {
  return new Set(thread.flatMap(({ sub, answers }) => (isAgentSub(sub) ? answers ?? [] : [])));
}

/** The people's posts in `thread` that no agent has answered ({@link answeredPosts}), in thread order. */
export function waitingPosts(thread: readonly ThreadMessage[]): string[] {
  const answered = answeredPosts(thread);
  return thread.filter((m) => !isAgentSub(m.sub) && !answered.has(m.id)).map((m) => m.id);
}
