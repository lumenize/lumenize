/**
 * A host that builds its own tree in `onStart`, and a write made as the host's agent principal.
 *
 * These run here rather than against a running stack for two reasons. The rows a construction
 * writes are visible only to a counter inside the object, and a write as an agent principal has
 * no caller but a host's own code, so a fixture on the host stands for it. `galaxy-builds-its-tree`
 * reads the tree a real Galaxy builds, through real logins.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ABOUT_ID, ABOUT_NODE_ID, ANYONE, ROOT_NODE_ID } from '@lumenize/resources';
import type { SelfBuildingHostDO } from './test-worker';
import { BARE_NODE_ID, GRANTED_NODE_ID, HOST_PRINCIPAL } from './test-worker';

const CREATED = JSON.stringify({ created: true, parents: ['00000000-0000-4000-8000-000000000000'] });
const EXISTING = JSON.stringify({ created: false, parents: ['00000000-0000-4000-8000-000000000000'] });

/** A host under a name of its own. Its first call constructs it, so `onStart` has run by then. */
function unstamped(): DurableObjectStub<SelfBuildingHostDO> {
  return env.SELF_BUILDING.getByName(`built-${crypto.randomUUID().slice(0, 8)}`);
}

/** The same, with its name stamped as a first mesh entry would stamp it. */
async function builtHost(): Promise<DurableObjectStub<SelfBuildingHostDO>> {
  const name = `built-${crypto.randomUUID().slice(0, 8)}`;
  const stub = env.SELF_BUILDING.getByName(name);
  await stub.initForTest(name);
  return stub;
}

describe('a host that creates its nodes in onStart, as its own system principal', () => {
  // The first call on the stub is the first thing to reach the host, so `onStart` ran at a
  // construction with no stamped name. Mutation: have the plane read the stamped name alone → the
  // host name is absent, the dominion bypass grants nothing, and each create is refused.
  it('finds them on its first call, created with dominion, with the starting grant and no other', async () => {
    const host = unstamped();
    expect(await host.startOutcome('start_granted')).toBe(CREATED);
    expect(await host.startOutcome('start_bare')).toBe(CREATED);
    expect(await host.treeRows()).toEqual({
      slugs: ['about', 'bare', 'granted', 'root'],
      grants: [
        { nodeId: GRANTED_NODE_ID, sub: HOST_PRINCIPAL, permission: 'write' },
        { nodeId: ABOUT_NODE_ID, sub: ANYONE, permission: 'read' },
      ],
    });
    // A query in the same block runs too, and finds nothing: it reads the host's name the same way.
    expect(await host.startOutcome('start_query')).toBe('0');
  });

  // Mutation: write a node, its edge or its grant with INSERT OR REPLACE whenever the create is
  // asked → every start rewrites that row → the count is above 0.
  it('writes no rows at a second construction, where each create finds its node there', async () => {
    const host = unstamped();
    expect(await host.startOutcome('start_granted')).toBe(CREATED);
    expect(await host.rowsWrittenBySecondConstruction()).toBe(0);
    expect(await host.startOutcome('start_granted')).toBe(EXISTING);
    expect(await host.startOutcome('start_bare')).toBe(EXISTING);
  });

  // Mutation: have a create put a node it finds back under the parent it names → the start after
  // a move adds the old edge again, and writes a row.
  it('leaves a node an admin has moved where it is, and resolves with it there', async () => {
    const host = unstamped();
    const moved = await host.moveGrantedUnderBare();
    expect(moved).toContain(`${BARE_NODE_ID}>${GRANTED_NODE_ID}`);
    expect(await host.rowsWrittenBySecondConstruction()).toBe(0);
    expect(await host.edges()).toEqual(moved);
    expect(await host.startOutcome('start_granted')).toBe(JSON.stringify({ created: false, parents: [BARE_NODE_ID] }));
  });

  // A starting grant is written once, with its node. Mutation: write a create's grants for a node
  // that exists → the revoked grant is back, and the count is 1.
  it('does not write a starting grant back once it is gone', async () => {
    const host = unstamped();
    expect((await host.treeRows()).grants).toHaveLength(2);
    await host.dropStartingGrant();
    expect(await host.rowsWrittenBySecondConstruction()).toBe(0);
    expect((await host.treeRows()).grants).toEqual([{ nodeId: ABOUT_NODE_ID, sub: ANYONE, permission: 'read' }]);
  });
});

