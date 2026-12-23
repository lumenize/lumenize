/**
 * A turn's `build` that lands a new ontology row hands `.dev` the row, and the turn waits for
 * `.dev`'s answer: the run that sent it ends, and the answer, written on the `build` call beside its
 * report, starts the next run. The model then reads what the install did.
 *
 * In-lane rather than `/live`: every test scripts the model behind the real commit path, as
 * `tab-call.test.ts` does, and most hand in an app hook that throws, meets a taken slug or renames
 * a node, which the real model cannot be made to write on cue. The rest hold, drop or delay
 * `.dev`'s answer, or reset the Galaxy between the report and the send, which no running stack
 * exposes. The `app-creates-its-nodes` scenario drives the landing's real call, and
 * `packages/resources/test/install-ontology-version.test.ts` holds the Star's side: who it admits,
 * and the answer for a row already in flight.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import type { QueryPage, Snapshot } from '@lumenize/resources';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, DEFAULT_CHAT_ID } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import { roundsOf } from '../../../src/participants';
import type { StoredRound } from '../../../src/codegen-loop';
import { INSTALL_STAYED_SILENT } from '../../../src/galaxy';
import { scaffoldVersionWith } from '../fake-build';
import { universeAdminClient } from '../../test-helpers';
import { StudioClientTest } from './index';
import type { GalaxyTest, StarTest } from './index';

const V = CHAT_MESSAGE_ONTOLOGY_VERSION;
const uuid = () => crypto.randomUUID();
const uniqueScope = () => `ia-${uuid().slice(0, 8)}.app`;
const chatQuery = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
/** The types each build lands, a field apart so each is a new ontology version. */
const TYPES = (field: string) => `interface Deal { title: string; ${field}?: string }`;

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());
const lineAt = (namespace: string, message: string, match: (d: Record<string, unknown>) => boolean = () => true) =>
  entries.findIndex((e) => e.namespace === namespace && e.message === message && match(e.data ?? {}));
const lines = (namespace: string, message: string, match: (d: Record<string, unknown>) => boolean = () => true) =>
  entries.filter((e) => e.namespace === namespace && e.message === message && match(e.data ?? {}));
const logged = (namespace: string, message: string, match?: (d: Record<string, unknown>) => boolean) =>
  vi.waitFor(() => expect(lineAt(namespace, message, match)).toBeGreaterThan(-1), { timeout: 20_000 });

/** One model round that calls one tool, with `content` beside the call. */
const call = (name: string, args: object, content = '') => ({
  choices: [{ message: { content, reasoning_content: '', tool_calls: [
    { id: uuid(), type: 'function', function: { name, arguments: JSON.stringify(args) } },
  ] } }],
});

/** A hook module: `body` runs inside `onNewOntologyVersion`. */
const hookOf = (body: string) =>
  `export async function onNewOntologyVersion({ orgTree, rootNodeId }) {\n${body}\n}\n`;

type Request = Array<{ role: string; content: string; tool_call_id?: string }>;

