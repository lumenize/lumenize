import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import type { PrimaryDO } from './test-worker-and-dos';

const SIMPLE_TYPES = `
interface Todo {
  title: string;
  done: boolean;
  priority?: number;
}
`;

type ParseResult = {
  valid: boolean;
  data?: unknown;
  errors?: Array<{ path: string; expected: string }>;
};

interface PrimaryStub {
  parse: (
    typeDefinitions: string,
    typeName: string,
    value: unknown,
    bundleId?: string,
  ) => Promise<ParseResult>;
}

function parse(
  typeName: string,
  value: unknown,
  bundleId = 'default',
  typeDefinitions = SIMPLE_TYPES,
): Promise<ParseResult> {
  const ns = env.PRIMARY_DO;
  const stub = ns.get(ns.idFromName('primary')) as unknown as PrimaryStub;
  return stub.parse(typeDefinitions, typeName, value, bundleId);
}

describe('Spike A: real typia transform via facet', () => {
  it('emits a facet module that validates a correct Todo', async () => {
    const result = await parse('Todo', {
      title: 'Fix bug',
      done: false,
      priority: 1,
    });
    expect(result.valid).toBe(true);
    expect(result.data).toEqual({ title: 'Fix bug', done: false, priority: 1 });
  });

  it('rejects a Todo with wrong field types and returns typia errors', async () => {
    const result = await parse(
      'Todo',
      { title: 42, done: 'yes' },
      'mismatch',
    );
    expect(result.valid).toBe(false);
    expect(Array.isArray(result.errors)).toBe(true);
    expect(result.errors!.length).toBeGreaterThan(0);
    // typia errors carry path + expected + value
    const first = result.errors![0];
    expect(typeof first.path).toBe('string');
    expect(typeof first.expected).toBe('string');
  });

  it('rejects a Todo with missing required field', async () => {
    const result = await parse(
      'Todo',
      { title: 'only title' },
      'missing-required',
    );
    expect(result.valid).toBe(false);
    expect(result.errors!.length).toBeGreaterThan(0);
  });

  it('returns valid=false with an explicit unknown-type error for a bogus typeName', async () => {
    const result = await parse('NotATypeName', { anything: 1 }, 'unknown-type');
    expect(result.valid).toBe(false);
    expect(result.errors![0].expected).toBe('NotATypeName');
  });

  it('validates a richer nested interface (inline nested object, union, array, optional)', async () => {
    const RICH = `
interface User {
  id: string;
  name: string;
  role: "admin" | "editor" | "viewer";
  address: { street: string; city: string; zip: string; };
  tags: string[];
  active: boolean;
  nickname?: string;
}
`;
    const validUser = {
      id: 'u-1',
      name: 'Alice',
      role: 'admin',
      address: { street: '1 Main', city: 'Springfield', zip: '62701' },
      tags: ['team-lead'],
      active: true,
    };
    const good = await parse('User', validUser, 'rich-valid', RICH);
    expect(good.valid).toBe(true);
    expect(good.data).toEqual(validUser);

    const bad = await parse(
      'User',
      { ...validUser, role: 'superadmin', tags: 'not-array' },
      'rich-invalid',
      RICH,
    );
    expect(bad.valid).toBe(false);
    const paths = bad.errors!.map((e) => e.path);
    expect(paths.some((p) => p.includes('role'))).toBe(true);
    expect(paths.some((p) => p.includes('tags'))).toBe(true);
  });
});

describe('a facet that workerd resets', () => {
  const primary = () => env.PRIMARY_DO.get(env.PRIMARY_DO.idFromName('resets')) as unknown as PrimaryDO;

  it('leaves a validator the caller has kept working', async () => {
    const result = await primary().parseAfterReset(SIMPLE_TYPES, 'Todo', { title: 'Fix bug', done: 'no' });
    expect(result.valid, 'the kept validator still checks').toBe(false);
  });

  it('is asked again when it goes in the middle of a call', async () => {
    const { result, calls } = await primary().parseThroughResets(1);
    expect(result, 'the call was made again').toEqual({ valid: true, data: 'eggs' });
    expect(calls, 'once more and no oftener').toBe(2);
  });

  it('throws when it goes again', async () => {
    const { error, calls } = await primary().parseThroughResets(5);
    expect(error, 'the second reset is thrown').toContain('reset under the call');
    expect(calls, 'two calls and no more').toBe(2);
  });
});
