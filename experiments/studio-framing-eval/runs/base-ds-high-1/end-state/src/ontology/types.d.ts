/**
 * Gigi Kaizen — a personal seasonal almanac.
 *
 * One kind of thing lives in the notebook: an Entry. For now every Entry is a
 * recipe; plants, adventures and memories join it later as another `kind`.
 */

/**
 * @title Entry
 * @description One thing kept in the almanac, and the season it belongs to.
 */
export interface Entry {
  /** @title Title */
  title: string;

  /**
   * @title Season
   * @description The season this belongs to — a tomato is a summer thing however
   * early it was dreamed up. Never the season it was written in.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Stage
   * @description Where it rests in the cycle. A place to be, never a step to finish.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * @title Kept since
   * @description A day to remember it by, as YYYY-MM-DD. Kept apart from the season.
   */
  keptSince?: string;

  /**
   * @title Written by
   * @description The profileId of whoever wrote this entry, so a page can show their
   * name. Kept from the start so an almanac can one day be passed down.
   */
  writtenBy?: string;

  /**
   * @title Where it came from
   * @description In the keeper's own words — "Grandma Rose's kitchen", "the seed packet".
   */
  cameFrom?: string;

  /**
   * @title A picture
   * @description A photo of the pot, the garden, the day. Invited, never needed.
   */
  photo?: _File;

  /**
   * @title Its journey
   * @description Every place it has rested and the day it arrived there, oldest
   * first. The last one is where it rests now. A place it was already resting in
   * when the journey began keeps no day, since nobody wrote it down.
   */
  journey?: { stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting'; at?: Date }[];
}

/**
 * @title Almanac preferences
 * @description How this keeper's almanac reads the year. One per person, kept
 * beside their notebook, so it follows them to any device they open it on.
 */
export interface Preferences {
  /**
   * @title Hemisphere
   * @description Which half of the world the seasons follow — in the south the
   * months turn the other way, and December is summer.
   */
  hemisphere: 'northern' | 'southern';
}
