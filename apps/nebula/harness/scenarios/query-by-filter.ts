/**
 * **A member's app subscribes to the Deals under a node that match a filter, and reads them only
 * where the member holds `read` at that node — on a real Star, with real members.**
 *
 * Sally is the Star's admin and Gerry a member she invited onto one of two nodes. The app's types
 * arrive by a real build, with a `Deal` that declares an index on `stage`. Sally writes one Deal
 * under each node. Gerry's client is the one a generated app builds, refreshing on his own cookie.
 *
 *  1. **Gerry's query at his node delivers the open Deal there, and his query at the root or at the
 *     other node rejects, naming the node he cannot read.** *Reds if the result ignores the filter, since a Deal
 *     Sally wrote as `lead` would join it; if the subtree clause goes, since the root's answer would
 *     hold both; or if the check at the node goes, since the root would answer him.*
 *  1b. **A query that names no node, and one naming a node the tree does not hold, are refused by a
 *     message naming it.** *Reds if either is answered.*
 *  1c. **Once Sally grants him `read` at the other node, a new subscribe there delivers its Deal.**
 *     *Reds if the check reads anything but the grant at the query's node.*
 *  2. **Sally's edit moves the Deal out of the filter, and it leaves Gerry's list without his
 *     asking.** *Reds if a write is not tested against the query the resource is leaving.*
 *  3. **A filter no index can look up is refused by the engine's message, and admitted when it
 *     allows the scan.** `title` has no index. *Reds if the lookup rule goes.*
 *  4. **A Deal holding `Infinity` is refused, and Gerry's list does not gain it.** *Reds if a
 *     write is no longer checked for what a query would read wrongly.*
 *  5. **`$gt` on the stage follows the order the ontology declares, not the alphabet.** `lost` is
 *     declared last and sorts before `open`, so `{ stage: { $gt: 'open' } }` must hold the lost
 *     Deal beside the won one. *Reds if the comparison is by the stored string.* The build also
 *     accepts the `@deprecatedValues` tag on the field, which a refused tag would fail.
 *  6. **Sally deletes an open Deal, and in her tab and in Gerry's it leaves `store.queryCurrent`
 *     and enters `store.queryDeleted` of one descriptor in one step. Her undelete, which names no
 *     version, moves it back in one step.** A watcher scheduled as a render is records which list
 *     holds the Deal after each change, and no record holds it in both or in neither. *Reds if the
 *     host sends a commit's message once for each list it touched, or if the store keys a list by
 *     its descriptor alone.*
 *  7. **Each new call makes the `read` check at a node where Gerry holds no grant.** `queryLatest`,
 *     `queryDeleted` and `querySnapshots` of the Deals at the Initech team, and a batch naming the
 *     latest or the deleted list there, each answer `deniedNodes` naming it, and a commit there sends
 *     Gerry nothing of it. The batches go from a second tab of Gerry's, since a batch drops every row
 *     of its tab that it does not name. *Each reds if its entry calls the engine without the check,
 *     and the commit's if a denied list keeps its row.*
 *  8. **The stage index serves the filters it can, and only those.** `subscribeDeleted` of the won
 *     Deals needs no `allowScan`, and `querySnapshots` of them is refused until its filter holds
 *     `'meta.latest': true`, when it answers what `queryLatest` does. `subscribeLatest` with
 *     `meta.deleted` inside `$or` holds each deleted Deal and each open one once. Gerry reads the
 *     Initech team's past versions through `querySnapshots` of `_OrgNode`, by `resourceId` and with
 *     no filter. *Each limb names the mutation that reds it.*
 *  9. **Gerry's undelete of a Deal Sally deleted at the Initech team is refused for `write` there,
 *     and writes nothing.** *Reds if the transaction's permission step asks nothing of an undelete.*
 *
 * Each limb's failure is collected by its name, and the run fails naming every one.
 *
 * `needsContainer = true` — the Deal type and its index reach the Star only through a build's
 * compiled row. The in-lane twins, one mutation each, are in
 * `packages/resources/test/query/query-subscriptions.test.ts`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { effectScope, watchEffect, type EffectScope } from '@vue/runtime-core';
import { ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources/client';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { NodeInviteAck, QueryDescriptor, QueryPage, Snapshot, SyncPage, TransactionResult } from '@lumenize/resources';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { ownApp, servedOntologyVersion } from '../lib/own-app';
import { acceptInviteAndLogin } from '../../test/lib/email-login';
import { recordingSocket } from '../lib/socket-stand-in';

export const needsContainer = true;
/** It builds in its own Galaxy, so on a deployed target it leases a kept app (`ownApp`). */
export const needsGalaxy = true;

