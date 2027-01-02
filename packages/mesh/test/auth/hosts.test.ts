/**
 * Which host is which (`src/hosts.ts`), and which tokens a deployment accepts.
 *
 * The host table is a parser's, so vitest-plugin is the right tier: nothing here needs a running
 * system to mean something. A page's policy is a string built from two origins, checked here for
 * what it spells; `hosts-and-frames` reads it on the Worker's answers, and `toasts-in-an-app` runs
 * a built app under it. The issuer limb uses the real payload builder and the real verify.
 */
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { importPrivateKey, signJwt } from '@lumenize/crypto';
import { hostOrigin, isPersonaSlug, parseHost, personaAddress, personaSlugOfAddress, platformOrigin } from '../../src/auth/hosts';
import { pageContentSecurityPolicy } from '../../src/auth/page-policy';
import { buildAuthClaims } from '../../src/auth/access-claims';
import { verifyAccessToken } from '../../src/auth/verify';

const PROD = 'https://lumenize.dev';
const LOCAL = 'http://lumenize.localhost';

describe('parseHost reads ADR-021\'s grammar against the deployment\'s origin', () => {
  it.each([
    ['tenant1.crm.acme.lumenize.localhost:54321', LOCAL, { kind: 'scope', scope: 'acme.crm.tenant1' }],
    ['tenant1.crm.acme.lumenize.dev', PROD, { kind: 'scope', scope: 'acme.crm.tenant1' }],
    ['crm.acme.lumenize.dev', PROD, { kind: 'scope', scope: 'acme.crm' }],
    ['acme.lumenize.dev', PROD, { kind: 'scope', scope: 'acme' }],
    ['manny--dev.crm.acme.lumenize.dev', PROD, { kind: 'persona', persona: 'manny', scope: 'acme.crm.dev' }],
    ['platform.lumenize.dev', PROD, { kind: 'platform' }],
    ['platform.lumenize.localhost:8787', LOCAL, { kind: 'platform' }],
    ['lumenize.dev', PROD, { kind: 'apex' }],
  ])('%s → %j', (host, origin, expected) => {
    expect(parseHost(host, origin)).toEqual(expected);
  });

  it.each([
    ['x.tenant1.crm.acme.lumenize.dev', 'four labels deep'],
    [`${'a'.repeat(31)}.crm.acme.lumenize.dev`, 'a 31-character label'],
    ['a--b--c.crm.acme.lumenize.dev', 'two persona joins in one label'],
    ['manny--tenant1.crm.acme.lumenize.dev', 'a persona under a tenant Star'],
    ['manny--staging.crm.acme.lumenize.dev', 'a persona under a reserved Star other than dev'],
    ['manny--prod.crm.acme.lumenize.dev', 'a persona under a Star that may hold real users'],
    ['ed--dev.crm.acme.lumenize.dev', 'a persona slug shorter than three characters'],
    ['manny--dev.acme.lumenize.dev', 'a persona above the Star level'],
    ['_platform.lumenize.dev', 'the platform SCOPE as a label'],
    ['x._platform.lumenize.dev', 'a label beneath the platform scope'],
    ['crm.platform.lumenize.dev', 'a universe label the platform keeps'],
    ['evil.example', 'a host outside the origin'],
    ['acme.lumenize.dev.evil.example', 'the origin as an infix'],
  ])('refuses %s (%s)', (host) => {
    expect(parseHost(host, PROD)).toBeNull();
  });
});

describe('a deployment accepts only its own tokens', () => {
  async function tokenIssuedBy(origin: string): Promise<string> {
    const payload = buildAuthClaims({
      issuer: platformOrigin(origin),
      sub: crypto.randomUUID(), instanceName: 'acme', activeScope: 'acme', scopeAdmin: true,
      profileId: crypto.randomUUID(),
    });
    return signJwt(payload as any, await importPrivateKey((env as any).JWT_PRIVATE_KEY_BLUE), 'BLUE');
  }

  it('a token issued under one origin fails verification under another, though the same key signed it', async () => {
    const token = await tokenIssuedBy('https://lumenize-test.dev');
    expect(await verifyAccessToken(token, { ...env, LUMENIZE_ORIGIN: PROD })).toBeNull();
    // Positive control: the same token verifies under its own origin.
    expect(await verifyAccessToken(token, { ...env, LUMENIZE_ORIGIN: 'https://lumenize-test.dev' }))
      .toMatchObject({ iss: 'https://platform.lumenize-test.dev', aud: 'acme' });
  });
});

