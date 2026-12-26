/**
 * A turn of Studio's that an eviction cut off goes on when anything next constructs the Galaxy.
 *
 * How a turn goes on is the shared code's, which `app-agent.test.ts` and `agent-turn-parts.test.ts` hold
 * on a Star. These hold what is the Galaxy's own: the files its turns read, which it keeps by their git
 * blob, and that its start takes a turn up with no Client there. They run here, since neither the real
 * model nor a real eviction can be made to stop a turn at a chosen call. A reset is `ctx.abort()`, which
 * this lane survives with storage kept, as a deployed eviction does. Every person here logs in through
 * the real Registry (ADR-009 rung 2).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, MESSAGES_NODE_ID } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import type { ChatRecord } from '../../../src/agent-turn';
import { universeAdminClient, replyTo, turnRoundsOf } from '../../test-helpers';
import { evict } from './scripted-app';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const uniqueGalaxy = () => `tw-${crypto.randomUUID().slice(0, 8)}.app`;
const toolCall = (name: string, args: unknown, id: string) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const reply = (calls: unknown[], content = '') => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: calls } }] });

const entries: Array<{ namespace: string; message: string; data?: Record<string, unknown> }> = [];
beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
afterEach(() => clearDebugSink());
const lines = (scope: string, namespace: string, message: string) =>
  entries.filter((e) => e.namespace === namespace && e.message === message && e.data?.instanceName === scope);
const held = (scope: string, call: number) => vi.waitFor(() => expect(lines(scope, 'nebula.GalaxyTest.hold', 'model call held')
  .some((e) => e.data?.call === call)).toBe(true), { timeout: 15_000 });

/** An app's admin in Studio on its Galaxy's page. */
async function app() {
  const scope = uniqueGalaxy();
  const { client: admin } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, `admin-${crypto.randomUUID().slice(0, 8)}@example.com`, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  const probe = async (remote: (g: any) => unknown): Promise<any> => {
    await vi.waitFor(() => expect(admin.connectionState).toBe('connected'), { timeout: 15_000 });
    return admin.lmz.callAsync('GALAXY', scope, remote(admin.ctn<GalaxyTest>()) as never);
  };
  return { scope, admin, probe, dispose: () => admin[Symbol.dispose]() };
}

type Sent = Array<{ role: string; tool_call_id?: string; content: string }>;

describe('a turn that an eviction cut off', { timeout: 120_000 }, () => {
  // Each round's text is about 800 kB, so by the fourth call the rounds pass the 2 MB a page of a query holds.
  // MUTATIONS: send the file as it reads now, and not by its blob → the first read's result holds the
  // rewrite. Read only the first page of rounds → the request leaves out the third. End a turn at any
  // second cut, whatever its round → the reply says that it was interrupted.
  it('goes on with every round it had, each file as the model first read it, however often it is cut off at another call', async () => {
    const a = await app();
    const original: string = await a.probe(() => a.admin.ctn<Galaxy>().readSource('src/App.vue'));
    const long = (words: string) => `${words}:${'x'.repeat(800_000)}`;
    await a.probe((g) => g.seedChatScriptForTest([
      reply([toolCall('read_file', { path: 'src/App.vue' }, 'r1')], long('one')),
      reply([toolCall('write_file', { path: 'src/App.vue', content: '<template><p>rewritten</p></template>\n' }, 'w1')], long('two')),
      reply([toolCall('read_file', { path: 'AGENTS.md' }, 'r2')], long('three')),
      reply([toolCall('read_file', { path: 'src/App.vue' }, 'r3')], 'four'),
      reply([toolCall('mark_complete', { message: 'Rewrote the app.' }, 'c1')]),
    ]));
    await a.probe((g) => g.holdModelCallForTest(4));
    const posted = await a.admin.postUserMessage('Rewrite the app.');
    await held(a.scope, 4);
    await a.probe((g) => g.takeSeenMessagesForTest());
    // The fourth call is made again as the fifth, and the call after it is cut off once too.
    await a.probe((g) => g.holdModelCallForTest(6));
    await evict(a.scope);
    await held(a.scope, 6);
    const [again] = await a.probe((g) => g.takeSeenMessagesForTest()) as Sent[];
    const contentOf = (id: string) => (JSON.parse(again!.find((m) => m.role === 'tool' && m.tool_call_id === id)!.content) as { content: string }).content;
    expect(contentOf('r1')).toBe(original);
    expect(again!.filter((m) => m.role === 'assistant').map((m) => m.content.split(':')[0])).toEqual(['one', 'two', 'three']);

    await evict(a.scope);
    const message = await replyTo(a.admin, posted, 20_000);
    expect((message.value as { content: string }).content).toBe('Rewrote the app.');
    expect(lines(a.scope, 'nebula.Galaxy.turn', 'turn taken up again')).toHaveLength(2);
    expect(await turnRoundsOf(a.admin, message.id)).toHaveLength(5);
    a.dispose();
  });

  // MUTATION: take up no turn in `onStart` → nothing continues it, and its record stays.
  it('goes on with no Client there, once anything at all constructs the Galaxy', async () => {
    const a = await app();
    await a.probe((g) => g.seedChatScriptForTest([reply([toolCall('mark_complete', { message: 'Done, with nobody here.' }, 'c1')])]));
    await a.probe((g) => g.holdModelCallForTest(1));
    await a.admin.postUserMessage('A request nobody comes back for.');
    await held(a.scope, 1);
    a.dispose();
    await evict(a.scope);

    // A read from inside the Galaxy is no Client's call, and the constructor it runs takes up the turn. A
    // stub made before the reset answers with the reset itself, so each read takes a fresh one.
    const turnNow = (): Promise<unknown> => (runInDurableObject as any)(env.GALAXY.getByName(a.scope),
      (_i: unknown, ctx: DurableObjectState) => ctx.storage.kv.get<ChatRecord>(`chat:${MESSAGES_NODE_ID}`)!.turn);
    await vi.waitFor(async () => expect(await turnNow()).toBeUndefined(), { timeout: 20_000 });
    expect(lines(a.scope, 'nebula.Galaxy.turn', 'turn taken up again')).toHaveLength(1);
    expect(lines(a.scope, 'nebula.Galaxy.turn', 'turn replied')).toHaveLength(1);
  });
});
