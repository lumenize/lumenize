/**
 * Ontology-staleness signal — Phase 5.3.3d
 *
 * Star-side: mismatch paths now throw/return an `OntologyStaleError`
 * (structured signal: `name === 'OntologyStaleError'` + custom fields
 * `clientVersion` and `currentVersion`).
 *
 * Client-side: detects via `isOntologyStaleError(err)` and:
 *   - fires the constructor-registered `onShouldRefreshUI({ clientVersion, currentVersion, reason: 'ontology-stale' })`
 *   - on `transaction()` → rejects the Promise with the structured Error, once the hook has run
 *   - on `read()` → rejects the Promise with the structured Error
 *   - on `subscribe()` → rejects the Promise with the structured Error
 *
 * The hook is fired on ALL three paths (transaction / read / subscribe) so
 * a UI bound to a listen-only resource (subscribe only, no mutations) still
 * gets the refresh prompt on next op.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { BuildStaleInfo, OntologyStaleInfo, TransactionOutcome } from '@lumenize/resources';
import { isOntologyStaleError } from '@lumenize/resources';
import { adminClientAt } from '../../test-helpers';
import { NebulaClientTest } from './index';

const TEST_TYPES = `interface TestResource { title: string; }`;

/** Pull the committed version for `rid` out of a committed outcome. */
function committedMoment(outcome: TransactionOutcome, rid: string): string {
  if (outcome.kind !== 'committed') throw new Error(`Expected committed, got ${outcome.kind}`);
  const r = outcome.resources[rid];
  if (r?.kind !== 'committed') throw new Error(`Expected committed resource, got ${r?.kind}`);
  return r.validFrom;
}

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

/**
 * Set up a Star with both v1 and v2 ontologies registered, and Star's cache
 * advanced to v2 (so a v1-pinned client's next op will hit the mismatch).
 * Returns a v1-pinned client + the `onShouldRefreshUI` spy.
 */
async function setupStaleScenario() {
  const star = uniqueStar();
  const refreshHookSpy = vi.fn<(info: OntologyStaleInfo | BuildStaleInfo) => void>();

  // Construct the client with v1 + the hook
  const a = await adminClientAt(
    NebulaClientTest, new Browser(), star, star, 'admin@example.com',
    'v1',
    { onShouldRefreshUI: refreshHookSpy },
  );

  // Install v1 on the Star (the test-app door onto the pulled-row path).
  a.client.callStarInstallOntology(star, { version: 'v1', types: TEST_TYPES });
  await vi.waitFor(() => { expect(a.client.callCompleted).toBe(true); });

  // Create a resource at v1 so we have something to operate on
  const resourceId = crypto.randomUUID();
  const created = await a.client.resources.transaction({
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'V1-resource' } },
  });
  const version = committedMoment(created, resourceId);

  // Advance the Star's cache to v2 (apply replaces the cached row). The v1-pinned
  // client's next op will now mismatch.
  a.client.callStarInstallOntology(star, { version: 'v2', types: TEST_TYPES });
  await vi.waitFor(() => { expect(a.client.callCompleted).toBe(true); });
  // refreshHookSpy hasn't fired — installOntology is a server-side install, not a
  // client op that could detect a mismatch.
  expect(refreshHookSpy).not.toHaveBeenCalled();

  return { star, resourceId, version, client: a.client, refreshHookSpy };
}

