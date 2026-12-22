/**
 * types.d.ts — the app's data model as TypeScript types (ADR-001: types ARE the
 * schema). A build that changes any file of `src/ontology/` compiles these types to a
 * runtime validator, and once that build lands the `.dev` Star runs it.
 *
 * Gigi Kaizen — a personal seasonal almanac. A recipe moves gently round a circle of
 * five stages, one at a time, never "done", and comes back when its season comes round
 * again.
 */

/**
 * @title Recipe
 * @description One thing kept in an almanac — a soup, a cake, a cordial — moving gently
 * round the circle of imagining, learning, preparing, remembering and reflecting.
 */
export interface Recipe {
  /** @title Name */
  name: string;

  /**
   * @title Stage
   * @description Where it stands on the circle right now. It is only ever in one stage.
   * The stored words keep their "-ing" form (imagining, learning, preparing, remembering,
   * reflecting); a person reads them as Imagine, Learn, Prepare, Remember, Reflect.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Season
   * @description The season it belongs to. Its colour follows this, and when the season
   * comes round again the recipe comes back.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Notes
   * @description Whatever is worth writing down at this stage — what you learned, when
   * you'll make it, how it went, what you'd change.
   * @longform
   */
  notes?: string;

  /**
   * @title Written by
   * @description Whose words these are. Kept from the start, so an almanac can one day
   * be handed down and still remember who wrote it.
   */
  writtenBy?: string;

  /**
   * @title Where it came from
   * @description Where the recipe came from — a person, a book, a kitchen.
   */
  cameFrom?: string;

  /** @title Photos */
  photos?: _File[];

  /**
   * @title History
   * @description Every moment the recipe moved on or changed season, oldest first. Each
   * entry is where it stood at that moment.
   */
  history: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    season: 'spring' | 'summer' | 'autumn' | 'winter';
    at: Date;
  }[];
}
