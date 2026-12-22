/**
 * types.d.ts — the app's data model (types ARE the schema).
 *
 * Gigi Kaizen is a personal seasonal almanac. Each person keeps their own almanac,
 * and every entry in it moves gently round a five-stage circle, season by season.
 */

/** @title Stage */
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

/** @title Season */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/**
 * @title Almanac
 * @description One person's almanac: the entries they keep, and the hemisphere they live in.
 */
export interface Almanac {
  /**
   * @title Entries
   * @description The recipes this person has written down, in the order they were added.
   */
  entries: Recipe[];
  /**
   * @title Hemisphere
   * @description Which half of the world this person lives in, so the seasons fall right.
   */
  hemisphere?: 'northern' | 'southern';
}

/**
 * @title Recipe
 * @description One recipe going gently round the circle. It remembers who wrote it and where it came from.
 */
export interface Recipe {
  /** @title Title */
  title: string;
  /**
   * @title Stage
   * @description Which stage of the circle it is in now. Only ever one at a time.
   */
  stage: Stage;
  /**
   * @title Where it has been
   * @description Every stage it has moved into, and when. The circle turns both ways.
   */
  history: { stage: Stage; at: Date }[];
  /**
   * @title Written by
   * @description Who wrote this down — a name, in their own words.
   */
  writtenBy: string;
  /**
   * @title Where it came from
   * @description A person, a cookbook, a website, a little café on a trip — just words.
   */
  cameFrom?: string;
  /**
   * @title Season
   * @description The season this recipe belongs to — plums are late summer.
   */
  season: Season;
  /** @title Ingredients */
  ingredients: string[];
  /**
   * @title Method
   * @longform
   */
  method: string;
  /**
   * @title Photo
   * @description Invited, never required.
   */
  photo?: _File;
}
