/**
 * almanac.ts — the small vocabulary the views share: the five stages, the four
 * seasons, their colours, and the calendar arithmetic that turns a date into a season.
 */
import type { Season, Stage } from './ontology';

export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** Each entry's colour follows its season. The classes live in src/style.css's @theme block. */
export const SEASON_BG: Record<Season, string> = {
  spring: 'bg-spring',
  summer: 'bg-summer',
  autumn: 'bg-autumn',
  winter: 'bg-winter',
};

export function nextStage(stage: Stage): Stage {
  const i = STAGES.indexOf(stage);
  return STAGES[(i + 1) % STAGES.length] ?? 'imagining';
}

export function prevStage(stage: Stage): Stage {
  const i = STAGES.indexOf(stage);
  return STAGES[(i - 1 + STAGES.length) % STAGES.length] ?? 'imagining';
}

/** The season the calendar is in right now, in the hemisphere the person lives in. */
export function currentSeason(hemisphere: 'northern' | 'southern'): Season {
  const month = new Date().getMonth(); // 0 = January
  const north: Season =
    month >= 2 && month <= 4 ? 'spring'
    : month >= 5 && month <= 7 ? 'summer'
    : month >= 8 && month <= 10 ? 'autumn'
    : 'winter';
  if (hemisphere !== 'southern') return north;
  const flipped: Record<Season, Season> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };
  return flipped[north];
}

/** A day written the way a notebook would write it. Never throws on a value it cannot use. */
export function formatDay(at: Date | string | undefined): string {
  if (!at) return '';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
