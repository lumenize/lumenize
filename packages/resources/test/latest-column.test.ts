/**
 * Each resource has one row marked `latest`, its newest, after every write a Client makes.
 *
 * vitest-plugin rather than `/live` because the column is what each case asserts, and no page shows
 * a stored column. Every `/live` scenario that reads a list reads through it.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';

async function pageClient(login: Login): Promise<NebulaClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new NebulaClient({
    instanceName: `${login.sub}.tab1`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

function inHost<T>(universe: string, run: (sql: SqlStorage) => T): Promise<T> {
  return (runInDurableObject as any)(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => run(ctx.storage.sql));
}

/**
 * The resources whose rows break the rule: those with other than one `latest` row, and those whose
 * `latest` row is not their newest.
 */
function brokenLatest(universe: string): Promise<{ notOne: string[]; notNewest: string[] }> {
  return inHost(universe, (sql) => ({
    notOne: sql.exec('SELECT resourceId FROM Snapshots GROUP BY resourceId HAVING SUM(latest) <> 1')
      .toArray().map((r) => r.resourceId as string),
    notNewest: sql.exec(`SELECT resourceId FROM Snapshots s WHERE latest = 1
      AND validFrom <> (SELECT MAX(validFrom) FROM Snapshots WHERE resourceId = s.resourceId)`)
      .toArray().map((r) => r.resourceId as string),
  }));
}

describe('every write leaves each resource one latest row, its newest', { timeout: 120000 }, () => {
  // MUTATION: leave `latest` at 1 on the row `#writeRow` closes → two rows after the update.
  // MUTATION: write 1 on the closed row and 0 on the new one → no latest row after the create.
  // MUTATION: have the UPDATE that closes a row also write the new row's value → the tombstone holds
  // the undelete's value.
  it('through a create, an update, a move, a delete and an undelete, and a node deleted, undeleted and deleted again', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const after = async (step: string) => expect(await brokenLatest(universe), step).toEqual({ notOne: [], notNewest: [] });
    const commit = async (ops: Parameters<NebulaClient['resources']['transaction']>[0], step: string) => {
      const outcome = await client.resources.transaction(ops);
      expect(outcome.kind, `${step}: ${JSON.stringify(outcome)}`).toBe('committed');
      await after(step);
    };
    const moment = async (id: string) => (await client.resources.read('Deal', id))!.meta.validFrom;

    const [kept, gone] = [crypto.randomUUID(), crypto.randomUUID()];
    await commit({
      [kept]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: 'Kept', stage: 'open' } },
      [gone]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: 'Gone', stage: 'open' } },
    }, 'the creates');
    await commit({ [kept]: { op: 'update', typeName: 'Deal', ifUnchangedSince: await moment(kept), value: { title: 'Kept', stage: 'won' } } }, 'the update');

    const [team, spare] = [crypto.randomUUID(), crypto.randomUUID()];
    await client.orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Team');
    await client.orgTree.ensureNode(spare, ROOT_NODE_ID, 'spare', 'Spare');
    await after('the nodes');
    await commit({ [kept]: { op: 'move', typeName: 'Deal', ifUnchangedSince: await moment(kept), nodeId: team } }, 'the move');
    await commit({ [gone]: { op: 'delete', typeName: 'Deal', ifUnchangedSince: await moment(gone) } }, 'the delete');
    // The undelete leaves the tombstone as the delete wrote it, save that it is no longer latest.
    const tombstoneOf = () => inHost(universe, (sql) => sql.exec(
      'SELECT value, validFrom, validTo, deleted, recordedClaims FROM Snapshots WHERE resourceId = ? AND deleted = 1', gone,
    ).toArray());
    const tombstone = await tombstoneOf();
    expect(tombstone, 'the delete wrote one tombstone').toHaveLength(1);
    await commit({ [gone]: { op: 'undelete', typeName: 'Deal', ifUnchangedSince: await moment(gone), value: { title: 'Back', stage: 'won' } } }, 'the undelete');
    expect(await tombstoneOf(), 'the undelete must leave the tombstone as the delete wrote it').toEqual(tombstone);

    await client.orgTree.deleteNode(spare);
    await after('the node\'s delete');
    await client.orgTree.undeleteNode(spare);
    await after('the node\'s undelete');
    await client.orgTree.deleteNode(spare);
    await after('the node\'s second delete');

    // Each tombstone covers no time, and only the second is the node's latest row.
    const rows = await inHost(universe, (sql) => sql.exec(
      'SELECT deleted, latest, validFrom = validTo AS empty FROM Snapshots WHERE resourceId = ? ORDER BY validFrom', spare,
    ).toArray());
    expect(rows.filter((r) => r.deleted === 1)).toEqual([{ deleted: 1, latest: 0, empty: 1 }, { deleted: 1, latest: 1, empty: 1 }]);
    expect(rows.filter((r) => r.latest === 1)).toHaveLength(1);
  });
});
