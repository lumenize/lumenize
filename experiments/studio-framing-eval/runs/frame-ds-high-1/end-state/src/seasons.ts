/** The app's own names for the ontology's inline unions. */
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Move = { stage: Stage; at: Date };
export type Hemisphere = 'north' | 'south';

export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

/** A gentle line under the stage's name, in the notebook's own words. */
export const STAGE_HINT: Record<Stage, string> = {
  imagining: 'A few words, a photo if one found you, and the season it belongs to.',
  learning: 'Where it came from, and what you want to try.',
  preparing: 'The recipe itself, and the little plan around it.',
  remembering: 'After the day — photos, and what you would do differently.',
  reflecting: 'A season later — what it meant.',
};

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** Each entry's colour follows its season. */
export const SEASON_STYLE: Record<Season, { chip: string; edge: string; wash: string }> = {
  spring: { chip: 'bg-spring text-base-100', edge: 'border-spring', wash: 'bg-spring/10' },
  summer: { chip: 'bg-summer text-base-100', edge: 'border-summer', wash: 'bg-summer/10' },
  autumn: { chip: 'bg-autumn text-base-100', edge: 'border-autumn', wash: 'bg-autumn/10' },
  winter: { chip: 'bg-winter text-base-100', edge: 'border-winter', wash: 'bg-winter/10' },
};

/** The next stage round the circle. After reflecting comes imagining again. */
export function nextStage(stage: Stage): Stage {
  return STAGES[(STAGES.indexOf(stage) + 1) % STAGES.length];
}

/** Which season a day falls in, for the hemisphere the person lives in. */
export function seasonOn(date: Date, hemisphere: Hemisphere): Season {
  const m = date.getMonth();
  const north: Season =
    m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
  if (hemisphere === 'north') return north;
  return ({ spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' } as const)[north];
}

export function previousSeason(season: Season): Season {
  return ({ spring: 'winter', summer: 'spring', autumn: 'summer', winter: 'autumn' } as const)[season];
}

/** "First time round", "Second time round" — the cycle is a circle, not a set of steps to finish. */
export function roundName(n: number): string {
  const words = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];
  return n <= words.length ? `${words[n - 1]} time round` : `Time round ${n}`;
}

export function longDate(d: Date | string): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

export function monthOf(d: Date | string): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'long' });
}

const HEMISPHERE_KEY = 'gigi-kaizen.hemisphere';

export function readHemisphere(): Hemisphere {
  try {
    return localStorage.getItem(HEMISPHERE_KEY) === 'south' ? 'south' : 'north';
  } catch {
    return 'north';
  }
}

export function writeHemisphere(h: Hemisphere): void {
  try {
    localStorage.setItem(HEMISPHERE_KEY, h);
  } catch {
    /* a device that keeps no settings */
  }
}
