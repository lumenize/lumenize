import type { Archetype, Season, Stage } from './ontology';

export type Hemisphere = 'north' | 'south';

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** Each entry's colour follows its season. */
export const SEASON_TEXT: Record<Season, string> = {
  spring: 'text-season-spring',
  summer: 'text-season-summer',
  autumn: 'text-season-autumn',
  winter: 'text-season-winter',
};

export const SEASON_BORDER: Record<Season, string> = {
  spring: 'border-season-spring',
  summer: 'border-season-summer',
  autumn: 'border-season-autumn',
  winter: 'border-season-winter',
};

export const SEASON_SOFT: Record<Season, string> = {
  spring: 'bg-season-spring/10',
  summer: 'bg-season-summer/10',
  autumn: 'bg-season-autumn/10',
  winter: 'bg-season-winter/10',
};

export const SEASON_FILL: Record<Season, string> = {
  spring: 'bg-season-spring text-base-100 border-season-spring',
  summer: 'bg-season-summer text-base-100 border-season-summer',
  autumn: 'bg-season-autumn text-base-100 border-season-autumn',
  winter: 'bg-season-winter text-base-100 border-season-winter',
};

export const ARCHETYPES: Archetype[] = ['dream', 'grow', 'drift', 'roam', 'gather', 'celebrate', 'explore', 'rest'];

export const ARCHETYPE_LABEL: Record<Archetype, string> = {
  dream: 'Dream',
  grow: 'Grow',
  drift: 'Drift',
  roam: 'Roam',
  gather: 'Gather',
  celebrate: 'Celebrate',
  explore: 'Explore',
  rest: 'Rest',
};

export const STAGES: { key: Stage; label: string; hint: string }[] = [
  { key: 'imagining', label: 'Imagining', hint: 'A little dream, and a photo if you have one.' },
  { key: 'learning', label: 'Learning', hint: 'The recipe itself, and what you are finding out about it.' },
  { key: 'preparing', label: 'Preparing', hint: 'A plan for the occasion — the recipe, a shopping list, who is coming.' },
  { key: 'remembering', label: 'Remembering', hint: 'Afterwards: each occasion remembered on its own, with its photos and what you would do differently that time.' },
  { key: 'reflecting', label: 'Reflecting', hint: 'Sitting with it — what it has come to mean.' },
];

export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

export function stageHint(stage: Stage): string {
  return STAGES.find((s) => s.key === stage)?.hint ?? '';
}

/** The four seasons by date. Meteorological seasons, flipped for the southern hemisphere. */
export function seasonOf(date: Date, hemisphere: Hemisphere): Season {
  const d = date instanceof Date ? date : new Date(date as unknown as string);
  if (Number.isNaN(d.getTime())) return 'spring';
  const m = d.getMonth();
  const north: Season =
    m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
  if (hemisphere === 'north') return north;
  const flipped: Record<Season, Season> = {
    spring: 'autumn',
    summer: 'winter',
    autumn: 'spring',
    winter: 'summer',
  };
  return flipped[north];
}

export function currentSeason(hemisphere: Hemisphere): Season {
  return seasonOf(new Date(), hemisphere);
}

/** A day as `YYYY-MM-DD`, for an <input type="date">. */
export function dayInput(date: Date | string | undefined): string {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A day in words, warm and unhurried. */
export function dayWords(date: Date | string | undefined): string {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** A value ready to send: no key holds `undefined`. */
export function clean<T extends Record<string, unknown>>(value: T): T {
  const out: Record<string, unknown> = { ...value };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out as T;
}
