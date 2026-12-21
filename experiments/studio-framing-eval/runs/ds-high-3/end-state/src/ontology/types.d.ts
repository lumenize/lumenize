/**
 * types.d.ts — the app's data model as TypeScript types (ADR-001: types ARE the
 * schema). A build that changes any file of `src/ontology/` compiles these types to a
 * runtime validator, and once that build lands the `.dev` Star runs it.
 *
 * Gigi Kaizen is a personal seasonal almanac. This first round holds one kind of entry,
 * a Recipe, and it is built so the other three (plants, adventures, memories) can follow
 * the same shape later.
 */

/**
 * @title Recipe
 * @description Something you cook or bake, resting wherever it rests in the cycle.
 */
export interface Recipe {
  /** @title Title */
  title: string;

  /**
   * @title Notes
   * @description How it goes, what to remember, who to ask about it.
   * @longform
   */
  notes?: string;

  /**
   * @title Stage
   * @description Where this recipe rests in the cycle. Nothing pushes it along.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Season
   * @description The season this recipe belongs to, if it belongs to one.
   */
  season?: 'spring' | 'summer' | 'autumn' | 'winter';

  /** @title Year */
  year?: number;

  /**
   * @title Written by
   * @description Who wrote this down — kept from the beginning so an almanac can be passed down.
   */
  writtenBy?: string;

  /**
   * @title Came from
   * @description Where it came from: a person, a kitchen, a book, a trip.
   */
  cameFrom?: string;
}
