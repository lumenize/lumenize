/**
 * What the tests of a host closing a tab's connection share: the closes a tab's sockets hear, the
 * rows a tab's address holds on a host, and the fire-back a tab's host node sends when a push to the
 * tab fails, which runs the reaper the push named.
 */
import { expect } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { preprocess } from '@lumenize/structured-clone';
import { splitAddress } from '@lumenize/mesh';
import { WS_CLOSE_TIMED_OUT, CLOSED_BY_HOST } from '@lumenize/mesh/client';
import type { Browser } from '@lumenize/testing';
import { pageOf } from '../../test-helpers';

/** The closes a tab's sockets heard, in order, each `{ code, reason }`. */
export type Closes = Array<{ code: number; reason: string }>;

/** The close a host's `lmz.closeClient` sends a tab's socket. */
export const HOST_CLOSE = { code: WS_CLOSE_TIMED_OUT, reason: CLOSED_BY_HOST };

/**
 * A `NebulaClientTest` config whose WebSocket records every close its sockets hear, for the page
 * of `scope` in `browser`, which holds the cookies the login set.
 */
export function watching(browser: Browser, scope: string): { closes: Closes; config: { WebSocket: typeof WebSocket } } {
  const closes: Closes = [];
  const Base = browser.context(pageOf(scope)).WebSocket as unknown as typeof WebSocket;
  class Watched extends Base {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('close', (e: CloseEvent) => closes.push({ code: e.code, reason: e.reason }));
    }
  }
  return { closes, config: { WebSocket: Watched } };
}

/** Every row a tab's address holds on a host, by kind. */
export async function everyRow(binding: 'STAR' | 'GALAXY', instance: string, clientAddress: string): Promise<Record<string, number>> {
  return (runInDurableObject as any)((env as any)[binding].getByName(instance), (_i: any, c: any) => {
    const out: Record<string, number> = { resource: 0, query: 0, roster: 0 };
    for (const r of c.storage.sql.exec('SELECT kind, COUNT(*) AS n FROM Subscriptions WHERE clientAddress = ? GROUP BY kind', clientAddress).toArray()) out[r.kind] = r.n;
    return out;
  });
}

/** An operation chain that reads each key of `path`, then calls the last with `args`. */
export const through = (...path: string[]) => (...args: unknown[]) =>
  [...path.map((key) => ({ type: 'get', key })), { type: 'apply', args }];

/** The Error a tab's host node fills a failed push's continuation with. */
export const gone = () => Object.assign(new Error('Client did not reconnect within grace period'), { name: 'ClientDisconnectedError' });

/**
 * The fire-back a tab's host node sends `host` when a push to `tab` fails, filling `chain`: the
 * host's continuation, on a chain the host started, ending at the tab.
 */
export async function fireBack(binding: string, host: string, tab: string, chain: unknown[]): Promise<void> {
  const node = { type: 'LumenizeDO', bindingName: binding, instanceName: host };
  const ack = await (env as any)[binding].getByName(host).__handleResponse({
    version: 1,
    chain: preprocess(chain),
    callContext: { callChain: [node, { type: 'LumenizeClient', ...splitAddress(tab) }] },
    metadata: { callee: node },
  });
  expect(ack).toEqual({ $ack: true });
}
