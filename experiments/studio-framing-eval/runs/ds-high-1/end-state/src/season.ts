/**
 * season.ts — the calendar's four seasons, read from a day and a hemisphere.
 *
 * Nothing here is stored: an entry keeps the day it belongs to, and the season is
 * worked out from that day and the hemisphere the almanac keeps. So a memory of
 * last October is an autumn memory in the north, whichever season it is read in.
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Hemisphere = 'north' | 'south';

/** The northern half's seasons by month, January first. */
const NORTHERN: Season[] = [
  'winter', 'winter',                      // January, February
  'spring', 'spring', 'spring',            // March, April, May
  'summer', 'summer', 'summer',            // June, July, August
  'autumn', 'autumn', 'autumn',            // September, October, November
  'winter',                                // December
];

const OPPOSITE: Record<Season, Season> = {
  spring: 'autumn',
  summer: 'winter',
  autumn: 'spring',
  winter: 'summer',
};

/** The season a day falls in, by the calendar and the hemisphere the almanac keeps. */
export function seasonOf(date: Date, hemisphere: Hemisphere): Season {
  const north = NORTHERN[date.getMonth()];
  return hemisphere === 'south' ? OPPOSITE[north] : north;
}

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/**
 * The whole page carries its season: a wash of colour for the paper, and a deeper
 * tone for the edge and the season label. Written out in full, here in one place,
 * so Tailwind sees every class name and every page dresses the same way.
 */
export const SEASON_CARD: Record<Season, string> = {
  spring: 'bg-spring border-spring-edge',
  summer: 'bg-summer border-summer-edge',
  autumn: 'bg-autumn border-autumn-edge',
  winter: 'bg-winter border-winter-edge',
};

export const SEASON_BADGE: Record<Season, string> = {
  spring: 'bg-spring-edge text-base-100',
  summer: 'bg-summer-edge text-base-100',
  autumn: 'bg-autumn-edge text-base-100',
  winter: 'bg-winter-edge text-base-100',
};

export const KINDS = ['recipe', 'plant', 'adventure', 'memory'] as const;

export const KIND_LABEL: Record<string, string> = {
  recipe: 'Recipe',
  plant: 'Plant',
  adventure: 'Adventure',
  memory: 'Memory',
};

export const STAGES = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'] as const;

export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<string, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** A day as a month and a year — "October 2024" — for a quiet line of history. */
export function monthYear(date: Date): string {
  return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A stored day as a Date, whichever way it came back across the wire. */
export function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

/** A day as the value an <input type="date"> takes, in the reader's own time zone. */
export function toDateInput(date?: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day an <input type="date"> gave, at midday so no time zone can move it. */
export function fromDateInput(text: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** Today, at midday, so no time zone can move it to another day. */
export function today(): Date {
  return fromDateInput(toDateInput(new Date())) ?? new Date();
}
