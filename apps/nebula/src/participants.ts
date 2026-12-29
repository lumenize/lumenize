/**
 * Participant derivation — how a post's displayed identity is computed, in one
 * pure, client-safe module, which Studio's render and the tests both consume. The queries for what
 * a turn left behind are here too, so that Studio, the Galaxy and the tests ask the same ones.
 *
 * **Who wrote a post derives ONLY from the server-stamped `meta.recordedClaims`** (the claims
 * the write ran under: author from `sub`, and `kind` from whether that subject is the agent) —
 * never from anything in the post's VALUE. That is what makes author spoofing impossible:
 * typia is non-strict, so a hostile client can persist `author`/`role`/any excess key at rest,
 * and nothing here reads it.
 *
 * A post's value is read in the places that say so, and only on a post whose recorded
 * subject is the agent: {@link waitingPosts} and {@link messageByline}. No client can write as
 * the agent, since only the Galaxy's own code runs under the agent's claims, so what such a value
 * says is the Galaxy's word and never a person's. {@link toolCallMarks} reads the rounds, which no
 * client can write at all.
 *
 * `kind` is DERIVED, never stored: a stored kind would be a second, client-writable
 * source of truth that can contradict the stamp, and deriving means a future agent type
 * needs no data rewrite.
 */

import { isPersonSub, NEBULA_SUB } from '@lumenize/mesh/client';
import type { RecordedClaims } from '@lumenize/mesh/client';
import { deriveParticipants, peopleOf, ROOT_NODE_ID, waitingPosts } from '@lumenize/resources/client';
import type { GrantedPerson, OrgNodeValue, ParticipantRef, QueryDescriptor, ThreadMessage } from '@lumenize/resources/client';
import { CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID, type MessageSnapshot } from './chat-constants';

/**
 * The people in Studio's chat, once each: whoever an orgTree node grants the chat to, and whoever has
 * posted in it. An admin of the app may hold no grant, and no mesh node keeps a list of them, so one is
 * in the chat from their first post on. `nodeOf` answers an orgTree node's value, and `posts` is the claims
 * on each post. Someone with two memberships is one person, by their `profileId`.
 *
 * The Galaxy asks it whether to answer every post, and Studio's page whether to expect an answer.
 */
export function peopleInStudio(nodeOf: (nodeId: string) => OrgNodeValue | undefined, posts: Iterable<RecordedClaims>): GrantedPerson[] {
  // A grant above `messages` covers the chat too.
  const granted = [MESSAGES_NODE_ID, CHAT_NODE_ID, ROOT_NODE_ID].flatMap((nodeId) => { const node = nodeOf(nodeId); return node ? peopleOf(node) : []; });
  const posted = [...posts].filter(({ sub }) => isPersonSub(sub)).map(({ sub, profileId }) => ({ sub, profileId }));
  const people: GrantedPerson[] = [];
  // The posts first, since each names its writer's Profile, and a grant may not.
  for (const person of [...posted, ...granted]) {
    if (!people.some(({ sub, profileId }) => sub === person.sub || (profileId !== undefined && profileId === person.profileId))) people.push(person);
  }
  return people;
}

/** What Studio marks one tool call with: the id of the person's post it acted for, and whose
 *  claims it ran under, in byline order, the agent first and the person it acted for last. */
export interface ToolCallMark {
  /** Where the call sits in its turn, `{round}.{call}`: `3.0` is round 3's first call. */
  index: string;
  name: string;
  message: string;
  parties: ParticipantRef[];
}

/**
 * The query that reads the rounds of one turn, by its reply's id: `_ChatRound where message == id`,
 * at the orgTree node that holds them, which for Studio's agent is `rounds`. Every reader of a
 * turn's rounds asks it, and it is built only here.
 */
export function roundsOf(replyId: string, nodeId: string = ROUNDS_NODE_ID): { typeName: '_ChatRound'; nodeId: string; filter: { 'value.message': string } } {
  return { typeName: '_ChatRound', nodeId, filter: { 'value.message': replyId } };
}

/**
 * The query for what every turn of the chat came to: each `TurnSummary` under the `rounds` node. A
 * member with `write` at `messages` can create a `TurnSummary` there, so a reader that asked at
 * the root, or at `messages`, would show theirs as the agent's. It scans, over one small resource a turn.
 */
export const TURN_SUMMARIES = { typeName: 'TurnSummary', nodeId: ROUNDS_NODE_ID, allowScan: true } as const satisfies QueryDescriptor;

/** The query for the builds `.dev` has served: each `ServedBuild` under the `messages` node. The one
 *  with the latest write is the one it serves now. It scans, over one small resource a landing. */
export const SERVED_BUILDS = { typeName: 'ServedBuild', nodeId: MESSAGES_NODE_ID, allowScan: true } as const satisfies QueryDescriptor;

/** One call of a turn, read from its round: where it sits, what the model asked for, and what
 *  it came to. `messageSnapshot`, `claims`, `result` and `error` are absent on a call that never ran. */
