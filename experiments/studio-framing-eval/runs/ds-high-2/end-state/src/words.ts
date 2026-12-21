/**
 * The words the app puts on screen for the stages, the seasons and the kinds.
 *
 * The stored values are the ontology's own (`imagining`, `spring`, `recipe`); the
 * words here are what a person reads. Keeping them in one place means a change of
 * wording is one edit, and nothing already kept has to be rewritten.
 */

export const STAGES = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'] as const;
export type Stage = (typeof STAGES)[number];

/** One calm word each — "Imagine", never "Imagining", which reads like work in progress. */
export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagine',
  learning: 'Learn',
  preparing: 'Prepare',
  remembering: 'Remember',
  reflecting: 'Reflect',
};

export const STAGE_HINT: Record<Stage, string> = {
  imagining: 'Ideas that have caught your eye',
  learning: 'Things you are finding out about',
  preparing: 'Getting ready, slowly',
  remembering: 'Kept for the pleasure of it',
  reflecting: 'Looking back over what it meant',
};

export const KINDS = ['recipe', 'plant', 'adventure', 'memory'] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_LABEL: Record<Kind, string> = {
  recipe: 'Recipe',
  plant: 'Plant',
  adventure: 'Adventure',
  memory: 'Memory',
};

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};
