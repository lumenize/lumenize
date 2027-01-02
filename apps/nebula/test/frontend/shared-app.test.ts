/**
 * The `/live` harness's shared app and host wait (`harness/lib/shared-app-record.ts`,
 * `harness/lib/wait-for-host.ts`).
 *
 * In the Node lane, since what they decide is a key, a file and a count: a local sweep boots a stack
 * per scenario, so no running system can show two scenarios sharing an app before a deployed run,
 * and a local host never misses a probe.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cachedApp, sharedAppKey, type SharedApp } from '../../harness/lib/shared-app-record';
import { waitForHost } from '../../harness/lib/wait-for-host';
import { ANSWERS_IN_A_ROW } from '../../../nebula-studio-ui/src/host-wait';

describe('the shared app', () => {
  it('is one app per stack and run, and a new stack never inherits it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shared-app-'));
    let made = 0;
    const create = async (): Promise<SharedApp> => {
      made++;
      return { universe: `u${made}`, galaxy: `u${made}.g`, ownerEmail: `owner${made}@example.com` };
    };
    const fileFor = (stackId: string, runId = 'run-1') => join(dir, `${sharedAppKey(stackId, runId)}.json`);
    const first = await cachedApp(fileFor('deployed'), create);
    expect(await cachedApp(fileFor('deployed'), create)).toEqual(first);
    // A later local boot, with empty storage of its own, makes its own.
    const otherBoot = await cachedApp(fileFor('boot-2'), create);
    expect(otherBoot.universe).not.toBe(first.universe);
    // So does the next run on the same stack.
    expect((await cachedApp(fileFor('deployed', 'run-2'), create)).universe).not.toBe(first.universe);
    expect(made).toBe(3);
  });
});

describe('waitForHost', () => {
  it('returns once the host has answered several times in a row, as the pages do', async () => {
    let probes = 0;
    await waitForHost('https://crm.acme.lumenize-test.dev/gateway', { probe: async () => { probes++; } });
    expect(probes).toBe(ANSWERS_IN_A_ROW);
  });

  it('gives up past its timeout, naming the host and what the last probe met', async () => {
    await expect(waitForHost('https://crm.acme.lumenize-test.dev/', {
      timeoutMs: 20, probe: async () => { throw new TypeError('fetch failed'); },
    })).rejects.toThrow(/https:\/\/crm\.acme\.lumenize-test\.dev never answered: fetch failed/);
  });
});
