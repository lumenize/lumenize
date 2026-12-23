/**
 * What a resource tool does with a value on its way to and from the model, and with a page of a
 * query (`src/resource-tools.ts`).
 *
 * In-lane and pure: each is a function of its arguments and of what a plane answers, and no stack
 * can be asked for a page of 2 MB or a model's misfit. What a turn's call reads and writes on a real
 * Galaxy is `baseline/resource-tools.test.ts`'s.
 */
import { describe, it, expect, vi } from 'vitest';
import { fromModelForm, queryResources, toModelForm, writeResources } from '../src/resource-tools';
import { modelText } from '../src/tool-output';

const VALIDFROM = '2026-12-23T10:00:00.000Z';
const NODE = '11111111-1111-4111-8111-111111111111';
type Plane = Parameters<typeof queryResources>[0];
const plane = (members: Partial<Record<keyof Plane, unknown>>) => members as unknown as Plane;
const snapshot = (resourceId: string, value: unknown, meta: object = {}) =>
  ({ resourceId, value, meta: { typeName: 'Item', nodeId: NODE, validFrom: VALIDFROM, deleted: false, recordedClaims: { sub: 'sally' }, ...meta } });

describe('a value a model reads and sends back', () => {
  // Mutations, one per branch of each function: drop it, and that value comes back as something else.
  it('is the value that was stored, its rich values included', () => {
    const value = {
      name: 'Milk', at: new Date('2026-12-24T09:00:00.000Z'), tags: new Set(['cold', 'daily']), big: 12345678901234567890n,
      amounts: new Map<unknown, unknown>([['sally', 2], [new Date(0), new Set([1n])]]), list: [{ due: new Date(1) }], none: null,
    };
    const read = JSON.parse(modelText(toModelForm(value)));
    expect(read.at).toEqual({ $date: '2026-12-24T09:00:00.000Z' });
    expect(fromModelForm(read)).toEqual(value);
  });

  // Mutation: copy with no memory of what was copied, and the walk never ends.
  it('that holds itself reads as a cycle', () => {
    const value: { name: string; self?: unknown } = { name: 'a' };
    value.self = value;
    expect(modelText(toModelForm(value))).toBe('{"name":"a","self":"[cycle]"}');
  });

  // Mutation: build the value without the check, and an Invalid Date, or a Set of a word's letters, is stored.
  it.each([
    [{ $date: 'soon' }, /a moment as text/], [{ $date: 7 }, /a moment as text/], [{ $bigint: '1.5' }, /a whole number as text/],
    [{ $set: 'ab' }, /an array of its members/], [{ $map: [['a', 1], 'bc'] }, /an array of \[key, value\] pairs/],
  ])('%j is refused, naming what the form holds', (value, message) => {
    expect(() => fromModelForm({ held: value })).toThrow(message);
  });

  // An object with another key beside the form's is an app's own.
  it('with a second key beside `$date` is left as it is', () => {
    expect(fromModelForm({ $date: 'soon', note: 1 })).toEqual({ $date: 'soon', note: 1 });
  });
});

