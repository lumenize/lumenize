/**
 * What a turn of Studio's leaves in storage: a file it read, by the blob of what it read, and its rounds,
 * which are found among every other turn's.
 *
 * It runs here with the model scripted, since the Workspace's blobs are rows no client sees, and no real
 * turn takes a thousand rounds. Every person here logs in through the real Registry (ADR-009 rung 2).
 * That each round is stored as it lands, and the summary with the reply, is held for the shared code in
 * `agent-turn-parts.test.ts`, and `rounds-as-they-land` reads a real turn's rounds in `/live`.
 */
import { describe, it, expect } from 'vitest';
import { Browser } from '@lumenize/testing';
import type { TransactionResult } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, ROUNDS_NODE_ID } from '@lumenize/nebula';
import { universeAdminClient, turnCallsOf, replyTo, turnRoundsOf } from '../../test-helpers';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const V = CHAT_MESSAGE_ONTOLOGY_VERSION;
const uniqueGalaxy = () => `ts-${crypto.randomUUID().slice(0, 8)}.app`;
const email = (tag: string) => `${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`;
const toolCall = (name: string, args: unknown, id: string) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const reply = (calls: unknown[], content = '') => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: calls } }] });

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

describe('what a turn leaves in storage', { timeout: 90_000 }, () => {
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
