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
 * @description One thing a person keeps in their almanac — a recipe, a plant, an
 * adventure or a memory — and where it sits in the cycle.
 */
export interface Entry {
  /**
   * @title Kind
   * @description Which sort of thing this is. Recipes are the only kind the pages
   * show so far; the others are here so the same entry can become one later.
   */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';

  /** @title Title */
  title: string;

  /**
   * @title Where it sits in the cycle
   * @description Imagining, learning, preparing, remembering, reflecting. An entry
   * sits in one stage at a time. Nothing counts these and nothing is ever overdue.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title The way it has come
   * @description Every stage this entry has sat in, oldest first, with the day it
   * arrived there — "imagining since 3 October, learning since 20 October". The last
   * one is where it sits now; the entry is still only ever in one stage.
   */
  stageHistory?: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** The day it arrived in that stage. Left out when nobody wrote the day down. */
    since?: Date;
  }[];

  /**
   * @title Season
   * @description The season this thing belongs to, if it has one. Left out when it
   * belongs to no particular season.
   */
  season?: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Photo
   * @description A picture of it, if the person has one. Never asked for twice and
   * never required — an entry with no photo is a whole entry.
   */
  photo?: _File;

  /**
   * @title Notes
   * @description Whatever the person wants to say about it, in their own words.
   * @longform
   */
  notes?: string;

  /**
   * @title Written by
   * @description Who wrote this down — the person themself, or someone whose recipe
   * it was. Kept so a recipe can be handed down later.
   */
  by?: string;

  /**
   * @title Where it came from
   * @description Where the person got it: a person, a book, a card in a tin.
   */
  from?: string;

  /**
   * @title Moments
   * @description The dated notes in the margin — "planted the garlic today",
   * "it tasted better with less salt". Part of this entry; they live and die with it.
   */
  moments?: { text: string; when: Date }[];
}
