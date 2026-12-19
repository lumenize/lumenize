/**
 * Two Client behaviours behind a stale answer that a running page cannot pin down (ADR-024):
 *
 *   - **The reload guard** lives in the Client, around whatever `onShouldRefreshUI` the app
 *     installed, and records in the tab's `sessionStorage` the version it reloaded for and the one
 *     the page ran. Two Clients sharing one tab's storage call the app's handler once for a
 *     version, and again for the next one, or for the same one from a page that has since moved.
 *   - **A `checking` answer is retried by the op it answered, and by no other.** A subscription let
 *     go drops its answer without reloading, and the batch the restore after an install's close
 *     sends for the established subscriptions is sent again until the Star installs. A batch a
 *     dropped connection cut off is not sent again, since its page would reach the Star after the
 *     new connection's batch.
 *
 * In-lane rather than `/live`: two Clients on one injected storage, a reload that lands past the
 * version it was for, and a Star whose ask is held outstanding, are states no page can produce on
 * demand. `dev-star-follows-the-build` limbs 6, 7
 * and 9 drive the same decisions through real pages.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { BuildStaleInfo, OntologyStaleInfo, TransactionOutcome } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, pageOf, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { StarTest } from './index';

const TYPES = 'interface TestResource { title: string }';
const EMAIL = 'admin@example.com';
const uniqueStar = () => `sg-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, any> };
let sink: SinkEntry[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

/** The decisions the Clients made on stale answers other than a retry, in arrival order. */
const decisions = () => sink
  .filter((e) => e.namespace === 'lumenize.nebula-client' && e.message === 'stale answer')
  .map((e) => e.data?.action as string);

async function install(c: NebulaClientTest, star: string, version: string) {
  c.callStarInstallOntology(star, { version, types: TYPES });
  await vi.waitFor(() => expect(c.callCompleted).toBe(true));
  expect(c.lastError).toBeUndefined();
}

function committed(outcome: TransactionOutcome): void {
  if (outcome.kind !== 'committed') throw new Error(`expected committed, got ${outcome.kind}`);
}

describe('the reload guard', () => {
  // Mutations: let `decideStale` ignore the guard (the second Client calls too); keep the guard
  // in a field per Client rather than the storage (likewise); record a constant rather than the
  // version (the third, naming a new version, never calls).
  it('calls the app\'s handler once per version, across the Clients of one tab', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    // One tab's storage, handed to each Client as a page in that tab would have it.
    const tab = browser.context(pageOf(star)).sessionStorage;
    const calls: Array<OntologyStaleInfo | BuildStaleInfo> = [];
    const extra = { sessionStorage: tab, onShouldRefreshUI: (info: OntologyStaleInfo | BuildStaleInfo) => { calls.push(info); } };

    // The installer holds no subscription, so no install closes its connection, and the answer to
    // each install reaches it: the lane's grace period is shorter than a reconnect.
    const installer = (await adminClientAt(NebulaClientTest, browser, star, star, EMAIL, 'v1')).client;
    await install(installer, star, 'v1');
    const first = (await createInvitedClient(NebulaClientTest, browser, star, star, EMAIL, 'v1', extra)).client;
    const second = (await createInvitedClient(NebulaClientTest, browser, star, star, EMAIL, 'v1', extra)).client;
    const id = crypto.randomUUID();
    committed(await first.resources.transaction({
      [id]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'one' } },
    }));
    await first.resources.subscribe('TestResource', id).snapshot;
    await second.resources.subscribe('TestResource', id).snapshot;

    // An install drops both subscriptions and closes each Client's connection. Each one's restore on
    // its next connection is answered `checking` naming `v2` until its retries run out.
    await install(installer, star, 'v2');
    await vi.waitFor(() => expect(decisions()).toHaveLength(2));
    expect(decisions().sort()).toEqual(['reload', 'resolve']);
    expect(calls).toEqual([{ reason: 'ontology-stale', clientVersion: 'v1', currentVersion: 'v2' }]);

    // The page after its reload, in the same tab, built against `v2`. The next install names `v3`.
    const third = (await createInvitedClient(NebulaClientTest, browser, star, star, EMAIL, 'v2', extra)).client;
    await third.resources.subscribe('TestResource', id).snapshot;
    await install(installer, star, 'v3');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({ reason: 'ontology-stale', clientVersion: 'v2', currentVersion: 'v3' });

    for (const c of [installer, first, second, third]) c[Symbol.dispose]();
  });

  // Mutation: compare only the guard's `for`, and the tab now on v3 stays put → the second call
  // never comes.
  it('calls it again for a version it once reloaded for, from a page that has since moved', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const tab = browser.context(pageOf(star)).sessionStorage;
    const calls: Array<OntologyStaleInfo | BuildStaleInfo> = [];
    const extra = { sessionStorage: tab, onShouldRefreshUI: (info: OntologyStaleInfo | BuildStaleInfo) => { calls.push(info); } };

    // The installer holds no subscription, so no install closes its connection.
    const installer = (await adminClientAt(NebulaClientTest, browser, star, star, EMAIL, 'v1')).client;
    await install(installer, star, 'v1');
    const id = crypto.randomUUID();
    committed(await installer.resources.transaction({
      [id]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'one' } },
    }));
    const page = (await createInvitedClient(NebulaClientTest, browser, star, star, EMAIL, 'v1', extra)).client;
    await page.resources.subscribe('TestResource', id).snapshot;

    // The tab reloads from v1 for v2.
    await install(installer, star, 'v2');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    page[Symbol.dispose]();

    // The reload landed on a page built against v3, which the Star then installs.
    await install(installer, star, 'v3');
    const later = (await createInvitedClient(NebulaClientTest, browser, star, star, EMAIL, 'v3', extra)).client;
    await later.resources.subscribe('TestResource', id).snapshot;

    // The Star returns to v2: the guard names v2, but from v1, and this page runs v3.
    await install(installer, star, 'v2');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({ reason: 'ontology-stale', clientVersion: 'v3', currentVersion: 'v2' });

    for (const c of [installer, later]) c[Symbol.dispose]();
  });
});