const DEAL = `
/** @title Deal */
export interface Deal {
  /** @title Title */
  title: string;
  /**
   * @title Stage
   * @index
   * @deprecatedValues lost
   */
  stage: 'lead' | 'open' | 'won' | 'lost';
  /** @title Amount */
  amount?: number;
}
`;

/** Retry an op the Star answers `checking` while its first-touch pull of the ontology lands. */
async function whileInstalling<T>(op: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 20; attempt++) {
    let outcome: unknown;
    try { outcome = await op(); } catch (e) { outcome = e; }
    const checking = (outcome as Error)?.name === 'OntologyStaleError' && (outcome as { checking?: boolean }).checking;
    if (!checking) {
      if (outcome instanceof Error) throw outcome;
      return outcome as T;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('the Star never finished installing the ontology');
}

type Page = ReturnType<typeof createNebulaClient>;

async function until(ms: number, holds: () => boolean): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (holds()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return holds();
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await ownApp(stack, 'qbf', testToken);
  const star = app.dev;
  const gerryEmail = uniqueTestEmail();
  let sally: Driver | undefined;
  let gerry: Page | undefined;
  let sallyTab: Page | undefined;
  const scopes: EffectScope[] = [];
  const gerryBrowser = new Browser();
  let waiter: ReturnType<typeof waitForEmail> | undefined;
  try {
    // Sally's jar holds her login's refresh cookie, so a page of hers renews its token as a browser's does.
    const sallyDriver = await connectDriver(stack, { scope: star, session: {
      accessToken: app.devToken.accessToken, sub: app.devToken.sub,
      refresh: { refreshToken: app.session.refreshToken, authScope: app.session.authScope },
    } });
    sally = sallyDriver;

    // The types arrive by the real path: Studio writes the ontology file and asks for a build.
    const studio = await connectDriver(stack, { scope: app.galaxy, session: app.studio });
    try {
      const galaxy = <T>(remote: unknown, timeoutMs = 30_000) =>
        studio.client.lmz.callAsync('GALAXY', app.galaxy, remote as never, { timeoutMs }) as Promise<T>;
      const seed = await galaxy<string>(studio.client.ctn<Galaxy>().readSource('src/ontology/types.d.ts'));
      await galaxy(studio.client.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', seed + DEAL));
      await galaxy(studio.client.ctn<Galaxy>().buildNow(), 240_000);
    } finally {
      studio.dispose();
    }
    const version = await servedOntologyVersion(stack, star);
    assert.ok(version, 'the `.dev` page should carry the version the build landed');

    const write = (ops: Record<string, unknown>) => whileInstalling(() =>
      sally!.client.lmz.callAsync('STAR', star, sally!.client.ctn<Star>().resources.transaction(version, ops as never)) as Promise<TransactionResult>);
    const acmeTeam = crypto.randomUUID();
    await sally.client.orgTree.ensureNode(acmeTeam, ROOT_NODE_ID, 'acme-team', 'Acme team');
    const globexTeam = crypto.randomUUID();
    await sally.client.orgTree.ensureNode(globexTeam, ROOT_NODE_ID, 'globex-team', 'Globex team');
    const acme = crypto.randomUUID();
    const globex = crypto.randomUUID();
    const lead = crypto.randomUUID();
    const created = await write({
      [acme]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value: { title: 'Acme renewal', stage: 'open', amount: 1500 } },
      [globex]: { op: 'create', typeName: 'Deal', nodeId: globexTeam, value: { title: 'Globex pilot', stage: 'open', amount: 900 } },
      [lead]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value: { title: 'Initech lead', stage: 'lead' } },
    });
    assert.equal(created.ok, true, `Sally's Deals were not written: ${JSON.stringify(created)}`);

    // Gerry is invited onto the Acme team's node alone.
    waiter = waitForEmail({ testToken, instance: star, to: gerryEmail, timeout: 60_000 });
    const ack = await sally.client.lmz.callAsync(
      'STAR', star, sally.client.ctn<Star>().resources.invite(version, [{ email: gerryEmail, grants: [{ nodeId: acmeTeam, permission: 'read' }] }]),
    ) as NodeInviteAck;
    assert.deepEqual(ack, { accepted: 1, errors: [] }, `node invite ack: ${JSON.stringify(ack)}`);
    const mail = await waiter.emailPromise;
    const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
    assert.ok(href, 'the invite email carried no magic link');
    await acceptInviteAndLogin({
      baseUrl: origin, inviteLink: href.replace(/&amp;/g, '&'), scope: star, fetchImpl: gerryBrowser.fetch,
    });
    const ctx = gerryBrowser.context(scopeUrlOf(stack, star));
    const gerryFrames: string[] = [];
    const gerryTab = createNebulaClient({
      baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {}, WebSocket: recordingSocket(gerryFrames),
    });
    gerry = gerryTab;
    await gerryTab.ready;

    const failures: string[] = [];
    /** Run one limb, and record its failure by name rather than end the run. */
    const limb = async (name: string, body: () => Promise<void>) => {
      try {
        await body();
        console.error(`  ✓ ${name}`);
      } catch (err) {
        failures.push(`${name}: ${(err as Error).message}`);
        console.error(`  ✗ ${name}: ${(err as Error).message}`);
      }
    };
    const handles: Array<{ [Symbol.dispose](): void }> = [];
    const validFromOf = (result: TransactionResult) => (result as unknown as { validFrom: string }).validFrom;

    // ── LIMB 1: the Deals that match under a node, where Gerry reads it ───────────────────────
    const openAtAcme: QueryDescriptor = { typeName: 'Deal', nodeId: acmeTeam, filter: { 'value.stage': 'open' } };
    const open = gerryTab.client.resources.subscribeCurrent(openAtAcme);
    handles.push(open);
    /** The name and node a refused list's `ready` rejects with, or 'resolved'. */
    const refusalOf = (list: { ready: Promise<void> }) => list.ready.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    await limb('limb 1 — Gerry\'s query at his node delivered "Acme renewal", and the root and the Globex team each refused him by name', async () => {
      await open.ready;
      assert.deepEqual([open.resourceIds, open.readError], [[acme], undefined], 'Gerry\'s list at his node must hold its open Deal, and no other');
      const atRoot = gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } });
      handles.push(atRoot);
      assert.deepEqual(await refusalOf(atRoot), ['PermissionDeniedError', ROOT_NODE_ID],
        'a grant at the Acme team reaches nothing above it, so the root refuses Gerry and names itself');
      const atGlobex = gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: globexTeam, filter: { 'value.stage': 'open' } });
      assert.deepEqual(await refusalOf(atGlobex), ['PermissionDeniedError', globexTeam], 'the Globex team refuses Gerry and names itself');
      // The refused handle holds nothing, so limb 1c's query is a new subscribe whatever happens to it.
      atGlobex[Symbol.dispose]();
      // The positive control for the subtree: Sally, who holds dominion, reads both from the root.
      const sallyRoot = await whileInstalling(() => sallyDriver.client.lmz.callAsync('STAR', star,
        sallyDriver.client.ctn<Star>().resources.queryCurrent(version, { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } })) as Promise<QueryPage>);
      assert.deepEqual(sallyRoot.snapshots.map((x) => x.resourceId).sort(), [acme, globex].sort(), 'the root holds both teams\' open Deals for one who reads it');
    });

    // ── LIMB 1b: a query that names no node, and a node the tree does not hold ────────────────
    await limb('limb 1b — the old shape and an absent node were each refused by name', async () => {
      const noNode = await gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', filter: { 'value.stage': 'open' } } as never)
        .ready.then(() => 'resolved', (e: Error) => e.message);
      assert.match(noNode, /nodeId/, `a query in the old shape must be refused by a message naming nodeId, got: ${noNode}`);
      const absent = crypto.randomUUID();
      const noSuchNode = await gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: absent, filter: { 'value.stage': 'open' } })
        .ready.then(() => 'resolved', (e: Error) => e.message);
      assert.ok(noSuchNode.includes(absent), `a node the tree does not hold must be refused by a message naming it, got: ${noSuchNode}`);
    });

    // ── LIMB 1c: a grant at the other node, then a new subscribe ──────────────────────────────
    await limb('limb 1c — after Sally\'s grant, Gerry\'s new subscribe at the Globex team delivered "Globex pilot"', async () => {
      await sallyDriver.client.orgTree.setPermission(globexTeam, (gerryTab.client.claims as { sub: string }).sub, 'read');
      const granted = gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: globexTeam, filter: { 'value.stage': 'open' } });
      handles.push(granted);
      await granted.ready;
      assert.deepEqual([granted.resourceIds, granted.readError], [[globex], undefined], 'after the grant, the Globex team must answer Gerry its Deal');
    });

    // ── LIMB 2: a Deal leaving the filter leaves his list ─────────────────────────────────────
    await limb('limb 2 — Sally closed the Deal and it left Gerry\'s list', async () => {
      let changes = 0;
      open.onChange(() => { changes++; });
      const closed = await write({
        [acme]: { op: 'update', ifUnchangedSince: validFromOf(created), value: { title: 'Acme renewal', stage: 'won', amount: 1500 } },
      });
      assert.equal(closed.ok, true, `Sally's edit failed: ${JSON.stringify(closed)}`);
      assert.ok(await until(15_000, () => (open.resourceIds ?? []).length === 0),
        `the Deal Sally closed must leave Gerry's list without his asking; it holds ${JSON.stringify(open.resourceIds)}`);
      assert.ok(changes >= 1, 'the change must arrive as a push to the list he already holds');
    });

    // ── LIMB 3: a filter no index can look up ─────────────────────────────────────────────────
    await limb('limb 3 — a filter on an unindexed field was refused by name, and ran when it allowed the scan', async () => {
      const refused = await gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: acmeTeam, filter: { 'value.title': 'Acme renewal' } })
        .ready.then(() => 'resolved', (e: Error) => e.message);
      assert.match(refused, /^This filter would read every current Deal\. .*Deal's indexes start with "stage"/,
        `a filter on a field with no index must be refused by the engine's message, got: ${refused}`);
      const scanning = gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: acmeTeam, filter: { 'value.title': 'Acme renewal' }, allowScan: true });
      handles.push(scanning);
      await scanning.ready;
      assert.deepEqual(scanning.resourceIds, [acme], 'the same filter, allowed to scan, must run');
    });

    // ── LIMB 4: a value a query would read wrongly ────────────────────────────────────────────
    await limb('limb 4 — the Deal holding Infinity was refused by name and reached no list', async () => {
      const everyOpen = gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: acmeTeam, filter: { 'value.stage': { $in: ['open', 'lead'] } } });
      handles.push(everyOpen);
      await everyOpen.ready;
      const before = [...(everyOpen.resourceIds ?? [])];
      const infinite = await write({
        [crypto.randomUUID()]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value: { title: 'Infinite', stage: 'open', amount: Infinity } },
      });
      assert.equal(infinite.ok, false, 'a Deal holding Infinity must be refused');
      assert.match(JSON.stringify(infinite), /Deal\.amount is Infinity, which a query cannot compare/,
        `the refusal must name the field and why: ${JSON.stringify(infinite)}`);
      // The barrier: a Deal that does land reaches the list, and the refused one is not in it.
      const landed = crypto.randomUUID();
      const ok = await write({ [landed]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value: { title: 'Lands', stage: 'open', amount: 5 } } });
      assert.equal(ok.ok, true);
      assert.ok(await until(15_000, () => (everyOpen.resourceIds ?? []).includes(landed)), 'the Deal that landed never reached the list');
      assert.deepEqual(everyOpen.resourceIds, [...before, landed], 'the refused Deal must not be in the list');
    });

    // ── LIMB 5: ordering by the declared order of a fixed list of values ──────────────────────
    await limb('limb 5 — $gt on the stage held the won Deal and the lost one, by declared order', async () => {
      const lost = crypto.randomUUID();
      const lostWrite = await write({ [lost]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value: { title: 'Lost one', stage: 'lost' } } });
      assert.equal(lostWrite.ok, true, `the lost Deal was not written: ${JSON.stringify(lostWrite)}`);
      const pastOpen = gerryTab.client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: acmeTeam, filter: { 'value.stage': { $gt: 'open' } } });
      handles.push(pastOpen);
      await pastOpen.ready;
      assert.deepEqual([...(pastOpen.resourceIds ?? [])].sort(), [acme, lost].sort(),
        'past `open` in declared order are `won` and `lost`: the Deal Sally closed, and the lost one');
    });

    // ── LIMB 6: a delete and an undelete each move a Deal between a tab's two lists in one step ─
    // Mutation: the store keys a list by its descriptor alone.
    // A message for each list the commit touched no longer splits the step, since each message
    // carries the same moment and a batch reads both lists as of one end moment.
    // `query-holds-its-result` limb 2 counts the messages.
    const sallyCtx = sallyDriver.browser.context(scopeUrlOf(stack, star));
    sallyTab = createNebulaClient({
      baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
      fetch: sallyCtx.fetch, sessionStorage: sallyCtx.sessionStorage, BroadcastChannel: sallyCtx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    const sallyPage = sallyTab;
    await limb('limb 6 — Sally\'s delete took an open Deal out of each tab\'s current list and into its deleted list in one step, and her undelete took it back in one step', async () => {
      await sallyPage.ready;
      const doomed = crypto.randomUUID();
      const made = await write({ [doomed]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value: { title: 'Doomed', stage: 'open' } } });
      assert.equal(made.ok, true, `the Deal to delete was not written: ${JSON.stringify(made)}`);
      /** Which of a tab's two lists hold the Deal, once per run of a watcher scheduled as a render is. */
      const watch = (page: Page): string[] => {
        const states: string[] = [];
        const scope = effectScope();
        scopes.push(scope);
        scope.run(() => {
          const current = page.store.queryCurrent(openAtAcme);
          const deleted = page.store.queryDeleted(openAtAcme);
          watchEffect(() => {
            const [inCurrent, inDeleted] = [current.ids, deleted.ids];
            if (inCurrent === undefined || inDeleted === undefined) return;
            const both = [inCurrent.includes(doomed), inDeleted.includes(doomed)];
            states.push(both[0] && both[1] ? 'both' : both[0] ? 'current' : both[1] ? 'deleted' : 'neither');
          });
        });
        return states;
      };
      const seen = { sally: watch(sallyPage), gerry: watch(gerryTab) };
      // The waits assert nothing, so a state that never comes shows in the one check below, which
      // prints every state each tab rendered.
      await until(15_000, () => seen.sally.length > 0 && seen.gerry.length > 0);
      const removed = await write({ [doomed]: { op: 'delete', ifUnchangedSince: validFromOf(made) } });
      assert.equal(removed.ok, true, `Sally's delete failed: ${JSON.stringify(removed)}`);
      await until(15_000, () => seen.sally.at(-1) === 'deleted' && seen.gerry.at(-1) === 'deleted');
      // Sally's tab names no version: its Client takes the tombstone's from the copy its store holds.
      const restored = await sallyPage.client.resources.transaction({ [doomed]: { op: 'undelete', typeName: 'Deal' } })
        .then((outcome) => outcome.kind, (e: Error) => `${e.name}: ${e.message}`);
      assert.equal(restored, 'committed', 'Sally\'s undelete with no version must commit');
      await until(15_000, () => seen.sally.at(-1) === 'current' && seen.gerry.at(-1) === 'current');
      const steps = (states: string[]) => states.filter((state, i) => state !== states[i - 1]);
      const there = ['current', 'deleted', 'current'];
      assert.deepEqual([steps(seen.sally), steps(seen.gerry)], [there, there],
        `no state a tab rendered may hold the Deal in both lists or in neither: ${JSON.stringify(seen)}`);
    });

    // ── LIMB 7: each new call makes the read check ────────────────────────────────────────────
    const initechTeam = crypto.randomUUID();
    await sallyDriver.client.orgTree.ensureNode(initechTeam, ROOT_NODE_ID, 'initech-team', 'Initech team');
    // A second version of the node, for limb 8's reads of its past.
    await sallyDriver.client.orgTree.relabelNode(initechTeam, 'Initech');
    const atInitech: QueryDescriptor = { typeName: 'Deal', nodeId: initechTeam };
    const door = gerryTab.client.ctn<Star>().resources;
    /** Gerry's raw call of a member, so its answer is the host's own, not the Client's reading of it. */
    const ask = <T = QueryPage>(remote: unknown) => gerryTab.client.lmz.callAsync('STAR', star, remote as never) as Promise<T>;
    // `querySnapshots` with no filter would read every snapshot of the type, so it allows the scan
    // to pass the index rule, which refuses before anyone is asked whether they read the node.
    const calls: Array<[string, () => unknown]> = [
      ['queryLatest', () => door.queryLatest(version, atInitech)],
      ['queryDeleted', () => door.queryDeleted(version, atInitech)],
      ['querySnapshots', () => door.querySnapshots(version, { ...atInitech, allowScan: true })],
    ];
    for (const [call, remote] of calls) {
      // Mutation, one for each call: its entry calls the engine without the read check.
      await limb(`limb 7 — Gerry's ${call} at the Initech team, where he holds no grant, answered deniedNodes naming it`, async () => {
        const answer = await ask(remote());
        assert.deepEqual(answer, { snapshots: [], deniedNodes: [initechTeam] },
          `${call} must answer deniedNodes with the Initech team and no snapshot: ${JSON.stringify(answer).slice(0, 300)}`);
      });
    }
    // A batch is the one call that carries a subscribe. A raw batch drops every row of its tab that
    // it does not name, so Gerry's go from a second tab of his, and his own tab keeps its lists.
    // Mutation: a batch calls the engine without the read check.
    const bareFrames: string[] = [];
    const bareCtx = gerryBrowser.context(scopeUrlOf(stack, star));
    const bare = createNebulaClient({
      baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
      fetch: bareCtx.fetch, sessionStorage: bareCtx.sessionStorage, BroadcastChannel: bareCtx.BroadcastChannel,
      onShouldRefreshUI: () => {}, WebSocket: recordingSocket(bareFrames),
    });
    handles.push({ [Symbol.dispose]: () => bare.client[Symbol.dispose]() });
    await bare.ready;
    const bareDoor = bare.client.ctn<Star>().resources;
    // A raw batch drops each row of its tab it does not name, so the current list goes last: its
    // row, were it written, is the one the commit below would touch.
    for (const kind of ['deleted', 'latest'] as const) {
      await limb(`limb 7 — a batch of Gerry's naming the ${kind} list at the Initech team answered deniedNodes naming it`, async () => {
        const page = await bare.client.lmz.callAsync('STAR', star,
          bareDoor.sync(version, { subscriptions: [{ query: storedFormOf(kind, atInitech) }] }) as never) as SyncPage;
        assert.deepEqual(page.queries[storedHashOf(kind, atInitech)], { deniedNodes: [initechTeam] },
          `the batch must answer the ${kind} list deniedNodes with the Initech team: ${JSON.stringify(page).slice(0, 300)}`);
      });
    }
    // A denied list holds no row, so a commit there sends the second tab no message, and Gerry's
    // own lists carry nothing of it.
    // Mutation: a batch writes a row for a list it answers deniedNodes.
    // The second tab never held a row there, so a batch that keeps such a row after a revoke is
    // `packages/resources/test/deleted-listing.test.ts`'s to catch.
    await limb('limb 7 — a commit at the Initech team sent Gerry nothing of it', async () => {
      const from = gerryFrames.length;
      const bareFrom = bareFrames.length;
      const [there, here] = [crypto.randomUUID(), crypto.randomUUID()];
      const wrote = await write({
        [there]: { op: 'create', typeName: 'Deal', nodeId: initechTeam, value: { title: 'Initech pitch', stage: 'open' } },
        [here]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value: { title: 'Acme upsell', stage: 'open' } },
      });
      assert.equal(wrote.ok, true, `the commit was not written: ${JSON.stringify(wrote)}`);
      // The batch that brings the Acme Deal to Gerry's own list is the barrier. The commit's
      // message to his own tab starts it, and a message to the second tab would leave in the same
      // send, a round trip before the batch's answer. The Initech Deal would ride that answer. The
      // half second after it is for a leak in a frame of its own, which the barrier would not cover.
      assert.ok(await until(15_000, () => gerryFrames.slice(from).some((frame) => frame.includes(here))),
        'the batch bringing the commit to Gerry\'s own list never arrived');
      await new Promise((r) => setTimeout(r, 500));
      const messaged = bareFrames.slice(bareFrom).filter((frame) => frame.includes('handlePush')).length;
      assert.equal(messaged, 0, `the commit must send the tab whose lists were denied no message, and sent ${messaged}`);
      const leaked = gerryFrames.slice(from).filter((frame) => frame.includes(there));
      assert.equal(leaked.length, 0, `the commit must send Gerry nothing of the Initech Deal, and sent ${leaked.length} frames`);
    });

    // ── LIMB 8: the filters an index serves ───────────────────────────────────────────────────
    const wonAtAcme: QueryDescriptor = { typeName: 'Deal', nodeId: acmeTeam, filter: { 'value.stage': 'won' } };
    /** A Deal at the Acme team, created and then deleted, so its tombstone holds `value`. */
    const createThenDelete = async (value: Record<string, unknown>): Promise<string> => {
      const id = crypto.randomUUID();
      const made = await write({ [id]: { op: 'create', typeName: 'Deal', nodeId: acmeTeam, value } });
      assert.equal(made.ok, true, `fixture: the Deal was not written: ${JSON.stringify(made)}`);
      const removed = await write({ [id]: { op: 'delete', ifUnchangedSince: validFromOf(made) } });
      assert.equal(removed.ok, true, `fixture: the Deal was not deleted: ${JSON.stringify(removed)}`);
      return id;
    };

    // Mutation: the rule takes no app index for a filter that names `meta.deleted`.
    await limb('limb 8 — subscribeDeleted of the won Deals, with no allowScan, was answered through the stage index', async () => {
      const gone = await createThenDelete({ title: 'Won, then gone', stage: 'won' });
      const list = gerryTab.client.resources.subscribeDeleted(wonAtAcme);
      handles.push(list);
      const refused = await list.ready.then(() => undefined, (e: Error) => e.message);
      assert.equal(refused, undefined, `a deleted list filtered on the indexed stage must be answered with no allowScan: ${refused}`);
      assert.deepEqual(list.resourceIds, [gone], 'the deleted list of won Deals must hold the won Deal Sally deleted, and no other');
    });

    // Mutation: the rule takes an app's index for a filter with no `'meta.latest': true`.
    await limb("limb 8 — querySnapshots of the won Deals was refused with no allowScan, and with 'meta.latest': true answered what queryLatest answers", async () => {
      const refused = await gerryTab.client.resources.querySnapshots(wonAtAcme).then(() => 'resolved', (e: Error) => `${e.name}: ${e.message}`);
      assert.match(refused, /^QueryError: This filter would read every snapshot of every Deal\./,
        `a filter of every snapshot on the indexed stage must be refused, since an index holds only latest snapshots: ${refused}`);
      const [snapshots, latest] = await Promise.all([
        gerryTab.client.resources.querySnapshots({ ...wonAtAcme, filter: { 'meta.latest': true, 'value.stage': 'won' } }),
        gerryTab.client.resources.queryLatest(wonAtAcme),
      ]);
      const rows = (read: { snapshots: Array<{ resourceId: string; meta: { validFrom: string } }> }) =>
        read.snapshots.map((s) => `${s.resourceId}@${s.meta.validFrom}`);
      assert.ok(rows(latest).length > 0, 'fixture guard: the latest pair must hold a won Deal');
      assert.deepEqual(rows(snapshots), rows(latest), "querySnapshots with 'meta.latest': true must answer what queryLatest answers");
    });

    // Mutation: the engine adds `deleted = 0` of its own.
    await limb('limb 8 — subscribeLatest of the deleted or open Deals held each of them once', async () => {
      // Open when it was deleted, so its tombstone matches both arms of the `$or`.
      const both = await createThenDelete({ title: 'Open, then gone', stage: 'open' });
      const list = gerryTab.client.resources.subscribeLatest({
        typeName: 'Deal', nodeId: acmeTeam, filter: { $or: [{ 'meta.deleted': true }, { 'value.stage': 'open' }] }, allowScan: true,
      });
      handles.push(list);
      await list.ready;
      const [deletedNow, openNow] = await Promise.all([
        gerryTab.client.resources.queryDeleted({ typeName: 'Deal', nodeId: acmeTeam }),
        gerryTab.client.resources.queryCurrent(openAtAcme),
      ]);
      const expected = [...new Set([...deletedNow.snapshots, ...openNow.snapshots].map((s) => s.resourceId))].sort();
      assert.ok(expected.includes(both) && openNow.snapshots.length > 0, `fixture guard: a deleted Deal and an open one: ${JSON.stringify(expected)}`);
      const held = list.resourceIds ?? [];
      assert.deepEqual([[...held].sort(), held.length], [expected, expected.length],
        'the latest list must hold each deleted Deal and each open one, each once');
    });

    // Mutation: a query of `_OrgNode` asks `read` at its node.
    await limb("limb 8 — Gerry read the Initech team's past versions through querySnapshots of _OrgNode by resourceId", async () => {
      const read = await gerryTab.client.resources.querySnapshots({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: { resourceId: initechTeam } });
      assert.deepEqual(read.snapshots.map((s) => [s.resourceId, (s.value as { label?: string }).label]),
        [[initechTeam, 'Initech team'], [initechTeam, 'Initech']], 'the tree asks passage alone, so Gerry reads both versions of a node he holds no grant at');
    });

    // Mutation: `#readPlan` takes `idx_Snapshots_orgNodes` for every query of `_OrgNode`.
    await limb("limb 8 — querySnapshots of _OrgNode with no filter answered the Initech team's past versions too", async () => {
      const read = await gerryTab.client.resources.querySnapshots({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID });
      const labels = read.snapshots.filter((s) => s.resourceId === initechTeam).map((s) => (s.value as { label?: string }).label);
      assert.deepEqual(labels, ['Initech team', 'Initech'], 'a read of every snapshot of the tree must hold each node\'s past versions');
    });

    // ── LIMB 9: an undelete asks `write` at its tombstone's node ──────────────────────────────
    // Mutation: Step 8's `switch` has no `undelete` case → it throws for the op, and the call rejects.
    await limb('limb 9 — Gerry\'s undelete at the Initech team, where he holds no grant, was refused for write there and wrote nothing', async () => {
      const id = crypto.randomUUID();
      const made = await write({ [id]: { op: 'create', typeName: 'Deal', nodeId: initechTeam, value: { title: 'Initech renewal', stage: 'open' } } });
      assert.equal(made.ok, true, `fixture: the Deal was not written: ${JSON.stringify(made)}`);
      const removed = await write({ [id]: { op: 'delete', ifUnchangedSince: validFromOf(made) } });
      assert.equal(removed.ok, true, `fixture: the Deal was not deleted: ${JSON.stringify(removed)}`);
      const tombstone = validFromOf(removed);
      const answer = await ask<TransactionResult>(door.transaction(version, { [id]: { op: 'undelete', ifUnchangedSince: tombstone } }));
      assert.deepEqual((answer as { errors?: unknown }).errors, { [id]: { type: 'permission', requiredTier: 'write', nodeId: initechTeam } },
        `Gerry's undelete must be refused for write at the Initech team: ${JSON.stringify(answer)}`);
      const after = await sally!.client.lmz.callAsync('STAR', star, sally!.client.ctn<Star>().resources.read(version, id) as never) as Snapshot | null;
      assert.deepEqual([after?.meta.validFrom, after?.meta.deleted], [tombstone, true], 'the refused undelete must leave the tombstone the latest snapshot');
    });

    for (const handle of handles) handle[Symbol.dispose]();
    if (failures.length > 0) throw new Error(`query-by-filter failed:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const scope of scopes) scope.stop();
    waiter?.cleanup();
    try { await sallyTab?.dispose(); } catch { /* already disposed */ }
    try { sallyTab?.client[Symbol.dispose](); } catch { /* already disposed */ }
    try { await gerry?.dispose(); } catch { /* already disposed */ }
    try { gerry?.client[Symbol.dispose](); } catch { /* already disposed */ }
    sally?.dispose();
  }
}
