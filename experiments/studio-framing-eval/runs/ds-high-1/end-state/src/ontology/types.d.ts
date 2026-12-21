/**
 * types.d.ts — Gigi Kaizen, a personal seasonal almanac.
 *
 * One person keeps one Almanac, private to them. Everything they keep in it is an
 * Entry: a recipe, a plant, an adventure or a memory, resting at a stage of the
 * cycle and belonging to a day. The season is never stored — it is read from the
 * day and the hemisphere the almanac keeps, so a memory of last October stays an
 * autumn memory however it is read.
 *
 * A recipe is never finished: the cycle is a circle, not a ladder. So a recipe
 * carries its ingredients and its method, and a growing list of every time it was
 * made and how it came out — never a "done". An entry rests at one stage at a
 * time, and every move it made is kept as its story: imagining in August,
 * preparing in October.
 */

/**
 * @title Almanac
 * @description One person's notebook: the entries they keep, and how they read the seasons.
 */
export interface Almanac {
  /**
   * @title Hemisphere
   * @description Which half of the world this almanac reads its seasons in.
   */
  hemisphere: 'north' | 'south';

  /**
   * @title Entries
   * @description The ids of the entries kept here, in the order they were written.
   */
  entries: string[];
}

/**
 * @title Entry
 * @description One thing kept in an almanac — a recipe, a plant, an adventure or a memory.
 */
export interface Entry {
  /** @title Title */
  title: string;

  /** @title Kind */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';

  /** @title Stage */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title The way round the circle
   * @description Every time this entry moved to a stage, oldest first — "imagining in August, preparing in October". An entry rests at one stage at a time; this is the story of how it got there, and it only ever grows.
   */
  stageHistory?: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    on?: Date;
  }[];

  /**
   * @title Written by
   * @description Whose words these are — a name, so the entry can be handed down.
   */
  writtenBy: string;

  /**
   * @title Came from
   * @description Where it came from: a person, a place, a book, a card in a tin.
   */
  cameFrom?: string;

  /**
   * @title The day it belongs to
   * @description The day this entry is of. Its season is read from it.
   */
  happenedOn?: Date;

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /**
   * @title Ingredients
   * @description A recipe's ingredients, one per line, in the cook's own words — "a good handful of cinnamon".
   * @longform
   */
  ingredients?: string;

  /**
   * @title How it's made
   * @description A recipe's method, kept apart from the notes so the notes stay personal.
   * @longform
   */
  method?: string;

  /**
   * @title How it came out
   * @description Every time this recipe was made and how it came out that time, oldest first. A recipe is never finished, so this only ever grows.
   */
  made?: { on?: Date; howItCameOut: string }[];
}
