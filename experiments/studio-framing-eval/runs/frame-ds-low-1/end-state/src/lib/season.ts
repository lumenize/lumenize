/**
 * The year's turning, and the gentle cycle a thing rests in.
 * Pure helpers — no store, no data. The season is the clock, not the day or the hour.
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
export type Hemisphere = 'northern' | 'southern';

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

export const seasonLabel: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

export const stageLabel: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

/** A few warm words for what resting in each part of the cycle means. Never a stage to complete. */
export const stageNote: Record<Stage, string> = {
  imagining: 'A wish, and why it came to you.',
  learning: 'Finding out how it is done.',
  preparing: 'Getting ready for it.',
  remembering: 'How it went, and what you would do differently.',
  reflecting: 'What it taught you, as the year turns.',
};

/** Each entry's colour follows its season. */
export const seasonTint: Record<Season, string> = {
  spring: 'bg-spring/10 border-spring/50',
  summer: 'bg-summer/10 border-summer/50',
  autumn: 'bg-autumn/10 border-autumn/50',
  winter: 'bg-winter/10 border-winter/50',
};

export const seasonDot: Record<Season, string> = {
  spring: 'bg-spring',
  summer: 'bg-summer',
  autumn: 'bg-autumn',
  winter: 'bg-winter',
};

export const seasonText: Record<Season, string> = {
  spring: 'text-spring',
  summer: 'text-summer',
  autumn: 'text-autumn',
  winter: 'text-winter',
};

/** Never throws on a value the data does not hold. */
export function seasonName(s: string): string {
  return seasonLabel[s as Season] ?? s;
}

export function stageName(s: string): string {
  return stageLabel[s as Stage] ?? s;
}

export function stageNoteOf(s: string): string {
  return stageNote[s as Stage] ?? '';
}

export function isSeason(s: string): s is Season {
  return (SEASONS as string[]).includes(s);
}

export function isStage(s: string): s is Stage {
  return (STAGES as string[]).includes(s);
}

/** The four seasons by date (meteorological), flipped for the southern hemisphere. */
export function seasonOf(date: Date, hemisphere: Hemisphere): Season {
  const m = date.getMonth();
  const north: Season =
    m >= 2 && m <= 4 ? 'spring'
    : m >= 5 && m <= 7 ? 'summer'
    : m >= 8 && m <= 10 ? 'autumn'
    : 'winter';
  if (hemisphere !== 'southern') return north;
  const flip: Record<Season, Season> = {
    spring: 'autumn',
    summer: 'winter',
    autumn: 'spring',
    winter: 'summer',
  };
  return flip[north];
}

/** A day written the way you would write it in the margin. Empty for a moment it cannot read. */
export function formatDay(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