/** The app's owner, with Studio open on a fresh app, and what each test reads of the Galaxy. */
async function owner() {
  const scope = uniqueScope();
  const dev = `${scope}.dev`;
  const { client: j } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, `owner-${uuid().slice(0, 8)}@example.com`, V,
  );
  const probe = async (remote: (g: any) => unknown): Promise<any> => {
    await vi.waitFor(() => expect(j.connectionState).toBe('connected'), { timeout: 15_000 });
    return j.lmz.callAsync('GALAXY', scope, remote(j.ctn<GalaxyTest>()) as never, { timeoutMs: 60_000 });
  };
  const thread = j.resources.subscribeCurrent(chatQuery);
  await thread.ready;
  /** The agent message whose content contains `content`, once it has committed. */
  const message = async (content: string): Promise<Snapshot & { id: string }> => {
    let found: (Snapshot & { id: string }) | undefined;
    await vi.waitFor(async () => {
      for (const id of thread.resourceIds!) {
        const snap = await j.resources.read('Message', id) as Snapshot | null;
        if (snap && snap.meta.recordedClaims.sub === NEBULA_SUB && (snap.value as { content: string }).content.includes(content)) found = { ...snap, id };
      }
      expect(found).toBeDefined();
    }, { timeout: 30_000, interval: 250 });
    return found!;
  };
  /** The turn's rounds, each with its id, its version and the claims its latest write recorded. */
  const rounds = async (id: string): Promise<Array<{ id: string; validFrom: string; sub: string; round: StoredRound }>> =>
    ((await probe(() => j.ctn<Galaxy>().resources.queryCurrent(V, roundsOf(id)))) as QueryPage).snapshots
      .map((s) => ({ id: s.resourceId, validFrom: s.meta.validFrom, sub: s.meta.recordedClaims.sub, round: s.value as StoredRound }))
      .sort((x, y) => x.round.index - y.round.index);
  /** The `build` call of the turn's first round, as stored. */
  const buildCall = async (id: string) => (await rounds(id))[0]!.round.calls[0]! as { result: Record<string, any> };
  return {
    scope, dev, j, probe, message, rounds, buildCall,
    seed: (script: unknown[]) => probe((g) => g.seedChatScriptForTest(script)),
    faults: (f: object) => probe((g) => g.setBuildFaultsForTest(f)),
    types: (field: string) => j.lmz.callAsync('GALAXY', scope, j.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', TYPES(field))),
    buildNow: () => j.lmz.callAsync('GALAXY', scope, j.ctn<Galaxy>().buildNow({}), { timeoutMs: 60_000 }),
    calls: (): Promise<number> => probe((g) => g.modelCallsForTest()),
    seen: (): Promise<Request[]> => probe((g) => g.takeSeenMessagesForTest()),
    jobs: (): Promise<string[]> => probe((g) => g.installJobsForTest()),
    dispose: () => { thread[Symbol.dispose](); j[Symbol.dispose](); },
  };
}

/** Whether the request ends on a fix round's note rather than on the tool's own answer. */
const endsOnFix = (request: Request) => request.at(-1)!.role === 'user';

