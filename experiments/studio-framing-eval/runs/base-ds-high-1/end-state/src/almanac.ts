import type { Entry } from './ontology';

export type Season = Entry['season'];
export type Stage = Entry['stage'];

/** The year is the frame: the four seasons, in the order they come round. */
export const SEASONS: ReadonlyArray<{ key: Season; label: string; blurb: string }> = [
  { key: 'spring', label: 'Spring', blurb: 'things beginning' },
  { key: 'summer', label: 'Summer', blurb: 'things in their fullness' },
  { key: 'autumn', label: 'Autumn', blurb: 'things gathered in' },
  { key: 'winter', label: 'Winter', blurb: 'things kept quietly' },
];

/** The five places an entry can rest. Not a ladder — just places. */
export const STAGES: ReadonlyArray<{ key: Stage; label: string; blurb: string }> = [
  { key: 'imagining', label: 'Imagining', blurb: 'turning it over in your mind' },
  { key: 'learning', label: 'Learning', blurb: 'finding out how it goes' },
  { key: 'preparing', label: 'Preparing', blurb: 'gathering what it needs' },
  { key: 'remembering', label: 'Remembering', blurb: 'keeping how it went' },
  { key: 'reflecting', label: 'Reflecting', blurb: 'looking back on it kindly' },
];

/**
 * Each season's gentle tint, as classes built from the theme's own season tokens
 * (`--color-spring` and friends in `src/style.css`). `card` washes a whole card,
 * `dot` is the stronger shade for a small mark beside a heading.
 */
export const SEASON_TINT: Readonly<Record<Season, { card: string; dot: string }>> = {
  spring: { card: 'bg-spring border-spring-line', dot: 'bg-spring-line' },
  summer: { card: 'bg-summer border-summer-line', dot: 'bg-summer-line' },
  autumn: { card: 'bg-autumn border-autumn-line', dot: 'bg-autumn-line' },
  winter: { card: 'bg-winter border-winter-line', dot: 'bg-winter-line' },
};

export function seasonLabel(key: string | undefined): string {
  return SEASONS.find((s) => s.key === key)?.label ?? '';
}

export function stageLabel(key: string | undefined): string {
  return STAGES.find((s) => s.key === key)?.label ?? '';
}

export function stageBlurb(key: string | undefined): string {
  return STAGES.find((s) => s.key === key)?.blurb ?? '';
}

/** One place an entry rested, and the day it arrived there — absent when nobody wrote it down. */
export type Move = { stage: Stage; at?: Date };

/**
 * A day written out kindly — "4 April 2026". Answers null for anything it cannot
 * read, so a half-written value never blanks the page.
 */
export function dayLabel(at: unknown): string | null {
  const date = at instanceof Date ? at : typeof at === 'string' ? new Date(at) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Which half of the world the seasons follow. */
export type Hemisphere = 'northern' | 'southern';

/**
 * A gentle first guess for a new entry's season — one click to change. In the
 * southern hemisphere the months turn the other way: December is summer, and
 * every season sits two places round from where it sits in the north.
 */
export function seasonOfToday(hemisphere: Hemisphere = 'northern'): Season {
  const m = new Date().getMonth();
  const north: Season =
    m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
  if (hemisphere === 'northern') return north;
  const i = SEASONS.findIndex((s) => s.key === north);
  return SEASONS[(i + 2) % SEASONS.length].key;
}

/**
 * The year's four seasons, beginning with the one we are in and going round from
 * there — in December: winter, spring, summer, autumn.
 */
export function seasonsFromNow(now: Season = seasonOfToday()): ReadonlyArray<{ key: Season; label: string; blurb: string }> {
  const start = SEASONS.findIndex((s) => s.key === now);
  if (start <= 0) return SEASONS;
  return [...SEASONS.slice(start), ...SEASONS.slice(0, start)];
}
