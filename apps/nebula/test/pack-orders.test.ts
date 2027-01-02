/**
 * The count of certificate packs a deployed run ordered (`harness/lib/pack-orders.ts`).
 *
 * In-lane on purpose (`live.md` § *`/live` is the DEFAULT tier*): the count is a pure function of
 * the zone's listings over a run, and only a deployed target's zone holds packs. A deployed run
 * prints the count from the real listing.
 */
import { describe, it, expect } from 'vitest';
import { ordersLine, watchPackOrders, type ListedPack } from '../harness/lib/pack-orders';

const ZONE = 'lumenize-test.dev';
const pack = (id: string, app: string, status = 'active'): ListedPack =>
  ({ id, hosts: [ZONE, `${app}.${ZONE}`, `*.${app}.${ZONE}`], status });

describe('the packs a run ordered', () => {
  it('count a pack the run ordered and deleted, and no pack listed before the run', async () => {
    // `a` is ordered and deleted between the two listings, so only its `pending_deletion` row is seen.
    const listings: ListedPack[][] = [
      [pack('old', 'app.kept-v1-0')],
      [pack('old', 'app.kept-v1-0'), pack('a', 'app.test-1210-runab12cd', 'pending_deletion'), pack('b', 'web.test-1210-twoab12cd')],
    ];
    let i = 0;
    const watch = watchPackOrders(async () => listings[Math.min(i++, listings.length - 1)]!, new Set(['old']), 3_600_000);
    await watch.poll();
    const ordered = await watch.stop();
    expect([...ordered.keys()].sort(), 'the packs counted').toEqual(['a', 'b']);
    expect(ordersLine(ordered)).toBe(
      `[harness] certificate packs ordered by this run: 2 (app.test-1210-runab12cd.${ZONE}, web.test-1210-twoab12cd.${ZONE})`);
  });

  it('a listing that fails is skipped, and the next counts what it missed', async () => {
    let calls = 0;
    const watch = watchPackOrders(async () => {
      if (calls++ === 0) throw new Error('certificate packs list answered 503');
      return [pack('a', 'app.test-1210-runab12cd')];
    }, new Set(), 3_600_000);
    await watch.poll();
    expect((await watch.stop()).size, 'the packs counted').toBe(1);
  });

  it('say so when a run ordered none', async () => {
    const watch = watchPackOrders(async () => [pack('old', 'app.kept-v1-0')], new Set(['old']), 3_600_000);
    expect(ordersLine(await watch.stop())).toBe('[harness] certificate packs ordered by this run: 0');
  });
});