describe('a turn\'s build hands .dev its row and waits for the answer', { timeout: 120_000 }, () => {
  // MUTATIONS: read no install as out → the model goes on, the turn commits, and the answer finds
  // no row, so the call holds no install; write the answer through the plane rather than the round
  // store → the round records the Galaxy's system claims; compute the Star's installer in its
  // source's literal → `.dev`'s first event throws, and the answer is an Error.
  it('ends the run waiting, writes .dev\'s answer beside the report, and the model reads it in the next round', async () => {
    const c = await owner();
    const node = uuid();
    await c.faults({ hookBundle: hookOf(`await orgTree.ensureNode('${node}', rootNodeId, 'deals', 'Deals');`) });
    await c.types('stage');
    const version = await scaffoldVersionWith(TYPES('stage'));
    await c.seed([call('build', {}), call('mark_complete', { message: 'Built it.' })]);
    await c.j.postUserMessage('Build it.');
    const reply = await c.message('Built it.');

    const [first] = await c.rounds(reply.id);
    expect(first!.round.calls[0]!.result).toMatchObject({
      preview: { refreshed: true },
      install: { outcome: 'installed', version, differs: [], refused: [] },
    });
    // The answer's write is the last on the round, and the round store writes as the agent.
    expect(first!.sub).toBe(NEBULA_SUB);
    // The app's creation reset `.dev` with its storage, so the install was its first event since,
    // with no name stamped, and it answered before the model was called again.
    const sent = lineAt('nebula.Galaxy.install', 'sent', (d) => d.message === reply.id);
    expect(sent).toBeGreaterThan(-1);
    const reset = lineAt('nebula.scope.teardown', 'reset as ordered', (d) => d.instanceName === c.dev);
    expect(reset).toBeGreaterThan(-1);
    const starts = entries.flatMap((e, i) => e.namespace === 'nebula.Star.onStart' && e.data?.name === c.dev ? [i] : []);
    expect(starts.filter((i) => i > reset && i < sent)).toEqual([]);
    expect(starts.filter((i) => i > sent)).toHaveLength(1);
    const answered = lineAt('nebula.Galaxy.install', '.dev answered a turn\'s install', (d) => d.message === reply.id);
    expect(answered).toBeGreaterThan(sent);
    const seen = await c.seen();
    expect(seen).toHaveLength(2);
    expect(seen[1]!.find((m) => m.role === 'tool')!.content).toContain('"outcome":"installed"');
    expect(endsOnFix(seen[1]!)).toBe(false);
    expect(await c.jobs()).toEqual([]);
    c.dispose();
  });

  // MUTATION: go `'waiting'` after every build → the turn that changed only `src/App.vue` never continues.
  it('goes on without waiting after a build that stores no row, and sends nothing', async () => {
    const c = await owner();
    // The first build of a fresh app lands the scaffold's row, so land it before the turn.
    await c.buildNow();
    await logged('nebula.Galaxy.install', '.dev answered a landing\'s install');
    await c.seed([
      call('write_file', { path: 'src/App.vue', content: '<template><p>only the page</p></template>' }),
      call('build', {}),
      call('mark_complete', { message: 'Page rebuilt.' }),
    ]);
    await c.j.postUserMessage('Change the page.');
    const reply = await c.message('Page rebuilt.');
    expect((await c.rounds(reply.id))[1]!.round.calls[0]!.result).not.toHaveProperty('install');
    expect(lines('nebula.Galaxy.install', 'sent', (d) => d.message === reply.id)).toEqual([]);
    expect(await c.calls()).toBe(3);
    expect(await c.jobs()).toEqual([]);
    c.dispose();
  });

  // MUTATION: resolve a hook that threw → the call answers `installed`, and no fix round follows.
  it('makes the next round a fix round when the hook throws, the call naming the version', async () => {
    const c = await owner();
    await c.faults({ hookBundle: hookOf(`throw new Error('the hook gave up');`) });
    await c.types('owner');
    const version = await scaffoldVersionWith(TYPES('owner'));
    await c.seed([call('build', {}), call('mark_complete', { message: 'Saw the hook fail.' })]);
    await c.j.postUserMessage('Build it.');
    const reply = await c.message('Saw the hook fail.');
    const { install } = (await c.buildCall(reply.id)).result;
    expect(install.error).toMatchObject({ name: 'OntologyHookError', version });
    expect(install.error.message).toContain('the hook gave up');
    const [, next] = await c.seen();
    expect(endsOnFix(next!)).toBe(true);
    expect(next!.at(-1)!.content).toContain('onNewOntologyVersion');
    expect(lineAt('nebula.Galaxy.install', '.dev answered a turn\'s install', (d) => d.message === reply.id)).toBeGreaterThan(-1);
    expect(entries[lineAt('nebula.Galaxy.install', '.dev answered a turn\'s install', (d) => d.message === reply.id)]!.level).toBe('error');
    c.dispose();
  });

  // MUTATION: drop the `refused` limb of the fix → the taken slug reaches the call, and no fix round follows.
  it('makes the next round a fix round when a hook call meets a taken slug, the refusal in `refused`', async () => {
    const c = await owner();
    // Sent together, so the create refused for its slug leaves the version to install.
    await c.faults({ hookBundle: hookOf(`
      await Promise.allSettled([
        orgTree.ensureNode('${uuid()}', rootNodeId, 'dup', 'First'),
        orgTree.ensureNode('${uuid()}', rootNodeId, 'dup', 'Second'),
      ]);`) });
    await c.types('slug');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Saw the slug taken.' })]);
    await c.j.postUserMessage('Build it.');
    const reply = await c.message('Saw the slug taken.');
    const { install } = (await c.buildCall(reply.id)).result;
    expect(install).toMatchObject({ outcome: 'installed', differs: [] });
    expect(install.refused).toHaveLength(1);
    expect(install.refused[0]).toMatchObject({ call: 'ensureNode', error: { name: 'SlugTakenError' } });
    const [, next] = await c.seen();
    expect(endsOnFix(next!)).toBe(true);
    expect(next!.at(-1)!.content).toContain('refused');
    c.dispose();
  });

  // Every Star's tree holds a `chats` node of ours beneath its root, so an app's own is refused.
  // MUTATION: write the Star's node nowhere → the hook's lands, and the version installs.
  it('says in the build\'s report that a hook failed on the taken slug `chats`', async () => {
    const c = await owner();
    await c.faults({ hookBundle: hookOf(`await orgTree.ensureNode('${uuid()}', rootNodeId, 'chats', 'Our chats');`) });
    await c.types('chatter');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Saw chats taken.' })]);
    await c.j.postUserMessage('Build it.');
    const reply = await c.message('Saw chats taken.');
    const { install } = (await c.buildCall(reply.id)).result;
    expect(install.error).toMatchObject({ name: 'OntologyHookError', cause: { name: 'SlugTakenError' } });
    expect(install.error.message).toContain('chats');
    c.dispose();
  });

  // MUTATION: leave `differs` off the answer → the call's list is empty.
  it('names a node the hook asked for unlike it stands in `differs`', async () => {
    const c = await owner();
    const node = uuid();
    await c.faults({ hookBundle: hookOf(`
      await orgTree.ensureNode('${node}', rootNodeId, 'deals', 'Deals');
      await orgTree.ensureNode('${node}', rootNodeId, 'deals', 'Renamed');`) });
    await c.types('label');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Saw it differ.' })]);
    await c.j.postUserMessage('Build it.');
    const reply = await c.message('Saw it differ.');
    expect((await c.buildCall(reply.id)).result.install).toMatchObject({ outcome: 'installed', differs: [node], refused: [] });
    c.dispose();
  });

  // MUTATION: answer a replaced run as an OntologyHookError → the replaced install makes a fix round.
  it('passes on an install another build replaced as OntologyStaleError, with no fix round', async () => {
    const c = await owner();
    await c.faults({ hookBundle: hookOf('await new Promise(() => {});') });
    await c.types('held');
    const held = await scaffoldVersionWith(TYPES('held'));
    await c.seed([call('build', {}), call('mark_complete', { message: 'Saw it replaced.' })]);
    await c.j.postUserMessage('Build it.');
    await logged('nebula.Resources.hook', 'run', (d) => d.instanceName === c.dev && d.version === held);
    // A direct build lands a newer version while the turn's install runs its hook.
    await c.faults({});
    await c.types('next');
    const next = await scaffoldVersionWith(TYPES('next'));
    await c.buildNow();
    const reply = await c.message('Saw it replaced.');
    expect((await c.buildCall(reply.id)).result.install.error).toMatchObject({
      name: 'OntologyStaleError', clientVersion: held, currentVersion: next,
    });
    const [, request] = await c.seen();
    expect(endsOnFix(request!)).toBe(false);
    const answer = entries[lineAt('nebula.Galaxy.install', '.dev answered a turn\'s install', (d) => d.message === reply.id)]!;
    expect(answer.level).toBe('warn');
    c.dispose();
  });

  // MUTATION: send before recording the report → the answer names the round as it stood before the
  // report's write, finds it changed, and never lands.
  it('writes an answer held until after the report beside it', async () => {
    const c = await owner();
    await c.probe((g) => g.setInstallAnswerForTest('hold'));
    await c.types('hold');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Read the held answer.' })]);
    await c.j.postUserMessage('Build it.');
    await logged('nebula.GalaxyTest.hold', 'install answer held');
    const { message } = (await c.probe((g) => g.turnRowForTest()))!;
    const before = (await c.buildCall(message)).result;
    expect(before.preview).toMatchObject({ refreshed: true });
    expect(before).not.toHaveProperty('install');
    expect(await c.calls()).toBe(1);
    await c.probe((g) => g.releaseForTest());
    const reply = await c.message('Read the held answer.');
    expect((await c.buildCall(reply.id)).result.install).toMatchObject({ outcome: 'installed' });
    c.dispose();
  });

  // MUTATION: keep the waiting check from asking whether an answer is still out → the woken run
  // waits for an answer that was never sent, and the turn never goes on.
  it('goes on to the next round on the wake after a reset between the report and the send', async () => {
    const c = await owner();
    await c.probe((g) => g.abortBeforeInstallForTest());
    await c.types('reset');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Went on after the reset.' })]);
    await c.j.postUserMessage('Build it.');
    await logged('nebula.GalaxyTest.hold', 'reset before the install was sent');
    const reply = await c.message('Went on after the reset.');
    expect(lineAt('nebula.Galaxy.wake', 'woke', (d) => d.message === reply.id)).toBeGreaterThan(-1);
    const { result } = await c.buildCall(reply.id);
    expect(result.preview).toMatchObject({ refreshed: true });
    expect(result).not.toHaveProperty('install');
    expect(lines('nebula.Galaxy.install', 'sent', (d) => d.message === reply.id)).toEqual([]);
    expect(await c.calls()).toBe(2);
    expect(await c.jobs()).toEqual([]);
    c.dispose();
  });

  // MUTATION: have the out-installs read find no answer job → the woken run reads the build call
  // as answered by its report alone and calls the model on, so the answer lands on a round that
  // moved on and the model never reads it. The run the reset cut off has ended by the time the
  // answer lands, so no answer here meets a run still going: 'starts no second run…' holds that.
  it('reads the answer once after a reset between the landing and the answer', async () => {
    const c = await owner();
    // The hook takes a few seconds, so the Galaxy is reset before `.dev` answers.
    await c.faults({ hookBundle: hookOf('await new Promise((r) => setTimeout(r, 3000));') });
    await c.types('slow');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Read it once.' })]);
    await c.j.postUserMessage('Build it.');
    await logged('nebula.Galaxy.install', 'sent');
    await (runInDurableObject as any)(env.GALAXY.getByName(c.scope), (_i: unknown, ctx: DurableObjectState) => { ctx.abort('an eviction, in a test'); })
      .catch(() => { /* the abort rejects the call that made it */ });
    const reply = await c.message('Read it once.');
    expect(lineAt('nebula.Galaxy.wake', 'woke', (d) => d.message === reply.id)).toBeGreaterThan(-1);
    expect((await c.buildCall(reply.id)).result.install).toMatchObject({ outcome: 'installed' });
    expect(await c.calls()).toBe(2);
    c.dispose();
  });

  // MUTATION: ask which installs are out after the read, not before, in the loop or in the
  // Galaxy's predicate → the answer that lands between the run's read and its rebuild leaves the
  // call read as answered by its report alone, and the model never reads what the install did.
  // The run is the one that sent the install: a woken run records its next model call as cut off
  // and reads the rounds again, which reads a late answer whichever way the predicate is asked.
  it('waits for an answer that lands between a run\'s read of the rounds and its rebuild', async () => {
    const c = await owner();
    await c.probe((g) => g.setInstallAnswerForTest('drop'));
    await c.types('between');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Read the answer that landed mid-read.' })]);
    await c.probe((g) => g.holdNextBuildForTest());
    await c.j.postUserMessage('Build it.');
    // The build is out, so the next read of the rounds is the one after its report and its send.
    await logged('nebula.GalaxyTest.hold', 'build held');
    await c.probe((g) => g.holdRoundReadForTest('interrupted'));
    await c.probe((g) => g.releaseForTest());
    await logged('nebula.GalaxyTest.hold', 'round read held');
    await logged('nebula.GalaxyTest.hold', 'install answer dropped');
    await c.probe((g) => g.replayInstallAnswerForTest());
    await c.probe((g) => g.releaseForTest());

    const reply = await c.message('Read the answer that landed mid-read.');
    expect((await c.buildCall(reply.id)).result.install).toMatchObject({ outcome: 'installed' });
    const seen = await c.seen();
    expect(seen).toHaveLength(2);
    expect(seen[1]!.find((m) => m.role === 'tool')!.content).toContain('"outcome":"installed"');
    c.dispose();
  });

  // MUTATION: continue the turn on any answer written while a run was live → the run that read the
  // answer itself ends waiting on a tab call, a second run sends that call again, and the tab is
  // asked twice.
  it('starts no second run from an answer a woken run read itself before it sent a tab call', async () => {
    const c = await owner();
    const ran: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    c.j.setRunInTab(async (_tab, code) => { ran.push(code); await gate; return { ok: true, value: 'ran' }; });
    await c.probe((g) => g.setInstallAnswerForTest('drop'));
    await c.types('tab');
    await c.seed([
      call('build', {}),
      call('run_in_tab', { tab: 'me', code: 'return 1' }),
      call('mark_complete', { message: 'Ran it after the build.' }),
    ]);
    await c.j.postUserMessage('Build it, then run something in my tab.');
    await logged('nebula.GalaxyTest.hold', 'install answer dropped');
    await logged('nebula.Galaxy.chat', 'loop', (d) => d.instanceName === c.scope && d.stop === 'waiting');
    await c.probe((g) => g.holdRoundReadForTest('read'));
    await (runInDurableObject as any)(env.GALAXY.getByName(c.scope), (_i: unknown, ctx: DurableObjectState) => { ctx.abort('an eviction, in a test'); })
      .catch(() => { /* the abort rejects the call that made it */ });
    // The woken run parks before its read, the answer lands, and the run then reads it itself.
    await c.jobs();
    await logged('nebula.GalaxyTest.hold', 'round read held');
    await c.probe((g) => g.replayInstallAnswerForTest());
    await c.probe((g) => g.releaseForTest());
    await vi.waitFor(() => expect(ran).toHaveLength(1), { timeout: 15_000 });
    // The woken run ends waiting on the tab call; a second run would send it again at once.
    await vi.waitFor(() => expect(lines('nebula.Galaxy.chat', 'loop', (d) => d.instanceName === c.scope && d.stop === 'waiting')).toHaveLength(2), { timeout: 15_000 });

    release();
    await c.message('Ran it after the build.');
    expect(ran).toHaveLength(1);
    const seen = await c.seen();
    expect(seen).toHaveLength(3);
    expect(seen[1]!.find((m) => m.role === 'tool')!.content).toContain('"outcome":"installed"');
    c.dispose();
  });

  // MUTATION: drop the answer job → nothing ends the wait, and the turn never goes on.
  it('ends a dropped answer\'s wait with the job\'s message, and logs a later answer at error', async () => {
    const c = await owner();
    await c.probe((g) => g.setInstallAnswerForTest('drop'));
    await c.types('drop');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Went on without .dev.' })]);
    await c.j.postUserMessage('Build it.');
    await logged('nebula.GalaxyTest.hold', 'install answer dropped');
    await c.probe((g) => g.fireInstallJobForTest());
    const reply = await c.message('Went on without .dev.');
    expect((await c.buildCall(reply.id)).result.install).toEqual({ error: INSTALL_STAYED_SILENT });
    const [, request] = await c.seen();
    expect(request!.find((m) => m.role === 'tool')!.content).toContain(INSTALL_STAYED_SILENT);

    await c.probe((g) => g.replayInstallAnswerForTest());
    const late = lines('nebula.Galaxy.install', '.dev answered an install whose round moved on', (d) => d.message === reply.id);
    expect(late.map((e) => e.level)).toEqual(['error']);
    c.dispose();
  });

  // MUTATION: drop the Error branch of the answer's mapping → the refusal is spread as an answer
  // and the call holds no error.
  it('writes an install the Star refuses on the call as its error', async () => {
    const c = await owner();
    await c.j.lmz.callAsync('STAR', c.dev, c.j.ctn<StarTest>().refuseInstallForTest());
    await c.types('refused');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Saw the refusal.' })]);
    await c.j.postUserMessage('Build it.');
    const reply = await c.message('Saw the refusal.');
    expect((await c.buildCall(reply.id)).result.install.error).toMatchObject({
      name: 'InstallerRequiredError',
    });
    const answer = entries[lineAt('nebula.Galaxy.install', '.dev answered a turn\'s install', (d) => d.message === reply.id)]!;
    expect(answer.level).toBe('error');
    c.dispose();
  });
});

