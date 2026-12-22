import type { Season, Stage } from './ontology';

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter',
};

/** Each season's colour, from the theme (`--color-<season>` in style.css). Full class names, so Tailwind sees them. */
export const SEASON_CARD: Record<Season, string> = {
  spring: 'bg-spring/15 border-spring',
  summer: 'bg-summer/20 border-summer',
  autumn: 'bg-autumn/15 border-autumn',
  winter: 'bg-winter/15 border-winter',
};
export const SEASON_BORDER: Record<Season, string> = {
  spring: 'border-spring', summer: 'border-summer', autumn: 'border-autumn', winter: 'border-winter',
};
export const SEASON_TEXT: Record<Season, string> = {
  spring: 'text-spring', summer: 'text-summer', autumn: 'text-autumn', winter: 'text-winter',
};
export const SEASON_BG: Record<Season, string> = {
  spring: 'bg-spring', summer: 'bg-summer', autumn: 'bg-autumn', winter: 'bg-winter',
};

export const STAGES: Stage[] = ['imagine', 'learn', 'prepare', 'remember', 'reflect'];
export const STAGE_LABEL: Record<Stage, string> = {
  imagine: 'Imagine', learn: 'Learn', prepare: 'Prepare', remember: 'Remember', reflect: 'Reflect',
};
export const STAGE_HINT: Record<Stage, string> = {
  imagine: 'Dream it up: the occasion, the people, the feeling.',
  learn: 'Gather tips, ask the family, find where to begin.',
  prepare: 'A little plan: the recipe, the shopping, the guests, the table.',
  remember: 'Photos, how it went, what you would change.',
  reflect: 'Sit with it. When the season comes round, begin again.',
};

/** The season a date falls in, by month, flipped for the southern hemisphere. */
export function seasonOf(date: Date, hemisphere: 'northern' | 'southern'): Season {
  const m = date.getMonth(); // 0 = January
  const northern: Season = m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
  if (hemisphere === 'northern') return northern;
  const flip: Record<Season, Season> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };
  return flip[northern];
}

/** The seasons in order, starting from the one given. */
export function seasonsFrom(start: Season): Season[] {
  const i = SEASONS.indexOf(start);
  return [...SEASONS.slice(i), ...SEASONS.slice(0, i)];
}

export function formatDay(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
