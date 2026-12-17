/**
 * Each committed transaction gets one moment, and every op it commits is a snapshot stamped with it.
 *
 * Real login (ADR-009 rung 1) on the run's shared app; every `validFrom` asserted is one the running
 * Galaxy stamped, so there is no fixture to build in a safe shape. Each limb runs whether or not an
 * earlier one failed, and the scenario fails at the end naming every limb that did, so a red on one
 * limb never hides another. Each limb names the change that reds it.
 */
import assert from 'node:assert/strict';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { MESSAGES_NODE_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { NodeInviteAck } from '@lumenize/resources';
import type { Snapshot } from '@lumenize/resources/client';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { TransactionOutcome } from '@lumenize/resources/frontend';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { sharedApp } from '../lib/shared-app';
import { acceptInviteAndLogin, refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = false;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await sharedApp(stack, testToken);
  const driver = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail });
  const { client } = driver;
  let collaborator: Driver | undefined;
  let page: ReturnType<typeof createNebulaClient> | undefined;

  const read = async (id: string): Promise<Snapshot> => {
    const snap = (await client.resources.read('Chat', id)) as Snapshot | null;
    assert.ok(snap, `Chat ${id} should read back`);
    return snap;
  };
  /** Every op told `committed`. A transaction resolves only when every op committed (ADR-026), so
   *  this reads the moment each was told. */
  const commit = async (ops: Parameters<typeof client.resources.transaction>[0], what: string) => {
    const out = await client.resources.transaction(ops);
    for (const id of Object.keys(ops)) committedAt(out, id, what);
    return out;
  };
  /** What one resource was told by a transaction that committed: `committed` at a moment. */
  const toldOf = (out: TransactionOutcome, id: string, what: string): { kind: string; validFrom?: string } => {
    assert.equal(out.kind, 'committed', `${what}: top-level kind=${out.kind}`);
    const told = (out as { resources: Record<string, { kind: string; validFrom?: string }> }).resources[id];
    assert.ok(told, `${what}: no resolution for ${id}`);
    return told;
  };
  const committedAt = (out: TransactionOutcome, id: string, what: string): string => {
    const told = toldOf(out, id, what);
    assert.equal(told.kind, 'committed', `${what} should be told committed, got ${told.kind}`);
    assert.ok(told.validFrom, `${what}: committed with no validFrom`);
    return told.validFrom;
  };
  const create = async (title: string): Promise<{ id: string; v0: string }> => {
    const id = crypto.randomUUID();
    const out = await client.resources.transaction({ [id]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title } } });
    return { id, v0: committedAt(out, id, `create ${title}`) };
  };
  const updateTitle = (who: Driver['client'], id: string, version: string | undefined, title: string) =>
    who.resources.transaction({ [id]: { op: 'update', typeName: 'Chat', ...(version ? { ifUnchangedSince: version } : {}), value: { title } } });
  /** What one resource was told by a transaction that did NOT commit: it rejects with
   *  `TransactionRefusedError` carrying each op's fate (ADR-026), here a `use-server` or `deleted`. */
  type Refusal = Error & { resources: Record<string, { kind: string }>; latestMoment?: string };
  const refusal = async (p: Promise<TransactionOutcome>, what: string): Promise<Refusal> => {
    const err = await p.then(
      (out) => { throw new Error(`${what}: committed when it should not have: ${JSON.stringify(out)}`); },
      (e: Error & { resources?: Record<string, { kind: string }> }) => e,
    );
    assert.equal(err.name, 'TransactionRefusedError', `${what}: rejected with ${err.name}: ${err.message}`);
    return Object.assign(err, { resources: err.resources ?? {} }) as Refusal;
  };
  const refusedFates = async (p: Promise<TransactionOutcome>, what: string): Promise<Record<string, { kind: string }>> =>
    (await refusal(p, what)).resources;
  const refusedFate = async (p: Promise<TransactionOutcome>, id: string, what: string): Promise<{ kind: string }> => {
    const fate = (await refusedFates(p, what))[id];
    assert.ok(fate, `${what}: no fate for ${id}`);
    return fate;
  };
  const failures: string[] = [];
  const limb = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(`${name}: ${(err as Error).message}`);
      console.log(`  ✗ ${name}: ${(err as Error).message}`);
    }
  };

  try {
    const a = crypto.randomUUID();
    await commit({ [a]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'moment a0' } } }, 'create a');

    // Limb 1. Coalescing used to overwrite a same-person write within the hour in place, keeping
    // its validFrom. Mutation: restore the in-place UPDATE in `#writeSnapshot`.
    await limb('every write is a snapshot', async () => {
      const before = await read(a);
      await commit({ [a]: { op: 'update', typeName: 'Chat', ifUnchangedSince: before.meta.validFrom, value: { title: 'moment a1' } } }, 'first update');
      const first = await read(a);
      await new Promise((r) => setTimeout(r, 1000));
      await commit({ [a]: { op: 'update', typeName: 'Chat', ifUnchangedSince: first.meta.validFrom, value: { title: 'moment a2' } } }, 'second update');
      const second = await read(a);
      assert.ok(second.meta.validFrom > first.meta.validFrom,
        `the second update must open a later snapshot: ${first.meta.validFrom} then ${second.meta.validFrom}`);
    });

    // Limb 2. An update that would have coalesced and a create, in one transaction, share one moment.
    // Mutation: restore the in-place UPDATE (the update keeps its old validFrom).
    const b = crypto.randomUUID();
    await limb('one moment per transaction', async () => {
      const current = await read(a);
      await commit({
        [a]: { op: 'update', typeName: 'Chat', ifUnchangedSince: current.meta.validFrom, value: { title: 'moment a3' } },
        [b]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'moment b0' } },
      }, 'update a + create b');
      const [aNow, bNow] = [await read(a), await read(b)];
      assert.equal(aNow.meta.validFrom, bNow.meta.validFrom,
        `both resources must carry the transaction's moment: a=${aNow.meta.validFrom} b=${bNow.meta.validFrom}`);
    });

    // Limb 3. A move to the node the resource is already on writes a snapshot like any op.
    // Mutation: restore Step 10's same-node skip.
    await limb('a move to the node it is on is a write', async () => {
      const before = await read(a);
      assert.equal(before.meta.nodeId, MESSAGES_NODE_ID, 'fixture guard: a sits on the `messages` node');
      await commit({ [a]: { op: 'move', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, ifUnchangedSince: before.meta.validFrom } }, 'same-node move');
      const after = await read(a);
      assert.ok(after.meta.validFrom > before.meta.validFrom,
        `the move must open a later snapshot: ${before.meta.validFrom} then ${after.meta.validFrom}`);
    });

    // ── A repeat is recognized ──
    // The collaborator holds write at the `messages` node through a real invite, no admin bit, as
    // `four-party-chat`'s does. The page is a second tab of the driver's own person, built by the
    // factory a generated app's page uses, so its store can be read.
    const collaboratorEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, instance: app.galaxy, to: collaboratorEmail, timeout: 60_000 });
    try {
      const ack = await client.lmz.callAsync('GALAXY', app.galaxy, client.ctn<Galaxy>().resources.invite(
        CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: collaboratorEmail, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      const mail = await waiter.emailPromise;
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
      assert.ok(href, 'the invite email carried no accept link');
      const { refreshToken } = await acceptInviteAndLogin({
        baseUrl: stack.baseUrl, inviteLink: href.replace(/&amp;/g, '&'), scope: app.galaxy,
      });
      const session = await refreshAccessToken(stack.baseUrl, { refreshToken, authScope: app.galaxy }, app.galaxy);
      collaborator = await connectDriver(stack, { scope: app.galaxy, session });
    } finally {
      waiter.cleanup();
    }
    const pageUrl = scopeUrlOf(stack, app.galaxy);
    const tab = driver.browser.context(pageUrl);
    page = createNebulaClient({
      baseUrl: pageUrl, platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: tab.fetch, sessionStorage: tab.sessionStorage, BroadcastChannel: tab.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    await page.ready;
    const pageClient = page.client;
    const pageStore = page.store;
    const collab = collaborator.client;

    // Limb 4. Mutation: delete recognition → the resend names a version that moved on, and is told
    // `use-server`.
    const e = await create('e0');
    let e1: string | undefined;
    await limb('a repeated put is recognized', async () => {
      e1 = committedAt(await updateTitle(client, e.id, e.v0, 'e1'), e.id, 'update e');
      assert.equal(committedAt(await updateTitle(client, e.id, e.v0, 'e1'), e.id, 'the resent update'), e1,
        'the resent update must be told the moment the first committed at');
    });

    // Limb 5. Mutation: delete recognition → the second create fails "already exists".
    await limb('a repeated create is recognized', async () => {
      const id = crypto.randomUUID();
      const op = { [id]: { op: 'create' as const, typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'f0' } } };
      const first = committedAt(await client.resources.transaction(op), id, 'create f');
      assert.equal(committedAt(await client.resources.transaction(structuredClone(op)), id, 'the resent create'), first,
        'the resent create must be told the moment the first committed at');
    });

    // Limb 6. Mutations: drop the writer comparison → the collaborator is told `committed` at e1,
    // with nothing written; drop the value comparison → the different title is.
    await limb('a different write is not a repeat', async () => {
      assert.ok(e1, 'needs limb 4\'s update');
      assert.equal((await refusedFate(updateTitle(collab, e.id, e.v0, 'e1'), e.id, "the collaborator's update")).kind, 'use-server',
        "the collaborator's identical put is another writer's, so it conflicts");
      assert.equal((await refusedFate(updateTitle(client, e.id, e.v0, 'e-other'), e.id, 'the different update')).kind, 'use-server',
        'an update naming the same version with a different title conflicts');
    });

    // Limb 7. Mutation: leave the queue's baseline at the version the first update named → the second
    // names it too, and conflicts.
    await limb('the client advances its version', async () => {
      const g = await create('g0');
      using held = pageClient.resources.subscribe('Chat', g.id);
      await held.snapshot;
      const [p1, p2] = await Promise.all([updateTitle(pageClient, g.id, undefined, 'g1'), updateTitle(pageClient, g.id, undefined, 'g2')]);
      const [m1, m2] = [committedAt(p1, g.id, 'the first update'), committedAt(p2, g.id, 'the second update')];
      assert.ok(m2 > m1, `the second update must commit later: ${m1} then ${m2}`);
      const now = (await client.resources.read('Chat', g.id)) as Snapshot;
      assert.equal((now.value as { title: string }).title, 'g2');
    });

    // Limb 8. Mutation: let a committed resend's older moment overwrite the newer version the
    // store heard → the store falls back to h1, and the next update names it and conflicts.
    await limb('the client keeps the later version', async () => {
      const h = await create('h0');
      using held = pageClient.resources.subscribe('Chat', h.id);
      await held.snapshot;
      const h1 = committedAt(await updateTitle(pageClient, h.id, h.v0, 'h1'), h.id, 'update h1');
      const h2 = committedAt(await updateTitle(collab, h.id, h1, 'h2'), h.id, "the collaborator's update");
      const entry = () => (pageStore.resources as Record<string, Record<string, { value?: { title?: string }; meta?: { validFrom?: string } }>>).Chat?.[h.id];
      const deadline = Date.now() + 15_000;
      while (entry()?.meta?.validFrom !== h2) {
        assert.ok(Date.now() < deadline, `the page never heard h2 (store at ${entry()?.meta?.validFrom})`);
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(committedAt(await updateTitle(pageClient, h.id, h.v0, 'h1'), h.id, 'the resent update'), h1,
        'the resend must be told its own moment');
      const kept = entry();
      assert.equal(kept?.meta?.validFrom, h2,
        `the store must keep the later version (h1=${h1}, h2=${h2}, store at ${kept?.meta?.validFrom} holding ${kept?.value?.title})`);
      assert.equal(kept?.value?.title, 'h2', 'the store must keep the later value');
      committedAt(await updateTitle(pageClient, h.id, undefined, 'h3'), h.id, 'the next update, naming no version');
    });

    // Limb 8b. The page's own later commit outlives a resend answered with an older moment.
    // Mutation: note only fanouts as known → the store falls back to i1, and the next update names it
    // and conflicts.
    await limb('the client keeps its own later version', async () => {
      const i = await create('i0');
      using held = pageClient.resources.subscribe('Chat', i.id);
      await held.snapshot;
      const i1 = committedAt(await updateTitle(pageClient, i.id, i.v0, 'i1'), i.id, 'update i1');
      const i2 = committedAt(await updateTitle(pageClient, i.id, undefined, 'i2'), i.id, 'update i2');
      const entry = () => (pageStore.resources as Record<string, Record<string, { value?: { title?: string }; meta?: { validFrom?: string } }>>).Chat?.[i.id];
      assert.equal(committedAt(await updateTitle(pageClient, i.id, i.v0, 'i1'), i.id, 'the resent update'), i1,
        'the resend must be told its own moment');
      const kept = entry();
      assert.equal(kept?.meta?.validFrom, i2,
        `the store must keep the page's own later version (i1=${i1}, i2=${i2}, store at ${kept?.meta?.validFrom} holding ${kept?.value?.title})`);
      assert.equal(kept?.value?.title, 'i2', 'the store must keep its own later value');
      committedAt(await updateTitle(pageClient, i.id, undefined, 'i3'), i.id, 'the next update, naming no version');
    });

    // Limb 8c. A delete writes a tombstone that covers no time. The collaborator creates the Chat
    // and the page deletes it, so the tombstone's writer is not the resource's creator.
    // Mutations: keep a tombstone in a push's result (`#changes`) → the open list keeps it. Leave
    // the tombstone's `validTo` at the end of time → the fresh read holds it. Answer a read by id
    // from current rows alone → it reads back nothing.
    await limb('a page deletes a resource, its open list loses it, and a read by id says who deleted it', async () => {
      const id = crypto.randomUUID();
      const made = await collab.resources.transaction({ [id]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'to delete' } } });
      const v0 = committedAt(made, id, "the collaborator's create");
      const query = { typeName: 'Chat', nodeId: MESSAGES_NODE_ID, filter: {} };
      using open = pageClient.resources.subscribeCurrent(query);
      await open.ready;
      assert.ok((open.resourceIds ?? []).includes(id), 'fixture guard: the open list holds the Chat before the delete');
      const deleted = committedAt(
        await pageClient.resources.transaction({ [id]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: v0 } }), id, "the page's delete");
      const deadline = Date.now() + 15_000;
      while ((open.resourceIds ?? []).includes(id)) {
        assert.ok(Date.now() < deadline, 'the open list still holds the deleted Chat');
        await new Promise((r) => setTimeout(r, 50));
      }
      const fresh = await client.resources.queryCurrent(query);
      assert.ok(!fresh.snapshots.some((snap) => snap.resourceId === id), 'a fresh read of the list holds the deleted Chat');
      const tombstone = await read(id);
      assert.equal(tombstone.meta.deleted, true, 'a read by id answers the tombstone');
      assert.equal(tombstone.meta.validFrom, deleted, 'the tombstone opens at the delete\'s moment');
      assert.equal(tombstone.meta.validTo, deleted, 'the tombstone closes at the moment it opens');
      assert.equal((tombstone.value as { title: string }).title, 'to delete', 'the tombstone holds the value it deleted');
      assert.equal(tombstone.meta.recordedClaims.sub, driver.sub, 'the tombstone records the page\'s person, who deleted it');
      assert.notEqual(tombstone.meta.recordedClaims.sub, collaborator!.sub, 'fixture guard: the creator is someone else');
      // An update naming the tombstone is refused as deleted, and the page is not asked to resolve it.
      assert.equal((await refusedFate(updateTitle(client, id, deleted, 'back'), id, 'an update on the deleted Chat')).kind, 'deleted');
    });

    // Limb 9. Mutation: run recognition after the permission check → the resend is refused.
    await limb('a resend after a revoked grant', async () => {
      const k = await create('k0');
      const landed = committedAt(await updateTitle(collab, k.id, k.v0, 'k1'), k.id, "the collaborator's update");
      await client.orgTree.revokePermission(MESSAGES_NODE_ID, collaborator!.sub);
      assert.equal(committedAt(await updateTitle(collab, k.id, k.v0, 'k1'), k.id, "the collaborator's resend"), landed,
        'a resend of a write that landed is told its moment, grant or no grant');
    });

    // Limb 10. Mutations: delete recognition → the repeated move and delete are told `use-server`;
    // drop the shared-moment condition → the mixed pair is recognized.
    await limb('moves, deletes, and a mixed pair', async () => {
      const n = await create('n0');
      const move = { [n.id]: { op: 'move' as const, typeName: 'Chat', nodeId: MESSAGES_NODE_ID, ifUnchangedSince: n.v0 } };
      const moved = committedAt(await client.resources.transaction(move), n.id, 'move n');
      assert.equal(committedAt(await client.resources.transaction(structuredClone(move)), n.id, 'the resent move'), moved);
      const del = { [n.id]: { op: 'delete' as const, typeName: 'Chat', ifUnchangedSince: moved } };
      const deleted = committedAt(await client.resources.transaction(del), n.id, 'delete n');
      assert.equal(committedAt(await client.resources.transaction(structuredClone(del)), n.id, 'the resent delete'), deleted);
      // Each half of the pair matches a write of the driver's, but they landed at two moments.
      const [p, q] = [await create('p0'), await create('q0')];
      committedAt(await updateTitle(client, p.id, p.v0, 'p1'), p.id, 'update p');
      committedAt(await updateTitle(client, q.id, q.v0, 'q1'), q.id, 'update q');
      const pair = await refusedFates(client.resources.transaction({
        [p.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: p.v0, value: { title: 'p1' } },
        [q.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: q.v0, value: { title: 'q1' } },
      }), 'the pair');
      assert.equal(pair[p.id]?.kind, 'use-server');
      assert.equal(pair[q.id]?.kind, 'use-server');
    });

    // ── A write names a moment as ifUnchangedSince ──
    // The page is a second client of the driver's own person, so its writes are the same writer's,
    // and a stale op of the driver's reaches the validator and the conflict check.
    const pageCreate = async (title: string): Promise<{ id: string; at: string }> => {
      const id = crypto.randomUUID();
      const out = await pageClient.resources.transaction({ [id]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title } } });
      return { id, at: committedAt(out, id, `the page's create ${title}`) };
    };

    // Limb 11. Mutations: put the not-equal check back in Step 9 → the second send is refused on
    // `sb`; take `latestMoment` from the refused resource's own `validFrom` → it is earlier than z's.
    await limb('a stale transaction, then the same one naming latestMoment', async () => {
      const [sa, sb] = [await create('sa0'), await create('sb0')];
      committedAt(await updateTitle(pageClient, sa.id, sa.v0, 'sa-page'), sa.id, "the page's update on sa");
      const z = await pageCreate('z0');
      const ops = {
        [sa.id]: { op: 'update' as const, typeName: 'Chat', ifUnchangedSince: sa.v0, value: { title: 'sa-mine' } },
        [sb.id]: { op: 'update' as const, typeName: 'Chat', ifUnchangedSince: sb.v0, value: { title: 'sb-mine' } },
      };
      const err = await refusal(client.resources.transaction(ops), 'the stale transaction');
      assert.equal(err.resources[sa.id]?.kind, 'use-server', `sa, which changed, conflicts: ${JSON.stringify(err.resources)}`);
      assert.equal(err.resources[sb.id]?.kind, 'sibling-refused', `sb, which did not change, is only sunk: ${JSON.stringify(err.resources)}`);
      assert.ok(err.latestMoment !== undefined && err.latestMoment >= z.at,
        `latestMoment ${err.latestMoment} must be z's moment ${z.at} or later`);
      const again = Object.fromEntries(Object.entries(ops).map(([id, op]) => [id, { ...op, ifUnchangedSince: err.latestMoment! }]));
      const out = await client.resources.transaction(again);
      const at = committedAt(out, sa.id, 'the second send, on sa');
      assert.equal(committedAt(out, sb.id, 'the second send, on sb'), at, 'both ops commit at one moment');
      const [aNow, bNow] = [await read(sa.id), await read(sb.id)];
      assert.equal(aNow.meta.validFrom, at, 'sa carries the second send\'s moment');
      assert.equal(bNow.meta.validFrom, at, 'sb carries the second send\'s moment');
      assert.equal((aNow.value as { title: string }).title, 'sa-mine', 'the second send overwrote the page\'s change');
    });

    // Limb 12. A validation refusal returns before any op's conflict check, so the stale op beside
    // the invalid one was never checked. Mutation: put `latestMoment` on the validation refusal.
    await limb('a refusal for validation carries no latestMoment', async () => {
      const [v, w] = [await create('v0'), await create('w0')];
      committedAt(await updateTitle(pageClient, w.id, w.v0, 'w-page'), w.id, "the page's update on w");
      const err = await refusal(client.resources.transaction({
        [v.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v.v0, value: { title: 42 } },
        [w.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: w.v0, value: { title: 'w-mine' } },
      }), 'the invalid op beside the stale one');
      assert.equal(err.resources[v.id]?.kind, 'validation-failed', `v fails validation: ${JSON.stringify(err.resources)}`);
      assert.ok(!('latestMoment' in err), `a validation refusal carries no latestMoment, got ${err.latestMoment}`);
    });

    // Limb 13. The first round conflicts and carries a moment; the merge it asks for fails
    // validation. Mutation: keep the first round's `latestMoment` when a later round carries none.
    await limb('the round that ended the transaction decides', async () => {
      const r = await create('r0');
      committedAt(await updateTitle(pageClient, r.id, r.v0, 'r-page'), r.id, "the page's update on r");
      let merged = 0;
      const err = await refusal(client.resources.transaction(
        { [r.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: r.v0, value: { title: 'r-mine' } } },
        { onTransactionResourceResolution: { [r.id]: (_rid, resolution) => {
          if (resolution.kind !== 'conflict-pending') return undefined;
          merged += 1;
          return { kind: 'use-this', value: { title: 42 } };
        } } },
      ), 'the merge into an invalid value');
      assert.equal(merged, 1, 'fixture guard: the first round conflicted and the handler merged once');
      assert.equal(err.resources[r.id]?.kind, 'validation-failed', `the resend fails validation: ${JSON.stringify(err.resources)}`);
      assert.ok(!('latestMoment' in err), `the round that ended it was refused for validation, got latestMoment ${err.latestMoment}`);
    });

    // Limb 14. Mutation: drop the bound → the update commits, since its resource is unchanged since a
    // moment a day ahead.
    await limb('a moment later than the host\'s latest is refused', async () => {
      const t = await create('t0');
      const ahead = new Date(Date.parse(t.v0) + 86_400_000).toISOString();
      const err = await updateTitle(client, t.id, ahead, 't-ahead').then(
        (out) => { throw new Error(`the update a day ahead committed: ${JSON.stringify(out)}`); },
        (e: Error) => e,
      );
      assert.equal(err.name, 'InvalidArgumentError', `rejected with ${err.name}: ${err.message}`);
      assert.match(err.message, /later than this host's latest moment/);
      assert.equal(((await read(t.id)).value as { title: string }).title, 't0', 'nothing was written');
    });

    // Limb 15. Mutation: drop the shape check → the update is judged by string order. `…:05Z` sorts
    // after `…:05.123Z`, so it reads as later than the resource's version: it commits, or the bound
    // refuses it as ahead of the host, and neither is the shape's refusal.
    await limb('a moment written without its milliseconds is refused, since moments compare as strings', async () => {
      const t = await create('t0');
      const unpadded = t.v0.replace(/\.\d{3}Z$/, 'Z');
      assert.notEqual(unpadded, t.v0, `fixture guard: ${t.v0} lost its milliseconds`);
      const err = await updateTitle(client, t.id, unpadded, 't-unpadded').then(
        (out) => { throw new Error(`the update naming ${unpadded} committed: ${JSON.stringify(out)}`); },
        (e: Error) => e,
      );
      assert.equal(err.name, 'InvalidArgumentError', `rejected with ${err.name}: ${err.message}`);
      assert.match(err.message, /must be a moment as the host gives one/);
      assert.equal(((await read(t.id)).value as { title: string }).title, 't0', 'nothing was written');
    });

    if (failures.length > 0) {
      throw new Error(`${failures.length} limb(s) failed:\n  - ${failures.join('\n  - ')}`);
    }
  } finally {
    page?.client[Symbol.dispose]();
    collaborator?.dispose();
    driver.dispose();
  }
}
