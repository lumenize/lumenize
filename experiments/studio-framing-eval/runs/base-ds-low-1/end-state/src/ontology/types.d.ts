/**
 * types.d.ts — the app's data model. Gigi Kaizen, a personal seasonal almanac.
 *
 * Two things are kept. An Entry is a page of the notebook — a recipe, a plant, an adventure
 * or a memory — and `kind` says which; the cycle (imagining → learning → preparing →
 * remembering → reflecting) is the same for all four. A Plan is an occasion: it points at
 * the recipes it needs and carries its own lists, and next year it is copied and tweaked.
 */

/** @title Almanac Entry */
export interface Entry {
  /** @title Title */
  title: string;

  /** @title Kind */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';

  /** @title Stage */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /** @title Year */
  year: number;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * @title Ingredients
   * One line each. The amount is optional, because "a handful of rosemary" is a real
   * instruction. Only a recipe has these; the other kinds leave them empty.
   */
  ingredients?: {
    /** @title Amount */
    amount?: string;
    /** @title Item */
    item: string;
  }[];

  /**
   * @title Serves
   * A string, not a number, so it can be "4" or "a crowd".
   */
  serves?: string;

  /**
   * @title Takes
   * A string, not a number: nobody thinks in minutes in their grandmother's kitchen.
   */
  takes?: string;

  /**
   * @title Method
   * The method, in the person's own voice — one long field, never a list of steps.
   * @longform
   */
  method?: string;

  /**
   * @title To change next time
   * What the person would do differently. The thought that makes next season's
   * Preparing better, and it belongs to no single season's note.
   * @longform
   */
  toChange?: string;

  /**
   * @title Season notes
   * What was written about this entry, season by season and year after year.
   */
  seasonNotes?: {
    season: 'spring' | 'summer' | 'autumn' | 'winter';
    year: number;
    /**
     * @longform
     */
    text: string;
  }[];

  /**
   * @title Written by
   * Who wrote this entry — a name, because it may be someone who never used the app.
   */
  writtenBy?: string;

  /**
   * @title Came from
   * Where it came from — a person, a place, a book, another almanac.
   */
  cameFrom?: string;

  /**
   * @title Photos
   * Pictures of it. Always invited, never required.
   */
  photos?: _File[];

  /**
   * @title Where it has been
   * Each time the page moved to a stage, and the moment it did. Nothing here is due;
   * this is only a record of where the page has been, kept the way a notebook keeps it.
   */
  stageHistory?: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: string;
  }[];
}

/**
 * @title Plan
 * An occasion — Thanksgiving, a birthday, a long weekend. It points at the recipes it needs
 * and carries its own lists (shopping, invitations, decorating). It moves round the same
 * cycle as a page, and next year it is copied and tweaked, the old one left as it was.
 */
export interface Plan {
  /** @title Title */
  title: string;

  /** @title Stage */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /** @title Year */
  year: number;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * @title Recipes
   * The recipes this occasion points at — held by id, so a recipe stays one page in the
   * almanac and may be pointed at by any number of plans.
   */
  recipes?: Entry[];

  /**
   * @title Lists
   * The plan's own lists — shopping, invitations, decorating, whatever the occasion wants.
   * Each is a name and its lines, nested here because a list only ever lives and dies with
   * its plan.
   */
  lists?: {
    /** @title Name */
    name: string;
    /** @title Lines */
    lines?: string[];
  }[];

  /**
   * @title What to do differently
   * Written when the occasion is over, and what next year's plan is tweaked from.
   * @longform
   */
  toChange?: string;

  /**
   * @title Season notes
   * What was written about this occasion, season by season and year after year.
   */
  seasonNotes?: {
    season: 'spring' | 'summer' | 'autumn' | 'winter';
    year: number;
    /**
     * @longform
     */
    text: string;
  }[];

  /**
   * @title Photos
   * Pictures of it. Always invited, never required.
   */
  photos?: _File[];

  /**
   * @title Where it has been
   * Each time the plan moved to a stage, and the moment it did. A record, never a reminder.
   */
  stageHistory?: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: string;
  }[];

  /**
   * @title Came from
   * The plan this one was copied from, so a person can look back and see how an occasion
   * grew over the years. A reference held by id; absent on a plan written from scratch.
   */
  cameFromPlan?: Plan;
}
