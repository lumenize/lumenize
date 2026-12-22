/**
 * Gigi Kaizen — a personal seasonal almanac. The first piece is recipes, each moving
 * through imagine → learn → prepare → remember → reflect. Each person's almanac is a
 * node of its own under the `almanacs` node (see index.ts); who may see it lives in the
 * org tree, never here.
 */

/** The four seasons, going by the date and the almanac's hemisphere. */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** The five stages an entry moves through, in order. */
export type Stage = 'imagine' | 'learn' | 'prepare' | 'remember' | 'reflect';

/**
 * @title Almanac
 * @description One person's almanac and its settings. One per person's node.
 */
export interface Almanac {
  /** @title Title */
  title: string;
  /**
   * @title Hemisphere
   * @description Decides which months each season covers.
   */
  hemisphere: 'northern' | 'southern';
}

/**
 * @title Recipe
 * @description A recipe entry for one season of one year. Going round again makes a new
 * entry that points back at last year's, so the row of years stays as it was.
 */
export interface Recipe {
  /** @title Title */
  title: string;
  /** @title Season */
  season: Season;
  /** @title Year */
  year: number;
  /** @title Stage */
  stage: Stage;
  /**
   * @title Stage history
   * @description When the entry moved into each stage, oldest first (ISO timestamps).
   */
  stageLog: { stage: Stage; at: string }[];

  /**
   * @title Written by
   * @description Who wrote it, kept as written so it travels with the entry when handed down.
   */
  writtenBy: string;
  /**
   * @title Where it came from
   * @description e.g. "Grandma's kitchen, from her blue notebook".
   */
  cameFrom?: string;
  /** @title Last year's entry */
  previousYear?: Recipe;
  /**
   * @title Started from template
   * @description The name of the app's curated template this recipe was first copied from,
   * kept as it was then. The recipe itself is the person's own copy to change freely.
   */
  fromTemplate?: string;

  /**
   * @title The occasion
   * @longform
   */
  occasion?: string;
  /**
   * @title Tips and learning
   * @longform
   */
  tips?: string;
  /**
   * @title The recipe
   * @longform
   */
  recipe?: string;
  /** @title Shopping list */
  shoppingList: { text: string; done: boolean }[];
  /** @title Who to invite */
  guests: string[];
  /**
   * @title Setting the table
   * @longform
   */
  tableSetting?: string;
  /** @title Photos */
  photos: _File[];
  /**
   * @title How it went
   * @longform
   */
  memories?: string;
  /**
   * @title What I'd do differently
   * @longform
   */
  differently?: string;
  /**
   * @title Reflection
   * @longform
   */
  reflection?: string;
}
