/**
 * Gigi Kaizen — a personal seasonal almanac.
 *
 * A person keeps their recipes, plants, adventures and memories in it, and each one
 * moves through a gentle cycle: imagining, learning, preparing, remembering,
 * reflecting — season after season.
 */

/** @title Almanac */
export interface Almanac {
  /**
   * @title Hemisphere
   * @description Which half of the world the seasons are read for.
   */
  hemisphere: 'northern' | 'southern';
}

/** @title Entry */
export interface Entry {
  /** @title Title */
  title: string;

  /**
   * @title Stage
   * @description Where the entry sits on the circle right now.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Season
   * @description The time of year the entry belongs to. Its colour follows this.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Main archetype
   * @description The spirit of the entry.
   */
  archetype: 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

  /** @title Supporting archetypes */
  supporting?: ('dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest')[];

  /** @title Who wrote it */
  author?: string;

  /** @title Where it came from */
  source?: string;

  /**
   * @title The little dream
   * @longform
   */
  dream?: string;

  /**
   * @title The recipe
   * @longform
   */
  recipe?: string;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * @title What you'd do differently
   * @longform
   */
  differently?: string;

  /**
   * @title What it has come to mean
   * @description Quiet thoughts from sitting with it, looking back over the years.
   * @longform
   */
  carryForward?: string;

  /** @title Photos */
  photos?: _File[];

  /**
   * @title Plans
   * @description The plans made for this entry, oldest first.
   */
  plans?: Plan[];

  /**
   * @title Moves
   * @description When the entry moved from one stage to another, oldest first.
   */
  moves?: { stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting'; at: Date }[];
}

/** @title Plan */
export interface Plan {
  /** @title The entry it belongs to */
  entry: Entry;

  /** @title Title */
  title: string;

  /**
   * @title The recipe for this plan
   * @longform
   */
  recipe?: string;

  /** @title Shopping list */
  shopping?: { text: string; done?: boolean }[];

  /** @title Who's coming */
  guests?: string[];

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * @title Copied from
   * @description The plan this one was copied from, so the years can be traced back.
   */
  copiedFrom?: Plan;
}
