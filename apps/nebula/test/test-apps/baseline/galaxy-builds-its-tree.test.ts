/**
 * A Galaxy builds its own tree at every start: the chat's nodes, created only where absent, and
 * the agent's `write` at `chat`, which the Galaxy has its plane put back where it is missing or lower.
 *
 * vitest-plugin for what no Client can see or do: the rows a start writes, which only a trigger
 * inside the Galaxy's storage can count; a start on cue, made with `ctx.abort()`, which this lane
 * survives with storage kept as a deployed eviction does; and a tree whose rows are edited in
 * storage, to stand for a node a later deploy adds. A reset drops every socket, so the tree a
 * start pushes is the `/live` scenario `galaxy-builds-its-tree`'s to hold. Every person here logs
 * in through the real Registry (ADR-009 rung 2).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ABOUT_NODE_ID, AGENT_SETTINGS_ID, postsOf, ROOT_NODE_ID } from '@lumenize/resources';
import type { OrgNodeValue, TransactionResult } from '@lumenize/resources';
import { AGENTS_FILES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID, COLLABORATOR_GRANTS } from '@lumenize/nebula';
import { NEBULA_SUB } from '@lumenize/mesh';
import { universeAdminClient, createInvitedClient, replyTo } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const V = CHAT_MESSAGE_ONTOLOGY_VERSION;
const uniqueGalaxy = () => `bt-${crypto.randomUUID().slice(0, 8)}.app`;
const email = (tag: string) => `${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`;
const reply = (calls: unknown[], content = '') => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: calls } }] });

const entries: Array<{ namespace: string; level?: string; message: string; data?: Record<string, any> }> = [];
beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
afterEach(() => clearDebugSink());
/** The plane's record of each restore of the grant for this Galaxy, since the sink was last emptied. */
const restores = (scope: string) => entries.filter((e) => e.namespace === 'nebula.Resources.tree' && e.message === 'a grant the host names was restored' && e.data?.instanceName === scope);
/** What the agent held at `chat` as this Galaxy finished hearing of each commit that wrote `id`, the
 *  commit's own row included. Nothing had awaited by then. */
const agentHeldAt = (scope: string, id: string): Array<string | undefined> => entries
  .filter((e) => e.namespace === 'nebula.GalaxyTest.committed' && e.data?.name === scope && e.data.ids.includes(id)).map((e) => e.data!.agentHolds);
/** The tree-setup failures this Galaxy logged, each one's error by name. */
const setupFailures = (scope: string) => entries.filter((e) => e.namespace === 'nebula.Galaxy.onStart' && e.message === 'tree setup failed' && e.data?.name === scope)
  .map((e) => (e.data?.error as Error).name);

/** Wait until this Galaxy's scripted model is held. */
const untilHeld = (scope: string) => vi.waitFor(() => expect(entries.some((e) =>
  e.namespace === 'nebula.GalaxyTest.hold' && e.message === 'model call held' && e.data?.instanceName === scope)).toBe(true), { timeout: 15_000 });

/** Run `fn` over the Galaxy's own storage. Each call takes a fresh stub: one made before a reset answers with the reset. */
const inStorage = <T>(scope: string, fn: (sql: SqlStorage) => T): Promise<T> =>
  (runInDurableObject as any)(env.GALAXY.getByName(scope), (_i: unknown, ctx: DurableObjectState) => fn(ctx.storage.sql));

/** Reset the Galaxy, as an eviction would: storage stays, and its next call constructs it again. */
const reset = (scope: string): Promise<void> => (runInDurableObject as any)(env.GALAXY.getByName(scope), (_i: unknown, ctx: DurableObjectState) => {
  ctx.abort('an eviction, in a test');
}).catch(() => { /* the abort rejects the call that made it */ });

/**
 * Record every snapshot of a node that is written, from here on, with triggers in the Galaxy's own
 * storage: an insert is a node's new snapshot, and an update is the close of the one before it.
 */
