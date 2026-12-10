/**
 * How many certificate packs a deployed run ordered, read from the zone's own listing.
 *
 * Each Galaxy create orders one pack, and the run's scenarios create Galaxies by many paths: a
 * claim, a sign-up in a browser, `createGalaxy`, the account page's form. So the count reads the
 * zone instead of the harness. A pack the run ordered and deleted still counts, because a deleted
 * pack stays listed `pending_deletion` for ten minutes and more, and the run lists the zone after
 * every scenario and once a minute between. It reads no Worker log, whose delivery loses lines.
 */

/** A pack as the zone lists it, in any status. */
export interface ListedPack {
  id: string;
  hosts: string[];
  status: string;
}

/** What a run's watch returns when it stops: each pack the run ordered, by id, with its hosts. */
export type OrderedPacks = Map<string, string[]>;

/**
 * Watch the zone for packs not in `before`, the ids listed when the run began in every status.
 * `poll` lists once more now; `stop` lists a last time and returns every pack seen. A listing that
 * fails is skipped, since the next one sees the same packs.
 */
export function watchPackOrders(
  list: () => Promise<ListedPack[]>, before: ReadonlySet<string>, everyMs = 60_000,
): { poll: () => Promise<void>; stop: () => Promise<OrderedPacks> } {
  const ordered: OrderedPacks = new Map();
  const poll = async (): Promise<void> => {
    let packs: ListedPack[];
    try {
      packs = await list();
    } catch {
      return;
    }
    for (const p of packs) if (!before.has(p.id)) ordered.set(p.id, p.hosts);
  };
  const timer = setInterval(() => void poll(), everyMs);
  timer.unref();
  return {
    poll,
    stop: async () => {
      clearInterval(timer);
      await poll();
      return ordered;
    },
  };
}

/** The line a run prints: how many packs it ordered, and each one's app host. */
export function ordersLine(ordered: OrderedPacks): string {
  const hosts = [...ordered.values()].map((h) => h.find((x) => !x.startsWith('*.') && x.split('.').length > 2) ?? h[0] ?? '?');
  return `[harness] certificate packs ordered by this run: ${ordered.size}${hosts.length > 0 ? ` (${hosts.join(', ')})` : ''}`;
}