describe('only a turn\'s build writes an install on a round', { timeout: 120_000 }, () => {
  // MUTATION: thread the place through `buildNow` → its answer lands on the waiting turn's call.
  it('writes nothing on any round for a direct buildNow carrying a place', async () => {
    const c = await owner();
    await c.probe((g) => g.setInstallAnswerForTest('hold'));
    await c.types('turn');
    await c.seed([call('build', {}), call('mark_complete', { message: 'Read my own answer.' })]);
    await c.j.postUserMessage('Build it.');
    await logged('nebula.GalaxyTest.hold', 'install answer held');
    const row = (await c.probe((g) => g.turnRowForTest()))!;
    const [first] = await c.rounds(row.message);
    const raw = first!.round.calls[0]!.raw as { id: string };
    // A person's own build, naming the waiting call's place as a turn's install would.
    await c.types('direct');
    const place = { roundId: first!.id, version: first!.validFrom, index: 0, call: 0, callId: raw.id, message: row.message };
    await c.j.lmz.callAsync('GALAXY', c.scope, c.j.ctn<Galaxy>().buildNow({ preview: true, ...place } as never), { timeoutMs: 60_000 });
    await logged('nebula.Galaxy.install', '.dev answered a landing\'s install');
    expect((await c.buildCall(row.message)).result).not.toHaveProperty('install');
    await c.probe((g) => g.releaseForTest());
    const reply = await c.message('Read my own answer.');
    expect((await c.buildCall(reply.id)).result.install).toMatchObject({ outcome: 'installed', version: await scaffoldVersionWith(TYPES('turn')) });
    c.dispose();
  });

  // MUTATION: admit any caller on a host whose source names no installer → the owner's call is admitted.
  it('refuses a Client\'s call to installOntologyVersion on the Galaxy\'s door, whose source names no installer', async () => {
    const c = await owner();
    const refused = await c.j.lmz.callAsync('GALAXY', c.scope,
      c.j.ctn<Galaxy>().resources.installOntologyVersion({ version: 'from-a-page' } as never)).then(() => undefined, (e: Error) => e);
    expect(refused).toMatchObject({ name: 'InstallerRequiredError' });
    c.dispose();
  });
});
