/**
 * types.d.ts — Gigi Kaizen's data model: a personal seasonal almanac.
 *
 * An entry is one thing kept and tended over time. Recipe is the first kind, built
 * all the way through the cycle; Plant, Adventure and Memory come later as types of
 * their own. Every entry remembers who wrote it and where it came from, because one
 * day an almanac is passed down and a recipe travels with its story.
 */

/** @title Season */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** @title Stage */
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

/** @title Recipe */
export interface Recipe {
  /** @title Title */
  title: string;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /** @title Season */
  season: Season;

  /** @title Stage */
  stage: Stage;

  /**
   * @title Journey
   * @description Every stage this recipe has rested in, and the season it was in then.
   */
  journey: { stage: Stage; season: Season }[];

  /** @title Written by */
  writtenBy?: string;

  /**
   * @title From whom
   * @description The person the recipe really comes from — Grandma, an aunt, a friend.
   */
  fromWhom?: string;

  /** @title Where it came from */
  cameFrom?: string;
}
