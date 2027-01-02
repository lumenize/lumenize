/**
 * Every scope name is a legal host label, and the root cannot be one (ADR-021).
 *
 * In-lane rather than `/live`: each limb is the slug grammar or a reserved-name set, answered by
 * the Registry before it writes anything, so a running system shows nothing these cannot. The one
 * property that needs the running system, the root still flowing through a real superuser login,
 * is `harness/scenarios/superuser-front-door.ts`'s.
 */
import { describe, it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';
import { PLATFORM_SCOPE } from '../../src/auth/types';
import {
  claimStar, createGalaxy, foundUniverse, proveNewAddress, submitSignup,
} from './test-helpers';

const uni = () => `u${crypto.randomUUID().slice(0, 8)}`;
const addr = () => `names-${crypto.randomUUID().slice(0, 8)}@example.com`;

async function refusal(resp: Response): Promise<{ status: number; error: string; message: string; field?: string }> {
  const body = await resp.json() as { error: string; error_description: string; field?: string };
  return { status: resp.status, error: body.error, message: body.error_description, ...(body.field ? { field: body.field } : {}) };
}

describe('the root cannot be an account, and no guard names it', () => {
  it('the signup form refuses the root by the slug grammar alone', async () => {
    // The constant, not a literal: set it to a name the grammar accepts and the reserved set does
    // not catch, and the form founds it, because no check names the root.
    const proved = await proveNewAddress(SELF, addr());
    expect(await refusal(await submitSignup(SELF, proved, { slug: PLATFORM_SCOPE }))).toEqual({
      status: 400, error: 'invalid_slug', field: 'slug',
      message: 'An address has up to 30 lowercase letters, numbers and single hyphens, and starts and ends with a letter or number.',
    });

    // Positive control: an ordinary slug is founded with the same ticket, since a refused form does
    // not spend it.
    expect((await submitSignup(SELF, proved, { slug: uni() })).status).toBe(200);
  });
});

describe('an account cannot take a platform host label', () => {
  // A universe's host is its slug under `lumenize.dev` (ADR-021). Each is a legal slug, so only the
  // reservation stops it. Mutation: drop the `RESERVED_UNIVERSE_SLUGS` check → every one is founded.
  it('the signup form refuses each one', async () => {
    const proved = await proveNewAddress(SELF, addr());
    for (const slug of ['platform', 'email', 'www', 'app', 'auth', 'gateway', 'assets', 'studio', 'pictures']) {
      expect(await refusal(await submitSignup(SELF, proved, { slug })), slug).toEqual({
        status: 400, error: 'reserved_slug', field: 'slug', message: 'Lumenize keeps that address for itself. Choose another.',
      });
    }
  });
});

describe('a slug caps at 30 characters', () => {
  const TOO_LONG = 'northwind-traders-international'; // 31
  const LONGEST_KIND = 'warehouse-management-system';     // 27

  it('the signup form refuses 31 characters, and passes 27', async () => {
    expect(TOO_LONG).toHaveLength(31);
    const proved = await proveNewAddress(SELF, addr());
    expect((await refusal(await submitSignup(SELF, proved, { slug: TOO_LONG }))).error).toBe('invalid_slug');

    // Positive control. One run takes this name for good, so it is suffixed to stay unique
    // while keeping the 27 characters the limb is about.
    const passes = `${LONGEST_KIND.slice(0, 20)}-${crypto.randomUUID().slice(0, 6)}`;
    expect(passes).toHaveLength(27);
    expect((await submitSignup(SELF, proved, { slug: passes })).status).toBe(200);
  });
});

describe('an environment name is not a Star slug', () => {
  it('claim-star refuses `staging` under a real galaxy, by message', async () => {
    const u = uni();
    const { access_token } = await foundUniverse(SELF, u, `owner-${u}@example.com`);
    const galaxy = `${u}.app`;
    await createGalaxy(galaxy, access_token);

    expect(await refusal(await claimStar(SELF, `${galaxy}.staging`, addr()))).toEqual({
      status: 400, error: 'reserved_slug', message: '"staging" is a reserved environment name',
    });
    // Positive control: a tenant slug under the same galaxy claims.
    expect((await claimStar(SELF, `${galaxy}.tenant1`, addr())).status).toBe(200);
  });
});
