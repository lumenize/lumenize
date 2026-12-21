/**
 * Gigi Kaizen — the app's data model. Each recipe, plant, adventure or memory is one
 * Entry: one page of the almanac that keeps growing. Coming round again (baking the plum
 * cake next autumn) adds a fresh turn to the same page, so its notes build up year after
 * year, and every move from one stage to the next leaves a pencil mark in that turn.
 *
 * Who may see an almanac lives in the org tree (one node per person's almanac), never here.
 * `writtenBy` and `cameFrom` are provenance: facts about where a page came from, copied on
 * purpose so they stay true when a page is passed down into someone else's almanac.
 */

/**
 * @title Almanac settings
 * At most one per almanac, attached to that almanac's node. Absent means the defaults.
 */
export interface AlmanacSettings {
  /**
   * @title Seasons follow
   * Which half of the world the keeper lives in, so dates fall in the right season.
   * Northern by default.
   */
  hemisphere: 'northern' | 'southern';
}

/**
 * @title Photo
 * One picture on a page: the finished plum cake, the tomatoes in August. Its own resource,
 * attached to the same almanac node as its page, so listing an almanac's pages never carries
 * every picture with it. A page always feels complete without one.
 */
export interface Photo {
  /** The picture itself, as a small JPEG data URL (resized in the page before saving). */
  image: string;
}

/** @title Entry */
export interface Entry {
  /** @title Kind */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';
  /** @title Title */
  title: string;
  /**
   * @title Stage
   * Where the current turn is in the cycle.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
  /**
   * @title Turns
   * One turn of the cycle per time round, oldest first; the last is the current one.
   */
  turns: {
    season: 'spring' | 'summer' | 'autumn' | 'winter';
    year: number;
    /** @longform */
    notes?: string;
    /**
     * A photo from this time round, if there is one: the id of a Photo. Never required.
     * Held as a plain id string, since a reference typed as Photo inside a nested array is
     * refused by the validator.
     */
    photo?: string;
    /** Pencil marks in the margin: when this turn moved into each stage. */
    marks: {
      stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
      /** ISO date-time the move happened. */
      at: string;
    }[];
  }[];
  /**
   * @title Recipe
   * The recipe itself, for a page whose kind is recipe. It belongs to the page, not to a turn:
   * each time round keeps its own notes on how it went, and the recipe stays the one written down.
   */
  recipe?: {
    /** What it makes or serves, e.g. "One 9-inch cake, serves 8". */
    makes?: string;
    /**
     * One ingredient per line.
     * @longform
     */
    ingredients?: string;
    /**
     * One step per line.
     * @longform
     */
    method?: string;
  };
  /**
   * @title Written by
   * Who wrote the page: a name, and their profile when known.
   */
  writtenBy: {
    name: string;
    profileId?: string;
  };
  /**
   * @title Came from
   * Absent for an original page. Set when a page is passed down from another almanac.
   */
  cameFrom?: {
    /** The name of the almanac it came from, e.g. "Grandma Rose's almanac". */
    almanac: string;
    /** The id of the page it was copied from, when known. */
    entryId?: string;
    /** ISO date it was passed down. */
    passedOn?: string;
  };
}
