/**
 * **A Client's method resolves only when it did what its name says, and rejects for anything else**
 * (ADR-026), driven on a real Galaxy by a real owner and a member the owner invites.
 *
 * Real logins throughout (ADR-009 rung 1): the owner signs in on the run's shared app, the member
 * accepts a real invite email. The writes ride the Galaxy's chat plane, whose `Chat` type every
 * Galaxy installs at its start, so no build is needed. Each limb runs whether or not an earlier one
 * failed, and the scenario fails at the end naming every limb that did, so a red on one limb never
 * hides another. Each limb names the change that reds it.
 *
 * The member holds `write` at one node and `read` at a sibling, by the invite's grants, and nothing
 * at the chat's `messages` node.
 */
import assert from 'node:assert/strict';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import type { Snapshot } from '@lumenize/resources/client';
import type { TransactionOutcome } from '@lumenize/resources/frontend';
import { StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { sharedApp } from '../lib/shared-app';
import { acceptInviteAndLogin, refreshAccessToken } from '../../test/lib/email-login';
import { socketFor, type SocketLog } from '../lib/socket-stand-in';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';

export const needsContainer = false;
/** The Gateway's line for a Client's socket closing, which the limbs that lose an answer read. */
export const bootVars = { DEBUG: 'lmz.mesh.ClientGateway.socketClosed' };

/** How long `callAsync` waits by default before its own timeout, which an offline write outlasts. */
const CALLASYNC_DEFAULT_TIMEOUT_MS = 30_000;
/** How long the Gateway keeps a Client's answers after its socket drops, in the harness's stack. */
const GRACE_PERIOD_MS = 5_000;

/**
 * The premise of each limb that loses an answer: the host started the tab's grace period, and the
 * tab connected again only once it ran out, so the host held no answer for the new socket. An
 * answer that came back fast went down the old socket as it closed, and a later one the host
 * dropped. The reconnect is timed by the harness's clock and the grace period by the Worker's,
 * which agree well inside each limb's margin.
 */
async function awayPastGrace(stack: DevStack, instanceName: string, connectedAt: readonly number[]): Promise<void> {
  // The Gateway names a Client's socket by its address there, `{host}/{id}`.
  const isStart = (l: DebugLine) => l.message === 'grace period started' && String(l.data.instanceName).split('/').pop() === instanceName;
  const all = await waitForDebugLines(stack, (lines) => lines.some(isStart), "fixture guard: the host starting the tab's grace period");
  const start = all.filter(isStart).at(-1)!;
  const away = connectedAt.at(-1)! - Date.parse(start.at);
  assert.ok(away > Number(start.data.gracePeriodMs),
    `fixture guard: the tab connected again ${away} ms after its socket closed, inside the ${start.data.gracePeriodMs} ms grace period`);
}

type Refusal = Error & { retryable?: true; resources?: Record<string, { kind: string; [k: string]: unknown }> };

/** What `p` rejects with; a resolve fails the limb. */
async function rejectionOf(p: Promise<unknown>, what: string): Promise<Refusal> {
  return p.then(
    (value) => { throw new Error(`${what} resolved, and should have rejected: ${JSON.stringify(value)}`); },
    (err: Refusal) => err,
  );
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await sharedApp(stack, testToken);
  const owner = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail });
  let member: Driver | undefined;
  let memberStudio: Driver<StudioClient> | undefined;
  let dropping: Driver | undefined;
  let reading: Driver | undefined;
  let ending: Driver | undefined;
  let renewing: Driver | undefined;
  let memberSession: Awaited<ReturnType<typeof refreshAccessToken>> | undefined;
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
  const read = async (driver: Driver, id: string): Promise<Snapshot> => {
    const snap = (await driver.client.resources.read('Chat', id)) as Snapshot | null;
    assert.ok(snap, `Chat ${id} should read back`);
    return snap;
  };
  const listed = async (nodeId: string): Promise<string[]> =>
    (await owner.client.resources.queryCurrent({ typeName: 'Chat', nodeId, filter: {} })).snapshots.map((s) => s.resourceId);

  try {
    // ── Setup: two sibling nodes, and a member who may write at one and read the other ────────
    const tag = crypto.randomUUID().slice(0, 8);
    const writable = crypto.randomUUID();
    const readable = crypto.randomUUID();
    await owner.client.orgTree.ensureNode(writable, ROOT_NODE_ID, `co-w-${tag}`, 'Writable');
    await owner.client.orgTree.ensureNode(readable, ROOT_NODE_ID, `co-r-${tag}`, 'Readable');
    const memberEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, instance: app.galaxy, to: memberEmail, timeout: 60_000 });
    try {
      const ack = await owner.client.resources.invite([{ email: memberEmail, grants: [
        { nodeId: writable, permission: 'write' }, { nodeId: readable, permission: 'read' },
      ] }]);
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      const mail = await waiter.emailPromise;
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
      assert.ok(href, 'the invite email carried no accept link');
      const { refreshToken } = await acceptInviteAndLogin({
        baseUrl: stack.baseUrl, inviteLink: href.replace(/&amp;/g, '&'), scope: app.galaxy,
      });
      const session = await refreshAccessToken(stack.baseUrl, { refreshToken, authScope: app.galaxy }, app.galaxy);
      memberSession = session;
      // Holding the tree, as a page's factory does, so a grant reaches the Client, which still asks
      // nothing again for a list a revoke ended (`onTree`).
      member = await connectDriver(stack, { scope: app.galaxy, session, onTree: () => {} });
      memberStudio = await connectDriver(stack, { scope: app.galaxy, session, Client: StudioClient });
    } finally {
      waiter.cleanup();
    }
    const m = member;
    const create = (nodeId: string, title: string) => {
      const id = crypto.randomUUID();
      return { id, op: { [id]: { op: 'create' as const, typeName: 'Chat', nodeId, value: { title } } } };
    };

    // ── A transaction resolves only `committed` ────────────────────────────────────────────

    // Mutation: resolve in place of rejecting in the engine's refused branch → this resolves.
    // Mutation: map the op the host named no error for as `permission-denied` again → the
    // `sibling-refused` assertion reds.
    await limb('a refused batch rejects, each op with its fate', async () => {
      const ok = create(writable, 'sound');
      const no = create(readable, 'refused');
      const err = await rejectionOf(m.client.resources.transaction({ ...ok.op, ...no.op }), 'the member\'s batch');
      assert.equal(err.name, 'TransactionRefusedError', `rejected with ${err.name}: ${err.message}`);
      assert.deepEqual(err.resources?.[no.id], { kind: 'permission-denied', nodeId: readable, permission: 'write' });
      assert.deepEqual(err.resources?.[ok.id], { kind: 'sibling-refused' });
      assert.equal('retryable' in err, false, 'a refusal for a permission carries no retryable');
      assert.ok(!(await listed(writable)).includes(ok.id), 'the sound op must not have landed');
      assert.ok(!(await listed(readable)).includes(no.id), 'the refused op must not have landed');
    });

    // Mutation: leave `use-server` out of what the top level counts as not committed → resolves.
    await limb('a conflict lost with no handler rejects with the server\'s value', async () => {
      const c = create(writable, 'v0');
      await owner.client.resources.transaction(c.op);
      const v0 = (await read(owner, c.id)).meta.validFrom;
      assert.equal((await read(m, c.id)).meta.validFrom, v0, 'fixture guard: both Clients hold v0');
      await m.client.resources.transaction({ [c.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v0, value: { title: 'first' } } });
      const err = await rejectionOf(owner.client.resources.transaction({
        [c.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v0, value: { title: 'second' } },
      }), 'the second write');
      assert.equal(err.name, 'TransactionRefusedError', `rejected with ${err.name}: ${err.message}`);
      const fate = err.resources?.[c.id] as { kind: string; snapshot?: { value?: { title?: string } } } | undefined;
      assert.equal(fate?.kind, 'use-server');
      assert.equal(fate?.snapshot?.value?.title, 'first', 'the fate carries the first write\'s value');
      assert.equal(((await read(owner, c.id)).value as { title: string }).title, 'first');
    });

    // Positive control for the limbs around it: a sound transaction resolves.
    await limb('a commit resolves', async () => {
      const c = create(writable, 'landed');
      const outcome: TransactionOutcome = await m.client.resources.transaction(c.op);
      assert.equal(outcome.kind, 'committed');
      assert.equal(((await read(m, c.id)).value as { title: string }).title, 'landed');
    });

    // Mutation: resend only the merged op → B is never created, and the batch rejects or B reads null.
    await limb('a merge in a batch resends the whole batch and commits', async () => {
      const a = create(writable, 'a0');
      await owner.client.resources.transaction(a.op);
      const v0 = (await read(owner, a.id)).meta.validFrom;
      await m.client.resources.transaction({ [a.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v0, value: { title: 'theirs' } } });
      const b = create(writable, 'b0');
      const outcome = await owner.client.resources.transaction(
        { [a.id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v0, value: { title: 'mine' } }, ...b.op },
        { onTransactionResourceResolution: { [a.id]: (_rid, res) => res.kind === 'conflict-pending'
          ? { kind: 'use-this', value: { title: `merged(mine | ${(res.server.value as { title: string }).title})` } }
          : undefined } },
      );
      assert.equal(outcome.kind, 'committed');
      assert.deepEqual((outcome.resources[a.id] as { value?: unknown }).value, { title: 'merged(mine | theirs)' });
      assert.equal(((await read(owner, a.id)).value as { title: string }).title, 'merged(mine | theirs)');
      assert.equal(((await read(owner, b.id)).value as { title: string }).title, 'b0');
    });

    // Mutation: arm the queue's timeout while the Client is offline → the write rejects offline.
    await limb('a write made offline waits, and commits once the Client is back', async () => {
      const c = create(writable, 'made offline');
      m.client.disconnect();
      let settled: string | undefined;
      // Held, so a rejection while offline fails this limb by its assertion and nothing else.
      const pending = m.client.resources.transaction(c.op).then(
        (o) => { settled = o.kind; return o; },
        (e: Error) => { settled = e.name; return e; },
      );
      try {
        await new Promise((r) => setTimeout(r, CALLASYNC_DEFAULT_TIMEOUT_MS + 2_000));
        assert.equal(settled, undefined, `a write made offline settled while offline: ${settled}`);
      } finally {
        m.client.connect();
      }
      const outcome = await pending;
      assert.ok(!(outcome instanceof Error), `the write rejected once back: ${(outcome as Error).name}`);
      assert.equal(outcome.kind, 'committed');
      assert.equal(((await read(m, c.id)).value as { title: string }).title, 'made offline');
    });

    // The Gateway keeps an answer for a dropped Client only through its grace period, so an answer
    // to a write sent just before the drop is lost when the Client comes back later than that. Every
    // new connection sends the write again, which the host recognizes as a repeat of one that
    // committed (ADR-005).
    // Mutation: drop `resendInFlight` from `onConnectionStateChange` → one send, and a TimeoutError.
    // Mutation: send the transaction with `callAsync`'s default timeout → it rejects while away.
    await limb('a write whose answer is lost with its socket is sent again and commits', async () => {
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      let sends = 0;
      let armed = false;
      log.onSend = (data) => {
        if (!data.includes('"transaction"')) return;
        sends++;
        if (!armed) return;
        armed = false;
        // After the frame left, and before any answer can arrive on this socket.
        log.holdMs = CALLASYNC_DEFAULT_TIMEOUT_MS + GRACE_PERIOD_MS;
        queueMicrotask(() => log.current!.drop());
      };
      dropping = await connectDriver(stack, { scope: app.galaxy, session: memberSession!, WebSocket: socketFor(log) });
      const c = create(writable, 'answer lost');
      armed = true;
      const outcome = await dropping.client.resources.transaction(c.op);
      await awayPastGrace(stack, dropping.client.lmz.instanceName!, log.connectedAt);
      assert.equal(sends, 2, `the write went out ${sends} time(s)`);
      assert.equal(outcome.kind, 'committed');
      const snap = await read(m, c.id);
      assert.equal((snap.value as { title: string }).title, 'answer lost');
      assert.equal((outcome.resources[c.id] as { validFrom?: string }).validFrom, snap.meta.validFrom,
        'the resend must answer the moment the first send committed at');
    });

    // A read's answer is lost the same way, and so are a query's and an `ensureNode`'s. Each changes
    // nothing when it runs again, so the new socket sends each again under its own `callId`, and each resolves
    // inside the 30 s it would otherwise wait out. The reconnect is held past the grace period and
    // well short of that.
    // Mutation: drop `idempotent` from `ClientResources`' read → that call goes once, and times out.
    // Mutation: drop it from `#queryOnce` → the same for the query.
    // Mutation: drop it from `orgTree.ensureNode` → the same for the node.
    // Mutation: drop `#resendIdempotentCalls` from MeshClient's connection status → all three.
    await limb('a read, a query and an ensureNode whose answers are lost with their socket are sent again and resolve', async () => {
      const c = create(writable, 'read after the drop');
      await owner.client.resources.transaction(c.op);
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      const sends = new Map<string, number>();
      let armed = false;
      log.onSend = (data) => {
        if (!data.startsWith('{')) return;
        const frame = JSON.parse(data) as { type?: string; callId?: string };
        if (frame.type !== 'call' || !frame.callId) return;
        if (armed) sends.set(frame.callId, 0);
        if (!sends.has(frame.callId)) return;
        sends.set(frame.callId, sends.get(frame.callId)! + 1);
        if (armed && sends.size === 3) {
          armed = false;
          // After the last frame left, and before any answer can arrive on this socket.
          log.holdMs = GRACE_PERIOD_MS + 7_000;
          queueMicrotask(() => log.current!.drop());
        }
      };
      reading = await connectDriver(stack, { scope: app.galaxy, session: memberSession!, WebSocket: socketFor(log) });
      const node = crypto.randomUUID();
      armed = true;
      const started = Date.now();
      const [snap, list, ensured] = await Promise.all([
        reading.client.resources.read('Chat', c.id) as Promise<Snapshot | null>,
        reading.client.resources.queryCurrent({ typeName: 'Chat', nodeId: writable, filter: {} }),
        reading.client.orgTree.ensureNode(node, writable, `co-lost-${node.slice(0, 8)}`, 'Made across a drop'),
      ]);
      const took = Date.now() - started;
      await awayPastGrace(stack, reading.client.lmz.instanceName!, log.connectedAt);
      assert.deepEqual([...sends.values()], [2, 2, 2], 'how many times each call went out');
      assert.equal((snap?.value as { title?: string } | undefined)?.title, 'read after the drop');
      assert.ok(list.snapshots.some((s) => s.resourceId === c.id), 'the query holds the Chat');
      // The first send made the node, so only the repeat's answer can say it was there already.
      assert.equal(ensured.created, false, "ensureNode resolved with the first send's answer");
      assert.ok(took < CALLASYNC_DEFAULT_TIMEOUT_MS, `the calls took ${took} ms`);
      console.log(`    (all three resolved in ${took} ms)`);
    });

    // A page whose session ended learns it at its Client's next refresh, and the Client then stops:
    // what waits on it rejects with LoginRequiredError, and so does each later call. A driver
    // handed a token with no `refresh` holds no refresh cookie, so the platform host answers its
    // refresh 401, as it does a page whose cookie was revoked or ran out. The refresh is the
    // Client's own recovery: a drop, then a reconnect the network refuses, makes it re-authenticate.
    // Mutation: the first connect's catch only marks the Client disconnected, as it did → the read
    // waits out its timeout and the write waits on → red.
    // Mutation: NebulaClient's `onStopped` does not tell Resources → the write waits on → red.
    await limb('a Client whose session ended rejects what waits on it, and each later call, with LoginRequiredError', async () => {
      const seen = create(writable, 'seen');
      await owner.client.resources.transaction(seen.op);
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      const { accessToken, sub } = memberSession!;
      ending = await connectDriver(stack, { scope: app.galaxy, session: { accessToken, sub }, WebSocket: socketFor(log) });
      const c = create(writable, 'never lands');
      log.refuseNext = true;
      log.current!.drop();
      const started = Date.now();
      // Inside `callAsync`'s 30 s, so a read that waits out its timeout reads as still waiting.
      const bound = (p: Promise<unknown>) => Promise.race([
        p.then(() => 'resolved', (e: Error) => e),
        new Promise((r) => setTimeout(() => r('still waiting'), 15_000)),
      ]);
      const [readEnd, writeEnd] = await Promise.all([
        bound(ending.client.resources.read('Chat', seen.id)),
        bound(ending.client.resources.transaction(c.op)),
      ]);
      for (const [what, end] of [['the read', readEnd], ['the write', writeEnd]] as const) {
        assert.ok(end instanceof Error, `${what} ${String(end)}`);
        assert.equal(end.name, 'LoginRequiredError', `${what} rejected with ${end.name}: ${end.message}`);
        assert.equal((end as Refusal).retryable, undefined, `${what}'s error carried retryable`);
      }
      assert.equal(ending.client.connectionState, 'disconnected');
      const asked = Date.now();
      const later = await rejectionOf(ending.client.resources.read('Chat', seen.id), 'a later read');
      assert.equal(later.name, 'LoginRequiredError', `a later read rejected with ${later.name}`);
      assert.ok(Date.now() - asked < 1_000, `a later read took ${Date.now() - asked} ms to reject`);
      assert.ok(!(await listed(writable)).includes(c.id), 'the write landed');
      console.log(`    (the session's end reached both in ${asked - started} ms)`);
    });

    // The same drop and refused reconnect, from a driver handed the session its token came from.
    // Its jar holds that refresh cookie, so the Client's refresh succeeds and the read resolves, as
    // it does for a page whose session is live. This is what lets a long scenario's driver outlive
    // the token it was handed.
    // Mutation: `connectDriver` sets no cookie from `refresh` → the read rejects with
    // LoginRequiredError → red.
    await limb('a Client handed its session renews when its reconnect is refused, and its read resolves', async () => {
      const seen = create(writable, 'seen again');
      await owner.client.resources.transaction(seen.op);
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      renewing = await connectDriver(stack, { scope: app.galaxy, session: memberSession!, WebSocket: socketFor(log) });
      log.refuseNext = true;
      log.current!.drop();
      const read = await renewing.client.resources.read('Chat', seen.id).then(
        (r) => r, (e: Error) => assert.fail(`the read rejected with ${e.name}: ${e.message}`));
      assert.ok(read, 'the read resolved with nothing');
      assert.equal(renewing.client.connectionState, 'connected');
    });

    // Mutation: throw a plain `Error` holding the host's answer from `postUserMessage` → red.
    await limb('a post the host refuses rejects with TransactionRefusedError', async () => {
      const err = await rejectionOf(memberStudio!.client.postUserMessage('no write at messages'), 'the member\'s post');
      assert.equal(err.name, 'TransactionRefusedError', `rejected with ${err.name}: ${err.message}`);
      const fates = Object.values(err.resources ?? {});
      assert.equal(fates[0]?.kind, 'permission-denied', `fates: ${JSON.stringify(err.resources)}`);
    });

    // ── A read and a subscribe refuse through their Promise ──────────────────────────────────

    // Mutation: answer a denied page as an empty list again → the query resolves.
    // Mutation: resolve a denied subscription's first answer again → its `ready` resolves.
    // Mutation: leave a subscription alive when a push denies it → the revoke sets no `error`.
    // Mutation: ask again for an ended list when the tree grants `read` → the second grant fills it.
    await limb('a reader with no access: the read and the subscriptions reject naming the node, and one that loses `read` ends', async () => {
      const hidden = crypto.randomUUID();
      await owner.client.orgTree.ensureNode(hidden, ROOT_NODE_ID, `co-h-${tag}`, 'Hidden');
      const kept = create(hidden, 'behind the grant');
      await owner.client.resources.transaction(kept.op);
      const query = { typeName: 'Chat', nodeId: hidden, filter: {} };
      const named = (err: Refusal, what: string) => {
        assert.equal(err.name, 'PermissionDeniedError', `${what} rejected with ${err.name}: ${err.message}`);
        assert.equal((err as { nodeId?: string }).nodeId, hidden, `${what} must name the node`);
      };
      named(await rejectionOf(m.client.resources.queryCurrent(query), 'the member\'s one-time read'), 'the one-time read');
      const refused = m.client.resources.subscribeCurrent(query);
      const refusedOne = m.client.resources.subscribe('Chat', kept.id);
      try {
        named(await rejectionOf(refused.ready, 'the member\'s subscribeCurrent'), 'subscribeCurrent');
        named(await rejectionOf(refusedOne.snapshot, 'the member\'s subscribe'), 'subscribe');
      } finally {
        refused[Symbol.dispose]();
        refusedOne[Symbol.dispose]();
      }

      await owner.client.orgTree.setPermission(hidden, m.sub, 'read');
      const live = m.client.resources.subscribeCurrent(query);
      try {
        await live.ready;
        assert.deepEqual(live.resourceIds, [kept.id], 'once granted, a new subscription holds the node\'s resources');
        let changes = 0;
        live.onChange(() => { changes++; });

        await owner.client.orgTree.revokePermission(hidden, m.sub);
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline && live.readError === undefined) await new Promise((r) => setTimeout(r, 100));
        named(live.readError as Refusal ?? new Error('no error'), 'the revoked subscription');
        assert.deepEqual([live.resourceIds, changes], [undefined, 1], 'the revoke ends it: no ids, and onChange once');

        const ended = live.readError;
        await owner.client.orgTree.setPermission(hidden, m.sub, 'read');
        // A new subscription reads again, and a one-time read after it is answered only after any
        // ask the grant could have sent for the ended one, on the same socket.
        const again = m.client.resources.subscribeCurrent(query);
        try {
          await again.ready;
          assert.deepEqual(again.resourceIds, [kept.id], 'a new subscription after the grant reads');
          await m.client.resources.queryCurrent(query);
          assert.equal(live.readError, ended, 'the ended subscription keeps the Error it ended with');
          assert.deepEqual([live.resourceIds, changes], [undefined, 1], 'a later grant brings nothing back to the ended subscription');
        } finally {
          again[Symbol.dispose]();
        }
      } finally {
        live[Symbol.dispose]();
      }
    });

    // Mutation: a plain `Error` in `refuseClauseKeys` → the names red. Restore a throw at the
    // call → the read throws here, outside the Promise.
    await limb('a filter the call refuses rejects, and its handle\'s ready has already rejected', async () => {
      const bad = { typeName: 'Chat', nodeId: ROOT_NODE_ID, filter: { 'meta.deleted': true } };
      const err = await rejectionOf(m.client.resources.queryCurrent(bad), 'a refused query read');
      assert.equal(err.name, 'QueryError');
      const handle = m.client.resources.subscribeDeleted(bad);
      const ready = await rejectionOf(handle.ready, 'a refused deleted subscription');
      assert.equal(ready.name, 'QueryError');
      assert.doesNotThrow(() => handle[Symbol.dispose]());
    });

    // ── ensureNode makes sure a node is there, and resolves with it ──────────────────────────

    // Mutation: write the asked label over a node that exists → the third call's label is Team.
    // Mutation: answer an existing id above the permission checks → both member calls resolve.
    await limb('ensureNode finds a node it made, leaves an admin\'s change, and checks before it looks', async () => {
      const x = crypto.randomUUID();
      const first = await owner.client.orgTree.ensureNode(x, writable, `co-x-${tag}`, 'Team');
      assert.equal(first.created, true);
      const second = await owner.client.orgTree.ensureNode(x, writable, `co-x-${tag}`, 'Team');
      assert.equal(second.created, false, 'a repeat must find the node there');
      await owner.client.orgTree.relabelNode(x, 'Renamed by an admin');
      const third = await owner.client.orgTree.ensureNode(x, writable, `co-x-${tag}`, 'Team');
      assert.deepEqual([third.created, third.node.value.label], [false, 'Renamed by an admin']);
      const noWrite = await rejectionOf(m.client.orgTree.ensureNode(x, ROOT_NODE_ID, `co-x-${tag}`, 'Team'), 'the member\'s call at a parent it cannot write');
      assert.equal(noWrite.name, 'PermissionDeniedError', `rejected with ${noWrite.name}: ${noWrite.message}`);
      const noAdmin = await rejectionOf(m.client.orgTree.ensureNode(x, writable, `co-x-${tag}`, 'Team', [{ sub: m.sub, permission: 'read' }]),
        'the member\'s call passing grants where it holds no admin');
      assert.equal(noAdmin.name, 'PermissionDeniedError', `rejected with ${noAdmin.name}: ${noAdmin.message}`);
    });

    // A page repeats a move whose answer it never heard, and the first send had landed.
    // Mutation: refuse a move whose old edge is gone though its new one stands → the repeat rejects.
    // Mutation: resolve whenever the old edge is gone → the move from a parent the node is not
    // under resolves.
    await limb('a repeat of a move that landed resolves, and a move from a parent the node is not under rejects', async () => {
      const [moved, to] = [crypto.randomUUID(), crypto.randomUUID()];
      await owner.client.orgTree.ensureNode(moved, writable, `co-m-${tag}`, 'Moved');
      await owner.client.orgTree.ensureNode(to, writable, `co-to-${tag}`, 'Destination');
      await owner.client.orgTree.reparentNode(moved, writable, to);
      await owner.client.orgTree.reparentNode(moved, writable, to);
      const err = await rejectionOf(owner.client.orgTree.reparentNode(moved, writable, ROOT_NODE_ID), 'a move from a parent the node is not under');
      assert.equal(err.name, 'InvalidArgumentError', `rejected with ${err.name}: ${err.message}`);
    });

    // ── The host names what it refuses ───────────────────────────────────────────────────────

    // Mutation: a plain `Error` at `ensureNode`'s empty-label check → the name reds.
    await limb('ensureNode with an empty label rejects with InvalidArgumentError', async () => {
      const err = await rejectionOf(owner.client.orgTree.ensureNode(crypto.randomUUID(), writable, `co-e-${tag}`, ''), 'an empty label');
      assert.equal(err.name, 'InvalidArgumentError', `rejected with ${err.name}: ${err.message}`);
      assert.match(err.message, /has none$/);
    });

    // Mutation: a plain `Error` at the invite's check for a node named twice → the name reds.
    await limb('an invite naming one node twice for one invitee rejects with InvalidArgumentError', async () => {
      const err = await rejectionOf(owner.client.resources.invite([{ email: uniqueTestEmail(), grants: [
        { nodeId: writable, permission: 'write' }, { nodeId: writable, permission: 'read' },
      ] }]), 'the invite');
      assert.equal(err.name, 'InvalidArgumentError', `rejected with ${err.name}: ${err.message}`);
      assert.match(err.message, /names node .* twice$/);
    });

    // Mutation: a plain `Error` at `#refusePlatformTypes` → the name reds.
    await limb('a transaction creating an _OrgNode rejects with InvalidArgumentError', async () => {
      const id = crypto.randomUUID();
      const err = await rejectionOf(owner.client.resources.transaction({
        [id]: { op: 'create', typeName: '_OrgNode', nodeId: writable, value: { label: 'Forged', slug: `co-f-${tag}` } },
      }), 'the _OrgNode create');
      assert.equal(err.name, 'InvalidArgumentError', `rejected with ${err.name}: ${err.message}`);
      assert.match(err.message, /^_OrgNode is a platform type/);
      assert.equal((await owner.client.orgTree.getState())[id], undefined, 'no node may have been made');
    });

    // Mutation: refuse only the `_` types the list holds, and the create passes the door, with a
    // version and with none. Mutation: give the door's version check the entry's op list, and the
    // read of the root with no version is refused.
    await limb('a create naming a _ type the list does not hold is refused, with a version and with none, and a versionless read of the root runs', async () => {
      const root = await owner.client.lmz.callAsync('GALAXY', app.galaxy,
        owner.client.ctn<Galaxy>().resources.read(undefined as never, ROOT_NODE_ID)) as Snapshot | null;
      assert.equal((root?.value as { slug?: string } | undefined)?.slug, 'root', 'a read of the root with no version must run');
      const id = crypto.randomUUID();
      const ops = { [id]: { op: 'create', typeName: '_Secret', nodeId: writable, value: {} } } as const;
      const pinned = await rejectionOf(owner.client.resources.transaction(ops), 'the _Secret create with a version');
      const bare = await rejectionOf(owner.client.lmz.callAsync('GALAXY', app.galaxy,
        owner.client.ctn<Galaxy>().resources.transaction(undefined as never, ops)), 'the _Secret create with none');
      for (const err of [pinned, bare]) {
        assert.equal(err.name, 'InvalidArgumentError', `rejected with ${err.name}: ${err.message}`);
        assert.match(err.message, /^_Secret is no platform type, and a type name starting with '_' is reserved for the platform's/);
      }
    });

    if (failures.length > 0) {
      throw new Error(`${failures.length} limb(s) failed:\n  - ${failures.join('\n  - ')}`);
    }
  } finally {
    dropping?.dispose();
    reading?.dispose();
    ending?.dispose();
    renewing?.dispose();
    memberStudio?.dispose();
    member?.dispose();
    owner.dispose();
  }
}
