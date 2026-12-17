/**
 * The hash a subscription is stored under, the clause each read call writes into its filter, and
 * the stored form that results. Pure: a descriptor in, a string or a descriptor out, so it needs no
 * running system. The scenario `one-engine-answers-every-call` drives the same forms through a host.
 *
 * Every other caller of `canonicalQueryHash` hashes a stored form. This file hashes descriptors as
 * given, since the hash itself is what it tests.
 */
import { describe, it, expect } from 'vitest';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import { canonicalQueryHash, CLAUSES, storedFormOf, storedHashOf } from '@lumenize/resources';
import { QueryError } from '../../src/query';
import type { QueryDescriptor } from '@lumenize/resources';

describe('canonicalQueryHash', () => {
  const hash = canonicalQueryHash;
  it('is one hash for filters that differ only in the order of their keys, at any depth', () => {
    expect(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open', 'value.amount': { $gt: 1, $lt: 9 } } }))
      .toBe(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.amount': { $lt: 9, $gt: 1 }, 'value.stage': 'open' } }));
    expect(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { $and: [{ 'value.b': 1, 'value.a': 2 }] } })).toBe(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { $and: [{ 'value.a': 2, 'value.b': 1 }] } }));
    expect(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } })).toBe(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' }, allowScan: false }));
  });

  it('differs for another type, value, list order, Date or allowed scan', () => {
    const base = hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } });
    const others = [
      hash({ typeName: 'Task', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'lead' } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' }, allowScan: true }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': { $in: ['open', 'lead'] } } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': { $in: ['lead', 'open'] } } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.due': new Date('2026-01-01T00:00:00Z') } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.due': new Date('2026-01-02T00:00:00Z') } }),
    ];
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
  });

  // A list with no filter holds every current resource, as `{}` does, so the two are one subscription.
  // MUTATION: hash an absent filter as no filter at all → the two hashes differ.
  it('is one hash for an absent filter and an empty one', () => {
    expect(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID })).toBe(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} }));
  });
});

describe('the clause each call writes into its filter', () => {
  // The table is on the wire: a built page hashes and catches up in the form its build wrote.
  // MUTATION: the current pair's clause drops `'meta.deleted': false` → this reds.
  it('is this table', () => {
    expect(CLAUSES).toEqual({
      current: { 'meta.latest': true, 'meta.deleted': false },
      latest: { 'meta.latest': true },
      deleted: { 'meta.latest': true, 'meta.deleted': true },
      snapshots: {},
    });
  });

  const deals = (filter?: unknown): QueryDescriptor => ({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: filter as QueryDescriptor['filter'] });

  it('stands at the top level of the stored form, before the filter as given', () => {
    expect(storedFormOf('current', deals({ 'value.stage': 'won' })))
      .toEqual(deals({ 'meta.latest': true, 'meta.deleted': false, 'value.stage': 'won' }));
    expect(storedFormOf('current', deals())).toEqual(deals({ 'meta.latest': true, 'meta.deleted': false }));
    expect(storedFormOf('snapshots', deals({ 'meta.latest': false }))).toEqual(deals({ 'meta.latest': false }));
    // A call refuses only the paths its own clause fixes: the latest pair's is `meta.latest` alone,
    // so its filter may ask for the deleted. MUTATION: refuse both clause keys for every call → reds.
    expect(storedFormOf('latest', deals({ 'meta.deleted': true }))).toEqual(deals({ 'meta.latest': true, 'meta.deleted': true }));
    expect(() => storedFormOf('latest', deals({ 'meta.latest': false }))).toThrow("This call writes { 'meta.latest': true } into its filter itself");
    // A filter that is no object is left as it is, so the compiler refuses it by its own message.
    expect(storedFormOf('current', deals('stage = open')).filter).toBe('stage = open');
  });

  // MUTATION: look for a clause key at the filter's top level alone → the `$or` and the `$not` cases compile.
  it.each<[string, unknown, string]>([
    ['meta.deleted at the top level', { 'meta.deleted': true }, 'queryDeleted'],
    ['meta.deleted inside $or', { $or: [{ 'value.stage': 'won' }, { 'meta.deleted': true }] }, 'queryDeleted'],
    ['meta.latest inside $not', { $not: { 'meta.latest': false } }, 'meta.latest'],
    ['meta.latest inside $and inside $nor', { $nor: [{ $and: [{ 'meta.latest': true }] }] }, 'meta.latest'],
  ])('is refused when the filter names %s, by a QueryError naming the call that reads it', (_name, filter, named) => {
    let refusal: unknown;
    try { storedFormOf('current', deals(filter)); } catch (e) { refusal = e; }
    expect(refusal).toBeInstanceOf(QueryError);
    expect((refusal as Error).message).toContain(named);
    expect((refusal as Error).message).toContain("This call writes { 'meta.latest': true, 'meta.deleted': false } into its filter itself");
  });
});

describe('the hash of a stored form', () => {
  const sales = (filter?: QueryDescriptor['filter']): QueryDescriptor => ({ typeName: 'Deal', nodeId: 'sales', filter });

  // One descriptor read through two calls makes two subscriptions, and one filter reached by two
  // calls makes one. MUTATION: the hash drops the filter's `meta.` keys → the first pair hashes alike
  // and the test reds on it.
  it('keeps the deleted list apart from the current list, and holds subscribeDeleted with {} as subscribeLatest with meta.deleted true', () => {
    expect(storedHashOf('deleted', sales())).not.toBe(storedHashOf('current', sales()));
    expect(storedHashOf('deleted', sales({}))).toBe(storedHashOf('latest', sales({ 'meta.deleted': true })));
  });
});
