/**
 * types.d.ts — the app's data model as TypeScript types (ADR-001: types ARE the
 * schema). Pages import these types from `./ontology`, through `index.ts`.
 * Relationships are referenced by id (ADR-006).
 */

/**
 * The settings of one person's almanac. There is one for each almanac, created under the
 * almanac's own node the first time a setting is changed, and found by querying that node.
 * Until it exists, the almanac follows the northern hemisphere.
 *
 * @title Almanac settings
 */
export interface AlmanacSettings {
  /**
   * Which half of the world the almanac's seasons follow, by date.
   * @title Hemisphere
   */
  hemisphere: 'northern' | 'southern';
}

/**
 * One page of the almanac: a recipe, plant, adventure or memory in one season of one year,
 * moving gently through the five stages of the cycle. When it comes round again, a NEW page
 * is made for the new season, linked back to this one by `grewFrom`, so each year's notes stay
 * exactly as they were written.
 *
 * @title Entry
 */
export interface Entry {
  /** @title Kind */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';
  /** @title Title */
  title: string;
  /**
   * The main feeling or spirit behind the page.
   * @title Archetype
   */
  archetype: 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';
  /**
   * Other spirits it carries a little of, never including the main one.
   * @title Supporting archetypes
   */
  supporting?: ('dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest')[];
  /** @title Stage */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';
  /**
   * The year the season falls in. The season that holds December (winter in the north, summer
   * in the south) is named by the year its December falls in.
   * @title Year
   */
  year: number;
  /**
   * A page of notes for each stage, so what was jotted while imagining is still there when reflecting.
   * @title Notes
   */
  notes: {
    imagining?: string;
    learning?: string;
    preparing?: string;
    remembering?: string;
    reflecting?: string;
  };
  /**
   * What a recipe page holds beyond its stage notes. Only a recipe page uses it, and every
   * part of it is optional, the photo above all: plenty of good dishes are never photographed.
   * Bringing a recipe round carries everything but the photo, which belongs to its own year.
   * @title Recipe
   */
  recipe?: {
    /**
     * How many it serves, in the writer's own words: "4", "6 to 8", "a crowd".
     * @title Serves
     */
    serves?: string;
    /**
     * Where the recipe came from: "Aunt June", "Grandma's recipe box".
     * @title Where the recipe came from
     */
    source?: string;
    /**
     * The ingredients, one to a line.
     * @title Ingredients
     * @longform
     */
    ingredients?: string;
    /**
     * The steps, one to a line.
     * @title Steps
     * @longform
     */
    steps?: string;
    /**
     * A photo of the dish, as a small JPEG data URL made in the page.
     * @title Photo
     */
    photo?: string;
  };
  /**
   * Who wrote this page, kept by name so it still shows after the page has been passed down.
   * @title Written by
   */
  writtenBy: string;
  /**
   * Where this page came from: started fresh, or brought round from an earlier page.
   * @title Where it came from
   */
  origin: 'fresh' | 'brought-round';
  /**
   * The earlier page this one was brought round from.
   * @title Grew from
   */
  grewFrom?: Entry;
}
