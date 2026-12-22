/**
 * types.d.ts — the app's data model. Gigi Kaizen, a personal seasonal almanac.
 *
 * Piece one: a recipe, and its cycle. A recipe remembers who wrote it down and
 * where it came from, carries its season and its archetypes, and moves gently
 * through imagining → learning → preparing → remembering → reflecting, round
 * again season after season.
 */

/** The season a recipe belongs to. Its colour follows this. */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** The eight archetypes a recipe may have: one main one, and a few supporting ones. */
export type Archetype = 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

/** Where a recipe is in its cycle. It is only ever in one stage at a time. */
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

/** @title Recipe */
export interface Recipe {
  /** @title Title */
  title: string;

  /**
   * @title Photo
   * @description A photo is always welcome, and never required.
   */
  photo?: _File;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * @title Written by
   * @description Whose hands wrote it down — "Grandma Rose", or your own name.
   */
  author?: string;

  /**
   * @title Where it came from
   * @description A few words: a person, a cookbook, a website, a place.
   */
  from?: string;

  /**
   * @title More about where it came from
   * @longform
   */
  fromNote?: string;

  /** @title Season */
  season: Season;

  /** @title Archetype */
  archetype: Archetype;

  /** @title Supporting archetypes */
  supporting?: Archetype[];

  /** @title Stage */
  stage: Stage;

  /**
   * @title Its history
   * @description Every stage it has entered, oldest first — the first is when it was written down.
   */
  moves: {
    /** @title Stage */
    stage: Stage;
    /** @title When */
    at: Date;
  }[];
}