describe('query_resources', () => {
  // Mutations: drop the `more` note, and a first page reads as the whole answer. Put it after the
  // resources, and a cut takes it. Leave out the page's bounds, and it is cut inside a resource.
  it('answers a page its text fits, with the cursor to read on ahead of the resources', () => {
    const doQueryCurrent = vi.fn((_query: unknown, _cursor?: string, _bounds?: unknown) => ({ snapshots: [snapshot('a', { name: 'x'.repeat(30_000) })], cursor: 'next' }));
    const cut = queryResources(plane({ doQueryCurrent }), { typeName: 'Item', nodeId: NODE, cursor: 'here' }) as { clipped: true; text: string };
    expect(cut.clipped).toBe(true);
    expect(cut.text.startsWith('{"more":"More follow. Send the same call with this cursor to read on.","cursor":"next"')).toBe(true);
    expect(doQueryCurrent).toHaveBeenCalledWith({ typeName: 'Item', nodeId: NODE }, 'here', { rows: 50, bytes: 8_000 });
    const rows = (n: number, value: object) => Array.from({ length: n }, (_, i) => snapshot(crypto.randomUUID() + i, value));
    const whole = queryResources(plane({ doQueryCurrent: () => ({ snapshots: rows(50, { name: 'x'.repeat(140) }), cursor: 'c'.repeat(300) }) }), { typeName: 'GroceryItem', nodeId: NODE });
    expect((whole as { resources: unknown[] }).resources, 'a full page is whole').toHaveLength(50);
    const last = queryResources(plane({ doQueryCurrent: () => ({ snapshots: [snapshot('a', {})] }) }), { typeName: 'Item', nodeId: NODE });
    expect(last).toEqual({ resources: [{ id: 'a', typeName: 'Item', nodeId: NODE, validFrom: VALIDFROM, by: 'sally', value: {} }] });
  });

  // Mutation: answer the page's `deniedNodes` as an empty list, and a model reads "there are none".
  it('refuses a node the person may not read, where the plane answers it as a value', () => {
    const ask = () => queryResources(plane({ doQueryCurrent: () => ({ snapshots: [], deniedNodes: [NODE] }) }), { typeName: 'Item', nodeId: NODE });
    expect(ask).toThrow(`read permission required on node ${NODE}`);
  });

  // Mutation: ignore `deleted`, and the current ones are read.
  it('reads the deleted resources, and sends a filter with its rich values', () => {
    const doQueryDeleted = vi.fn((_query: unknown) => ({ snapshots: [snapshot('a', {}, { deleted: true })] }));
    const answer = queryResources(plane({ doQueryDeleted }), {
      typeName: 'Item', nodeId: NODE, deleted: true, filter: { 'value.at': { $gt: { $date: VALIDFROM } } } as never,
    });
    expect(doQueryDeleted.mock.calls.map(([query]) => [query])).toEqual([[{ typeName: 'Item', nodeId: NODE, filter: { 'value.at': { $gt: new Date(VALIDFROM) } } }]]);
    expect((answer as { resources: object[] }).resources).toEqual([expect.objectContaining({ id: 'a', deleted: true })]);
  });
});

describe('write_resources', () => {
  // Mutations: leave the key as the model wrote it, and the plane is sent `new:list`. Leave the
  // values alone, and the item names a list that does not exist.
  it('gives a create named `new:list` an id of its own, wherever the call names it', async () => {
    const sent: Array<[unknown, Record<string, any>]> = [];
    const doToolTransaction = async (version: unknown, ops: Record<string, any>) => { sent.push([version, ops]); return { ok: true, validFrom: VALIDFROM }; };
    const answer = await writeResources(plane({ doToolTransaction }), 'v1', {
      'new:list': { op: 'create', typeName: 'List', nodeId: NODE, value: { name: 'Shopping' } },
      'new:milk': { op: 'create', typeName: 'Item', nodeId: NODE, value: { list: 'new:list', due: { $date: VALIDFROM } } },
      kept: { op: 'update', ifUnchangedSince: VALIDFROM, value: { first: 'new:milk' } },
    });
    const { 'new:list': list, 'new:milk': milk } = answer.ids!;
    expect(new Set([list, milk]).size).toBe(2);
    for (const id of [list, milk]) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
    expect(sent).toEqual([['v1', {
      [list!]: { op: 'create', typeName: 'List', nodeId: NODE, value: { name: 'Shopping' } },
      [milk!]: { op: 'create', typeName: 'Item', nodeId: NODE, value: { list, due: new Date(VALIDFROM) } },
      kept: { op: 'update', ifUnchangedSince: VALIDFROM, value: { first: milk } },
    }]]);
    expect(answer.validFrom).toBe(VALIDFROM);
  });

  // Mutations, one per line: drop a case, and its line reads `undefined`.
  it('tells the model why each op was refused, and what to do about it', async () => {
    const errors = {
      conflicted: { type: 'conflict' }, taken: { type: 'conflict' }, misfit: { type: 'validation', errors: [{ path: 'value.name' }] },
      closed: { type: 'permission', nodeId: NODE, requiredTier: 'write' }, gone: { type: 'deleted' },
    };
    const update = { op: 'update', ifUnchangedSince: VALIDFROM, value: {} } as const;
    const refused = writeResources(plane({ doToolTransaction: async () => ({ ok: false, errors }) }), undefined, {
      conflicted: update, taken: { op: 'create', typeName: 'Item', nodeId: NODE, value: {} }, misfit: update, closed: update, gone: update,
    });
    await expect(refused).rejects.toThrow([
      'Nothing was written.',
      'conflicted: conflict: it changed after the moment ifUnchangedSince names. Read it again, then send the change with its new validFrom',
      'taken: a resource already has this id, so name a new one "new:…"',
      'misfit: its value does not fit its type: [{"path":"value.name"}]',
      `closed: write permission required on node ${NODE}`,
      'gone: it is deleted. Bring it back with undelete, naming its tombstone\'s validFrom',
    ].join('\n'));
  });
});
