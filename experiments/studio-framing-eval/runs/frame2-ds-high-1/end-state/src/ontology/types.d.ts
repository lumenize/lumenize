/**
 * Gigi Kaizen — a personal seasonal almanac.
 *
 * One person keeps one Almanac. It holds the ids of the entries written in it,
 * and the one hemisphere choice its seasons follow. Each entry is a Recipe that
 * moves gently round a circle of five stages, keeping the story of when it moved.
 */

/** @title Almanac */
export interface Almanac {
  /**
   * @title Hemisphere
   * @description Which half of the world this almanac's seasons follow.
   */
  hemisphere: 'northern' | 'southern';

  /**
   * @title Entries
   * @description The ids of the recipes written in this almanac, newest first.
   */
  entries: string[];
}

/** @title Recipe */
export interface Recipe {
  /** @title Name */
  title: string;

  /**
   * @title A few words about it
   * @longform
   */
  about?: string;

  /**
   * @title The day it belongs to
   * @description The day you made it, or mean to. Its season comes from this day.
   */
  day: Date;

  /**
   * @title Who wrote it
   * @description The person whose recipe this is — you, or Grandma.
   */
  writtenBy?: string;

  /**
   * @title Where it came from
   * @description A free line: a card, a book, a kitchen, a place.
   */
  cameFrom?: string;

  /** @title Photo */
  photo?: _File;

  /**
   * @title Main archetype
   * @description The one archetype this entry belongs to.
   */
  mainArchetype: 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

  /**
   * @title Supporting archetypes
   * @description A few more that also fit, if you like.
   */
  supportingArchetypes?: ('dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest')[];

  /**
   * @title Stage
   * @description Where it sits on the circle right now.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title How it has come round
   * @description Every turn it has taken, oldest first.
   */
  history: {
    /** @title Stage */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: Date;
    /** @title A note for this turn */
    note?: string;
  }[];
}
