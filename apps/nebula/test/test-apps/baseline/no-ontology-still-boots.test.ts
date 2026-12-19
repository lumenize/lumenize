/**
 * An app with no ontology is still an app.
 *
 * The serving layer injects the version of the last build that landed an ontology, so a freshly
 * generated app has no version at all, and a "counter with an increment button" never needs one. Until 2026-09-25 `createNebulaClient` refused to construct
 * without one, which meant that app could not render: the Studio preview served its shell and sat
 * on `<div id="app"></div>` with a mount-time throw as the only trace.
 *
 * The version is required only by a call on one of the app's own types (ADR-024). This file pins
 * each half: the client boots and holds its tree, which is made of a platform type, and a call
 * naming an app's type is refused by the Client before anything is sent.
 *
 * This lane builds a client with no version in one line. A scenario's page always holds one.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { ABOUT_NODE_ID, ROOT_NODE_ID } from '@lumenize/resources';
import type { TransactionResult } from '@lumenize/resources';
import { adminClientAt } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

/** A client whose config carries NO ontologyVersion — what the shell injects before any build lands one. */
async function versionlessClientAt(star: string) {
  const { client } = await adminClientAt(
    NebulaClientTest, new Browser(), star, star, 'admin@example.com', ONTOLOGY_VERSION,
    // `extraConfig` spreads last, so this overrides the positional default with nothing — the
    // shape `readInjectedScope()` produces when no build has landed a row and the meta omits it.
    { ontologyVersion: undefined },
  );
  return { client };
}

/** How a promise settled: its Error, or `undefined` for one that resolved. */
const refusal = (settles: Promise<unknown>): Promise<unknown> => settles.then(() => undefined, (err: unknown) => err);

const subscriptionRows = (star: string) =>
  (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, c: DurableObjectState) =>
    c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions`).toArray()[0].n) as Promise<number>;

describe('a client with no ontology version', () => {
  it('BOOTS and connects — the whole point', async () => {
    // `adminClientAt` waits for `connectionState === 'connected'`, so reaching this line already
    // proves it; asserting anyway so the failure names the property rather than timing out in a
    // helper. Under the old rule the constructor threw and this never got a connection at all.
    const { client } = await versionlessClientAt(uniqueStar());
    expect(client.connectionState).toBe('connected');
    expect(client.claims?.sub, 'a versionless client still authenticates').toBeTruthy();
    client[Symbol.dispose]();
  });

  // The tree is made of `_OrgNode`, a platform type, so its query and its writes need no version.
  // MUTATION: return early from `#openTree` for a client with no version, and the Star holds no
  // row for the query and the new node never arrives.
  it('holds its tree by the tree\'s query, and adds a node', async () => {
    const star = uniqueStar();
    const { client } = await versionlessClientAt(star);
    await client.orgTree.open();
    expect(await subscriptionRows(star)).toBe(1);
    expect(Object.keys(await client.orgTree.getState()).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID].sort());

    const nodeId = crypto.randomUUID();
    await client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, 'notes', 'Notes');
    // The new node arrives by the query's push, with no second read.
    await vi.waitFor(async () => {
      expect((await client.orgTree.getState())[nodeId]?.value.slug).toBe('notes');
    });
    client[Symbol.dispose]();
  });

  // Each call names `TestResource`, an app's type, and the Client refuses it before anything is
  // held or sent (ADR-026: through the promise, never a throw at the call).
  // MUTATION: drop `requireOntologyVersion` from any one of them in `client-resources.ts`.
  it('refuses every call on an app\'s type with InvalidArgumentError, and sends nothing', async () => {
    const star = uniqueStar();
    const { client } = await versionlessClientAt(star);
    const id = crypto.randomUUID();
    const query = { typeName: 'TestResource', nodeId: ROOT_NODE_ID, filter: { 'value.parent': crypto.randomUUID() } };
    const sent: unknown[] = [];
    const lmz = client.lmz as unknown as { callAsync: (...args: unknown[]) => unknown; call: (...args: unknown[]) => unknown };
    const { callAsync, call } = lmz;
    lmz.callAsync = (...args) => { sent.push(args); return callAsync.apply(lmz, args); };
    lmz.call = (...args) => { sent.push(args); return call.apply(lmz, args); };

    const handle = client.resources.subscribe('TestResource', id);
    // Each call, and the operation its refusal names, which is the call's own name.
    const refusals: Array<[call: string, operation: string, thrown: unknown]> = [
      ['read', 'read', await refusal(client.resources.read('TestResource', id))],
      ['subscribe', 'subscribe', await refusal(handle.snapshot)],
      ['queryCurrent', 'queryCurrent', await refusal(client.resources.queryCurrent(query))],
      ['queryLatest', 'queryLatest', await refusal(client.resources.queryLatest(query))],
      ['queryDeleted', 'queryDeleted', await refusal(client.resources.queryDeleted(query))],
      ['querySnapshots', 'querySnapshots', await refusal(client.resources.querySnapshots(query))],
      ['subscribeCurrent', 'subscribeCurrent', await refusal(client.resources.subscribeCurrent(query).ready)],
      ['subscribeLatest', 'subscribeLatest', await refusal(client.resources.subscribeLatest(query).ready)],
      ['subscribeDeleted', 'subscribeDeleted', await refusal(client.resources.subscribeDeleted(query).ready)],
      ['subscribeCurrentSubscribers', 'subscribeCurrentSubscribers', await refusal(client.subscribeCurrentSubscribers(query).ready)],
      ['transaction', 'transaction', await refusal(client.resources.transaction({
        [id]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'never sent' } },
      }))],
    ];
    for (const [call, operation, thrown] of refusals) {
      expect((thrown as Error | undefined)?.name, `${call}: ${thrown}`).toBe('InvalidArgumentError');
      expect((thrown as Error).message, call).toContain(`${operation} names a type of this app's`);
      expect((thrown as Error).message).toMatch(/Define the app's data types in src\/ontology\/types\.d\.ts and build/);
    }
    expect(client.isSubscribed('TestResource', id)).toBe(false);
    expect(sent).toEqual([]);

    // The recorder sees what the Client sends, so the empty list above can fail.
    await client.resources.read('_OrgNode', ROOT_NODE_ID);
    expect(sent.length).toBe(1);
    expect(await subscriptionRows(star)).toBe(0);
    client[Symbol.dispose]();
  });

  it('POSITIVE CONTROL: the same drive with a version subscribes normally', async () => {
    // Without this, the refusal above would pass just as well if the fixture could never subscribe.
    const star = uniqueStar();
    const { client } = await adminClientAt(
      NebulaClientTest, new Browser(), star, star, 'admin@example.com', ONTOLOGY_VERSION,
    );
    client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });

    const resourceId = crypto.randomUUID();
    client.resetResults();
    client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Present' } },
    });
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect((client.lastResult as TransactionResult)?.ok, client.lastError).toBe(true);

    const snap = await client.resources.subscribe('TestResource', resourceId).snapshot;
    expect(snap!.value.title).toBe('Present');

    client[Symbol.dispose]();
  });
});
