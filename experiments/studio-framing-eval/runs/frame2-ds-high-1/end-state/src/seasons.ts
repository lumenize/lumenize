/**
 * seasons.ts — the almanac's vocabulary: the four seasons, the eight archetypes,
 * the five stages of the circle, and the small date helpers the views share.
 *
 * Every function here is total: given something it cannot use it answers `null`
 * (or an empty string) and never throws, so a template or a computed may call it
 * with whatever a person typed.
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Hemisphere = 'northern' | 'southern';
export type Archetype = 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

export const ARCHETYPES: { id: Archetype; label: string }[] = [
  { id: 'dream', label: 'Dream' },
  { id: 'grow', label: 'Grow' },
  { id: 'drift', label: 'Drift' },
  { id: 'roam', label: 'Roam' },
  { id: 'gather', label: 'Gather' },
  { id: 'celebrate', label: 'Celebrate' },
  { id: 'explore', label: 'Explore' },
  { id: 'rest', label: 'Rest' },
];

export const STAGES: { id: Stage; label: string; blurb: string }[] = [
  { id: 'imagining', label: 'Imagining', blurb: 'Turning it over in your mind.' },
  { id: 'learning', label: 'Learning', blurb: 'Reading, asking, finding out how.' },
  { id: 'preparing', label: 'Preparing', blurb: 'Getting ready for the day.' },
  { id: 'remembering', label: 'Remembering', blurb: 'Looking back on how it went.' },
  { id: 'reflecting', label: 'Reflecting', blurb: 'What you would do differently.' },
];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** The seasons in the order a year turns through them. */
export const SEASON_ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];

/** A season's name in a deeper tone of its own colour, for a heading. */
export const SEASON_TEXT: Record<Season, string> = {
  spring: 'text-spring-ink',
  summer: 'text-summer-ink',
  autumn: 'text-autumn-ink',
  winter: 'text-winter-ink',
};

/** A soft rule in the season's colour, drawn beside its heading. */
export const SEASON_RULE: Record<Season, string> = {
  spring: 'bg-spring/60',
  summer: 'bg-summer/60',
  autumn: 'bg-autumn/60',
  winter: 'bg-winter/60',
};

/** The soft wash an entry's card takes from its season. */
export const SEASON_TINT: Record<Season, string> = {
  spring: 'bg-spring/30',
  summer: 'bg-summer/30',
  autumn: 'bg-autumn/30',
  winter: 'bg-winter/30',
};

/** The edge an entry's card takes from its season. */
export const SEASON_BORDER: Record<Season, string> = {
  spring: 'border-spring',
  summer: 'border-summer',
  autumn: 'border-autumn',
  winter: 'border-winter',
};

/** A small dot in the season's colour. */
export const SEASON_DOT: Record<Season, string> = {
  spring: 'bg-spring',
  summer: 'bg-summer',
  autumn: 'bg-autumn',
  winter: 'bg-winter',
};

export function archetypeLabel(id: unknown): string {
  return ARCHETYPES.find((a) => a.id === id)?.label ?? '';
}

export function stageLabel(id: unknown): string {
  return STAGES.find((s) => s.id === id)?.label ?? '';
}

export function stageBlurb(id: unknown): string {
  return STAGES.find((s) => s.id === id)?.blurb ?? '';
}

/** A stored day, or anything that might be one, as a Date — or null. */
export function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * The season a day falls in, for a hemisphere. A stored day is a moment at UTC
 * midnight, so its month is read in UTC and never drifts with the reader's clock.
 */
export function seasonOf(day: unknown, hemisphere: Hemisphere): Season | null {
  const d = toDate(day);
  if (!d) return null;
  const m = d.getUTCMonth(); // 0 = January
  const northern: Season =
    m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
  if (hemisphere === 'northern') return northern;
  return northern === 'spring' ? 'autumn' : northern === 'autumn' ? 'spring' : northern === 'summer' ? 'winter' : 'summer';
}

/**
 * The season we are in right now, for a hemisphere. Today is read on the
 * reader's own clock, then handed to `seasonOf` as a day at UTC midnight so it
 * is read the same way a stored day is.
 */
export function seasonNow(hemisphere: Hemisphere): Season {
  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  return seasonOf(today, hemisphere) ?? 'winter';
}

/** "15 November 2026" — a stored day, read in UTC. */
export function formatDay(day: unknown): string {
  const d = toDate(day);
  if (!d) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

/** "15 Nov 2026" — a moment something happened, read on the reader's own clock. */
export function formatMoment(at: unknown): string {
  const d = toDate(at);
  if (!d) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

/** A stored day as the `YYYY-MM-DD` an `<input type="date">` wants. */
export function toDateInput(day: unknown): string {
  const d = toDate(day);
  if (!d) return '';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/** Today, on the reader's own clock, as `YYYY-MM-DD`. */
export function todayInput(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dd}`;
}

/** Drops keys whose value is `undefined`, so an absent field is left out of a write. */
export function withoutUndefined(source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** A `YYYY-MM-DD` from a date input as a stored day (UTC midnight), or null. */
export function fromDateInput(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(date.getTime()) ? null : date;
}
