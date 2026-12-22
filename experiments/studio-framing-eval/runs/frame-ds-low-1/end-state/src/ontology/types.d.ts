/**
 * types.d.ts — Gigi Kaizen's data model.
 *
 * A personal seasonal almanac. Each person keeps one `Almanac` of their own, and
 * every `Recipe` they write down belongs to a season and rests in one part of the
 * gentle cycle. Nothing here is ever finished or overdue.
 */

/** @title Recipe */
export interface Recipe {
  /** @title Title */
  title: string;
  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';
  /** @title Part of the cycle */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
  /** @title Ingredients */
  ingredients?: string;
  /** @title How to make it */
  method?: string;
  /** @title The story of where it came from */
  story?: string;
  /** @title Photos */
  photos?: _File[];
  /** @title Who wrote it */
  writtenBy?: string;
  /** @title Where it came from */
  cameFrom?: string;
  /** @title The turning of the cycle */
  trail?: { stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting'; at: string }[];
}

/** @title Almanac */
export interface Almanac {
  /** @title Hemisphere */
  hemisphere: 'northern' | 'southern';
  /** @title Recipes */
  recipes: string[];
}
