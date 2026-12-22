/**
 * types.d.ts — the app's data model as TypeScript types (ADR-001: types ARE the
 * schema). A build that changes any file of `src/ontology/` compiles these types to a
 * runtime validator, and once that build lands the `.dev` Star runs it.
 *
 * Annotations (@title/@description/@default/@inverse) are documented in
 * .platform/docs/ontology.md. Relationships are referenced by id (ADR-006).
 */

/**
 * @title Entry
 * @description One thing kept in an almanac — a recipe, a plant, an adventure or a
 * memory — moving through the cycle a stage at a time: imagining it, learning about it,
 * preparing for it, remembering it, reflecting on it, season after season.
 */
export interface Entry {
  /** @title Title */
  title: string;

  /**
   * @title Kind
   * @description What sort of entry this is: a recipe, a plant, an adventure or a
   * memory. All four move through the same five stages; only what goes into each stage
   * differs by kind.
   */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';

  /**
   * @title Season
   * @description The season this entry is FOR — plum jam belongs to late summer, even
   * if you dreamed it up in December. It starts as the season it was jotted down in,
   * and the person may change it. Its colour follows this season.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Who wrote it down
   * @description The name of the person who wrote this entry — Grandma, or you.
   */
  wroteBy: string;

  /**
   * @title Where it came from
   * @description Grandma, a neighbour, a book, a website — in the writer's own words.
   */
  cameFrom?: string;

  /**
   * @title Copied from
   * @description The earlier entry this one was copied from, when a plan was taken round
   * the cycle again for another year, or when a recipe was passed down into this almanac
   * from someone else's. A reference held by id.
   */
  from?: Entry;

  /**
   * @title Passed down
   * @description True when this entry was taken into this almanac from someone else's —
   * Grandma's recipe in a grandchild's own almanac. It keeps who wrote it and where it
   * came from; `from` points back at the entry it was passed down from.
   */
  handedDown?: boolean;

  /**
   * @title Stage
   * @description An entry sits in one stage at a time.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title When it moved
   * @description Every stage this entry has been in, and the day it moved there.
   */
  moves: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    at: Date;
  }[];

  /**
   * @title Idea photo
   * @description A picture that sparked the idea. A file field sits at the top level of
   * the entry: a picture nested inside an inline object is stored, but the platform
   * cannot resolve its bytes for `FileImage`.
   */
  ideaPhoto?: _File;

  /**
   * @title Remembered photos
   * @description Pictures of how it went. Top level, for the same reason as `ideaPhoto`.
   */
  rememberPhotos: _File[];

  /**
   * @title Imagining
   * @description The seed of the idea: a few words.
   */
  imagining: {
    /** @title Note */
    note?: string;
  };

  /**
   * @title Learning
   * @description What you found out about it.
   */
  learning: {
    /**
     * @title Notes
     * @longform
     */
    notes?: string;
  };

  /**
   * @title Preparing
   * @description The little project plan: what needs doing, and the lists beside it.
   * The lists are the entry's own, named for its kind — shopping, invitations and
   * decorating for a recipe; seeds, pots and a spot for a plant.
   */
  preparing: {
    /**
     * @title The plan
     * @longform
     */
    plan?: string;
    /**
     * @title Lists
     * @description The little lists beside the plan, each with a name of its own.
     */
    lists: {
      /** @title Name */
      title: string;
      /** @title Items */
      items: { text: string; done: boolean }[];
    }[];
  };

  /**
   * @title Remembering
   * @description How it went, while it is fresh.
   */
  remembering: {
    /**
     * @title Notes
     * @longform
     */
    notes?: string;
  };

  /**
   * @title Reflecting
   * @description What you would do differently next time round.
   */
  reflecting: {
    /**
     * @title Notes
     * @longform
     */
    notes?: string;
  };
}
