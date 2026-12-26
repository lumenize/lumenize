/**
 * A running turn is on record: its row before its first model call, each round as the reply
 * arrives and as each call lands, and what it came to in its `TurnSummary`.
 *
 * vitest-plugin with the model scripted, for what the real model cannot be made to do on cue: a
 * reply held at a chosen round, a turn whose rounds pass one page of a query. The turn's row
 * and the Workspace's blobs are rows no client sees. Every person here logs in through the real
 * Registry (ADR-009 rung 2). `rounds-as-they-land` reads a real turn's rounds in `/live`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import type { TransactionResult } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS, ROUNDS_NODE_ID, TURN_SUMMARIES } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import { universeAdminClient, createInvitedClient, turnCallsOf, turnSummaryOf, replyTo, turnRoundsOf } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const V = CHAT_MESSAGE_ONTOLOGY_VERSION;
const uniqueGalaxy = () => `ts-${crypto.randomUUID().slice(0, 8)}.app`;
const email = (tag: string) => `${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`;
const toolCall = (name: string, args: unknown, id: string) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const reply = (calls: unknown[], content = '') => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: calls } }] });

const entries: Array<{ namespace: string; message: string; data?: Record<string, unknown> }> = [];
beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
afterEach(() => clearDebugSink());
const held = (scope: string, what: 'model call held' | 'build held', call?: number) => vi.waitFor(() => expect(entries.some((e) =>
  e.namespace === 'nebula.GalaxyTest.hold' && e.message === what && e.data?.instanceName === scope && (call === undefined || e.data?.call === call))).toBe(true), { timeout: 15_000 });

/** An app's admin on its Galaxy's page, with the chat ontology installed and a chat subscription. */
async function app() {
  const scope = uniqueGalaxy();
  const { client: admin } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, email('admin'), V,
  );
  const probe = (remote: (g: any) => unknown): Promise<any> =>
    admin.lmz.callAsync('GALAXY', scope, remote(admin.ctn<GalaxyTest>()) as never);
  return {
    scope, admin, probe,
    replyTo: (post: string) => replyTo(admin, post), rounds: (message: string) => turnRoundsOf(admin, message),
    dispose: () => admin[Symbol.dispose](),
  };
}