const watchTree = (scope: string) => inStorage(scope, (sql) => {
  sql.exec('CREATE TABLE IF NOT EXISTS TreeWrites (tableName TEXT NOT NULL, op TEXT NOT NULL, key TEXT NOT NULL)');
  sql.exec(`CREATE TRIGGER IF NOT EXISTS watch_nodes_INSERT AFTER INSERT ON Snapshots WHEN NEW.typeName = '_OrgNode' BEGIN INSERT INTO TreeWrites VALUES ('Snapshots', 'INSERT', NEW.resourceId); END`);
  sql.exec(`CREATE TRIGGER IF NOT EXISTS watch_nodes_UPDATE AFTER UPDATE ON Snapshots WHEN NEW.typeName = '_OrgNode' BEGIN INSERT INTO TreeWrites VALUES ('Snapshots', 'UPDATE', NEW.resourceId); END`);
  sql.exec('DELETE FROM TreeWrites');
});
/** The node snapshots written since the last read, as `Snapshots OP id`, then cleared. */
const treeWrites = (scope: string): Promise<string[]> => inStorage(scope, (sql) => {
  const rows = sql.exec('SELECT tableName, op, key FROM TreeWrites').toArray().map((r) => `${r.tableName as string} ${r.op as string} ${r.key as string}`);
  sql.exec('DELETE FROM TreeWrites');
  return rows.sort();
});
/** Each current node as stored: its id, and its value. */
const storedNodes = (sql: SqlStorage): Array<[string, OrgNodeValue]> =>
  sql.exec(`SELECT resourceId, value FROM Snapshots WHERE typeName = '_OrgNode' AND validTo = '9999-01-01T00:00:00.000Z'`).toArray()
    .map((r) => [r.resourceId as string, JSON.parse(r.value as string)]);
const slugs = (scope: string): Promise<Record<string, string>> => inStorage(scope, (sql) =>
  Object.fromEntries(storedNodes(sql).map(([nodeId, value]) => [nodeId, value.slug])));
const agentGrants = (scope: string): Promise<Record<string, string>> => inStorage(scope, (sql) =>
  Object.fromEntries(storedNodes(sql).filter(([, value]) => NEBULA_SUB in value.grants).map(([nodeId, value]) => [nodeId, value.grants[NEBULA_SUB]!.permission])));
/** Remove every snapshot of a node from storage, which stands for a Galaxy that never had it. */
const forgetNode = (scope: string, nodeId: string) => inStorage(scope, (sql) => { sql.exec('DELETE FROM Snapshots WHERE resourceId = ?', nodeId); });

/** An app's admin in Studio on its Galaxy's page, with the chat ontology installed. */
async function app() {
  const scope = uniqueGalaxy();
  const { client: admin } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, email('admin'), V,
  );
  const probe = async (remote: (g: any) => unknown): Promise<any> => {
    await vi.waitFor(() => expect(admin.connectionState).toBe('connected'), { timeout: 15_000 });
    return admin.lmz.callAsync('GALAXY', scope, remote(admin.ctn<GalaxyTest>()) as never);
  };
  // The first op installs the chat ontology.
  expect(await probe((g) => g.resources.read(V, crypto.randomUUID()))).toBeNull();
  /** A round written as the agent at the `rounds` node, which its `write` at `chat` covers. */
  const writeAsAgent = (): Promise<TransactionResult> => probe((g) => g.writeAsAgentForTest({
    [crypto.randomUUID()]: { op: 'create', typeName: '_ChatRound', nodeId: ROUNDS_NODE_ID, value: { message: crypto.randomUUID(), index: 1, text: 'a round', calls: [] } },
  }));
  return { scope, admin, probe, writeAsAgent };
}