describe("a plain membership's token is built only for its own scope's host", () => {
  // The mint-side half of verification's equality: passage reads `aud`, so a plain member of
  // `acme.crm` holding a token for a tenant's host would reach the tenant. No real mint asks for one
  // — the refresh mints a plain cookie only at its own host — so this is the construction check.
  const build = (activeScope: string, scopeAdmin: boolean) => () => buildAuthClaims({
    issuer: platformOrigin(LOCAL), sub: crypto.randomUUID(), instanceName: 'acme.crm', activeScope, scopeAdmin,
    profileId: crypto.randomUUID(),
  });

  it('refuses a plain membership below its own scope, and builds an admin\'s there', () => {
    expect(build('acme.crm.tenant1', false))
      .toThrow('A plain membership at "acme.crm" mints only for its own scope, not "acme.crm.tenant1"');
    expect(build('acme.crm.tenant1', true)).not.toThrow();
    expect(build('acme.crm', false)).not.toThrow(); // the positive control: its own scope
  });
});

describe('a persona host is spelled as it is read', () => {
  // Studio spells each persona tab's host with hostOrigin, and the Worker reads it with parseHost,
  // so each target must come back as itself. Mutation: spell a persona's host as its Star's, and the
  // persona row comes back as a scope.
  it.each([
    [{ kind: 'platform' } as const, 'http://platform.lumenize.localhost:5174'],
    [{ kind: 'scope', scope: 'acme.crm.dev' } as const, 'http://dev.crm.acme.lumenize.localhost:5174'],
    [{ kind: 'persona', persona: 'manny', scope: 'acme.crm.dev' } as const, 'http://manny--dev.crm.acme.lumenize.localhost:5174'],
  ])('hostOrigin spells %j, and parseHost reads it back', (target, spelled) => {
    const origin = hostOrigin(target, LOCAL, 'http://platform.lumenize.localhost:5174');
    expect(origin).toBe(spelled);
    expect(parseHost(new URL(origin).host, LOCAL)).toEqual(target);
  });

  // A persona's label is spelled from the slug, so anything else would spell another site's origin.
  // Mutation: drop the check, and hostOrigin answers https://evil.example.
  it('hostOrigin refuses a persona that is not a persona slug', () => {
    expect(() => hostOrigin({ kind: 'persona', persona: 'evil.example/x#', scope: 'acme.crm.dev' }, PROD)).toThrow(/^Not a persona slug/);
  });

  // Mutations: drop the length floor, and `ed` passes; drop `isValidSlug`, and `Mary` passes.
  it.each([
    ['mary', true], ['abc', true], ['a'.repeat(30), true],
    ['ed', false], ['a'.repeat(31), false], ['Mary', false], ['ma.ry', false], ['ma~ry', false],
    ['ma@ry', false], ['-mary', false], ['mary-', false], ['ma--ry', false], ['', false],
  ])('isPersonaSlug(%j) is %s', (slug, expected) => {
    expect(isPersonaSlug(slug)).toBe(expected);
  });
});

describe("a persona's address is its host's labels at the persona mail domain", () => {
  const manny = { persona: 'manny', scope: 'acme.crm.dev' };

  it('spells the address the host spells', async () => {
    expect(await personaAddress(manny, 'lumenize.dev')).toBe('manny--dev.crm.acme@lumenize.dev');
    expect(parseHost('manny--dev.crm.acme.lumenize.dev', PROD)).toEqual({ kind: 'persona', ...manny });
  });

  // A mail provider refuses a mailbox name past 64 characters, which two long slugs reach.
  it('keeps the labels at 64 characters, and past that replaces the app with a digest of it', async () => {
    const at64 = { persona: 'manny', scope: `${'u'.repeat(26)}.${'g'.repeat(26)}.dev` };
    expect(await personaAddress(at64, 'lumenize.dev')).toBe(`manny--dev.${'g'.repeat(26)}.${'u'.repeat(26)}@lumenize.dev`);
    const past = { persona: 'manny', scope: `${'u'.repeat(27)}.${'g'.repeat(26)}.dev` };
    const address = await personaAddress(past, 'lumenize.dev');
    expect(address).toMatch(/^manny--dev\.[0-9a-f]{16}@lumenize\.dev$/);
    // The digest is of the app, so another persona of the same app shares it and another app does not.
    expect((await personaAddress({ ...past, persona: 'sally' }, 'lumenize.dev')).split('.')[1]).toBe(address.split('.')[1]);
    const other = await personaAddress({ persona: 'manny', scope: `${'u'.repeat(27)}.${'h'.repeat(26)}.dev` }, 'lumenize.dev');
    expect(other).toMatch(/^manny--dev\.[0-9a-f]{16}@lumenize\.dev$/);
    expect(other).not.toBe(address);
    // The longest slugs the grammar allows still fit.
    const longest = await personaAddress({ persona: 'p'.repeat(30), scope: `${'u'.repeat(30)}.${'g'.repeat(30)}.dev` }, 'lumenize.dev');
    expect(longest.split('@')[0]!.length).toBeLessThanOrEqual(64);
  });

  it('reads the persona slug an address opens with, whatever its case', () => {
    expect(personaSlugOfAddress('manny--dev.crm.acme@lumenize.dev', 'lumenize.dev')).toBe('manny');
    expect(personaSlugOfAddress('Manny--Dev.CRM.Acme@Lumenize.dev', 'lumenize.dev')).toBe('manny');
    expect(personaSlugOfAddress('manny--dev.5f0c2a9be1d47c33@lumenize.dev', 'lumenize.dev')).toBe('manny');
  });

  it.each([
    ['an address at another domain', 'manny--dev.crm.acme@example.com'],
    ['the domain as a suffix of another', 'manny--dev.crm.acme@evil-lumenize.dev'],
    ['a person\'s address', 'larry@lumenize.dev'],
    ['a Star\'s labels with no persona', 'dev.crm.acme@lumenize.dev'],
    ['a persona under a tenant Star', 'manny--tenant1.crm.acme@lumenize.dev'],
    ['a persona under a Star that may hold real users', 'manny--prod.crm.acme@lumenize.dev'],
    ['a persona slug too short', 'ed--dev.crm.acme@lumenize.dev'],
    ['a persona slug the grammar refuses', 'man_ny--dev.crm.acme@lumenize.dev'],
    ['a persona and Star with no app', 'manny--dev@lumenize.dev'],
    ['no local part', '@lumenize.dev'],
    ['no domain', 'manny--dev.crm.acme'],
  ])('reads %s as no persona', (_name, address) => {
    expect(personaSlugOfAddress(address, 'lumenize.dev')).toBeNull();
  });
});