describe('a turn is stored as a row and its rounds', { timeout: 90_000 }, () => {
  // MUTATION: store a round without its provider call (`raw`), and the per-round run rebuilds
  // nothing it can send.
  it('runs round by round through the Galaxy\'s own store, sending the model what a straight run sends', async () => {
    const script = [
      reply([toolCall('read_file', { path: 'AGENTS.md' }, 'r1')], 'reading'),
      reply([toolCall('build', {}, 'b1')], 'building'),
      reply([{ id: 'w1', type: 'function', function: { name: 'write_file', arguments: '{ not json' } }], 'oops'),
      reply([toolCall('read_file', { path: 'src/App.vue' }, 'r2')], 'again'),
      reply([toolCall('mark_complete', { message: 'done' }, 'c1')]),
    ];
    const runs: Array<{ out: { stop: string; invocations: number; params: unknown[] }; seen: unknown[][] }> = [];
    for (const perRound of [false, true]) {
      const a = await app();
      await a.probe((g) => g.setBuildFaultsForTest({ findings: ['src/App.vue(1,1): error TS2339: Property x does not exist.'] }));
      const out = await a.probe((g) => g.runOverStoreForTest(crypto.randomUUID(), 'look around', script, perRound));
      runs.push({ out, seen: await a.probe((g) => g.takeSeenMessagesForTest()) });
      a.dispose();
    }
    const [straight, byRound] = runs as [typeof runs[0], typeof runs[0]];
    expect([straight.out.stop, byRound.out.stop]).toEqual(['complete', 'complete']);
    expect([straight.out.invocations, byRound.out.invocations]).toEqual([1, 5]);
    expect(byRound.seen).toHaveLength(5);
    expect(byRound.seen).toEqual(straight.seen);
    expect(byRound.out.params).toEqual(straight.out.params);
  });

  // Rounds of about 800 kB of text each, so by the fourth model call the turn's rounds pass the
  // 2 MB a page of a query carries.
  // MUTATION: read only the first page of rounds, and the rebuilt turn sends the model fewer rounds
  // than it ran.
  it('reads a turn\'s rounds across every page once they pass one, and runs to the end', async () => {
    const big = (tag: string) => `${tag}:${'x'.repeat(800_000)}`;
    const script = [
      reply([toolCall('read_file', { path: 'AGENTS.md' }, 'r1')], big('one')),
      reply([toolCall('read_file', { path: 'AGENTS.md' }, 'r2')], big('two')),
      reply([toolCall('read_file', { path: 'AGENTS.md' }, 'r3')], big('three')),
      reply([toolCall('mark_complete', { message: 'done' }, 'c1')]),
    ];
    const a = await app();
    const message = crypto.randomUUID();
    const out = await a.probe((g) => g.runOverStoreForTest(message, 'look around', script, true));
    expect([out.stop, out.invocations]).toEqual(['complete', 4]);
    const seen = await a.probe((g) => g.takeSeenMessagesForTest()) as Array<Array<{ role: string; content: unknown }>>;
    const sentToLast = seen.at(-1)!.filter((m) => m.role === 'assistant').map((m) => String(m.content).split(':')[0]);
    expect(sentToLast).toEqual(['one', 'two', 'three']);
    a.dispose();
  });

  // MUTATIONS: write the row after the first model call → the held call finds none; leave the
  // row at the commit → its key is still there.
  it('writes the row before the first model call, stores each round as it lands, and stores the summary with the reply', async () => {
    const a = await app();
    // A collaborator, whose invite names `write` at `messages` and `read` at `chat`, over the `rounds` node.
    const memberEmail = email('collab');
    expect(await a.admin.lmz.callAsync('GALAXY', a.scope, a.admin.ctn<Galaxy>().resources.invite(V, [{ email: memberEmail, grants: COLLABORATOR_GRANTS }])))
      .toEqual({ accepted: 1, errors: [] });
    const { client: member } = await createInvitedClient(NebulaClientTest, new Browser(), a.scope, a.scope, memberEmail, V);

    await a.probe((g) => g.seedChatScriptForTest([
      reply([toolCall('read_file', { path: 'AGENTS.md' }, 'r1')], 'one'),
      reply([toolCall('read_file', { path: 'src/App.vue' }, 'r2'), toolCall('build', {}, 'b1')], 'two'),
      reply([toolCall('mark_complete', { message: 'Looked around.' }, 'c1')]),
    ]));
    await a.probe((g) => g.holdModelCallForTest(1));
    const posted = await a.admin.postUserMessage('Look around the app.');
    await held(a.scope, 'model call held', 1);

    const row = await a.probe((g) => g.turnRowForTest()) as { prompt: unknown[]; messageSnapshot: { id: string }; message: string; shown: string[]; sourceCommit?: string; interrupted: number[] };
    expect(row.messageSnapshot.id).toBe(posted);
    expect(row.prompt).toHaveLength(2);
    expect(row.shown).toContain(posted);
    expect(typeof row.sourceCommit).toBe('string');
    expect(row.interrupted).toEqual([]);
    expect(await a.rounds(row.message)).toEqual([]);

    await a.probe((g) => g.holdModelCallForTest(3));
    await a.probe((g) => g.releaseForTest());
    await held(a.scope, 'model call held', 3);
    // Mid-turn, a collaborator reads the first two rounds, each call with whose claims it ran under.
    const calls = await turnCallsOf(member, a.scope, row.message);
    expect(calls.map((c) => [c.round, c.name, c.messageSnapshot?.id, c.claims?.sub])).toEqual([
      [1, 'read_file', posted, a.admin.claims!.sub], [2, 'read_file', posted, a.admin.claims!.sub], [2, 'build', posted, a.admin.claims!.sub],
    ]);

    await a.probe((g) => g.releaseForTest());
    const message = await a.replyTo(posted);
    expect(message.id).toBe(row.message);
    expect(await a.probe((g) => g.turnRowForTest())).toBeUndefined();
    expect(message.value).toEqual({ content: 'Looked around.', answers: [posted] });
    expect((await turnSummaryOf(member, row.message))!.rounds).toBe(3);
    expect(await a.rounds(row.message)).toHaveLength(3);
    // MUTATION: write the summary in a transaction of its own → its moment differs from the reply's.
    const [summary] = (await a.admin.resources.queryCurrent(TURN_SUMMARIES)).snapshots;
    expect(summary!.meta.validFrom).toBe(message.meta.validFrom);
    member[Symbol.dispose]();
    a.dispose();
  });

  // MUTATION: record a read by a blob of something other than its content, and neither id reads
  // back as what the model was sent.
  it('records two different blob ids for a file read before and after a write of it, each the content the model was sent', async () => {
    const a = await app();
    await a.probe((g) => g.seedChatScriptForTest([
      reply([toolCall('read_file', { path: 'src/App.vue' }, 'r1')], 'reading'),
      reply([toolCall('write_file', { path: 'src/App.vue', content: '<template><p>changed</p></template>\n' }, 'w1')], 'writing'),
      reply([toolCall('read_file', { path: 'src/App.vue' }, 'r2')], 'reading again'),
      reply([toolCall('mark_complete', { message: 'Changed it.' }, 'c1')]),
    ]));
    const posted = await a.admin.postUserMessage('Change the app.');
    const message = await a.replyTo(posted);
    const reads = (await turnCallsOf(a.admin, a.scope, message.id)).filter((c) => c.name === 'read_file')
      .map((c) => (c.result as { oid: string }).oid);
    expect(reads).toHaveLength(2);
    expect(reads[0]).not.toBe(reads[1]);
    const sent = (await a.probe((g) => g.takeSeenMessagesForTest()) as Array<Array<{ role: string; tool_call_id?: string; content: string }>>).at(-1)!;
    const told = (id: string) => (JSON.parse(sent.find((m) => m.role === 'tool' && m.tool_call_id === id)!.content) as { content: string }).content;
    expect(await a.probe((g) => g.readBlobForTest(reads[0]))).toBe(told('r1'));
    expect(await a.probe((g) => g.readBlobForTest(reads[1]))).toBe(told('r2'));
    expect(told('r2')).toBe('<template><p>changed</p></template>\n');
    a.dispose();
  });

  it('reads a turn\'s rounds by its message with more than a thousand rounds of other turns in the app', async () => {
    const a = await app();
    const other = crypto.randomUUID();
    const ops = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [crypto.randomUUID(), {
      op: 'create', typeName: '_ChatRound', nodeId: ROUNDS_NODE_ID,
      value: { message: other, index: i + 1, text: `round ${i + 1}`, calls: [] },
    }]));
    expect((await a.probe((g) => g.writeAsAgentForTest(ops)) as TransactionResult).ok).toBe(true);
    await a.probe((g) => g.seedChatScriptForTest([reply([toolCall('read_file', { path: 'AGENTS.md' }, 'r1')], 'reading'), reply([], 'Read it.')]));
    const posted = await a.admin.postUserMessage('Read the guide.');
    const message = await a.replyTo(posted);
    const rounds = await a.rounds(message.id);
    expect(rounds.map((r) => (r.value as { index: number }).index).sort()).toEqual([1, 2]);
    // Every one of the other turn's rounds arrives: a read once has no ceiling.
    expect((await a.rounds(other)).length).toBe(1001);
    a.dispose();
  });
});
