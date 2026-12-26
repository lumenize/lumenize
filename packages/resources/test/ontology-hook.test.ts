/**
 * A Star runs an app's `onNewOntologyVersion` in a facet before it records the app's new version.
 * The test worker's host stands in for the Star: `setCurrentForTest` makes a version with a hook
 * what its source answers, and hands the row over as a Galaxy's answer does when asked to land it.
 * Each hook here is an ES module string, the shape a build bundles `src/ontology/index.ts` into,
 * and it reports what it saw through the slug of a node it creates, since its facet has no other
 * way out.
 *
 * In-lane rather than `/live`: every limb reads what only the host holds, its storage or its
 * debug lines, or arranges a timing no running stack exposes: an abort mid-run, a row landing
 * mid-run, a transaction held at the validator's await. The `app-creates-its-nodes` scenario runs
 * a hook behind a real build.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NebulaClient, ROOT_NODE_ID, ORG_TREE_QUERY } from '@lumenize/resources/client';
import type { OntologyStaleError, OrgNodes, TransactionResult } from '@lumenize/resources';
import type { OperationDescriptor } from '../src/snapshots';
import { HOOK_BOUND_MS, HOOK_CPU_MS } from '../src/ontology-hook';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';
import * as dealsOntology from './fixtures/deals-ontology';
import type { ResourcesHostDO } from './test-worker';

const uuid = () => crypto.randomUUID();

/** A page's client at the login's host, pinned to `version`. Holding the tree's query is a
 *  versioned op, which installs the host's version on a fresh host. */
