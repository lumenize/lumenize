/**
 * An app with no ontology is still an app.
 *
 * The serving layer injects the version of the last build that landed an ontology, so a freshly
 * generated app has no version at all, and a "counter with an increment button" never needs one. Until 2026-09-25 `createNebulaClient` refused to construct
 * without one, which meant that app could not render: the Studio preview served its shell and sat
 * on `<div id="app"></div>` with a mount-time throw as the only trace.
 *
 * The version is now required by the RESOURCE OPS rather than by construction. This file pins both
 * halves of that split — the client boots, and the resource plane refuses by name.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID, isNoOntologyInstalledError } from '@lumenize/resources';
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
  return client;
}

describe('a client with no ontology version', () => {
  it('BOOTS and connects — the whole point', async () => {
    // `adminClientAt` waits for `connectionState === 'connected'`, so reaching this line already
    // proves it; asserting anyway so the failure names the property rather than timing out in a
    // helper. Under the old rule the constructor threw and this never got a connection at all.
    const client = await versionlessClientAt(uniqueStar());
    expect(client.connectionState).toBe('connected');
    expect(client.claims?.sub, 'a versionless client still authenticates').toBeTruthy();
    client[Symbol.dispose]();
  });

  // A page's factory opens the tree's query at its start. A client with no version has none to
  // name, so it opens nothing and throws nothing, and reads the tree by asking the host.
  // MUTATION: throw for a client with no version where the tree's query is opened, and `open()` throws.
  it('opens no tree query, and reads the tree through getState', async () => {
    const star = uniqueStar();
    const client = await versionlessClientAt(star);
    expect(client.orgTree.open()).toBeUndefined();
    const tree = await client.orgTree.getState();
    expect(Object.keys(tree)).toEqual([ROOT_NODE_ID]);
    expect(tree[ROOT_NODE_ID]!.value.slug).toBe('root');
    const rows = await (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, c: DurableObjectState) =>
      c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions`).toArray()[0].n);
    expect(rows).toBe(0);
    client[Symbol.dispose]();
  });

  it('refuses a resource op BY NAME, without touching client state', async () => {
    const client = await versionlessClientAt(uniqueStar());

    // Through the handle, never a throw at the call (ADR-026), and before any bookkeeping: a
    // refused subscribe leaves no entry and no armed abandon timer.
    const id = crypto.randomUUID();
    const handle = client.resources.subscribe('TestResource', id);
    const thrown = await handle.snapshot.then(() => undefined, (err: unknown) => err);
    expect(client.isSubscribed('TestResource', id)).toBe(false);
    expect(isNoOntologyInstalledError(thrown), `expected NoOntologyInstalledError, got ${thrown}`).toBe(true);
    expect((thrown as { operation: string }).operation).toBe('subscribe');
    expect((thrown as Error).message).toMatch(/Define its data types in src\/ontology\/types\.d\.ts and build/);

    client[Symbol.dispose]();
  });

  // The three ops that took no version until the version rule covered every op on typed data.
  // Mutation: drop `requireOntologyVersion` from any of the three in `client-resources.ts`.
  it('refuses a list subscription, a roster subscription and a node invite BY NAME too', async () => {
    const client = await versionlessClientAt(uniqueStar());
    const query = { typeName: 'TestResource', nodeId: ROOT_NODE_ID, filter: { 'value.parent': crypto.randomUUID() } };
    const refusal = (ready: Promise<unknown>): Promise<unknown> => ready.then(() => undefined, (err: unknown) => err);

    const list = await refusal(client.resources.subscribeQuery(query).ready);
    const roster = await refusal(client.subscribeQuerySubscribers(query).ready);
    const invite = await client.resources.invite([{ email: 'x@example.com', grants: [{ nodeId: ROOT_NODE_ID, tier: 'read' }] }])
      .then(() => undefined, (err: unknown) => err);
    for (const [thrown, operation] of [[list, 'subscribeQuery'], [roster, 'subscribeQuerySubscribers'], [invite, 'invite']] as const) {
      expect(isNoOntologyInstalledError(thrown), `expected NoOntologyInstalledError from ${operation}, got ${thrown}`).toBe(true);
      expect((thrown as { operation: string }).operation).toBe(operation);
    }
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
