/**
 * The source check's refusals reach every reader of a build: the model's reply, the stored
 * record, the next turn's history, the thought panel, the bad-ending log and the landing.
 *
 * This is the baseline lane, which scripts the model, because the real model cannot be made to
 * write a refused construct, nor to build refused and then clean in one turn. The `/live`
 * scenario `refusal-reaches-the-model` drives the real model over a seeded construct. The build
 * job is faked (`fake-build.ts`), and its refusals are the real check's: `checkVaporSource` reads
 * a real source and `refusalLine` turns each refusal into the string the job reports.
 *
 *  - A refused build hands the model each refusal whole: file and line, *Write instead*, and
 *    *Why* with its pointer into `.platform/docs/vapor.md`.
 *  - A refusal with no type finding is stored on the record, shown in the thought panel and the
 *    next turn's history, logged as a bad ending, and named in the reply.
 *  - A turn that builds refused and then clean lands the clean build and ends well. A later
 *    turn's history still shows the earlier turn's refusal.
 *  - A report with no `sourceCheck` lands as it did before the check, and every reader renders
 *    it with no refusal.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { DEFAULT_CHAT_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, deriveKind, MESSAGES_NODE_ID } from '@lumenize/nebula';
import type { Snapshot } from '@lumenize/resources';
import type { BuildRecord, BuildReport } from '../../../src/build-report';
import { HISTORY_HEADER } from '../../../src/codegen-loop';
import { checkVaporSource, refusalLine } from '../../../container/compiler/vapor-check';
import { universeAdminClient } from '../../test-helpers';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const uniqueScope = () => `sr-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };

/** The refusals the job reports for a `v-memo` on line 2 of `src/App.vue`, made by the real check. */
const V_MEMO = checkVaporSource('src/App.vue', '<script setup lang="ts"></script>\n<template><div v-memo="[a]">x</div></template>\n')
  .map(refusalLine);

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

type Call = { id: string; type: 'function'; function: { name: string; arguments: string } };
const step = (calls: Call[]) => ({ choices: [{ message: { content: '', reasoning_content: '', tool_calls: calls } }] });
const text = (content: string) => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: [] } }] });
let n = 0;
const write = (): Call => {
  n += 1;
  return { id: `w${n}`, type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: `<template><p>${n}</p></template>` }) } };
};
const build = (args: object = {}): Call => ({ id: `b${++n}`, type: 'function', function: { name: 'build', arguments: JSON.stringify(args) } });
const complete = (message: string): Call => ({ id: `c${++n}`, type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message }) } });

async function setup() {
  const scope = uniqueScope();
  const { client } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  const sub = client.resources.subscribeCurrent(chatQuery);
  await sub.ready;
  const faults = (f: object | object[]) => client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().setBuildFaultsForTest(f));
  const seen = async (): Promise<Array<Array<{ role: string; content: string }>>> => {
    client.callGalaxyTakeSeenMessages(scope);
    await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    return client.lastResult as Array<Array<{ role: string; content: string }>>;
  };
  /** Seed the script, post, and return the agent's durable reply to the post. */
  const turn = async (script: unknown[], request: string): Promise<{ value: Record<string, unknown> }> => {
    await seen();
    client.callGalaxySeedChatScript(scope, script);
    await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    expect(client.lastError).toBeUndefined();
    const id = await client.postUserMessage(request);
    let reply: Snapshot | undefined;
    await vi.waitFor(async () => {
      for (const rid of sub.resourceIds ?? []) {
        const snap = await client.resources.read('Message', rid) as Snapshot | null;
        if (snap && deriveKind(snap.meta.recordedClaims) === 'agent' && (snap.value as { replyTo?: string }).replyTo === id) { reply = snap; return; }
      }
      throw new Error('no reply yet');
    }, { timeout: 15000 });
    return reply as unknown as { value: Record<string, unknown> };
  };
  const badEndings = () => entries.filter((e) => e.level === 'error' && e.message.startsWith('a turn ended badly')
    && e.data?.instanceName === scope).map((e) => e.message);
  const history = async () => {
    const calls = await seen();
    const system = calls[0]![0]!.content;
    const at = system.indexOf(HISTORY_HEADER);
    return at < 0 ? '' : system.slice(at);
  };
  return { scope, client, sub, faults, seen, turn, badEndings, history };
}