describe('the plane writes the about node and its _About wherever it builds a tree', () => {
  const entries: Array<{ namespace: string; level: string; message: string }> = [];
  beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
  afterEach(() => clearDebugSink());
  const treeLog = (level: string) => entries.filter((e) => e.namespace === 'nebula.Resources.tree' && e.level === level);
  const ABOUT_NODE = { slug: 'about', label: 'About', parents: [ROOT_NODE_ID], grants: { [ANYONE]: { permission: 'read' } } };

  // A construction on cue runs here, since a local `wrangler dev` cannot restart a Durable Object
  // and keep its storage. Mutation: write the node only when the root is new, and the restart
  // over a standing root finds no node.
  it('gives a tree built before them the node, its grant to anyone and an empty _About, at its next construction', async () => {
    const host = unstamped();
    expect((await host.aboutRowsForTest()).node?.value).toEqual(ABOUT_NODE);
    await host.forgetAboutForTest();
    expect((await host.aboutRowsForTest()).node).toBeNull();
    await host.restartForTest();
    const rows = await host.aboutRowsForTest();
    expect(rows.node).toEqual({ deleted: false, value: ABOUT_NODE });
    expect(rows.about).toMatchObject({ typeName: '_About', nodeId: ABOUT_NODE_ID, value: {} });
    expect(rows.about!.sub).toMatch(/^system:/);
    expect(treeLog('error')).toEqual([]);
  });

  // Mutation: skip a node whose latest snapshot is a tombstone, and the node stays deleted.
  it('brings back an about node an admin deleted, with the grants it had', async () => {
    const host = unstamped();
    const sub = crypto.randomUUID();
    await host.grantThenDeleteAboutForTest(sub);
    expect((await host.aboutRowsForTest()).node?.deleted).toBe(true);
    await host.restartForTest();
    expect((await host.aboutRowsForTest()).node).toEqual({ deleted: false, value: { ...ABOUT_NODE, grants: { [ANYONE]: { permission: 'read' }, [sub]: { permission: 'write' } } } });
  });

  // An app's own node took the slug: while ours was deleted, or before ours was ever written.
  // Mutation: let `SlugTakenError` out of the build, and the restart throws. Mutation: log it at
  // `error`, and the levels differ.
  it('keeps an app\'s node slugged about, whether ours was deleted or never existed, with one warn and no error each time', async () => {
    const deleted = unstamped();
    await deleted.grantThenDeleteAboutForTest(crypto.randomUUID());
    const app = await deleted.appAboutForTest();
    entries.length = 0;
    await deleted.restartForTest();
    expect((await deleted.aboutRowsForTest())).toMatchObject({ node: { deleted: true }, slugged: [app] });
    expect([treeLog('warn').length, treeLog('error').length]).toEqual([1, 0]);

    const never = unstamped();
    await never.grantThenDeleteAboutForTest(crypto.randomUUID());
    const own = await never.appAboutForTest();
    await never.forgetAboutForTest();
    entries.length = 0;
    await never.restartForTest();
    expect((await never.aboutRowsForTest())).toEqual({ node: null, about: null, slugged: [own] });
    expect([treeLog('warn').length, treeLog('error').length]).toEqual([1, 0]);
  });
});

describe('a write as the host\'s agent principal', () => {
  // Mutation, the first half: build an agent principal's claims with `scopeAdmin` → the dominion
  // bypass admits the write at the bare node → `ok` is true and this reds.
  // Mutation, the second half: create `granted` with no starting grant → the write there is refused.
  it('is refused where the principal holds no grant, and lands where it holds one', async () => {
    const host = await builtHost();
    const refusedId = crypto.randomUUID();
    const landedId = crypto.randomUUID();

    const refused = await host.createAsPrincipal(refusedId, BARE_NODE_ID);
    expect(refused).toEqual({
      ok: false,
      errors: { [refusedId]: { type: 'permission', requiredTier: 'write', nodeId: BARE_NODE_ID } },
    });

    const landed = await host.createAsPrincipal(landedId, GRANTED_NODE_ID);
    expect(landed.ok).toBe(true);
    // The principal is the write's subject, with nobody acting for it.
    expect(await host.recordedSubject(landedId)).toBe(HOST_PRINCIPAL);
  });

  // Mutation: let `ensureResources` drop the transaction's answer, as it once did → a refused write
  // resolves, and the first assertion reads 'created'.
  it('through ensureResources, throws when the write is refused: nothing waits on that call\'s answer', async () => {
    const host = await builtHost();
    const refusedId = crypto.randomUUID();
    const landedId = crypto.randomUUID();
    expect(await host.ensureAsPrincipal(refusedId, BARE_NODE_ID))
      .toBe(`ensureResources refused: write permission required on node ${BARE_NODE_ID}`);
    expect(await host.recordedSubject(refusedId)).toBeUndefined();
    expect(await host.ensureAsPrincipal(landedId, GRANTED_NODE_ID)).toBe('created');
    expect(await host.recordedSubject(landedId)).toBe(HOST_PRINCIPAL);
  });

  // Mutations: write each resource in a transaction of its own → the two moments differ, and the
  // refusal below leaves the first one stored; write only the first → the second is never stored.
  it('through ensureResources, commits both resources at one moment, or neither', async () => {
    const host = await builtHost();
    const [first, beside] = [crypto.randomUUID(), crypto.randomUUID()];
    expect(await host.ensureAsPrincipal(first, GRANTED_NODE_ID, { id: beside, nodeId: GRANTED_NODE_ID })).toBe('created');
    const moments = await host.momentsOf(first);
    expect(moments).toHaveLength(1);
    expect(await host.momentsOf(beside)).toEqual(moments);

    const [unwritten, refused] = [crypto.randomUUID(), crypto.randomUUID()];
    expect(await host.ensureAsPrincipal(unwritten, GRANTED_NODE_ID, { id: refused, nodeId: BARE_NODE_ID }))
      .toBe(`ensureResources refused: write permission required on node ${BARE_NODE_ID}`);
    expect([await host.momentsOf(unwritten), await host.momentsOf(refused)]).toEqual([[], []]);
  });

  // Mutation: answer `true` for an id already held → the second ensure reads 'created', and the
  // caller believes a resource holds what it passed.
  it('through ensureResources, writes nothing where one id is held, and answers so', async () => {
    const host = await builtHost();
    const [held, beside] = [crypto.randomUUID(), crypto.randomUUID()];
    expect(await host.ensureAsPrincipal(held, GRANTED_NODE_ID)).toBe('created');
    const moments = await host.momentsOf(held);
    expect(await host.ensureAsPrincipal(held, GRANTED_NODE_ID, { id: beside, nodeId: GRANTED_NODE_ID })).toBe('taken');
    expect(await host.momentsOf(held)).toEqual(moments);
    expect(await host.momentsOf(beside)).toEqual([]);
  });
});
