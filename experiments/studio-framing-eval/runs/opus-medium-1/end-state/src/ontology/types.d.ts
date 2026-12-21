/**
 * types.d.ts — Gigi Kaizen's data model. Each person's almanac is a node of the org
 * tree (see docs/permissions.md); a Recipe lives under its keeper's almanac node.
 * Recipes come first; plants, adventures and memories will follow the same cycle.
 */

/**
 * @title Almanac settings
 * @description How one almanac keeps time. One per almanac, living under the almanac's
 * node, so it travels with the almanac; found by querying that node.
 */
export interface AlmanacSettings {
  /**
   * @title Half of the world
   * @description Which hemisphere's seasons the almanac follows. Absent means northern.
   */
  hemisphere: 'northern' | 'southern';
}

/**
 * @title Recipe
 * @description One recipe in a person's almanac. It is in exactly one stage of the
 * cycle at a time, and goes round again after reflecting, like the same pie next autumn.
 */
export interface Recipe {
  /** @title Name */
  title: string;

  /**
   * @title Ingredients
   * @longform
   */
  ingredients?: string;

  /**
   * @title Method
   * @longform
   */
  method?: string;

  /**
   * @title Stage
   * @description Where the recipe rests in the cycle right now.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title History
   * @description Every time the recipe arrived in a stage, oldest first, each with a
   * little note for that stage. The last one is the stage it is in now.
   */
  history: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    arrivedAt: Date;
    note?: string;
  }[];

  /**
   * @title Seasons
   * @description The seasons the recipe belongs to, like gingerbread to winter. It may
   * belong to several, or to none. Read against the almanac's own half of the world.
   */
  seasons?: ('spring' | 'summer' | 'autumn' | 'winter')[];

  /**
   * @title Written by
   * @description Who wrote the recipe, by name, so it keeps its author when passed down.
   */
  writtenBy: string;

  /**
   * @title Where it came from
   * @description A cookbook, a person's kitchen, a recipe card, a trip.
   */
  cameFrom?: string;
}
