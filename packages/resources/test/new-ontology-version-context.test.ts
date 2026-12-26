/**
 * `Resources.newOntologyVersionContext`: the object an app's `onNewOntologyVersion` hook is handed,
 * reached here through an RPC stub, which is what a hook's facet is handed; `ontology-hook.test.ts`
 * runs the facet's own wrapper around it. What it does is its own
 * wiring, each member one call run as the host's system principal, so it needs no running system;
 * the `app-creates-its-nodes` scenario runs it across the facet, behind a real build. An admin
 * logs in through Mesh's Registry (ADR-009 rung 2) for the rename and the grant the object reads.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ABOUT_NODE_ID, NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';
import type { NewOntologyVersionOutcome } from '../src/new-ontology-version-context';

/** A page's client at the login's host. Holding the tree's query is its first versioned op, which
 *  installs the host's version. */
async function pageClient(login: Login, holdsTree: boolean): Promise<NebulaClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new NebulaClient({
    instanceName: `${login.sub}.tab1`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  if (holdsTree) await client.orgTree.open();
  return client;
}

/** The object for `version` at `universe`'s host, as a stub. */
const contextAt = (universe: string, version: string) => env.STAR.getByName(universe).hookContextForTest(version);

/** What a call rejected with, or `undefined` when it resolved. */
const rejection = (call: Promise<unknown>): Promise<Error | undefined> => call.then(() => undefined, (e: Error) => e);

const uuid = () => crypto.randomUUID();

describe('newOntologyVersionContext', () => {
  const entries: Array<{ namespace: string; level: string; message: string; data?: Record<string, unknown> }> = [];
  beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
  afterEach(() => clearDebugSink());
  const logged = (level: string, message: string) =>
    entries.filter((e) => e.namespace === 'nebula.Resources.newOntologyVersion' && e.level === level && e.message === message);

  // Mutations: call the tree outside the system principal, and the first create is refused. Read
  // the latest snapshot's claims for the warn line, and it names the admin who changed the node.
  // Drop any one of the three comparisons, and its node logs no line. Make `rootNodeId` an
  // instance field, and the stub reads `undefined`.
  it('creates a node, finds it, then finds it as an admin changed it and names who created it', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), false);
    using context = await contextAt(universe, ONTOLOGY_VERSION);
    expect(await context.rootNodeId).toBe(ROOT_NODE_ID);
    using orgTree = await context.orgTree;
    const [renamed, relabeled, moved, elsewhere] = [uuid(), uuid(), uuid(), uuid()];
    const asked = { [renamed]: ['lists', 'Lists'], [relabeled]: ['boards', 'Boards'], [moved]: ['notes', 'Notes'] } as const;
    const ensure = (nodeId: string) => orgTree.ensureNode(nodeId, ROOT_NODE_ID, asked[nodeId]![0], asked[nodeId]![1]);

    const created = await ensure(renamed);
    expect([created.created, created.node.value.slug]).toEqual([true, 'lists']);
    const found = await ensure(renamed);
    expect([found.created, found.node.value.slug]).toEqual([false, 'lists']);
    await ensure(relabeled);
    await ensure(moved);
    await orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'archive', 'Archive');
    expect(logged('warn', 'node differs')).toEqual([]);

    // The admin changes each node one way, on their own page.
    await admin.orgTree.renameNode(renamed, 'todo-lists');
    await admin.orgTree.relabelNode(relabeled, 'Pinboards');
    await admin.orgTree.reparentNode(moved, ROOT_NODE_ID, elsewhere);
    const again = await ensure(renamed);
    expect([again.created, again.node.value.slug]).toEqual([false, 'todo-lists']);
    expect((await ensure(relabeled)).node.value.label).toBe('Pinboards');
    expect((await ensure(moved)).node.value.parents).toEqual([elsewhere]);
    const system = [`system:${universe}`];
    expect(logged('warn', 'node differs').map((e) => e.data)).toEqual([
      { instanceName: universe, version: ONTOLOGY_VERSION, nodeId: renamed, createdBy: system },
      { instanceName: universe, version: ONTOLOGY_VERSION, nodeId: relabeled, createdBy: system },
      { instanceName: universe, version: ONTOLOGY_VERSION, nodeId: moved, createdBy: system },
    ]);
  });

  // Mutations: drop the walk of `act`, and the line names the member alone. Walk it before the
  // subject, and the admin comes first.
  it('names a node\'s creator and the actor behind them, when an admin created it impersonating a member', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), false);
    const member = await loginAt(universe);
    await admin.orgTree.setPermission(ROOT_NODE_ID, member.sub, 'admin');
    using child = await admin.impersonate(member.sub);
    await vi.waitFor(() => expect(child.connectionState).toBe('connected'), { timeout: 10000 });
    const node = uuid();
    await child.orgTree.ensureNode(node, ROOT_NODE_ID, 'team', 'Team');
    await admin.orgTree.renameNode(node, 'crew');

    using context = await contextAt(universe, ONTOLOGY_VERSION);
    using orgTree = await context.orgTree;
    await orgTree.ensureNode(node, ROOT_NODE_ID, 'team', 'Team');
    expect(logged('warn', 'node differs').map((e) => e.data?.createdBy)).toEqual([[member.sub, admin.claims!.sub]]);
  });

  // Mutations: let a refusal skip the log, and no line names the call. Log every rejection at
  // `error`, and the refusal raises an Issue.
  it('refuses a create under a slug a sibling holds, and logs the call and the version at warn', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), false);
    void admin;
    using context = await contextAt(universe, ONTOLOGY_VERSION);
    using orgTree = await context.orgTree;
    await orgTree.ensureNode(uuid(), ROOT_NODE_ID, 'shared', 'Shared');

    const error = await rejection(orgTree.ensureNode(uuid(), ROOT_NODE_ID, 'shared', 'Also shared'));
    expect(error?.name).toBe('SlugTakenError');
    expect(logged('warn', 'call refused').map((e) => [e.data?.call, e.data?.version, (e.data?.error as Error).name]))
      .toEqual([['ensureNode', ONTOLOGY_VERSION, 'SlugTakenError']]);
    expect(logged('error', 'call failed')).toEqual([]);
  });

  // Mutation: answer for the caller rather than for `sub`, and the member's inherited read is false.
  it('answers checkPermission from the grants, as the server tree does', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), false);
    using context = await contextAt(universe, ONTOLOGY_VERSION);
    using orgTree = await context.orgTree;
    const [team, project, member] = [uuid(), uuid(), uuid()];
    await orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Team');
    await orgTree.ensureNode(project, team, 'project', 'Project');
    await admin.orgTree.setPermission(team, member, 'write');

    expect(await orgTree.checkPermission(project, 'read', member)).toBe(true);
    expect(await orgTree.checkPermission(team, 'write', member)).toBe(true);
    expect(await orgTree.checkPermission(team, 'admin', member)).toBe(false);
    expect(await orgTree.checkPermission(team, 'read', uuid())).toBe(false);
    expect((await rejection(orgTree.checkPermission(uuid(), 'read', member)))?.name).toBe('NodeNotFoundError');
    expect((await rejection(orgTree.checkPermission(team, 'read', '')))?.name).toBe('InvalidArgumentError');
    expect(await rejection(orgTree.checkPermission('', 'read', member))).toMatchObject({ name: 'InvalidArgumentError', message: 'A node id is required, and none was given' });
  });

  /** The refusal a call through `at` for another mesh node rejects with. */
  const elsewhere = (call: string, target: unknown, host: string) => ({
    name: 'InvalidArgumentError',
    message: `${call} through at(${JSON.stringify(target)}) in onNewOntologyVersion names a mesh node other than ${host}, `
      + 'the one the hook runs in, and a mesh node has no awaitable call to another',
  });
  /** A Star's and a Galaxy's host, each named as its tier is. A host's tier is its name's segments. */
  const hosts = () => { const universe = uniqueScope('ctx'); return { galaxy: `${universe}.app`, star: `${universe}.app.tenant` }; };

  // Mutations: return the object's own tree for any target, and `ensureNode` through
  // `at('galaxy')` writes a node in the Star. Decide the host's tier from a constant `'star'`, and
  // the Galaxy's rows redden. Compare a pair's name alone, and the pair naming another binding writes.
  it('at: the host\'s own tier and pair are its own tree, and any other target rejects each call, writes nothing and is listed', async () => {
    const { star, galaxy } = hosts();
    // A page's connection stamps the Star's binding, as the call that starts an install does.
    using page = await pageClient(await loginAt(star.split('.')[0]!, { page: star }), false);
    void page;
    using context = await contextAt(star, ONTOLOGY_VERSION);
    const [byTier, byPair, refused] = [uuid(), uuid(), uuid()];
    using ownTier = await context.at('star');
    using ownTree = await ownTier.orgTree;
    expect((await ownTree.ensureNode(byTier, ROOT_NODE_ID, 'by-tier', 'By tier')).created).toBe(true);
    using ownPair = await context.at({ bindingName: 'STAR', instanceName: star });
    using pairTree = await ownPair.orgTree;
    expect((await pairTree.ensureNode(byPair, ROOT_NODE_ID, 'by-pair', 'By pair')).created).toBe(true);
    expect(logged('warn', 'call refused')).toEqual([]);

    const otherStar = { bindingName: 'STAR', instanceName: `${galaxy}.other` };
    const otherBinding = { bindingName: 'GALAXY', instanceName: star };
    const calls: Array<[string, unknown, (tree: Awaited<typeof context.orgTree>) => Promise<unknown>]> = [
      ['getState', 'galaxy', (tree) => tree.getState()],
      ['ensureNode', 'galaxy', (tree) => tree.ensureNode(refused, ROOT_NODE_ID, 'refused', 'Refused')],
      ['ensureNode', 'universe', (tree) => tree.ensureNode(refused, ROOT_NODE_ID, 'refused', 'Refused')],
      ['ensureNode', otherStar, (tree) => tree.ensureNode(refused, ROOT_NODE_ID, 'refused', 'Refused')],
      ['ensureNode', otherBinding, (tree) => tree.ensureNode(refused, ROOT_NODE_ID, 'refused', 'Refused')],
      ['checkPermission', { bindingName: 'STAR', instanceName: '' }, (tree) => tree.checkPermission(ROOT_NODE_ID, 'read', 'someone')],
      ['getState', { bindingName: 'STAR', instanceName: 7 }, (tree) => tree.getState()],
      ['getState', { bindingName: 'STAR' }, (tree) => tree.getState()],
    ];
    for (const [call, target, run] of calls) {
      using node = await context.at(target as never);
      using tree = await node.orgTree;
      expect([call, target, await rejection(run(tree))]).toEqual([call, target, expect.objectContaining(elsewhere(call, target, star))]);
    }
    // Its `resources` rejects the same way, ahead of the version gate.
    using atGalaxy = await context.at('galaxy');
    using galaxyResources = await atGalaxy.resources;
    expect(await rejection(galaxyResources.read('Board', uuid()))).toMatchObject(elsewhere('read', 'galaxy', star));

    using tree = await context.orgTree;
    const state = await tree.getState();
    expect(Object.keys(state).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID, byTier, byPair].sort());
    // Each refused call is logged at warn and listed, as the tree's own refusals are.
    expect(logged('warn', 'call refused').map((e) => [e.data?.call, (e.data?.error as Error).name]))
      .toEqual([...calls.map(([call]) => [call, 'InvalidArgumentError']), ['read', 'InvalidArgumentError']]);
    expect(logged('error', 'call failed')).toEqual([]);
    // An Error has no place in a stub's return type, so the outcome's own type is restored here.
    const outcome = await env.STAR.getByName(star).hookOutcomeForTest(ONTOLOGY_VERSION, 'galaxy') as unknown as NewOntologyVersionOutcome;
    expect(outcome.refused.map((r) => [r.call, (r.error as Error).name])).toEqual([['getState', 'InvalidArgumentError']]);
  });

  // Mutation: drop the empty-binding test, and the unnamed pair writes on a host no call has stamped.
  it('at: on a Galaxy\'s host the galaxy tier is its own, and the star and universe tiers reject', async () => {
    const { galaxy } = hosts();
    using context = await contextAt(galaxy, ONTOLOGY_VERSION);
    const [made, refused] = [uuid(), uuid()];
    using own = await context.at('galaxy');
    using ownTree = await own.orgTree;
    expect((await ownTree.ensureNode(made, ROOT_NODE_ID, 'made', 'Made')).created).toBe(true);
    for (const tier of ['star', 'universe'] as const) {
      using node = await context.at(tier);
      using tree = await node.orgTree;
      expect(await rejection(tree.ensureNode(refused, ROOT_NODE_ID, 'refused', 'Refused'))).toMatchObject(elsewhere('ensureNode', tier, galaxy));
    }
    // No call has stamped this host's binding, so a pair with an empty one must not pass for its own.
    const unnamed = { bindingName: '', instanceName: galaxy };
    using node = await context.at(unnamed);
    using unnamedTree = await node.orgTree;
    expect(await rejection(unnamedTree.ensureNode(refused, ROOT_NODE_ID, 'refused', 'Refused'))).toMatchObject(elsewhere('ensureNode', unnamed, galaxy));
    using tree = await context.orgTree;
    expect(Object.keys(await tree.getState()).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID, made].sort());
  });

  // The stub's call carries no claims. The gate reads none, so these answers are the same with the
  // calls run outside the system principal, which a mutation confirmed. Mutation: answer stale
  // only for `checking`, and each call here reaches the migrations error instead.
  it('answers read, queryCurrent and transaction stale at a version the host has not installed', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), true);
    void admin;
    using context = await contextAt(universe, 'v-elsewhere');
    using resources = await context.resources;
    for (const [call, run] of [
      ['read', () => resources.read('Board', uuid())],
      ['queryCurrent', () => resources.queryCurrent({ typeName: 'Board', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true })],
      ['transaction', () => resources.transaction({ [uuid()]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 't' } } })],
    ] as const) {
      const error = await rejection(run());
      expect([call, error?.name, (error as { clientVersion?: string })?.clientVersion, (error as { currentVersion?: string })?.currentVersion])
        .toEqual([call, 'OntologyStaleError', 'v-elsewhere', ONTOLOGY_VERSION]);
    }
  });

  // Mutations: let an admitted call through to the plane, and `read` resolves `null`. Log every
  // rejection at `warn`, and a plain Error, which only we can fix, raises no Issue.
  it('answers read, queryCurrent and transaction at the installed version by saying they wait for migrations, at error', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), true);
    void admin;
    using context = await contextAt(universe, ONTOLOGY_VERSION);
    using resources = await context.resources;
    for (const [call, run] of [
      ['read', () => resources.read('Board', uuid())],
      ['queryCurrent', () => resources.queryCurrent({ typeName: 'Board', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true })],
      ['transaction', () => resources.transaction({ [uuid()]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 't' } } })],
    ] as const) {
      const error = await rejection(run());
      expect([error?.name, error?.message]).toEqual(['Error', `${call} in onNewOntologyVersion waits for migrations, which are not built yet`]);
    }
    expect(logged('error', 'call failed').map((e) => e.data?.call)).toEqual(['read', 'queryCurrent', 'transaction']);
    expect(logged('warn', 'call refused')).toEqual([]);
  });
});
