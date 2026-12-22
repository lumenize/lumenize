/**
 * types.d.ts — the app's data model. An edit here is a new ontology version.
 *
 * Gigi Kaizen keeps one shape for everything a person tends — an Entry — so the
 * gentle cycle is identical for a recipe today and a plant, an adventure or a
 * memory later. Recipes come first; the other kinds join when they are asked for.
 */

/** @title Entry */
export interface Entry {
  /** @title Title */
  title: string;

  /**
   * @title Stage
   * @description Where this entry rests in its gentle cycle. Moving back is as free as moving forward.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Season
   * @description The season this entry returns in, year after year. It stays with you all year.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /** @title Photo */
  photo?: _File;

  /**
   * @title Written by
   * @description The name of the person who wrote this down. Kept as words, not a link, so it stays true when an almanac is passed down.
   */
  writtenBy?: string;

  /**
   * @title Where it came from
   * @description Whose hands, which kitchen, which notebook.
   */
  cameFrom?: string;
}

/**
 * @title Stage move
 * @description One move an entry made, from the stage it rested in to the stage it came to rest in, with the moment it happened. Every entry has one for the stage it started in, so its history is complete. Moving back is written down as freely as moving on.
 */
export interface StageMove {
  /**
   * @title Entry
   * @description The entry this move belongs to.
   * @index
   */
  entry: Entry;

  /**
   * @title Stage
   * @description The stage the entry came to rest in.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title When it moved there
   * @description The moment of the move, as a timestamp. Kept as words rather than a date so it writes and reads back unchanged.
   */
  at: string;
}

/**
 * @title Almanac
 * @description The almanac itself, one per person, kept on the shelf their almanac sits on. It holds where in the world they live, so the seasons follow them.
 */
export interface Almanac {
  /**
   * @title Hemisphere
   * @description Which half of the world this almanac's seasons follow: north of the equator, or south of it. South of it the year turns the other way round — December is summer.
   */
  hemisphere: 'north' | 'south';
}
