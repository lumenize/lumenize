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
 * One thing kept in someone's almanac — a recipe, a plant, an adventure or a memory —
 * and where it stands in the cycle it moves through, season after season.
 *
 * @title Almanac entry
 */
export interface Entry {
  /** @title Name */
  title: string;

  /**
   * Which of the four notebooks it belongs in.
   *
   * @title Kind
   */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';

  /**
   * Where it stands in the cycle. The order is the cycle's order: after
   * `reflecting` it begins again at `imagining`, next season.
   *
   * @title Stage
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * The season it belongs to.
   *
   * @title Season
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * The year of that season, so a thing can come round again.
   *
   * @title Year
   */
  year?: number;

  /**
   * Whoever wrote it down — the public profile of the person who did, so the page
   * shows their name and it stays right if they change it. Set when the entry is
   * first written and kept when the entry is passed on to someone else's almanac.
   *
   * @title Written by
   */
  writtenBy?: string;

  /**
   * Where it came from — a person, a book, a journey — in the keeper's own words.
   * A recipe handed down says whose it was, so it can be written into another
   * almanac later without losing that.
   *
   * @title Where it came from
   */
  cameFrom?: string;

  /**
   * Whatever the keeper wants to remember about it, in their own words.
   *
   * @title Notes
   * @longform
   */
  notes?: string;
}
