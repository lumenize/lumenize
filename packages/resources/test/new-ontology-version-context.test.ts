/**
 * `Resources.newOntologyVersionContext`: the object an app's `onNewOntologyVersion` hook is handed,
 * reached here through an RPC stub as the hook reaches it from its facet. What it does is its own
 * wiring, each member one call run as the host's system principal, so it needs no running system;
 * the `app-creates-its-nodes` scenario runs it across the facet, behind a real build. An admin
 * logs in through Mesh's Registry (ADR-009 rung 2) for the rename and the grant the object reads.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';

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

  // The stub's call carries no claims. The gate reads none, so these answers are the same with the
  // calls run outside the system principal, which a mutation confirmed. Mutation: answer stale
  // only for `checking`, and each call here reaches the migrations error instead.
  it('answers read, query and transaction stale at a version the host has not installed', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), true);
    void admin;
    using context = await contextAt(universe, 'v-elsewhere');
    using resources = await context.resources;
    for (const [call, run] of [
      ['read', () => resources.read('Board', uuid())],
      ['query', () => resources.query({ typeName: 'Board', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true })],
      ['transaction', () => resources.transaction({ [uuid()]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 't' } } })],
    ] as const) {
      const error = await rejection(run());
      expect([call, error?.name, (error as { clientVersion?: string })?.clientVersion, (error as { currentVersion?: string })?.currentVersion])
        .toEqual([call, 'OntologyStaleError', 'v-elsewhere', ONTOLOGY_VERSION]);
    }
  });

  // Mutations: let an admitted call through to the plane, and `read` resolves `null`. Log every
  // rejection at `warn`, and a plain Error, which only we can fix, raises no Issue.
  it('answers read, query and transaction at the installed version by saying they wait for migrations, at error', async () => {
    const universe = uniqueScope('ctx');
    using admin = await pageClient(await loginAt(universe), true);
    void admin;
    using context = await contextAt(universe, ONTOLOGY_VERSION);
    using resources = await context.resources;
    for (const [call, run] of [
      ['read', () => resources.read('Board', uuid())],
      ['query', () => resources.query({ typeName: 'Board', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true })],
      ['transaction', () => resources.transaction({ [uuid()]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 't' } } })],
    ] as const) {
      const error = await rejection(run());
      expect([error?.name, error?.message]).toEqual(['Error', `${call} in onNewOntologyVersion waits for migrations, which are not built yet`]);
    }
    expect(logged('error', 'call failed').map((e) => e.data?.call)).toEqual(['read', 'query', 'transaction']);
    expect(logged('warn', 'call refused')).toEqual([]);
  });
});
