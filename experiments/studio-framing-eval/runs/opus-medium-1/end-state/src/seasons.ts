// The four seasons, going by the date. Meteorological seasons: winter is December to
// February in the north, and the south has the opposite season at the same time.
import { client, store } from './nebula';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Hemisphere = 'northern' | 'southern';

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter',
};

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

// Each season's colour, spelled out whole so Tailwind finds the classes.
export const SEASON_TINT: Record<Season, string> = {
  spring: 'border-l-4 border-spring bg-spring/10',
  summer: 'border-l-4 border-summer bg-summer/15',
  autumn: 'border-l-4 border-autumn bg-autumn/10',
  winter: 'border-l-4 border-winter bg-winter/15',
};
export const SEASON_BADGE: Record<Season, string> = {
  spring: 'bg-spring text-spring-content border-spring',
  summer: 'bg-summer text-summer-content border-summer',
  autumn: 'bg-autumn text-autumn-content border-autumn',
  winter: 'bg-winter text-winter-content border-winter',
};

/** The season a recipe wears: the current one if it belongs to it, else its first. Null for none. */
export function seasonLook(seasons: readonly string[] | undefined, now?: Season | null): Season | null {
  const mine = SEASONS.filter((s) => seasons?.includes(s));
  if (now && mine.includes(now)) return now;
  return mine[0] ?? null;
}

const NORTH: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer',
  'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
const OPPOSITE: Record<Season, Season> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };

export function seasonOn(date: Date, hemisphere: Hemisphere): Season {
  const north = NORTH[date.getMonth()];
  return hemisphere === 'southern' ? OPPOSITE[north] : north;
}

// An almanac's settings live under its node. Resource ids are shared across types, so
// the settings get an id of their own and are found by querying the almanac's node.
function settingsQuery(nodeId: string) {
  return store.queryCurrent({ typeName: 'AlmanacSettings', nodeId, allowScan: true });
}

/** The id of the almanac's settings: null when it has none yet, undefined while loading. */
export function settingsIdOf(nodeId: string): string | null | undefined {
  const ids = settingsQuery(nodeId).ids;
  if (!ids) return undefined;
  return [...ids].sort()[0] ?? null;
}

/** The almanac's hemisphere; northern until someone says otherwise. Undefined while loading. */
export function hemisphereOf(nodeId: string): Hemisphere | undefined {
  const id = settingsIdOf(nodeId);
  if (id === undefined) return undefined;
  if (id === null) return 'northern';
  return store.resources.AlmanacSettings[id]?.value?.hemisphere ?? 'northern';
}

/** Set the almanac's hemisphere, creating its settings the first time. */
export async function setHemisphere(nodeId: string, hemisphere: Hemisphere): Promise<void> {
  const id = settingsIdOf(nodeId);
  const existing = id ? store.resources.AlmanacSettings[id]?.value : undefined;
  if (existing) {
    existing.hemisphere = hemisphere;
    return;
  }
  await client.resources.transaction({
    [crypto.randomUUID()]: { op: 'create', typeName: 'AlmanacSettings', nodeId, value: { hemisphere } },
  });
}
