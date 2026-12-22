import type { Archetype, Season, Stage } from './ontology';

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];
export const ARCHETYPES: Archetype[] = ['dream', 'grow', 'drift', 'roam', 'gather', 'celebrate', 'explore', 'rest'];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** The full class strings are written out so Tailwind finds them when it scans this file. */
export const SEASON_BAND: Record<Season, string> = {
  spring: 'bg-spring',
  summer: 'bg-summer',
  autumn: 'bg-autumn',
  winter: 'bg-winter',
};

export const SEASON_SOFT: Record<Season, string> = {
  spring: 'bg-spring/25',
  summer: 'bg-summer/30',
  autumn: 'bg-autumn/25',
  winter: 'bg-winter/25',
};

export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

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

/** The stage that follows this one, going round and round. */
export function nextStage(stage: string): Stage {
  const i = STAGES.indexOf(stage as Stage);
  return STAGES[(i + 1) % STAGES.length];
}

/** A date as a person would say it, or null for anything unusable. */
export function prettyDate(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
