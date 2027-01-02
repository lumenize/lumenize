/**
 * A write names a moment as `ifUnchangedSince`, and the host refuses an op whose resource changed
 * after it. Two edges of that check, each through a real `NebulaClient` on a real Star.
 *
 * In-lane rather than `/live`: each asserts which rows `Snapshots` holds for a resource, which only
 * a test reads inside the object. What a page sees of the check is the scenario
 * `each-transaction-gets-one-moment`.
 */
import { describe, it, expect } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { TransactionResult, OntologyVersionConfig } from '@lumenize/resources';
import { universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { StarTest } from './index';

const uuid = () => crypto.randomUUID();
const TYPES = 'interface Task {\n  title: string;\n}';

const door = (c: NebulaClientTest) => (c.ctn() as any).resources;
const tx = (c: NebulaClientTest, star: string, ops: Record<string, unknown>) =>
  c.lmz.callAsync('STAR', star, door(c).transaction('v1', ops), { timeoutMs: 30_000 }) as Promise<TransactionResult>;
const rowsOf = (star: string, rid: string) => (runInDurableObject as any)((env as any).STAR.getByName(star),
  (_i: unknown, c: DurableObjectState) => c.storage.sql.exec('SELECT COUNT(*) AS n FROM Snapshots WHERE resourceId = ?', rid).toArray()[0].n as number) as Promise<number>;

async function devStar() {
  const galaxy = `iu-${uuid().slice(0, 8)}.app`;
  const dev = `${galaxy}.dev`;
  const a = (await universeAdminClient(NebulaClientTest, new Browser(), galaxy, dev, 'admin@example.com', 'v1')).client;
  await a.lmz.callAsync('STAR', dev, a.ctn<StarTest>().applyOntologyForTest({ version: 'v1', types: TYPES } as OntologyVersionConfig), { timeoutMs: 60_000 });
  return { a, dev };
}

async function create(a: NebulaClientTest, dev: string, title: string): Promise<{ rid: string; validFrom: string }> {
  const rid = uuid();
  const r = await tx(a, dev, { [rid]: { op: 'create', typeName: 'Task', nodeId: ROOT_NODE_ID, value: { title } } });
  if (!r.ok) throw new Error(`create failed: ${JSON.stringify(r)}`);
  return { rid, validFrom: r.validFrom };
}

describe('ifUnchangedSince', () => {
  it('an update naming a moment later than the host\'s latest is refused and writes nothing', async () => {
    const { a, dev } = await devStar();
    const { rid, validFrom } = await create(a, dev, 'one');
    const ahead = new Date(Date.parse(validFrom) + 60_000).toISOString();
    // Mutation: drop the bound → the update commits, since the resource is unchanged since `ahead`.
    await expect(tx(a, dev, { [rid]: { op: 'update', ifUnchangedSince: ahead, value: { title: 'two' } } }))
      .rejects.toMatchObject({ name: 'InvalidArgumentError', message: expect.stringMatching(/later than this host's latest moment/) });
    expect(await rowsOf(dev, rid)).toBe(1);
    a[Symbol.dispose]();
  }, 90_000);

  it('an update naming a moment that is no snapshot\'s validFrom commits, and its repeat is told that first moment', async () => {
    const { a, dev } = await devStar();
    const first = await create(a, dev, 'one');
    // A second resource's create moves the host's latest past `first`, to a moment no snapshot of
    // `first` carries.
    const other = await create(a, dev, 'other');
    expect(other.validFrom > first.validFrom).toBe(true);
    const update = { [first.rid]: { op: 'update', ifUnchangedSince: other.validFrom, value: { title: 'two' } } };
    const once = await tx(a, dev, update);
    if (!once.ok) throw new Error(`update failed: ${JSON.stringify(once)}`);
    // Mutation: leave `#successorOf` on an exact match → it finds no snapshot at `other.validFrom`,
    // so the repeat is answered as a conflict.
    expect(await tx(a, dev, structuredClone(update))).toEqual({ ok: true, validFrom: once.validFrom });
    expect(await rowsOf(dev, first.rid)).toBe(2); // the create and the update, nothing from the repeat
    a[Symbol.dispose]();
  }, 90_000);
});