export interface TurnCall {
  /** Its round's index, from 1. */
  round: number;
  /** Its place in the round, from 0. */
  call: number;
  name: string;
  /** The arguments the model wrote, parsed, or the text itself when it did not parse. */
  args: unknown;
  result?: unknown;
  error?: string;
  messageSnapshot?: MessageSnapshot;
  claims?: RecordedClaims;
}

/** A round as a query answers it. */
type RoundSnapshot = { value: unknown };
type StoredCallValue = { raw?: { function?: { name?: string; arguments?: string } }; messageSnapshot?: MessageSnapshot; claims?: RecordedClaims; result?: unknown; error?: string };

/** Every call of a turn, in order, from its rounds as {@link roundsOf} answers them. */
export function turnCalls(rounds: ReadonlyArray<RoundSnapshot>): TurnCall[] {
  const values = rounds.map((r) => r.value as { index?: number; calls?: StoredCallValue[] })
    .filter((v) => typeof v?.index === 'number' && Array.isArray(v.calls))
    .sort((a, b) => a.index! - b.index!);
  const out: TurnCall[] = [];
  for (const round of values) {
    round.calls!.forEach((c, call) => {
      const text = c.raw?.function?.arguments;
      let args: unknown = text;
      try { args = text === undefined ? undefined : JSON.parse(text); } catch { /* the text stands */ }
      out.push({
        round: round.index!, call, name: c.raw?.function?.name ?? '', args,
        ...(c.result !== undefined ? { result: c.result } : {}),
        ...(c.error !== undefined ? { error: c.error } : {}),
        ...(c.messageSnapshot !== undefined ? { messageSnapshot: c.messageSnapshot } : {}),
        ...(c.claims !== undefined ? { claims: c.claims } : {}),
      });
    });
  }
  return out;
}

/**
 * The marks for the tool calls of a turn, read from its rounds, one per call that
 * recorded the claims it ran under. They attest whose authority each call used: the model also
 * says so in its reply, and only this record, which the Galaxy wrote as the call ran, can be
 * relied on.
 *
 * Every round {@link roundsOf} answers is the turn's, since no page can write a `_ChatRound`,
 * whatever grant or dominion its caller holds.
 */
export function toolCallMarks(rounds: ReadonlyArray<RoundSnapshot>): ToolCallMark[] {
  const marks: ToolCallMark[] = [];
  for (const c of turnCalls(rounds)) {
    if (c.messageSnapshot && c.claims?.sub) marks.push({ index: `${c.round}.${c.call}`, name: c.name, message: c.messageSnapshot.id, parties: deriveParticipants(c.claims) });
  }
  return marks;
}

/** A post as the client's store holds it, as far as the answered check reads it. */
export type StoredMessage = { value?: { answers?: readonly string[] }; meta?: { recordedClaims?: { sub?: string } } } | undefined;

/**
 * Whether the post `postId` is answered, read from the chat's posts as the store holds them:
 * `ids` in thread order, each looked up with `message`. It is {@link waitingPosts} over what has
 * loaded so far, so a post is answered when one of the agent's posts names it in `answers`. A post
 * whose own snapshot has not loaded yet is not answered.
 */
export function postAnswered(postId: string, ids: readonly string[], message: (id: string) => StoredMessage): boolean {
  const thread: ThreadMessage[] = [];
  for (const id of ids) {
    const stored = message(id);
    const sub = stored?.meta?.recordedClaims?.sub;
    if (sub) thread.push({ id, sub, answers: stored!.value?.answers });
  }
  return thread.some((m) => m.id === postId) && !waitingPosts(thread).includes(postId);
}

/**
 * A post's byline. A person's reads as its own chain, top-down: *Austen*, or *{coach}
 * for {user}* on an impersonated post. The agent's reads *Lumenize, re: Austen*, naming
 * the author of each post it answers by that post's own recorded chain, so an answer to an
 * impersonated post reads *Lumenize, re: {coach} for {user}*, and two answered posts read
 * *Lumenize, re: Jennifer and Austen*. One that answers nothing, as a handler's
 * outcome post does, reads *Lumenize*.
 *
 * It says *re:* and not *for*: the post is the agent's own, and only its tool calls ran
 * under a person's claims, which {@link toolCallMarks} shows. `answered` is the recorded
 * claims of each post its value names in `answers`, which the caller looks up; it
 * is read only when the post's recorded subject is the agent.
 */
export function messageByline(
  recordedClaims: RecordedClaims,
  answered: readonly RecordedClaims[],
  nameOf: (party: ParticipantRef) => string,
): string {
  const chain = (claims: RecordedClaims): string => deriveParticipants(claims).map(nameOf).join(' for ');
  const own = chain(recordedClaims);
  if (recordedClaims.sub !== NEBULA_SUB) return own;
  // One entry per person, by `sub`: two people who share a display name are both named.
  const people = new Map(answered.map((claims) => [deriveParticipants(claims).map((p) => p.sub).join(' '), chain(claims)]));
  const authors = [...people.values()];
  if (authors.length === 0) return own;
  const list = authors.length === 1 ? authors[0]! : `${authors.slice(0, -1).join(', ')} and ${authors[authors.length - 1]}`;
  return `${own}, re: ${list}`;
}
