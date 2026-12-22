/**
 * The almanac's own vocabulary: the four seasons and the five stages of the circle.
 * Every colour a recipe wears comes from here, so a recipe's colour follows its season.
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

export interface SeasonInfo {
  id: Season;
  label: string;
  /** The card's tint, so a recipe's colour follows its season. */
  card: string;
  /** A chip in the season's colour. */
  chip: string;
  /** A solid strip or dot in the season's colour. */
  dot: string;
}

export const SEASON_ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON: Record<Season, SeasonInfo> = {
  spring: {
    id: 'spring',
    label: 'Spring',
    card: 'bg-spring/10 border-spring/25',
    chip: 'bg-spring/15 text-spring border-spring/40',
    dot: 'bg-spring',
  },
  summer: {
    id: 'summer',
    label: 'Summer',
    card: 'bg-summer/10 border-summer/25',
    chip: 'bg-summer/15 text-summer border-summer/40',
    dot: 'bg-summer',
  },
  autumn: {
    id: 'autumn',
    label: 'Autumn',
    card: 'bg-autumn/10 border-autumn/25',
    chip: 'bg-autumn/15 text-autumn border-autumn/40',
    dot: 'bg-autumn',
  },
  winter: {
    id: 'winter',
    label: 'Winter',
    card: 'bg-winter/10 border-winter/25',
    chip: 'bg-winter/15 text-winter border-winter/40',
    dot: 'bg-winter',
  },
};

export interface StageInfo {
  id: Stage;
  /** The plain word a person reads. The stored id keeps its "-ing" form, so nothing
   * already written down has to change. */
  label: string;
  blurb: string;
  /** The gentle question the notes box asks at this stage. */
  prompt: string;
}

export const STAGE_ORDER: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

export const STAGE: Record<Stage, StageInfo> = {
  imagining: {
    id: 'imagining',
    label: 'Imagine',
    blurb: 'A thought, not yet made.',
    prompt: 'What are you picturing?',
  },
  learning: {
    id: 'learning',
    label: 'Learn',
    blurb: 'Reading, asking, jotting.',
    prompt: 'What have you learned so far?',
  },
  preparing: {
    id: 'preparing',
    label: 'Prepare',
    blurb: 'When, what to buy, who is coming.',
    prompt: 'When, what to buy, who is coming?',
  },
  remembering: {
    id: 'remembering',
    label: 'Remember',
    blurb: 'How it went.',
    prompt: 'How did it go?',
  },
  reflecting: {
    id: 'reflecting',
    label: 'Reflect',
    blurb: 'What you would change.',
    prompt: 'What would you change?',
  },
};

/** The next stage round the circle. Reflecting leads back to imagining. */
export function nextStage(stage: Stage): Stage {
  const i = STAGE_ORDER.indexOf(stage);
  return STAGE_ORDER[(i + 1) % STAGE_ORDER.length] ?? 'imagining';
}

/** A date as words, or nothing at all when it cannot be read. Never throws. */
export function formatDate(d: Date | string | undefined): string {
  if (!d) return '';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
