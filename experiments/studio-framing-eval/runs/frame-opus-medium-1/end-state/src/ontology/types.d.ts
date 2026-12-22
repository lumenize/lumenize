/**
 * types.d.ts — Gigi Kaizen's data model. A recipe is the lasting thing (Grandma's plum
 * cake); a round is one time of making it, which moves through the five stages and keeps
 * the date of each move. Nested shapes are written inline so they stay part of their
 * resource rather than becoming references.
 */

/** @title Recipe */
export interface Recipe {
  /** @title Name */
  title: string;
  /**
   * @title Ingredients
   * @longform
   */
  ingredients: string;
  /**
   * @title Method
   * @longform
   */
  method: string;
  /**
   * @title Tricks and notes
   * @longform
   */
  tricks: string;
  /** @title Photo */
  photo?: _File;
  /** @title Who wrote it, e.g. "Grandma" */
  writtenBy: string;
  /** @title Where it came from, e.g. "her old handwritten card" */
  cameFrom: string;
  /** @title The profile of the person who first kept it in this almanac */
  keptBy: string;
  /** @title When it was first kept here (ISO moment) */
  keptSince: string;
}

/** @title Round */
export interface Round {
  /**
   * @title Recipe
   * @index
   */
  recipe: Recipe;
  /** @title Stage */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
  /** @title Each move from one stage to the next, oldest first */
  moves: { stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting'; at: string }[];
  /** @title The day itself (YYYY-MM-DD), once known */
  day?: string;
  /** @title The round this one was copied from */
  copiedFrom?: Round;
  /** @title Imagining */
  imagining: { notes: string; photo?: _File };
  /** @title Learning */
  learning: { notes: string; photo?: _File };
  /** @title Preparing */
  preparing: { notes: string; photo?: _File };
  /** @title Remembering */
  remembering: { notes: string; photo?: _File };
  /** @title Reflecting */
  reflecting: { notes: string; photo?: _File };
  /** @title Lists while preparing */
  lists: { name: string; items: { text: string; done: boolean }[] }[];
}

/** @title Almanac settings */
export interface AlmanacSettings {
  /** @title Hemisphere */
  hemisphere: 'northern' | 'southern';
}
