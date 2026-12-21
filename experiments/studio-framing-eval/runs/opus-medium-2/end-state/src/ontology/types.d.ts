/**
 * types.d.ts — Gigi Kaizen's data model. Each person's almanac lives under a node of
 * their own beneath `almanacs` (see index.ts); who may see it is the org tree's job,
 * never a field here.
 */

/**
 * @title Almanac
 * @description One per person: the almanac's name and which half of the world it is kept in.
 */
export interface Almanac {
  /** @title Name */
  name: string;
  /**
   * @title Hemisphere
   * @description Decides which season a date falls in.
   */
  hemisphere: 'northern' | 'southern';
}

/**
 * @title Recipe
 * @description A recipe moving gently through the cycle, with notes kept for every step.
 */
export interface Recipe {
  /** @title Name */
  title: string;
  /**
   * @title Where it is on the path
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';
  /**
   * @title Year
   * @description The year the season began (a winter running Dec 2025–Feb 2026 is 2025).
   */
  year: number;
  /**
   * @title Written by
   * @description The person who wrote it, kept as written even when the recipe is passed down.
   */
  author: string;
  /**
   * @title Where it came from
   * @description A card in a drawer, a cookbook, a friend, a trip.
   */
  origin?: string;
  /**
   * @title Passed down from
   * @description The recipe this one was copied from, when it was handed down.
   */
  passedDownFrom?: Recipe;
  /** @longform */
  imagining?: string;
  /** @longform */
  learning?: string;
  /** @longform */
  preparing?: string;
  /** @longform */
  remembering?: string;
  /** @longform */
  reflecting?: string;
}
