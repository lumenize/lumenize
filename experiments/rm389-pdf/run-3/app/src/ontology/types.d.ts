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

/** @title Recipe */
export interface Recipe {
  /** @title Title */
  title: string;
  /** @title Ingredients */
  ingredients: string[];
  /** @title Steps */
  steps: string[];
  /** @title Photos */
  photos: _File[];
  /**
   * @title My notes
   * @longform
   */
  notes?: string;
  /**
   * @title Reflections
   * @longform
   */
  reflections?: string;
  /** @title People I cooked it with */
  people?: string;
  /** @title Place */
  place?: string;
}
