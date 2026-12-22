/**
 * types.d.ts — the app's data model as TypeScript types.
 *
 * Gigi Kaizen keeps recipes, and lets each one move gently round a cycle:
 * imagining → learning → preparing → remembering → reflecting, and round again.
 */

/** The five stages a recipe moves through, round and round. */
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

/** The four seasons, by date. */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** The eight archetypes a recipe can have. */
export type Archetype = 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

/**
 * @title Almanac
 * @description One person's almanac: the recipes they keep, in the order they were added.
 */
export interface Almanac {
  /** @title Recipes */
  recipes: string[];
}

/**
 * @title Recipe
 * @description One recipe, carried round its cycle. It remembers who wrote it and where it came from.
 */
export interface Recipe {
  /** @title Name */
  title: string;

  /** @title Photo */
  photo?: _File;

  /** @title Stage */
  stage: Stage;

  /** @title Season */
  season: Season;

  /** @title Archetype */
  archetype: Archetype;

  /** @title Also */
  supporting?: Archetype[];

  /** @title Serves */
  serves?: string;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /** @title Who wrote it */
  writtenBy?: string;

  /** @title Where it came from */
  cameFrom?: string;

  /** @title Journey */
  journey: { stage: Stage; at: string }[];
}
