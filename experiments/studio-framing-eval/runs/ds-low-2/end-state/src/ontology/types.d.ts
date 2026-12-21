/**
 * types.d.ts — the app's data model as TypeScript types (ADR-001: types ARE the
 * schema). A build that changes any file of `src/ontology/` compiles these types to a
 * runtime validator, and once that build lands the `.dev` Star runs it; an edit here is
 * an ordinary `writeSource` — the ontology is just source files. Pages import these types
 * from `./ontology`, through `index.ts`.
 *
 * Annotations (@title/@description/@default/@inverse) are documented in
 * nebula-agentic-development-engine.md. Relationships are referenced by id (ADR-006).
 */

/**
 * One thing kept in the almanac — a recipe, a plant, an adventure or a memory — as it
 * moves gently through the five stages of its cycle.
 *
 * @title Almanac entry
 */
export interface Entry {
  /** @title Title */
  title: string;

  /**
   * Which shelf of the notebook it belongs on.
   *
   * @title Kind
   */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';

  /**
   * Where it stands in the cycle, in the order it moves. The cycle is a circle: after
   * Reflecting comes Imagining again.
   *
   * @title Stage of the cycle
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * The time of year it belongs to — the real season, not the cycle. Left out when it
   * doesn't matter yet.
   *
   * @title Season
   */
  season?: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * What a recipe needs. Part of the recipe itself, so it lives and dies with it.
   *
   * @title Ingredients
   */
  ingredients?: {
    /** @title Name */
    name: string;

    /** @title Amount */
    amount?: string;
  }[];

  /**
   * What you do, in order.
   *
   * @title Steps
   */
  steps?: string[];

  /**
   * The journey round the cycle: each time the entry moved to a new stage, and the day it
   * got there, in the order it happened. Kept quietly so a person can look back and see
   * how it travelled — the app never moves an entry by itself.
   *
   * @title Journey
   */
  journey?: {
    /**
     * The stage it moved to.
     *
     * @title Stage of the cycle
     */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

    /**
     * The day it got there, as `YYYY-MM-DD`.
     *
     * @title Date
     */
    date: string;
  }[];

  /**
   * Each time the recipe was made, and what you noticed that time — the dated notes that
   * make Remembering and Reflecting mean something. Part of the recipe itself, so they
   * live and die with it.
   *
   * @title Makings
   */
  makings?: {
    /**
     * The day it was made, as `YYYY-MM-DD`.
     *
     * @title Date
     */
    date: string;

    /**
     * What you noticed that time.
     *
     * @title What you noticed
     * @longform
     */
    note: string;
  }[];
}