describe('a `checking` answer', () => {
  const holdAnswers = (c: NebulaClientTest, star: string, hold: boolean) =>
    c.lmz.callAsync('STAR', star, c.ctn<StarTest>().holdOntologyAnswersForTest(hold));
  /** The batch pages that reached the Star naming `id`, and of those the ones it admitted. */
  const batches = (star: string, id: string, admittedOnly = false) => sink.filter((e) =>
    e.namespace === 'nebula.Resources.sync' && e.message === 'arrived'
    && e.data?.instanceName === star && (e.data?.resources as string[] | undefined)?.includes(id)
    && (!admittedOnly || e.data?.stale === false)).length;

  /** A client pinned to v1 on a Star holding two rows written at v1, which then moves to v0 with
   *  its Galaxy's answer held, so every op the client sends is answered `checking`. Another Client
   *  installs, holding no subscription, so no install closes its connection. */
  async function starAtAnotherVersion(subscribeFirst = false) {
    const star = uniqueStar();
    const browser = new Browser();
    const calls: Array<OntologyStaleInfo | BuildStaleInfo> = [];
    const installer = (await adminClientAt(NebulaClientTest, browser, star, star, EMAIL, 'v1')).client;
    await install(installer, star, 'v1');
    const client = (await createInvitedClient(NebulaClientTest, browser, star, star, EMAIL, 'v1',
      { onShouldRefreshUI: (info: OntologyStaleInfo | BuildStaleInfo) => { calls.push(info); } })).client;
    const ids = [crypto.randomUUID(), crypto.randomUUID()] as const;
    committed(await client.resources.transaction({
      [ids[0]]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'a' } },
      [ids[1]]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'b' } },
    }));
    if (subscribeFirst) for (const id of ids) await client.resources.subscribe('TestResource', id).snapshot;
    // Held first, since the move closes a subscribed client's connection and its restore may come
    // as soon as half a second later.
    await holdAnswers(installer, star, true);
    await install(installer, star, 'v0');
    return { star, client, installer, ids, calls };
  }

  // Mutation: name in a batch every subscription the tab ever made, held or not, and the let-go
  // one is sent with the other.
  it('on a batch is sent again without a reload, and names no subscription let go before it', async () => {
    const { star, client, installer, ids, calls } = await starAtAnotherVersion();
    const letGo = client.resources.subscribe('TestResource', ids[0]);
    letGo.snapshot.catch(() => { /* abandoned with its handle */ });
    letGo[Symbol.dispose]();
    client.resources.subscribe('TestResource', ids[1]).snapshot.catch(() => { /* not awaited */ });
    // Mutation: decide the first `checking` answer as spent, and the batch is not sent again.
    await vi.waitFor(() => expect(batches(star, ids[1])).toBeGreaterThanOrEqual(2));
    expect(batches(star, ids[0])).toBe(0);
    expect(calls).toEqual([]);
    for (const c of [installer, client]) c[Symbol.dispose]();
  });

  // Mutation: end the batch at its first `checking` answer, so it is not sent again, and the Star
  // never admits it.
  it('on the batch a new connection sends for established subscriptions, sends it again until the Star admits it', async () => {
    const { star, client, installer, ids } = await starAtAnotherVersion(true);
    const admittedBefore = [batches(star, ids[0], true), batches(star, ids[1], true)];
    const sentBefore = batches(star, ids[1]);
    // Both were admitted at v1 before the Star moved, and the move closed the client's connection.
    // The batch on the next one names both, and the held ask answers it `checking`.
    await vi.waitFor(() => expect(batches(star, ids[1]) - sentBefore).toBeGreaterThanOrEqual(2));
    await install(installer, star, 'v1');
    await vi.waitFor(() => {
      expect(batches(star, ids[0], true)).toBeGreaterThan(admittedBefore[0]!);
      expect(batches(star, ids[1], true)).toBeGreaterThan(admittedBefore[1]!);
    });
    for (const c of [installer, client]) c[Symbol.dispose]();
  });

  /** Close a client's socket from inside its host node, as the network would. */
  async function closeFromHost(client: NebulaClientTest, code: number): Promise<void> {
    const [binding, scope] = addressOfClient(client).split('/');
    const host = (env as any)[binding].getByName(scope);
    await (runInDurableObject as any)(host, (_instance: unknown, ctx: DurableObjectState) => {
      for (const ws of ctx.getWebSockets(`${scope}/${client.lmz.instanceName}`)) ws.close(code, 'closed by the test');
    });
  }
  /** The batch pages that reached the Star naming exactly `ids`, in any order. */
  const pagesNamingExactly = (star: string, ids: readonly string[]) => sink.filter((e) =>
    e.namespace === 'nebula.Resources.sync' && e.message === 'arrived' && e.data?.instanceName === star
    && [...((e.data?.resources as string[] | undefined) ?? [])].sort().join() === [...ids].sort().join()).length;

  // Mutations: send the page again after its wait whether its batch was cut off or not; pass the
  // batch no `stillWanted`. Either way the cut-off batch's page, naming the first resource alone,
  // reaches the Star after the new connection's batch, where an admitted one would remove the
  // second resource's row.
  it('on a batch a dropped connection cut off is not sent again after the new connection\'s batch', async () => {
    const { star, client, installer, ids } = await starAtAnotherVersion();
    client.resources.subscribe('TestResource', ids[0]).snapshot.catch(() => { /* answered `checking` throughout */ });
    // The first `checking` answer has reached the Client, which now waits before sending again.
    await vi.waitFor(() => expect(sink.some((e) => e.message === 'checking answered, sent again shortly'
      && e.data?.client === client.lmz.instanceName)).toBe(true));
    await closeFromHost(client, 4000);
    client.resources.subscribe('TestResource', ids[1]).snapshot.catch(() => { /* answered `checking` throughout */ });
    // The new connection's batch names both, and is answered `checking` too. Its second page leaves
    // a wait after its first answer, after any repeat of the old page would have reached the Star.
    await vi.waitFor(() => expect(pagesNamingExactly(star, ids)).toBeGreaterThanOrEqual(2), { timeout: 10_000 });
    expect(pagesNamingExactly(star, [ids[0]])).toBe(1);
    for (const c of [installer, client]) c[Symbol.dispose]();
  });

  // Mutation: send a tree mutator past the Client's stale decision; the first `checking` answer
  // then rejects the write.
  it('on a tree write sends it again, and the write lands once the Star holds the page\'s version', async () => {
    const { star, client, installer, calls } = await starAtAnotherVersion();
    const node = crypto.randomUUID();
    const written = client.orgTree.ensureNode(node, ROOT_NODE_ID, 'held', 'Held');
    written.catch(() => { /* asserted below */ });
    await install(installer, star, 'v1');
    await expect(written).resolves.toMatchObject({ created: true });
    expect(calls).toEqual([]);
    for (const c of [installer, client]) c[Symbol.dispose]();
  });
});