describe('the source check refusals reach every reader', () => {
  it('a refused build hands the model each refusal whole, and the record, panel, history, log and reply all name it', async () => {
    const t = await setup();
    // The real refusal, as the job reports it. Without these the rest proves nothing.
    expect(V_MEMO).toHaveLength(1);
    const refusal = V_MEMO[0]!;
    expect(refusal).toMatch(/^\[v-memo\] src\/App\.vue:2 {2}v-memo="\[a\]"\n {2}Write instead: {2}.+\n {2}Why: .+ More: \.platform\/docs\/vapor\.md § v-memo$/);

    await t.faults({ refusals: V_MEMO });
    const reply = await t.turn([step([write()]), step([build()]), step([complete('Added the list.')])], 'add a list');

    // The round after the build reads the refusal whole, in the build's own result and
    // in the fix-and-rebuild message under its heading. Mutation: drop the refusals from the
    // fix message → the heading line reds.
    const calls = await t.seen();
    const afterBuild = calls.find((msgs) => msgs.some((m) => m.role === 'tool' && m.content.includes('"sourceCheck"')));
    expect(afterBuild, 'no round read the build result').toBeDefined();
    const fix = afterBuild!.filter((m) => m.role === 'user').map((m) => m.content).find((c) => c.includes('Refused by the source check'));
    expect(fix, 'the model was not told to fix the refusal').toBeDefined();
    expect(fix).toContain(refusal);
    const tool = afterBuild!.find((m) => m.role === 'tool' && m.content.includes('"sourceCheck"'))!;
    expect(JSON.parse(tool.content).sourceCheck).toEqual({ ran: true, refusals: V_MEMO });

    // The stored record, the thought panel and the reply. Mutation: store only the
    // findings → the record's refusals are absent.
    const codegen = reply.value.codegen as { build?: BuildRecord };
    expect(codegen.build).toEqual({ checked: ['src/App.vue'], findings: [], refusals: V_MEMO });
    expect(String(reply.value.thought)).toContain(refusal);
    expect(String(reply.value.thought)).not.toContain('checked clean');
    expect(reply.value.content).toBe('Added the list.\n\nThe preview was not updated: the source check refused the last build.');
    // The refusal condition removed from the bad-ending test → this line is absent.
    expect(t.badEndings()).toEqual(['a turn ended badly: source check refusals']);

    // The next turn's history names the refusal's kind and its file and line.
    await t.faults({});
    await t.turn([text('ok')], 'thanks');
    const history = await t.history();
    // The history carries each refusal's first line alone, since every later turn reads it.
    expect(history).toContain('refusals=[v-memo] src/App.vue:2  v-memo="[a]"');
    expect(history).not.toContain('Write instead:');
    t.client[Symbol.dispose]();
  });

  it('refused then clean in one turn lands the clean build and ends well; a later history keeps the earlier turn\'s refusal', async () => {
    const t = await setup();
    await t.faults({ refusals: V_MEMO });
    await t.turn([step([write()]), step([build()]), step([complete('Tried the list.')])], 'add a list');
    expect(t.badEndings()).toEqual(['a turn ended badly: source check refusals']);

    // The first build of this turn is refused, the second clean.
    await t.faults([{ refusals: V_MEMO }, {}]);
    const reply = await t.turn([step([write()]), step([build()]), step([write()]), step([build()]), step([complete('Fixed it.')])], 'fix it');
    // Mutation: the bad-ending test reads any build of the turn, not the last → a second line.
    expect(t.badEndings()).toEqual(['a turn ended badly: source check refusals']);
    expect(reply.value.content).toBe('Fixed it.');
    expect((reply.value.codegen as { build?: BuildRecord }).build).toEqual({ checked: ['src/App.vue'], findings: [], refusals: [] });

    await t.turn([text('ok')], 'thanks');
    const history = await t.history();
    // An entry's content can span lines (the reply's held-back line), so split on entries.
    const lines = history.split('\n- ').filter((l) => l.startsWith('agent'));
    expect(lines[0]).toContain('refusals=[v-memo] src/App.vue:2');
    expect(lines).toHaveLength(2);
    expect(lines[1]).not.toContain('refusals=');
    t.client[Symbol.dispose]();
  });

  it('a report with no sourceCheck lands as before, and renders with no refusal', async () => {
    const t = await setup();
    await t.faults({ noSourceCheck: true });
    const reply = await t.turn([step([write()]), step([build()]), step([complete('Added the list.')])], 'add a list');
    const calls = await t.seen();
    const tool = calls.flat().find((m) => m.role === 'tool' && m.content.includes('"bundle"'))!;
    const report = JSON.parse(tool.content) as BuildReport;
    // The report really lacks the step, so this test is the old image's case.
    expect('sourceCheck' in report).toBe(false);
    expect(report.preview.refreshed).toBe(true);
    expect(reply.value.content).toBe('Added the list.');
    expect((reply.value.codegen as { build?: BuildRecord }).build).toEqual({ checked: ['src/App.vue'], findings: [], refusals: [] });
    expect(String(reply.value.thought)).toContain('checked clean');
    expect(t.badEndings()).toEqual([]);
    await t.faults({});
    await t.turn([text('ok')], 'thanks');
    expect(await t.history()).not.toContain('refusals=');
    t.client[Symbol.dispose]();
  });
});
