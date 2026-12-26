/**
 * The local stack's wildcard for Node (`harness/lib/localhost-lookup.ts`): `*.lumenize.localhost`
 * answers loopback without asking the real resolver, and every other name goes to it.
 *
 * In the Node lane, against a stub resolver, since macOS's real one already answers loopback for any
 * `*.localhost` name and so could not tell the hook from its absence. That a Linux without such a
 * resolver needs it was measured in a `node:24-slim` container; `ubuntu-latest` resolves the names
 * itself, so no CI run can witness it.
 */
import { describe, it, expect, afterEach } from 'vitest';
import dns from 'node:dns';
import { installLocalhostLookup } from '../../harness/lib/localhost-lookup';

const lookup = (host: string) => new Promise<string>((resolve, reject) =>
  dns.lookup(host, (err, address) => (err ? reject(err) : resolve(address as string))));

describe('installLocalhostLookup', () => {
  const real = dns.lookup;
  const realPromise = dns.promises.lookup;
  afterEach(() => {
    (dns as { lookup: unknown }).lookup = real;
    (dns.promises as { lookup: unknown }).lookup = realPromise;
  });

  it('answers the suffix itself and passes every other name to the real resolver', async () => {
    const asked: string[] = [];
    (dns as { lookup: unknown }).lookup = (host: string, _o: unknown, cb?: (e: Error) => void) => {
      asked.push(host);
      (cb ?? (_o as (e: Error) => void))(new Error('the real resolver'));
    };
    delete (globalThis as Record<symbol, unknown>)[Symbol.for('lumenize.localhostLookup')];
    installLocalhostLookup();
    expect(await lookup('crm.acme.lumenize.localhost')).toBe('127.0.0.1');
    expect(await lookup('lumenize.localhost')).toBe('127.0.0.1');
    await expect(lookup('notlumenize.localhost')).rejects.toThrow('the real resolver');
    expect(asked).toEqual(['notlumenize.localhost']);
  });

  it('answers the suffix through dns.promises too, which Playwright\'s request client dials through', async () => {
    const asked: string[] = [];
    (dns.promises as { lookup: unknown }).lookup = async (host: string) => {
      asked.push(host);
      throw new Error('the real resolver');
    };
    delete (globalThis as Record<symbol, unknown>)[Symbol.for('lumenize.localhostLookup')];
    installLocalhostLookup();
    // The options Playwright passes, which ask for every address.
    expect(await dns.promises.lookup('dev.crm.acme.lumenize.localhost', { all: true, family: 0, verbatim: true }))
      .toEqual([{ address: '127.0.0.1', family: 4 }]);
    expect(await dns.promises.lookup('lumenize.localhost')).toEqual({ address: '127.0.0.1', family: 4 });
    await expect(dns.promises.lookup('notlumenize.localhost')).rejects.toThrow('the real resolver');
    expect(asked).toEqual(['notlumenize.localhost']);
  });
});
