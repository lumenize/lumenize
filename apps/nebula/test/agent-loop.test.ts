/**
 * What a page of Studio reads off the agent's posts and rounds: which call acted for whom, in what
 * order, and the name a post stands under. Each is a function of its arguments, which is why these need
 * no running system; `waiting-posts-answered` reads the same bylines behind real logins and the real model.
 */
import { describe, it, expect } from 'vitest';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import type { ParticipantRef } from '@lumenize/resources/client';
import { answersLine, messageByline, toolCallMarks, turnCalls, roundsOf } from '../src/participants';
import { ROUNDS_NODE_ID } from '../src/chat-constants';

describe('toolCallMarks and turnCalls, read from a turn\'s rounds', () => {
  const AGENT = { sub: NEBULA_SUB, profileId: NEBULA_SUB };
  const raw = (name: string, args: string, id: string) => ({ id, type: 'function', function: { name, arguments: args } });
  const byAgent = { recordedClaims: AGENT };
  // Out of order, as a query may answer them.
  const rounds = [
    { value: { index: 2, text: 'writing', calls: [
      { raw: raw('write_file', '{"path":"a.vue","content":"x"}', 'w1'), messageSnapshot: { id: 'a1', validFrom: '2026-11-19T00:00:00.001Z' }, claims: { sub: 'austen', profileId: 'p-austen', act: AGENT }, result: { written: 'a.vue' } },
    ] }, meta: byAgent },
    { value: { index: 1, text: 'reading', calls: [
      { raw: raw('read_file', '{"path":"AGENTS.md"}', 'r1'), messageSnapshot: { id: 'j1', validFrom: '2026-11-19T00:00:00.002Z' }, claims: { sub: 'jennifer', profileId: 'p-jennifer', act: AGENT }, result: { path: 'AGENTS.md' } },
      { raw: raw('mark_complete', '{ not json', 'c1'), error: 'malformed tool arguments' },
    ] }, meta: byAgent },
  ];

  // Mutation: key a mark by its place in the list rather than its round and call → `0`, `1`.
  it('marks each tool call that recorded its claims, by round and call, the agent first and the person it acted for last', () => {
    expect(toolCallMarks(rounds).map((m) => [m.index, m.name, m.message, m.parties.map((p) => p.sub)])).toEqual([
      ['1.0', 'read_file', 'j1', [NEBULA_SUB, 'jennifer']],
      ['2.0', 'write_file', 'a1', [NEBULA_SUB, 'austen']],
    ]);
  });

  // Mutation: keep the order the query answered in → the write comes first.
  it('lists a turn\'s calls in round order, each with its arguments parsed, or as written when they do not parse', () => {
    expect(turnCalls(rounds).map((c) => [c.round, c.call, c.name, c.args, c.error])).toEqual([
      [1, 0, 'read_file', { path: 'AGENTS.md' }, undefined],
      [1, 1, 'mark_complete', '{ not json', 'malformed tool arguments'],
      [2, 0, 'write_file', { path: 'a.vue', content: 'x' }, undefined],
    ]);
    expect(roundsOf('m1')).toEqual({ typeName: '_ChatRound', nodeId: ROUNDS_NODE_ID, filter: { 'value.message': 'm1' } });
  });
});

describe('messageByline and answersLine', () => {
  const AGENT = { sub: NEBULA_SUB, profileId: NEBULA_SUB };
  const names: Record<string, string> = { [NEBULA_SUB]: 'Lumenize', jennifer: 'Jennifer', austen: 'Austen', coach: 'Coach', user: 'Dana' };
  const nameOf = (p: ParticipantRef): string => names[p.sub]!;
  const jennifer = { sub: 'jennifer', profileId: 'p-j' };
  const austen = { sub: 'austen', profileId: 'p-a' };
  const impersonated = { sub: 'user', profileId: 'p-u', act: { sub: 'coach', profileId: 'p-c' } };

  it("names the agent alone, and a person's post by its own chain", () => {
    expect(messageByline(AGENT, nameOf)).toBe('Lumenize');
    expect(messageByline(austen, nameOf)).toBe('Austen');
    expect(messageByline(impersonated, nameOf)).toBe('Coach for Dana');
  });

  it('names the author of each post an agent message answers', () => {
    expect(answersLine([austen], nameOf)).toBe('Answers Austen');
    expect(answersLine([jennifer, austen], nameOf)).toBe('Answers Jennifer and Austen');
    expect(answersLine([impersonated], nameOf)).toBe('Answers Coach for Dana');
    // Two posts by one person name them once.
    expect(answersLine([jennifer, jennifer], nameOf)).toBe('Answers Jennifer');
    // Two people who share a display name are two people. Mutation: de-duplicate by the
    // rendered name → this reads `Answers Sam`.
    expect(answersLine([jennifer, austen], () => 'Sam')).toBe('Answers Sam and Sam');
  });

  it('says nothing of whom a message answers when it answers nothing', () => {
    expect(answersLine([], nameOf)).toBeUndefined();
  });
});
