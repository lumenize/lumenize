/**
 * types.d.ts — the app's data model (ADR-001: types ARE the schema).
 *
 * Gigi Kaizen: a personal seasonal almanac. This first piece holds one kind of
 * entry — a Recipe — moving round the cycle of imagining, learning, preparing,
 * remembering and reflecting, and the Occasion it is prepared for.
 */

/** @title Season */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** @title Stage */
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

/** @title Archetype */
export type Archetype =
  | 'dream'
  | 'grow'
  | 'drift'
  | 'roam'
  | 'gather'
  | 'celebrate'
  | 'explore'
  | 'rest';

/**
 * @title Recipe
 * @description One recipe of the almanac, from the day it is first imagined round the cycle.
 */
export interface Recipe {
  /** @title Title */
  title: string;

  /**
   * @title Stage
   * @description The one stage it is in now. It is only ever in one at a time.
   */
  stage: Stage;

  /**
   * @title Season
   * @description The season the recipe belongs to — a plum galette is a summer thing, even if written down in January.
   */
  season: Season;

  /** @title Main archetype */
  archetype: Archetype;

  /** @title Supporting archetypes */
  supporting?: Archetype[];

  /**
   * @title Written down on
   * @description The day it was first written down, which stays with it however it moves.
   */
  writtenOn: Date;

  /**
   * @title Who wrote it
   * @description Remembered from the first day, so an almanac can one day be passed down.
   */
  authorName?: string;

  /** @title Where it came from */
  source?: string;

  /**
   * @title Imagining
   * @longform
   */
  imagining?: string;

  /**
   * @title Learning
   * @longform
   */
  learning?: string;

  /** @title Saved versions */
  versions?: { label: string; text: string }[];

  /**
   * @title Remembering
   * @longform
   */
  remembering?: string;

  /**
   * @title Reflecting
   * @longform
   */
  reflecting?: string;

  /** @title Photos */
  photos?: _File[];

  /** @title How it has moved */
  history?: { stage: Stage; at: Date }[];
}

/**
 * @title Occasion
 * @description The little plan a recipe is prepared for: the other dishes it points at, the shopping list, who is invited, and how the table will be set.
 */
export interface Occasion {
  /** @title Title */
  title: string;

  /**
   * @title Recipe
   * @index
   */
  recipe: Recipe;

  /** @title The day */
  when?: Date;

  /** @title Other dishes */
  dishes?: Recipe[];

  /** @title Shopping list */
  shoppingList?: { text: string; done?: boolean }[];

  /** @title Who's invited */
  guests?: string[];

  /**
   * @title How the table will be set
   * @longform
   */
  table?: string;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;
}
