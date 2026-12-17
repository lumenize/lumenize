/**
 * A host's reaper has the gone tab's connection closed. `Resources.removeAddress` removes every row
 * of the tab's address, then calls `lmz.closeClient`, whose entry on the tab's host closes an open
 * socket with 4408. The tab reconnects and restores what it holds, which writes its rows again.
 *
 * Why vitest-plugin rather than `/live`: the rows are server-internal state no client can read, and
 * the order this covers, a reaper that lands after the tab's restore, is one no lane arranges on
 * demand (`tasks/roadmap-backlog.md`, row RM326). So each limb runs the reaper itself, by the
 * fire-back the tab's host node sends when a push fails, as `reaper-wiring.test.ts` does. The
 * close, the reconnect and the restore are the real ones. Each login is a test-mode login (ADR-009
 * rung 2).
 *
 * The close's transport across a Client's calls in flight, and a close that finds no open socket,
 * are tested in `packages/mesh/test/close-client.test.ts`. This project's grace period is 100 ms,
 * and a Client's first reconnect comes 500 to 1000 ms after a close, so no answer here waits for
 * the reconnect. The transaction below settles by the Client's own resend instead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { Browser } from '@lumenize/testing';
import { WS_CLOSE_TIMED_OUT, CLOSED_BY_HOST } from '@lumenize/mesh/client';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { QueryDescriptor } from '@lumenize/resources';
import { adminClientAt, universeAdminClient, uniqueStar, uniqueGalaxyScope, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { StarTest } from './index';
import { everyRow, through, gone, fireBack, watching } from './reaper-support';

const VERSION = 'v1';
const TYPES = [
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string }',
].join('\n');

const uuid = () => crypto.randomUUID();

/** The fire-back a tab's host node sends `host` when a push to `tab` fails: the reaper, filled. */
const reap = (binding: 'STAR' | 'GALAXY', host: string, tab: string) =>
  fireBack(binding, host, tab, through('resourcesResults', 'onPushResult')(gone()));

let entries: DebugLogOutput[] = [];
beforeEach(() => {
  entries = [];
  setDebugSink((e) => entries.push(e));
});
afterEach(() => clearDebugSink());

/** How many rows the reaper at a host removed for `tab`, once it ran. */
const removed = (tab: string) => vi.waitFor(() => {
  const line = entries.find((e) => e.message === 'rows removed' && e.data?.clientAddress === tab);
  expect(line).toBeDefined();
  return line!.data!.rows as number;
});

/** A Star with the Parent/Child ontology, and a tab of its star-scoped admin whose closes are watched. */
async function starWithTab(star = uniqueStar()) {
  const browser = new Browser();
  const { client: admin } = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com');
  admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  const watched = watching(browser, star);
  const { client: tab } = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com', VERSION, watched.config);
  return { star, admin, tab, closes: watched.closes };
}