describe('a Galaxy builds its tree at every start', { timeout: 60_000 }, () => {
  // MUTATIONS: have the plane set the grant at every start, and the start writes `chat` again. Create a
  // node whatever is there, and it writes that one.
  it('creates the chat\'s nodes and the agent\'s grant, and a start that finds them writes nothing', async () => {
    const a = await app();
    expect(await slugs(a.scope)).toEqual({ [ROOT_NODE_ID]: 'root', [ABOUT_NODE_ID]: 'about', [CHAT_NODE_ID]: 'chat', [MESSAGES_NODE_ID]: 'messages', [ROUNDS_NODE_ID]: 'rounds', [AGENTS_FILES_NODE_ID]: 'agents-files' });
    expect(await agentGrants(a.scope)).toEqual({ [CHAT_NODE_ID]: 'write' });
    expect(setupFailures(a.scope)).toEqual([]);

    await watchTree(a.scope);
    entries.length = 0;
    await reset(a.scope);
    expect(await treeWrites(a.scope)).toEqual([]);
    expect(restores(a.scope)).toEqual([]);
    a.admin[Symbol.dispose]();
  });

  // MUTATION: answer a renamed node by putting its slug back, and the slug reads `messages` again.
  it('leaves a node an admin renamed as they left it', async () => {
    const a = await app();
    await a.admin.orgTree.renameNode(MESSAGES_NODE_ID, 'thread');
    await watchTree(a.scope);
    await reset(a.scope);
    expect(await treeWrites(a.scope)).toEqual([]);
    expect(await slugs(a.scope)).toEqual({ [ROOT_NODE_ID]: 'root', [ABOUT_NODE_ID]: 'about', [CHAT_NODE_ID]: 'chat', [MESSAGES_NODE_ID]: 'thread', [ROUNDS_NODE_ID]: 'rounds', [AGENTS_FILES_NODE_ID]: 'agents-files' });
    expect(setupFailures(a.scope)).toEqual([]);
    a.admin[Symbol.dispose]();
  });

  // An admin may revoke or lower the agent's grant, and until something restores it the agent is
  // refused like anyone. MUTATIONS: keep a refusal of the revoke, and the owner's call throws.
  // Drop the restore, and the grant stays as the admin left it. Ask for `read` in the restore,
  // and the lowered grant stays `read`. Drop the restore's log line, and no record follows.
  it.each([
    ['revoked', (a: Awaited<ReturnType<typeof app>>) => a.admin.orgTree.revokePermission(CHAT_NODE_ID, NEBULA_SUB), {}],
    ['lowered to read', (a: Awaited<ReturnType<typeof app>>) => a.admin.orgTree.setPermission(CHAT_NODE_ID, NEBULA_SUB, 'read'), { [CHAT_NODE_ID]: 'read' }],
  ])('restores the agent\'s grant at the next start once an admin has %s it', async (_what, change, left) => {
    const a = await app();
    await change(a);
    expect(await agentGrants(a.scope)).toEqual(left);
    const refused = await a.writeAsAgent();
    expect(refused).toMatchObject({ ok: false });
    expect(Object.values((refused as Extract<TransactionResult, { ok: false }>).errors)).toEqual([{ type: 'permission', requiredTier: 'write', nodeId: ROUNDS_NODE_ID }]);

    entries.length = 0;
    await reset(a.scope);
    expect(await agentGrants(a.scope)).toEqual({ [CHAT_NODE_ID]: 'write' });
    expect((await a.writeAsAgent()).ok).toBe(true);
    const [record, ...more] = restores(a.scope);
    expect(more).toEqual([]);
    expect(record?.data).toMatchObject({
      nodeId: CHAT_NODE_ID, permission: 'write', grantee: NEBULA_SUB,
      recordedClaims: { sub: `system:${a.scope}`, aud: a.scope, access: { authScope: a.scope, scopeAdmin: true } },
    });
    a.admin[Symbol.dispose]();
  });

  // The restore asks what the agent may do at `chat`, so a grant from above is enough. MUTATION: compare
  // against the grant at `chat` itself, and the start writes one there.
  it('writes no grant at chat when one from above already covers it', async () => {
    const a = await app();
    await a.admin.orgTree.setPermission(ROOT_NODE_ID, NEBULA_SUB, 'admin');
    await a.admin.orgTree.revokePermission(CHAT_NODE_ID, NEBULA_SUB);
    await watchTree(a.scope);
    entries.length = 0;
    await reset(a.scope);
    expect(await treeWrites(a.scope)).toEqual([]);
    expect(await agentGrants(a.scope)).toEqual({ [ROOT_NODE_ID]: 'admin' });
    expect(restores(a.scope)).toEqual([]);
    a.admin[Symbol.dispose]();
  });

  // The owner renames `rounds` away and gives its slug to a node of their own. The `rounds` node's
  // snapshots are then deleted from storage, which stands for a deploy that adds it later: its create
  // meets the taken slug at every start. MUTATIONS: put the steps back under one `try`, and the
  // grant stays missing. Remove the catch, and the Galaxy fails every call.
  it('logs a create a taken slug refuses, at each start, and still restores the grant and answers calls', async () => {
    const a = await app();
    await a.admin.orgTree.renameNode(ROUNDS_NODE_ID, 'old-rounds');
    expect((await a.admin.orgTree.ensureNode(crypto.randomUUID(), CHAT_NODE_ID, 'rounds', 'Mine')).created).toBe(true);
    await forgetNode(a.scope, ROUNDS_NODE_ID);
    await a.admin.orgTree.revokePermission(CHAT_NODE_ID, NEBULA_SUB);

    for (const start of ['the start after', 'the one after that']) {
      entries.length = 0;
      await reset(a.scope);
      expect(await agentGrants(a.scope), start).toEqual({ [CHAT_NODE_ID]: 'write' });
      expect(setupFailures(a.scope), start).toEqual(['SlugTakenError']);
      expect(await a.probe((g) => g.resources.read(V, crypto.randomUUID())), start).toBeNull();
    }
    a.admin[Symbol.dispose]();
  });

  // MUTATION: create the nodes only when the tree has none of them, and the node stays missing.
  it('creates a node a later deploy adds, at the next start, and writes only its rows', async () => {
    const a = await app();
    await forgetNode(a.scope, ROUNDS_NODE_ID);
    await watchTree(a.scope);
    await reset(a.scope);
    expect(await treeWrites(a.scope)).toEqual([`Snapshots INSERT ${ROUNDS_NODE_ID}`]);
    expect((await slugs(a.scope))[ROUNDS_NODE_ID]).toBe('rounds');
    a.admin[Symbol.dispose]();
  });
});