describe('nebula-client ontology-stale signal (5.3.3d)', () => {

  it('transaction: stale-v1 → rejects with OntologyStaleError after onShouldRefreshUI fires', async () => {
    const { client, resourceId, version, refreshHookSpy } = await setupStaleScenario();

    // Constructor-pinned v1 transaction — Star has v2 cached, mismatch fires. The stale answer is
    // decided before the Promise settles (ADR-024), so the hook has run when the rejection lands.
    let hookCallsAtRejection = -1;
    const stale = await client.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: version, value: { title: 'V1-write-attempt' } },
    }).then(
      () => { throw new Error('Expected the transaction to reject'); },
      (e: Error & { clientVersion?: string; currentVersion?: string }) => { hookCallsAtRejection = refreshHookSpy.mock.calls.length; return e; },
    );

    expect(stale.name).toBe('OntologyStaleError');
    expect(stale.clientVersion).toBe('v1');
    expect(stale.currentVersion).toBe('v2');
    expect(hookCallsAtRejection).toBe(1);

    expect(refreshHookSpy).toHaveBeenCalledTimes(1);
    expect(refreshHookSpy).toHaveBeenCalledWith({
      reason: 'ontology-stale',
      clientVersion: 'v1',
      currentVersion: 'v2',
    });

    client[Symbol.dispose]();
  });

  it('read: stale-v1 → Promise rejects with OntologyStaleError-shaped Error + fires onShouldRefreshUI', async () => {
    const { client, resourceId, refreshHookSpy } = await setupStaleScenario();

    try {
      // Constructor-pinned v1 read — Star has v2 cached, mismatch fires
      await client.resources.read('TestResource', resourceId);
      throw new Error('Expected ontology-stale rejection');
    } catch (err) {
      expect(isOntologyStaleError(err)).toBe(true);
      if (isOntologyStaleError(err)) {
        expect(err.clientVersion).toBe('v1');
        expect(err.currentVersion).toBe('v2');
      }
    }

    expect(refreshHookSpy).toHaveBeenCalledTimes(1);
    expect(refreshHookSpy).toHaveBeenCalledWith({
      reason: 'ontology-stale',
      clientVersion: 'v1',
      currentVersion: 'v2',
    });

    client[Symbol.dispose]();
  });

  it('subscribe: stale-v1 → Promise rejects + fires onShouldRefreshUI', async () => {
    const { client, resourceId, refreshHookSpy } = await setupStaleScenario();

    try {
      await client.resources.subscribe('TestResource', resourceId).snapshot;
      throw new Error('Expected ontology-stale rejection');
    } catch (err) {
      expect(isOntologyStaleError(err)).toBe(true);
      if (isOntologyStaleError(err)) {
        expect(err.clientVersion).toBe('v1');
        expect(err.currentVersion).toBe('v2');
      }
    }

    expect(refreshHookSpy).toHaveBeenCalledTimes(1);
    expect(refreshHookSpy).toHaveBeenCalledWith({
      reason: 'ontology-stale',
      clientVersion: 'v1',
      currentVersion: 'v2',
    });

    client[Symbol.dispose]();
  });

  // The tree's query names the page's version, as every query does.
  // MUTATION: answer the tree's query whatever version it names, and a stale page keeps its tree
  // and is never asked to reload for it.
  it('the tree\'s query: stale-v1 → its ready rejects + fires onShouldRefreshUI, as a list\'s does', async () => {
    const { client, refreshHookSpy } = await setupStaleScenario();

    const thrown = await client.holdTree().then(() => undefined, (err: unknown) => err);
    expect(isOntologyStaleError(thrown), `expected OntologyStaleError, got ${thrown}`).toBe(true);
    if (isOntologyStaleError(thrown)) expect([thrown.clientVersion, thrown.currentVersion]).toEqual(['v1', 'v2']);
    expect(refreshHookSpy).toHaveBeenCalledWith({ reason: 'ontology-stale', clientVersion: 'v1', currentVersion: 'v2' });

    client[Symbol.dispose]();
  });

  it('no onShouldRefreshUI registered: the stale signal still rejects with its structured Error', async () => {
    // Same setup but no hook
    const star = uniqueStar();

    const a = await adminClientAt(
      NebulaClientTest, new Browser(), star, star, 'admin@example.com',
      'v1',
      // no onShouldRefreshUI
    );

    a.client.callStarInstallOntology(star, { version: 'v1', types: TEST_TYPES });
    await vi.waitFor(() => { expect(a.client.callCompleted).toBe(true); });

    const resourceId = crypto.randomUUID();
    const created = await a.client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'V1' } },
    });
    const version = committedMoment(created, resourceId);

    a.client.callStarInstallOntology(star, { version: 'v2', types: TEST_TYPES });
    await vi.waitFor(() => { expect(a.client.callCompleted).toBe(true); });

    // No hook registered — the structured Error still arrives, and nothing else throws
    const stale = await a.client.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: version, value: { title: 'V1-write' } },
    }).catch((e: Error) => e);
    expect((stale as Error).name).toBe('OntologyStaleError');

    a.client[Symbol.dispose]();
  });
});