describe("a page's Content-Security-Policy names each source for its kind", () => {
  const directives = (policy: string) => new Map(policy.split('; ').map((d) => [d.slice(0, d.indexOf(' ')), d.slice(d.indexOf(' ') + 1)]));

  it("an app's page, in production: its own host, the platform host, Google Fonts, and its galaxy's Studio as its frame", () => {
    const policy = directives(pageContentSecurityPolicy(
      { kind: 'app', framedBy: 'https://crm.acme.lumenize.dev', inlineStyleHashes: ["'sha256-abc='"] },
      'https://gerry--dev.crm.acme.lumenize.dev', PROD));
    expect(Object.fromEntries(policy)).toEqual({
      'default-src': "'self'",
      'script-src': "'self' https://static.cloudflareinsights.com/beacon.min.js/ 'unsafe-eval'",
      'style-src': "'self' https://fonts.googleapis.com 'sha256-abc='",
      'font-src': "'self' https://fonts.gstatic.com",
      'img-src': "'self' data: blob:",
      'connect-src': "'self' https://platform.lumenize.dev wss://gerry--dev.crm.acme.lumenize.dev",
      'frame-src': "'self'",
      'object-src': "'none'",
      'base-uri': "'self'",
      'form-action': "'self'",
      'frame-ancestors': 'https://crm.acme.lumenize.dev',
    });
  });

  it('Studio, on a local stack: Google Fonts, every host carries the request\'s port, and it frames only hosts beneath its own', () => {
    const policy = directives(pageContentSecurityPolicy({ kind: 'studio' }, 'http://crm.acme.lumenize.localhost:5174', LOCAL));
    expect(policy.get('script-src')).toBe("'self' https://static.cloudflareinsights.com/beacon.min.js/");
    expect(policy.get('style-src')).toBe("'self' https://fonts.googleapis.com");
    expect(policy.get('font-src')).toBe("'self' https://fonts.gstatic.com");
    expect(policy.get('connect-src')).toBe(
      "'self' http://platform.lumenize.localhost:5174 ws://crm.acme.lumenize.localhost:5174 http://*.lumenize.localhost:5174");
    expect(policy.get('frame-src')).toBe('http://*.crm.acme.lumenize.localhost:5174');
    expect(policy.get('frame-ancestors')).toBe("'none'");
  });

  it('the platform host frames nothing, is framed by nothing, and takes styles and fonts from itself alone', () => {
    const policy = directives(pageContentSecurityPolicy({ kind: 'platform' }, 'https://platform.lumenize.dev', PROD));
    expect(policy.get('style-src')).toBe("'self'");
    expect(policy.get('font-src')).toBe("'self'");
    expect(policy.get('frame-src')).toBe("'none'");
    expect(policy.get('frame-ancestors')).toBe("'none'");
    expect(policy.get('connect-src')).toBe("'self' https://platform.lumenize.dev wss://platform.lumenize.dev https://*.lumenize.dev");
  });
});