describe('a Star\'s reaper closes the connection of a tab it hosts', () => {
  // MUTATION: drop the call to `closeClient` in `Resources.removeAddress`, and the socket stays open.
  it('every row goes, the socket closes with 4408, and the next connection writes the rows again', async () => {
    const { star, admin, tab, closes } = await starWithTab();
    const parent = uuid();
    await admin.resources.transaction({ [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
    const query: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': parent } };
    using held = tab.resources.subscribe('Parent', parent);
    expect(await held.snapshot).not.toBeNull();
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    await tab.orgTree.open();
    const id = addressOfClient(tab);
    const before = await everyRow('STAR', star, id);
    // Two query rows: the list, and the tree, which a tab holds as a query of its nodes.
    expect(before).toEqual({ resource: 1, query: 2, roster: 0 });

    await reap('STAR', star, id);
    expect(await removed(id)).toBe(3);
    await vi.waitFor(() => expect(closes).toEqual([{ code: WS_CLOSE_TIMED_OUT, reason: CLOSED_BY_HOST }]));
    await vi.waitFor(() => expect(tab.connectionState).toBe('connected'));
    await vi.waitFor(async () => expect(await everyRow('STAR', star, id)).toEqual(before));
    admin[Symbol.dispose](); tab[Symbol.dispose]();
  });

  // The transaction is held at the Star's validator across the close, so its first answer comes
  // after the reconnect and the Client sends it again on the new connection. MUTATION: reject each
  // of a Client's calls in flight on a 4408 (`MeshClient`'s close handler), and the transaction is
  // refused.
  it('a transaction in flight across the close settles once and commits once', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const { client: admin } = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com');
    await admin.lmz.callAsync('STAR', star, admin.ctn<StarTest>().applyOntologyForTest({ version: VERSION, types: TYPES }, 1500), { timeoutMs: 30000 });
    const watched = watching(browser, star);
    const { client: tab } = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com', VERSION, watched.config);
    // A row at the Star, so the reaper has one to remove and closes the connection.
    await tab.orgTree.open();
    const id = addressOfClient(tab);

    const parent = uuid();
    entries.length = 0;
    const committed = tab.resources.transaction({ [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
    // The Star acked the frame, so the transaction waits at its validator.
    await vi.waitFor(() => expect(entries.some((e) => e.namespace === 'lmz.mesh.ClientGateway.route'
      && e.data?.outcome === 'ran in place')).toBe(true));
    await reap('STAR', star, id);
    await vi.waitFor(() => expect(watched.closes.map((c) => c.code)).toEqual([WS_CLOSE_TIMED_OUT]));

    await expect(committed).resolves.toBeDefined();
    const versions = await (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: any, c: any) =>
      c.storage.sql.exec('SELECT COUNT(*) AS n FROM Snapshots WHERE resourceId = ?', parent).toArray()[0].n as number);
    expect(versions).toBe(1);
    admin[Symbol.dispose](); tab[Symbol.dispose]();
  });
});

describe('a Galaxy\'s reaper closes the connection of a tab another host holds', () => {
  // MUTATION: send the close to the Galaxy's own entry instead of the tab's host, and the socket
  // stays open: the Galaxy holds no socket for a tab its Star hosts.
  it('a tab the Galaxy\'s Star hosts', async () => {
    const { galaxy, starA } = uniqueGalaxyScope();
    const browser = new Browser();
    await universeAdminClient(NebulaClientTest, browser, starA, starA, 'admin@example.com').then(({ client }) => client[Symbol.dispose]());
    const watched = watching(browser, starA);
    const { client: tab } = await universeAdminClient(NebulaClientTest, browser, starA, starA, 'admin@example.com', VERSION, watched.config);
    await tab.at('galaxy').orgTree.open();
    const id = addressOfClient(tab);
    expect((await everyRow('GALAXY', galaxy, id)).query).toBe(1);

    await reap('GALAXY', galaxy, id);
    expect(await removed(id)).toBe(1);
    await vi.waitFor(() => expect(watched.closes).toEqual([{ code: WS_CLOSE_TIMED_OUT, reason: CLOSED_BY_HOST }]));
    tab[Symbol.dispose]();
  });

  // The account page's shape: a universe admin's tab on the Universe's host holds the Galaxy's
  // tree, with dominion over the Galaxy. MUTATION: refuse the close unless the sending node holds
  // dominion over the tab's host, in place of the tab's passage into the sending node, and the
  // socket stays open.
  it('a tab the Universe hosts, below which the Galaxy sits', async () => {
    const { universe, galaxy, starA } = uniqueGalaxyScope();
    const browser = new Browser();
    await universeAdminClient(NebulaClientTest, browser, starA, starA, 'admin@example.com').then(({ client }) => client[Symbol.dispose]());
    const watched = watching(browser, universe);
    const { client: tab } = await universeAdminClient(NebulaClientTest, browser, starA, universe, 'admin@example.com', VERSION, watched.config);
    await tab.at({ bindingName: 'GALAXY', instanceName: galaxy }).orgTree.open();
    const id = addressOfClient(tab);
    expect(id.startsWith(`UNIVERSE/${universe}/`)).toBe(true);
    expect((await everyRow('GALAXY', galaxy, id)).query).toBe(1);

    await reap('GALAXY', galaxy, id);
    expect(await removed(id)).toBe(1);
    await vi.waitFor(() => expect(watched.closes).toEqual([{ code: WS_CLOSE_TIMED_OUT, reason: CLOSED_BY_HOST }]));
    tab[Symbol.dispose]();
  });
});

describe('a sibling Star cannot close a tab it may not send to', () => {
  // No path on the running system sends this close, since the plane closes only a tab it sent to,
  // so the test sends it through `StarTest.closeClientForTest`. MUTATION: skip
  // `onBeforeCallToClient` at the close's entry, and the socket closes.
  it('the handler hears the refusal, and the socket stays open', async () => {
    const { starA, starB } = uniqueGalaxyScope();
    const browser = new Browser();
    const watched = watching(browser, starA);
    const { client: tab } = await universeAdminClient(NebulaClientTest, browser, starA, starA, 'admin@example.com', VERSION, watched.config);
    const { client: sibling } = await universeAdminClient(NebulaClientTest, browser, starB, starB, 'admin@example.com');
    const star = sibling.ctn<StarTest>();

    await sibling.lmz.callAsync('STAR', starB, star.closeClientForTest(addressOfClient(tab)));
    await vi.waitFor(async () => expect(await sibling.lmz.callAsync('STAR', starB, star.clientCallOutcome()))
      .toBe(`No passage from "${starA}" into "${starB}"`));
    // A call the tab answers comes after anything the refused close could have done.
    expect(await tab.lmz.callAsync('STAR', starA, tab.ctn<StarTest>().echo('still'))).toBe('still');
    expect(watched.closes).toEqual([]);
    expect(tab.connectionState).toBe('connected');
    tab[Symbol.dispose](); sibling[Symbol.dispose]();
  });
});
