import type { Archetype, Season, Stage } from './ontology';

/** The four seasons, in the order the year turns. */
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

/** The gentle cycle, in the order it goes round. */
export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

/** The eight archetypes. */
export const ARCHETYPES: Archetype[] = ['dream', 'grow', 'drift', 'roam', 'gather', 'celebrate', 'explore', 'rest'];

const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

const ARCHETYPE_LABEL: Record<Archetype, string> = {
  dream: 'Dream',
  grow: 'Grow',
  drift: 'Drift',
  roam: 'Roam',
  gather: 'Gather',
  celebrate: 'Celebrate',
  explore: 'Explore',
  rest: 'Rest',
};

export const seasonLabel = (s: Season | undefined) => (s ? SEASON_LABEL[s] ?? s : '');
export const stageLabel = (s: Stage | undefined) => (s ? STAGE_LABEL[s] ?? s : '');
export const archetypeLabel = (a: Archetype | undefined) => (a ? ARCHETYPE_LABEL[a] ?? a : '');

/** An entry's colour follows its season. */
export const seasonTint: Record<Season, string> = {
  spring: 'bg-spring/15 border-spring/40',
  summer: 'bg-summer/20 border-summer/50',
  autumn: 'bg-autumn/15 border-autumn/40',
  winter: 'bg-winter/15 border-winter/40',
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

/** A day as a person reads it, or an empty string for nothing usable. */
export function formatDay(d: Date | string | undefined): string {
  if (!d) return '';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** The value a date input wants, `YYYY-MM-DD`, or an empty string. */
export function toDateInput(d: Date | string | undefined): string {
  if (!d) return '';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** A date input's value as a Date at midday, so no timezone nudges it a day either way. */
export function fromDateInput(v: string): Date | undefined {
  if (!v) return undefined;
  const date = new Date(`${v}T12:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