describe('a post finds the agent\'s grant revoked', { timeout: 60_000 }, () => {
  // No reset here: the Galaxy that took the revoke is the one that takes the post. MUTATIONS: drop
  // the trigger's restore, and the grant stays missing and the post is not waiting. Restore after
  // the trigger reads the waiting posts, and no turn starts, so no model call is held. Await before the
  // restore, and the grant is not back as the Galaxy finishes hearing of the post.
  it('writes it back before the agent reads the thread, so the post starts its turn', async () => {
    const a = await app();
    await a.probe((g) => g.seedChatScriptForTest([reply([{ id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Hello.' }) } }])]));
    await a.probe((g) => g.holdModelCallForTest(1));
    await a.admin.orgTree.revokePermission(CHAT_NODE_ID, NEBULA_SUB);
    expect(await agentGrants(a.scope)).toEqual({});

    entries.length = 0;
    const before = await nodeRows(a.scope, CHAT_NODE_ID);
    const posted = await a.admin.postUserMessage('Are you there?');
    await untilHeld(a.scope);
    expect(agentHeldAt(a.scope, posted), 'the grant is back in the step that stores the post').toEqual(['write']);
    expect((await nodeRows(a.scope, CHAT_NODE_ID)).slice(before.length).map(({ sub }) => sub)).toEqual([`system:${a.scope}`]);
    expect(await agentGrants(a.scope)).toEqual({ [CHAT_NODE_ID]: 'write' });
    expect(restores(a.scope)).toHaveLength(1);
    expect(await a.probe((g) => g.waitingPostsForTest())).toEqual([posted]);
    await a.probe((g) => g.releaseForTest());
    a.admin[Symbol.dispose]();
  });
});

/** Every stored snapshot of one node, oldest first: who wrote it, whether it is a tombstone, and its stamp. */
const nodeRows = (scope: string, nodeId: string) => inStorage(scope, (sql) =>
  sql.exec('SELECT recordedClaims, deleted, validFrom, validTo, ontologyVersion FROM Snapshots WHERE resourceId = ? ORDER BY validFrom, validTo DESC', nodeId).toArray()
    .map((r) => ({ sub: JSON.parse(r.recordedClaims as string).sub as string, deleted: Boolean(r.deleted), covers: r.validFrom !== r.validTo, version: r.ontologyVersion as string })));

describe('one of the chat\'s own nodes is deleted', { timeout: 60_000 }, () => {
  // A collaborator holds `write` at `messages`, which is all `deleteNode` asks. Without the node
  // every post would throw, the owner's included, so the Galaxy brings it back at the delete.
  // MUTATION: drop the restore from the Galaxy's post-commit hook → `messages` stays deleted, and
  // the post is refused with "Node … not found".
  it('by a collaborator: the Galaxy brings it back at once as its system principal, and the next post lands', async () => {
    const a = await app();
    const address = email('collab');
    expect(await a.admin.lmz.callAsync('GALAXY', a.scope, a.admin.ctn<GalaxyTest>().resources.invite(V, [{ email: address, grants: COLLABORATOR_GRANTS }])))
      .toEqual({ accepted: 1, errors: [] });
    const { client: collaborator, payload } = await createInvitedClient(
      NebulaClientTest, new Browser(), a.scope, a.scope, address, V,
    );
    await vi.waitFor(async () => expect((await a.probe((g) => g.grantsForTest(payload.sub))).length).toBeGreaterThan(0));
    const before = await nodeRows(a.scope, MESSAGES_NODE_ID);
    expect(before.at(-1)!.deleted).toBe(false);

    await collaborator.orgTree.deleteNode(MESSAGES_NODE_ID);

    const after = await nodeRows(a.scope, MESSAGES_NODE_ID);
    expect(after.slice(before.length)).toEqual([
      { sub: payload.sub, deleted: true, covers: false, version: V },      // the collaborator's tombstone
      { sub: `system:${a.scope}`, deleted: false, covers: true, version: V }, // the one restore
    ]);
    await a.probe((g) => g.seedChatScriptForTest([reply([{ id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Hello.' }) } }])]));
    const posted = await a.admin.postUserMessage('Still here?');
    expect((await a.admin.resources.read('_ChatMessage', posted))?.meta.nodeId).toBe(MESSAGES_NODE_ID);
    expect(await a.probe((g) => g.grantsForTest(payload.sub))).toEqual(expect.arrayContaining([{ nodeId: MESSAGES_NODE_ID, permission: 'write' }]));
    collaborator[Symbol.dispose](); a.admin[Symbol.dispose]();
  });

  // Austen reads the chat by the grant on `chat` itself, and so does the agent, whose turn is at work.
  // MUTATIONS: leave `chat` out of what the Galaxy brings back, and it stays deleted. Bring it back
  // after an `await`, and it is gone as the Galaxy finishes hearing of the delete.
  it('and it is `chat`, while a turn runs: it is back with its grants, the chat still reads, and the turn replies', async () => {
    const a = await app();
    const address = email('austen');
    await a.admin.lmz.callAsync('GALAXY', a.scope, a.admin.ctn<GalaxyTest>().resources.invite(V, [{ email: address, grants: COLLABORATOR_GRANTS }]));
    const { client: austen, payload } = await createInvitedClient(StudioClientTest, new Browser(), a.scope, a.scope, address, V);
    await vi.waitFor(async () => expect(await a.probe((g) => g.grantsForTest(payload.sub))).toHaveLength(2));
    await a.probe((g) => g.seedChatScriptForTest([reply([{ id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Hello.' }) } }])]));
    await a.probe((g) => g.holdModelCallForTest(1));
    const posted = await a.admin.postUserMessage('Are you there?');
    await untilHeld(a.scope);
    const before = await a.admin.resources.read('_OrgNode', CHAT_NODE_ID) as { value: OrgNodeValue };
    const rows = await nodeRows(a.scope, CHAT_NODE_ID);
    entries.length = 0;

    await a.admin.orgTree.deleteNode(CHAT_NODE_ID);

    expect((await nodeRows(a.scope, CHAT_NODE_ID)).slice(rows.length).map(({ sub, deleted }) => [sub === `system:${a.scope}`, deleted]))
      .toEqual([[false, true], [true, false]]);
    // The restore's own commit is heard first, inside the delete's.
    expect(agentHeldAt(a.scope, CHAT_NODE_ID)).toEqual(['write', 'write']);
    expect(await a.admin.resources.read('_OrgNode', CHAT_NODE_ID)).toMatchObject({ value: before.value });
    expect((await austen.resources.queryCurrent(postsOf(MESSAGES_NODE_ID))).snapshots.map(({ resourceId }) => resourceId)).toEqual([posted]);
    await a.probe((g) => g.releaseForTest());
    expect((await replyTo(austen, posted)).value.content).toBe('Hello.');
    austen[Symbol.dispose](); a.admin[Symbol.dispose]();
  });

  // Every person in the app reads what is on `agents-files`, through its grant to `anyone`, so the
  // node comes back with that grant and with the settings on it. MUTATION: leave the node out of the
  // Galaxy's own nodes → it stays deleted.
  it('and it is where the agent\'s files are: it comes back with its grant and its settings', async () => {
    const a = await app();
    const before = await a.admin.resources.read('_OrgNode', AGENTS_FILES_NODE_ID) as { value: OrgNodeValue };
    expect(before.value.grants).toEqual({ anyone: { permission: 'read' } });

    await a.admin.orgTree.deleteNode(AGENTS_FILES_NODE_ID);

    await vi.waitFor(async () => expect((await nodeRows(a.scope, AGENTS_FILES_NODE_ID)).slice(-2)
      .map((r) => [r.deleted, r.sub === `system:${a.scope}`])).toEqual([[true, false], [false, true]]));
    expect(await a.admin.resources.read('_OrgNode', AGENTS_FILES_NODE_ID)).toMatchObject({ value: before.value });
    expect(await a.admin.resources.read('_AgentSettings', AGENT_SETTINGS_ID)).toMatchObject({ value: {} });
    a.admin[Symbol.dispose]();
  });

  // A row naming a binding the Worker does not declare makes the commit's send throw. No running
  // stack can write one, since the Gateway builds every chain from the socket's verified origin
  // (`gateway-stamps-the-chain`), so the test writes it into the Galaxy's storage.
  // MUTATIONS: run the observer inside the send's `try` → `rounds` stays deleted. Let the send's
  // throw escape → the admin's delete rejects with the send's error.
  it('while a row names a binding the Worker does not declare: the delete resolves, the failed send is logged, and the Galaxy still brings it back', async () => {
    const a = await app();
    await inStorage(a.scope, (sql) => {
      sql.exec(`INSERT INTO Subscriptions (kind, topic, clientAddress) VALUES ('resource', ?, ?)`, ROUNDS_NODE_ID, `NOWHERE/${a.scope}/someone.tab`);
    });
    const before = await nodeRows(a.scope, ROUNDS_NODE_ID);

    await a.admin.orgTree.deleteNode(ROUNDS_NODE_ID);

    // The delete's tombstone, then the restore the Galaxy's observer wrote as its system principal.
    await vi.waitFor(async () => expect((await nodeRows(a.scope, ROUNDS_NODE_ID)).slice(before.length)
      .map((r) => [r.deleted, r.sub === `system:${a.scope}`]), 'the delete\'s tombstone, then the Galaxy\'s restore').toEqual([[true, false], [false, true]]));
    // One failed send for each commit at the node: the delete's, and the restore's.
    const failed = entries.filter((e) => e.namespace === 'nebula.Resources.push' && e.level === 'error' && e.data?.instanceName === a.scope)
      .map((e) => [e.message, (e.data?.error as Error).message]);
    expect(failed, 'one failed send logged for each commit at the node').toEqual(Array(2).fill(['a commit\'s message was not sent', "lmz.call: no binding named 'NOWHERE' in env."]));
    a.admin[Symbol.dispose]();
  });

  // The start's own path: a tombstone left with no restore after it, as a restore that threw
  // would leave one. Written into storage, since the Galaxy never leaves one itself.
  // MUTATION: drop the undelete from the start's create → `rounds` stays deleted.
  it('and never restored: the next start brings it back, and its nodes carry the chat\'s version', async () => {
    const a = await app();
    await inStorage(a.scope, (sql) => {
      const row = sql.exec('SELECT * FROM Snapshots WHERE resourceId = ?', ROUNDS_NODE_ID).toArray()[0]!;
      // A millisecond after the node's own last write, so every later moment the host mints follows it.
      const moment = new Date(Date.parse(row.validFrom as string) + 1).toISOString();
      sql.exec('UPDATE Snapshots SET validTo = ?, latest = 0 WHERE resourceId = ?', moment, ROUNDS_NODE_ID);
      sql.exec(
        `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
        ROUNDS_NODE_ID, ROUNDS_NODE_ID, '_OrgNode', row.ontologyVersion, moment, moment, row.recordedClaims, row.value);
      requireOneLatest(sql);
    });
    expect((await slugs(a.scope))[ROUNDS_NODE_ID]).toBeUndefined();

    await reset(a.scope);
    expect(await a.probe((g) => g.resources.read(V, crypto.randomUUID()))).toBeNull();
    expect((await slugs(a.scope))[ROUNDS_NODE_ID]).toBe('rounds');
    expect((await nodeRows(a.scope, ROUNDS_NODE_ID)).at(-1)).toMatchObject({ sub: `system:${a.scope}`, deleted: false });
    // The nodes beneath `chat` were written after the seed's install; the root and `chat`, when the
    // plane was built.
    expect((await nodeRows(a.scope, MESSAGES_NODE_ID))[0]!.version).toBe(CHAT_MESSAGE_ONTOLOGY_VERSION);
    for (const written of [ROOT_NODE_ID, CHAT_NODE_ID]) expect((await nodeRows(a.scope, written))[0]!.version).toBe('');
    a.admin[Symbol.dispose]();
  });
});

/** Leave `nodeId` deleted in storage with no restore after it, as a restore that threw would. */
const tombstone = (scope: string, nodeId: string) => inStorage(scope, (sql) => {
  const row = sql.exec('SELECT * FROM Snapshots WHERE resourceId = ? AND validTo = ?', nodeId, '9999-01-01T00:00:00.000Z').toArray()[0]!;
  const moment = new Date(Date.parse(row.validFrom as string) + 1).toISOString();
  sql.exec('UPDATE Snapshots SET validTo = ?, latest = 0 WHERE resourceId = ? AND validTo = ?', moment, nodeId, '9999-01-01T00:00:00.000Z');
  sql.exec(
    `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
    nodeId, nodeId, '_OrgNode', row.ontologyVersion, moment, moment, row.recordedClaims, row.value);
  requireOneLatest(sql);
});
/**
 * Throw when a seed left a resource with other than one row marked `latest`, as no write leaves it.
 * A copy of `requireOneLatest` in `packages/resources/test/test-worker.ts`, which this app's tests do not import.
 */
function requireOneLatest(sql: SqlStorage): void {
  const wrong = sql.exec('SELECT resourceId FROM Snapshots GROUP BY resourceId HAVING SUM(latest) <> 1').toArray();
  if (wrong.length) throw new Error(`a seed left ${wrong.map((r) => r.resourceId).join(', ')} with other than one latest row`);
}
const parentsOf = (scope: string): Promise<Record<string, string[]>> => inStorage(scope, (sql) =>
  Object.fromEntries(storedNodes(sql).map(([nodeId, value]) => [nodeId, value.parents])));

// `ensureNode` rejects with `NodeNotFoundError` naming a deleted node, and the start undeletes the
// node it named only when it is the one being ensured.
describe('a Galaxy whose own nodes were deleted has them back at its next start', { timeout: 60_000 }, () => {
  // MUTATION: drop the undelete from the start's catch → `messages` stays deleted.
  it('the messages node alone', async () => {
    const a = await app();
    await tombstone(a.scope, MESSAGES_NODE_ID);
    expect((await slugs(a.scope))[MESSAGES_NODE_ID]).toBeUndefined();
    await reset(a.scope);
    expect(await a.probe((g) => g.resources.read(V, crypto.randomUUID()))).toBeNull();
    expect((await slugs(a.scope))[MESSAGES_NODE_ID]).toBe('messages');
    a.admin[Symbol.dispose]();
  });

  it('chat and messages both, messages under chat', async () => {
    const a = await app();
    await tombstone(a.scope, CHAT_NODE_ID);
    await tombstone(a.scope, MESSAGES_NODE_ID);
    await reset(a.scope);
    expect(await a.probe((g) => g.resources.read(V, crypto.randomUUID()))).toBeNull();
    const back = await slugs(a.scope);
    expect([back[CHAT_NODE_ID], back[MESSAGES_NODE_ID]]).toEqual(['chat', 'messages']);
    expect((await parentsOf(a.scope))[MESSAGES_NODE_ID]).toEqual([CHAT_NODE_ID]);
    a.admin[Symbol.dispose]();
  });

  // MUTATIONS: undelete on any `NodeNotFoundError`, the parent's included → `messages` comes back
  // under a `chat` that could not. Let what the plane throws for `chat` out of `onStart` → every call
  // to the Galaxy fails.
  it('a chat that cannot come back, its slug taken, leaves messages deleted rather than undeleting it beneath', async () => {
    const a = await app();
    await tombstone(a.scope, CHAT_NODE_ID);
    await tombstone(a.scope, MESSAGES_NODE_ID);
    // Another node under the root takes the slug, written into storage as the tombstones are, so
    // the start meets it when it reads the tree again.
    await inStorage(a.scope, (sql) => {
      const row = sql.exec('SELECT * FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1', CHAT_NODE_ID).toArray()[0]!;
      const squatter = crypto.randomUUID();
      sql.exec(
        `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
        squatter, squatter, '_OrgNode', row.ontologyVersion, row.validFrom, '9999-01-01T00:00:00.000Z', row.recordedClaims,
        JSON.stringify({ slug: 'chat', label: 'Squatter', parents: [ROOT_NODE_ID], grants: {} }));
      requireOneLatest(sql);
    });
    await reset(a.scope);
    expect(await a.probe((g) => g.resources.read(V, crypto.randomUUID()))).toBeNull();
    const now = await slugs(a.scope);
    expect([now[CHAT_NODE_ID], now[MESSAGES_NODE_ID]]).toEqual([undefined, undefined]);
    expect(entries.filter((e) => e.namespace === 'nebula.Galaxy.onStart' && e.message === 'tree restore failed' && e.data?.name === a.scope)
      .map(({ level, data }) => [level, data!.nodeId, (data!.error as Error).name])).toEqual([['error', CHAT_NODE_ID, 'SlugTakenError']]);
    a.admin[Symbol.dispose]();
  });
});
