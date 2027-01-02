/**
 * Reaching inside the test Worker's host node, `CLIENT_HOST_DO`, the way a test does and no page can:
 * reading what its handler kept, and closing a hosted Client's socket from inside it.
 */
import { expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';

/** What the host node `host` keeps under `tag`, once something is kept there. */
export const answerAt = (host: string, tag: string) => vi.waitFor(async () => {
  const kept = await (env.CLIENT_HOST_DO.getByName(host) as unknown as { answerFor(t: string): Promise<unknown> }).answerFor(tag);
  expect(kept).toBeDefined();
  return kept;
}, { timeout: 5000 });

/**
 * Close every socket `host` holds for the Client it names `clientName`, `h-1a2b3c4d/{sub}.tab1`,
 * from inside the host, as the network or the host itself would.
 */
export async function closeFromHost(host: string, clientName: string, code: number, reason: string): Promise<void> {
  await runInDurableObject(env.CLIENT_HOST_DO.getByName(host), (_instance: unknown, ctx: DurableObjectState) => {
    for (const ws of ctx.getWebSockets(clientName)) ws.close(code, reason);
  });
}
