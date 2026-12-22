/**
 * types.d.ts — the app's data model.
 *
 * Gigi Kaizen: a personal seasonal almanac. A recipe moves gently round a circle —
 * imagining, learning, preparing, remembering, reflecting — and comes round again
 * next season.
 *
 * A plan is part of its recipe, not a thing of its own: it is an inline object inside
 * `Recipe.plans`, so it is written out here rather than declared as an interface.
 * Each occasion is remembered on its own — its photos, and what I would do differently
 * that time — so those fields live on the plan, not on the recipe.
 */

/**
 * @title Season
 * @description One of the four seasons, by date.
 */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/**
 * @title Spirit
 * @description The eight archetypes that give an entry its spirit.
 */
export type Archetype = 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

/**
 * @title Stage
 * @description Where an entry sits on the circle. It is in one stage at a time.
 */
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

/**
 * @title Recipe
 * @description One recipe, all the way round the circle, and the plans it has been cooked to.
 */
export interface Recipe {
  /** @title Name */
  name: string;
  /** @title Stage */
  stage: Stage;
  /** @title Season */
  season: Season;
  /** @title Spirit */
  archetype: Archetype;
  /** @title Also carried by */
  supporting?: Archetype[];
  /** @title Who wrote it */
  author?: string;
  /** @title Where it came from */
  source?: string;
  /** @title The little dream */
  dream?: string;
  /** @title The recipe */
  recipeText?: string;
  /** @title What I am learning */
  learning?: string;
  /** @title What it has come to mean */
  reflection?: string;
  /** @title Photos */
  photos?: _File[];
  /**
   * @title Plans
   * @description One occasion's plan: the recipe, a shopping list, who is coming, and
   * afterwards how that occasion went. A plan copied next year is its own plan, and
   * remembers the one it came from.
   */
  plans?: {
    /** @title Id */
    id?: string;
    /** @title Occasion */
    occasion?: string;
    /** @title When */
    occasionDate?: Date;
    /** @title The recipe for this occasion */
    recipeText?: string;
    /** @title Shopping list */
    shopping?: { text: string; done?: boolean }[];
    /** @title Who is coming */
    guests?: string[];
    /** @title Notes */
    notes?: string;
    /** @title What I would do differently */
    remembering?: string;
    /** @title Photos of the occasion */
    photos?: _File[];
    /** @title Copied from */
    copiedFrom?: { occasion?: string; occasionDate?: Date; planId?: string };
  }[];
  /**
   * @title How it has moved
   * @description When the entry moved from one stage to the next.
   */
  moves?: { stage: Stage; at: Date }[];
}