async function pageClient(login: Login, version: string, holdsTree: boolean): Promise<NebulaClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new NebulaClient({
    instanceName: `${login.sub}.${uuid().slice(0, 8)}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: version, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  if (holdsTree) await client.orgTree.open();
  return client;
}

const host = (universe: string) => env.STAR.getByName(universe);

/** Run `fn` inside the host with its real `ctx`. */
function inHost<T>(universe: string, fn: (ctx: DurableObjectState) => T): Promise<T> {
  return (runInDurableObject as any)(host(universe), (_: unknown, ctx: DurableObjectState) => fn(ctx));
}

/** The tree's nodes, read through a hook's object, whose tree members gate on no version. */
async function nodes(universe: string): Promise<OrgNodes> {
  using context = await host(universe).hookContextForTest(ONTOLOGY_VERSION);
  using orgTree = await context.orgTree;
  return orgTree.getState();
}
const slugs = async (universe: string): Promise<string[]> =>
  Object.values(await nodes(universe)).map((node) => node.value.slug).sort();

/** A hook module: `body` runs inside `onNewOntologyVersion`, after `head` at module level. */
const hookOf = (body: string, head = '') =>
  `${head}\nexport async function onNewOntologyVersion({ resources, orgTree, rootNodeId, at }) {\n${body}\n}\n`;

/** What a call rejected with, or `undefined` when it resolved. */
const rejection = (call: Promise<unknown>): Promise<Error | undefined> => call.then(() => undefined, (e: Error) => e);

/** A unique version string, so no two tests share a loader entry or a debug line. */
const versionOf = (prefix: string) => `${prefix}${uuid().replaceAll('-', '').slice(0, 10)}`;

/** The ids {@link bothWaysHook} creates under, written out because its source runs in a facet,
 *  where nothing in this file is in scope. */
const BOTH = {
  alpha: '6f1c2a90-0000-4000-8000-00000000a001',
  beta: '6f1c2a90-0000-4000-8000-00000000a002',
  taken: '6f1c2a90-0000-4000-8000-00000000a003',
  report: '6f1c2a90-0000-4000-8000-00000000a004',
};

/**
 * One hook, run both ways from this function's own source: in a facet, as a module exporting it
 * the way a build bundles an app's `index.ts`, and in-process on the object the host hands out. It
 * creates two nodes, then a third whose slug the first holds, then calls `read`, `queryCurrent`
 * and `transaction`, and writes what each answered into a node's label, which is free text. It holds
 * no nested named function, since a transform may wrap one in a helper the facet lacks.
 */
async function bothWaysHook({ orgTree, resources, rootNodeId }: { orgTree: any; resources: any; rootNodeId: string }): Promise<void> {
  const made = [
    (await orgTree.ensureNode('6f1c2a90-0000-4000-8000-00000000a001', rootNodeId, 'alpha', 'Alpha')).created,
    (await orgTree.ensureNode('6f1c2a90-0000-4000-8000-00000000a002', '6f1c2a90-0000-4000-8000-00000000a001', 'beta', 'Beta')).created,
  ];
  const refused = await orgTree.ensureNode('6f1c2a90-0000-4000-8000-00000000a003', rootNodeId, 'alpha', 'Taken').then(
    () => null, (e: any) => ({ name: e.name, message: e.message, remote: e.remote === true }));
  const stale: string[] = [];
  for (const call of ['read', 'queryCurrent', 'transaction']) stale.push(await resources[call]().then(() => 'resolved', (e: any) => e.name));
  await orgTree.ensureNode('6f1c2a90-0000-4000-8000-00000000a004', rootNodeId, 'report', JSON.stringify({ made, refused, stale }));
}

describe('a Star runs an app hook before it records the version', { timeout: 60000 }, () => {
  type Entry = { namespace: string; level: string; message: string; data?: Record<string, any> };
  const entries: Entry[] = [];
  beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
  afterEach(() => clearDebugSink());
  const lines = (namespace: string, message: string, universe: string) => entries.filter((e) =>
    e.namespace === namespace && e.message === message && e.data?.instanceName === universe);
  const runs = (universe: string, version: string) =>
    lines('nebula.Resources.hook', 'run', universe).filter((e) => e.data?.version === version).length;
  const failures = (universe: string) => lines('nebula.Resources.ontology', 'onNewOntologyVersion failed', universe);
  const installed = (universe: string) => host(universe).installedVersionForTest();

  /** A fresh host, with a page at the host's own version that has installed it. */
  async function fresh(prefix: string) {
    const universe = uniqueScope(prefix);
    const login = await loginAt(universe);
    const page = await pageClient(login, ONTOLOGY_VERSION, true);
    expect(await installed(universe)).toBe(ONTOLOGY_VERSION);
    return { universe, login, page };
  }

  // Mutations: skip the delete before each run, and the stored row survives into the rerun.
  // Persist the run, and the version after the abort never records.
  it('deletes the facet before each run, so a row the hook stored is gone, and an abort mid-run runs the hook again', async () => {
    const { universe, page } = await fresh('hk');
    const version = versionOf('abort-');
    const [marked, report] = [uuid(), uuid()];
    // The module reads the facet's `ctx` as its class is built, which is how app code shares the
    // facet's realm, and the import below is how it would reach the platform's class.
    const hook = hookOf(`
      await import(['.', 'host.js'].join('/'));
      const first = await orgTree.ensureNode('${marked}', rootNodeId, 'marked', 'Marked');
      if (first.created) {
        facetCtx.storage.kv.put('mark', 'set');
        await new Promise(() => {});
      }
      const mark = facetCtx.storage.kv.get('mark') === undefined ? 'gone' : 'kept';
      await orgTree.ensureNode('${report}', rootNodeId, 'created-' + first.created + '-mark-' + mark, 'Report');
    `, `
      import { DurableObject } from 'cloudflare:workers';
      let facetCtx;
      Object.defineProperty(DurableObject.prototype, 'ctx', { configurable: true, get() { return facetCtx; }, set(value) { facetCtx = value; } });
    `);
    await host(universe).setCurrentForTest(version, hook, true);
    await vi.waitFor(async () => expect(await slugs(universe)).toContain('marked'));

    await rejection(Promise.resolve(host(universe).abortForTest()));
    expect(await installed(universe)).toBe(ONTOLOGY_VERSION);
    // An op at the new version: the host asks its source, which still answers the version.
    using context = await host(universe).hookContextForTest(version);
    using resources = await context.resources;
    expect((await rejection(resources.read('Board', uuid())))?.name).toBe('OntologyStaleError');
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version), { timeout: 10000 });
    expect(await slugs(universe)).toContain('created-false-mark-gone');
    page[Symbol.dispose]();
  });

  // Mutation: drop the run id from the bundle id, and the rerun counts two.
  it('loads each run fresh, so a module-level counter reads one in two Stars and in a rerun after a throw', async () => {
    const version = versionOf('count-');
    const [thrown, report] = [uuid(), uuid()];
    const hook = hookOf(`
      runs += 1;
      if ((await orgTree.ensureNode('${thrown}', rootNodeId, 'thrown', 'Thrown')).created) throw new Error('first run throws');
      await orgTree.ensureNode('${report}', rootNodeId, 'runs-' + runs, 'Report');
    `, 'let runs = 0;');
    for (const prefix of ['hka', 'hkb']) {
      const { universe, page } = await fresh(prefix);
      await host(universe).setCurrentForTest(version, hook, true);
      await vi.waitFor(() => expect(failures(universe).length).toBe(1));
      expect(await installed(universe)).toBe(ONTOLOGY_VERSION);
      // The throw recorded nothing, so the next row for the version runs the hook again.
      await host(universe).setCurrentForTest(version, hook, true);
      await vi.waitFor(async () => expect(await installed(universe)).toBe(version));
      expect(await slugs(universe)).toEqual(['about', 'root', 'runs-1', 'thrown'].sort());
      expect(runs(universe, version)).toBe(2);
      page[Symbol.dispose]();
    }
  });

  // Needs a deploy to Cloudflare: local workerd does not enforce a Dynamic Worker's
  // `limits.cpuMs`, so the spin runs on, pegging workerd past the run's bound and the file's.
  // Deployed, a facet that spins holds the object that loaded it until its CPU limit kills it,
  // 3.2 to 3.7 s at 1000 ms, so the read below waits for the throw
  // (`experiments/facet-callback/RESULTS.md` § *A facet that spins*). Mutation: drop `limits`,
  // and the spin holds the Star about 35 s, since the wall-clock bound is a timer the spin
  // keeps from running.
  it.skip('ends a hook that spins as a throw within its CPU bound, and then answers a read at the installed version', async () => {
    const { universe, page } = await fresh('hk');
    const board = uuid();
    await page.resources.transaction({ [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'kept' } } });
    const version = versionOf('spin-');
    const started = Date.now();
    await host(universe).setCurrentForTest(version, hookOf('for (;;) {}'), true);
    expect((await page.resources.read('Board', board))?.value).toEqual({ title: 'kept' });
    await vi.waitFor(() => expect(failures(universe).length).toBe(1), { timeout: HOOK_BOUND_MS + 5000 });
    const failedAt = Date.now() - started;
    expect(failures(universe)[0]!.data).toMatchObject({ instanceName: universe, version });
    expect(failedAt).toBeLessThan(HOOK_CPU_MS + 4000);
    expect(await installed(universe)).toBe(ONTOLOGY_VERSION);
    page[Symbol.dispose]();
  });

  // Mutations: wrap the run in `blockConcurrencyWhile`, and the read at the installed version
  // waits for the run. Let `#settle` ask again for a version in flight, and the ask line counts two.
  // Name the installed version on the `checking` answer, and a page on the new version would reload.
  it('answers the installed version with data and the new one checking while a hook awaits, asking once', async () => {
    const { universe, page } = await fresh('hk');
    const board = uuid();
    await page.resources.transaction({ [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'kept' } } });
    const version = versionOf('wait-');
    await host(universe).setCurrentForTest(version, hookOf('await new Promise((r) => setTimeout(r, 2000));'), false);
    const asks = () => lines('nebula.Resources.source', 'ask', universe).filter((e) => e.data?.pinned === version).length;
    const atNew = () => page.lmz.callAsync('STAR', universe, page.ctn<ResourcesHostDO>().resources.read(version, board));

    // The first op at the new version asks the source, whose answer starts the run.
    const first = await rejection(atNew()) as OntologyStaleError | undefined;
    // It names the version the run is for, so a page on that version keeps its page once its
    // retries run out, and the install's close restores it.
    expect([first?.name, first?.checking, first?.currentVersion]).toEqual(['OntologyStaleError', true, version]);
    expect((await page.resources.read('Board', board))?.value).toEqual({ title: 'kept' });
    const again = await rejection(atNew()) as OntologyStaleError | undefined;
    expect([again?.name, again?.checking, again?.currentVersion]).toEqual(['OntologyStaleError', true, version]);
    expect(await installed(universe)).toBe(ONTOLOGY_VERSION);
    expect(asks()).toBe(1);
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version), { timeout: 10000 });
    expect(runs(universe, version)).toBe(1);
    page[Symbol.dispose]();
  });

  // Mutations: skip the notice to the Clients answered `checking`, and the page never reads the
  // tree. End a batch's queries on a `checking` answer as on any other stale one, and `ready`
  // rejects with the stale error, though the store holds the node.
  it('brings a page at the new version its data once a slow hook finishes, and its tree reads resolve', async () => {
    const { universe, login, page } = await fresh('hk');
    page[Symbol.dispose]();
    const version = versionOf('slow-');
    const made = uuid();
    await host(universe).setCurrentForTest(version, hookOf(`
      await new Promise((r) => setTimeout(r, 5000));
      await orgTree.ensureNode('${made}', rootNodeId, 'made', 'Made');
    `), false);
    const reloads: unknown[] = [];
    const browser = new Browser();
    browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
    const context = browser.context(login.baseUrl);
    using next = new NebulaClient({
      instanceName: `${login.sub}.${uuid().slice(0, 8)}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
      ontologyVersion: version, fetch: context.fetch, WebSocket: context.WebSocket,
      onShouldRefreshUI: (info) => { reloads.push(info); },
    });
    // The tree's query, as a page's factory holds it: the store fills from what it joins.
    using tree = next.resources.subscribeCurrent(ORG_TREE_QUERY);
    void tree.ready.catch(() => {});
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version), { timeout: 15000 });
    await vi.waitFor(() => expect(tree.resourceIds).toContain(made), { timeout: 10000 });
    // The first batch met `checking` answers that ran out its retries before the hook finished.
    // That refuses nothing: the batch the install's close starts fills the list, and `ready`
    // resolves on it.
    expect(await rejection(tree.ready)).toBeUndefined();
    expect(Object.keys(await next.orgTree.getState())).toContain(made);
  });

  // Mutation: settle without checking the run is still current, and the first run's settle deletes
  // the second's facet, so neither version installs.
  it('replaces a run when a row for another version lands, and the first run\'s settle records nothing', async () => {
    const { universe, page } = await fresh('hk');
    const [first, second] = [versionOf('3f2a9c'), versionOf('9b47d2')];
    const done = uuid();
    await host(universe).setCurrentForTest(first, hookOf('await new Promise((r) => setTimeout(r, 8000));'), true);
    await vi.waitFor(() => expect(runs(universe, first)).toBe(1));
    await host(universe).setCurrentForTest(second, hookOf(`
      await new Promise((r) => setTimeout(r, 2000));
      await orgTree.ensureNode('${done}', rootNodeId, 'second-done', 'Second done');
    `), true);
    // The first run settles while the second still runs.
    await vi.waitFor(() => expect(lines('nebula.Resources.ontology', 'hook run replaced', universe).map((e) => e.data))
      .toEqual([{ instanceName: universe, version: first, replacedBy: second }]));
    expect(await installed(universe)).toBe(ONTOLOGY_VERSION);
    await vi.waitFor(async () => expect(await installed(universe)).toBe(second), { timeout: 10000 });
    expect(await slugs(universe)).toContain('second-done');
    expect(runs(universe, second)).toBe(1);
    expect(failures(universe)).toEqual([]);
    page[Symbol.dispose]();
  });

  // Mutations: let `run` return when the hook does, and the node made when `getState` answers is
  // missing when the version records. Let it wait only for the calls in flight when the hook
  // returned, and the warn line names `getState` alone.
  it('waits for the calls a hook left in flight, one a callback made included, and logs them', async () => {
    const { universe, page } = await fresh('hk');
    const version = versionOf('float-');
    const late = uuid();
    // What the tree holds the moment the version records, read inside the host as the line is written.
    let atRecord: number | undefined;
    const storage = await inHost(universe, (ctx) => ctx.storage);
    setDebugSink((entry) => {
      entries.push(entry as never);
      const e = entry as unknown as Entry;
      if (e.message === 'installed' && e.data?.version === version) {
        atRecord = storage.sql.exec('SELECT COUNT(*) AS n FROM Snapshots WHERE resourceId = ?', late).one().n as number;
      }
    });
    await host(universe).setCurrentForTest(version, hookOf(`
      orgTree.getState().then(() => orgTree.ensureNode('${late}', rootNodeId, 'late', 'Late'));
    `), true);
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version));
    expect(atRecord).toBe(1);
    expect(lines('nebula.Resources.ontology', 'onNewOntologyVersion left calls in flight', universe).map((e) => e.data))
      .toEqual([{ instanceName: universe, version, calls: ['getState', 'ensureNode'] }]);
    page[Symbol.dispose]();
  });

  // Mutation: skip advancing `#generation` when a version records, and the paused transaction commits.
  it('answers a transaction paused at validation across a record stale, and writes nothing', async () => {
    const { universe, page } = await fresh('hk');
    const HELD = versionOf('held-');
    await host(universe).installHeldTypesForTest(HELD, 4000);
    const board = uuid();
    const ops: Record<string, OperationDescriptor> = { [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'paused' } } };
    const pending = rejection(page.lmz.callAsync('STAR', universe, page.ctn<ResourcesHostDO>().resources.transaction(HELD, ops), { timeoutMs: 20000 })
      .then((r) => { if (!(r as TransactionResult).ok) throw new Error(JSON.stringify(r)); }));
    // HELD's validator loads when the transaction reaches validation, where it pauses, so the next
    // version records inside the hold. A fixed wait instead let a slow record miss it under load.
    await vi.waitFor(() => expect(entries.some((e) => e.message === 'facet cold load' && e.data?.version === HELD)).toBe(true),
      { timeout: 5000 });
    const version = versionOf('next-');
    await host(universe).setCurrentForTest(version, hookOf('return;'), true);
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version));
    const error = await pending;
    expect([error?.name, (error as { currentVersion?: string })?.currentVersion]).toEqual(['OntologyStaleError', version]);
    expect(await inHost(universe, (ctx) => ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM Snapshots WHERE resourceId = ?', board).one().n)).toBe(0);
    expect(entries.filter((e) => e.namespace === 'nebula.Resources.doTransaction' && e.message === 'stale mid-transaction').map((e) => e.level)).toEqual(['warn']);
    page[Symbol.dispose]();
  });

  // Mutation: skip the delete when an overrun settles, and the late `ensureNode` lands.
  it('discards a hook that never resolves after its bound, and a call it schedules past the bound never lands', async () => {
    const { universe, page } = await fresh('hk');
    const version = versionOf('hang-');
    const late = uuid();
    await host(universe).setCurrentForTest(version, hookOf(`
      setTimeout(() => orgTree.ensureNode('${late}', rootNodeId, 'late', 'Late'), ${HOOK_BOUND_MS + 2000});
      await new Promise(() => {});
    `), true);
    await vi.waitFor(() => expect(failures(universe).length).toBe(1), { timeout: HOOK_BOUND_MS + 5000 });
    expect((failures(universe)[0]!.data!.error as Error).name).toBe('TimeoutError');
    await new Promise((r) => setTimeout(r, 4000));
    expect(Object.keys(await nodes(universe))).not.toContain(late);
    expect(await installed(universe)).toBe(ONTOLOGY_VERSION);
    page[Symbol.dispose]();
  });

  // Mutation: drop the in-flight check, and the second row starts a second run.
  it('starts no second run for a row of the version in flight', async () => {
    const { universe, page } = await fresh('hk');
    const version = versionOf('twice-');
    const hook = hookOf('await new Promise((r) => setTimeout(r, 1500));');
    await host(universe).setCurrentForTest(version, hook, true);
    await host(universe).setCurrentForTest(version, hook, true);
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version), { timeout: 10000 });
    expect(runs(universe, version)).toBe(1);
    page[Symbol.dispose]();
  });

  // In this lane rather than the scenario's: a running stack runs a hook only in its facet, and the
  // in-process way needs the host's own object, which only `runInDurableObject` reaches.
  // Mutations: let the facet's counted wrapper hand the hook a Promise of its own, and the refusal
  // arrives as nothing. Let the context's data ops fall through the gate, and none answers stale.
  it('runs one hook the same through the facet and in-process, and only the facet\'s error says it came from afar', async () => {
    const viaFacet = await fresh('hk');
    const inProcess = await fresh('hk');
    const version = versionOf('both-');
    await host(viaFacet.universe).setCurrentForTest(version, `export const onNewOntologyVersion = ${bothWaysHook.toString()};\n`, true);
    await vi.waitFor(async () => expect(await installed(viaFacet.universe)).toBe(version), { timeout: 10000 });
    await (runInDurableObject as any)(host(inProcess.universe), (instance: ResourcesHostDO) => bothWaysHook(instance.hookContextForTest(version)));

    const made = (tree: OrgNodes) => [BOTH.alpha, BOTH.beta, BOTH.taken].map((id) => tree[id] && {
      slug: tree[id].value.slug, label: tree[id].value.label, parents: tree[id].value.parents,
    });
    const report = (tree: OrgNodes) => JSON.parse(tree[BOTH.report]!.value.label);
    const [facetTree, inProcessTree] = [await nodes(viaFacet.universe), await nodes(inProcess.universe)];
    expect(made(facetTree)).toEqual([
      { slug: 'alpha', label: 'Alpha', parents: [ROOT_NODE_ID] }, { slug: 'beta', label: 'Beta', parents: [BOTH.alpha] }, undefined,
    ]);
    expect(made(inProcessTree)).toEqual(made(facetTree));
    const facetReport = report(facetTree);
    expect(facetReport).toEqual({
      made: [true, true],
      refused: { name: 'SlugTakenError', message: facetReport.refused?.message, remote: true },
      stale: ['OntologyStaleError', 'OntologyStaleError', 'OntologyStaleError'],
    });
    expect(facetReport.refused.message).toMatch(/alpha/);
    expect(report(inProcessTree)).toEqual({ ...facetReport, refused: { ...facetReport.refused, remote: false } });
    viaFacet.page[Symbol.dispose]();
    inProcess.page[Symbol.dispose]();
  });

  // The hook `ontology.md` shows, which its block is checked against, run both ways as the hook
  // above is. Mutation: drop either `ensureNode` from the fixture, and neither run makes that node.
  it('runs the hook ontology.md shows through the facet and in-process, and each makes both its nodes', async () => {
    const viaFacet = await fresh('hk');
    const inProcess = await fresh('hk');
    const version = versionOf('doc-');
    const { DEALS_NODE_ID, ARCHIVE_NODE_ID, onNewOntologyVersion } = dealsOntology;
    const module = `const DEALS_NODE_ID = '${DEALS_NODE_ID}';\nconst ARCHIVE_NODE_ID = '${ARCHIVE_NODE_ID}';\n`
      + `export ${onNewOntologyVersion.toString()}\n`;
    await host(viaFacet.universe).setCurrentForTest(version, module, true);
    await vi.waitFor(async () => expect(await installed(viaFacet.universe)).toBe(version), { timeout: 10000 });
    await (runInDurableObject as any)(host(inProcess.universe), (instance: ResourcesHostDO) => onNewOntologyVersion(instance.hookContextForTest(version)));

    const named = (tree: OrgNodes) => [DEALS_NODE_ID, ARCHIVE_NODE_ID].map((id) => tree[id] && {
      slug: tree[id].value.slug, label: tree[id].value.label, parents: tree[id].value.parents,
    });
    const facetTree = await nodes(viaFacet.universe);
    expect(named(facetTree)).toEqual([
      { slug: 'deals', label: 'Deals', parents: [ROOT_NODE_ID] },
      { slug: 'archive', label: 'Archive', parents: [ROOT_NODE_ID] },
    ]);
    expect(named(await nodes(inProcess.universe))).toEqual(named(facetTree));
    viaFacet.page[Symbol.dispose]();
    inProcess.page[Symbol.dispose]();
  });

  // The host here is named by one segment, so `'universe'` is its own tier and `'galaxy'` is not.
  // Mutations: leave `at` out of what the facet hands the hook, and the hook throws on its first
  // line. Hand `at`'s pair over uncounted, and the version records before the late node is made.
  it('hands a hook `at` across the facet: its own tier writes, another rejects and is logged, and a call left in flight through it is waited for', async () => {
    const { universe, page } = await fresh('hk');
    const version = versionOf('at-');
    const [own, late, report] = [uuid(), uuid(), uuid()];
    let atRecord: number | undefined;
    const storage = await inHost(universe, (ctx) => ctx.storage);
    setDebugSink((entry) => {
      entries.push(entry as never);
      const e = entry as unknown as Entry;
      if (e.message === 'installed' && e.data?.version === version) {
        atRecord = storage.sql.exec('SELECT COUNT(*) AS n FROM Snapshots WHERE resourceId = ?', late).one().n as number;
      }
    });
    await host(universe).setCurrentForTest(version, hookOf(`
      const made = await at('universe').orgTree.ensureNode('${own}', rootNodeId, 'own', 'Own').then((r) => r.created, (e) => e.message);
      const elsewhere = await at('galaxy').orgTree.getState().then(() => 'resolved', (e) => ({ name: e.name, message: e.message }));
      const read = await at('galaxy').resources.read('Todo', 'x').then(() => 'resolved', (e) => e.name);
      await orgTree.ensureNode('${report}', rootNodeId, 'report', JSON.stringify({ made, elsewhere, read }));
      at('universe').orgTree.getState().then(() => at('universe').orgTree.ensureNode('${late}', rootNodeId, 'late', 'Late'));
    `), true);
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version), { timeout: 10000 });
    const tree = await nodes(universe);
    expect(JSON.parse(tree[report]!.value.label)).toEqual({
      made: true,
      elsewhere: {
        name: 'InvalidArgumentError',
        message: `getState through at("galaxy") in onNewOntologyVersion names a mesh node other than ${universe}, the one the hook runs in, and a mesh node has no awaitable call to another`,
      },
      read: 'InvalidArgumentError',
    });
    expect(tree[own]!.value.slug).toBe('own');
    expect(atRecord).toBe(1);
    expect(lines('nebula.Resources.ontology', 'onNewOntologyVersion left calls in flight', universe).map((e) => e.data))
      .toEqual([{ instanceName: universe, version, calls: ['getState', 'ensureNode'] }]);
    page[Symbol.dispose]();
  });

  // Mutation: drop `globalOutbound: null`, and the hook's fetch leaves the facet.
  it('runs a hook with no internet, and with neither invite nor resetDevData among its resources', async () => {
    const { universe, page } = await fresh('hk');
    const version = versionOf('boxed-');
    const report = uuid();
    await host(universe).setCurrentForTest(version, hookOf(`
      const fetched = await fetch('https://example.com/').then(() => 'fetched', (e) => e.message);
      const invited = await resources.invite('x', []).then(() => 'invited', (e) => e.message);
      const reset = await resources.resetDevData().then(() => 'reset', (e) => e.message);
      await orgTree.ensureNode('${report}', rootNodeId, 'report', JSON.stringify({ fetched, invited, reset }));
    `), true);
    await vi.waitFor(async () => expect(await installed(universe)).toBe(version), { timeout: 10000 });
    const seen = JSON.parse((await nodes(universe))[report]!.value.label);
    expect(seen.fetched).toContain('This worker is not permitted to access the internet');
    expect([seen.invited, seen.reset]).toEqual([
      'The RPC receiver does not implement the method "invite".',
      'The RPC receiver does not implement the method "resetDevData".',
    ]);
    page[Symbol.dispose]();
  });
});
