/**
 * almanac.ts — the cycle, the four kinds and the seasons, in the app's own words.
 * The unions come from the ontology, so this file and the data model cannot drift.
 */
import type { Entry } from './ontology';

export type Stage = Entry['stage'];
export type Kind = Entry['kind'];
export type Season = Entry['season'];

/** The cycle, in its order. `reflecting` comes round to `imagining` again. */
export const STAGES: { key: Stage; label: string; line: string }[] = [
  { key: 'imagining', label: 'Imagining', line: 'only a thought so far' },
  { key: 'learning', label: 'Learning', line: 'finding out how it goes' },
  { key: 'preparing', label: 'Preparing', line: 'getting ready for it' },
  { key: 'remembering', label: 'Remembering', line: 'it has happened' },
  { key: 'reflecting', label: 'Reflecting', line: 'what it left behind' },
];

export const KINDS: { key: Kind; label: string; plural: string; badge: string }[] = [
  { key: 'recipe', label: 'Recipe', plural: 'Recipes', badge: 'badge-warning' },
  { key: 'plant', label: 'Plant', plural: 'Plants', badge: 'badge-success' },
  { key: 'adventure', label: 'Adventure', plural: 'Adventures', badge: 'badge-primary' },
  { key: 'memory', label: 'Memory', plural: 'Memories', badge: 'badge-info' },
];

/**
 * The notebooks open for now. Recipes are being taken all the way round the cycle
 * first; the other three are tucked away, and nothing written in them is lost — it
 * comes back when they are let out again.
 */
export const ACTIVE_KINDS: Kind[] = ['recipe'];
export const TUCKED_KINDS: Kind[] = ['plant', 'adventure', 'memory'];

export const SEASONS: { key: Season; label: string }[] = [
  { key: 'spring', label: 'Spring' },
  { key: 'summer', label: 'Summer' },
  { key: 'autumn', label: 'Autumn' },
  { key: 'winter', label: 'Winter' },
];

/** Where a thing goes when it moves along. The cycle closes: reflecting → imagining. */
export const NEXT_STAGE: Record<Stage, Stage> = {
  imagining: 'learning',
  learning: 'preparing',
  preparing: 'remembering',
  remembering: 'reflecting',
  reflecting: 'imagining',
};

export const stageLabel = (stage: Stage): string => STAGES.find((s) => s.key === stage)?.label ?? stage;
export const kindLabel = (kind: Kind): string => KINDS.find((k) => k.key === kind)?.label ?? kind;
export const kindBadge = (kind: Kind): string => KINDS.find((k) => k.key === kind)?.badge ?? 'badge-ghost';
export const seasonLabel = (season: Season): string => SEASONS.find((s) => s.key === season)?.label ?? season;

/** The season we are in, from the month — what a new entry starts as. */
export function currentSeason(): Season {
  const month = new Date().getMonth();
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}
