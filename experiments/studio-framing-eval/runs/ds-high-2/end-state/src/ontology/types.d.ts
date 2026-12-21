/**
 * types.d.ts — the app's data model.
 *
 * Gigi Kaizen keeps two kinds of thing, both inside one person's own almanac:
 *
 * - an **entry** — a recipe, a plant, an adventure or a memory — resting in one **stage**
 *   of the cycle and filed under one of the four real **seasons**;
 * - a **plan** — getting ready for an occasion, like "Christmas dinner". It is a thing in
 *   its own right: it points at the recipes being made, and has lists of its own
 *   (shopping, invitations, decorating). Next year's plan is a copy of this one.
 *
 * Stage and season are deliberately two separate fields — they are never tangled.
 * The stage is where the thing sits in the turning cycle (imagining → learning →
 * preparing → remembering → reflecting → round again). The season is which part of
 * the year it belongs to.
 *
 * The trail is part of the thing that moves: it lives and dies with it and is never
 * shared, so it is nested inside the value rather than being a type of its own.
 *
 * A **photo** is an invitation on any entry or plan, whatever stage it rests in, and
 * never a requirement: an entry with no photo is complete.
 */

import type { _File } from './_platform';

/** @title Almanac entry */
export interface Entry {
  /** @title Title */
  title: string;

  /** @title Kind */
  kind: 'recipe' | 'plant' | 'adventure' | 'memory';

  /**
   * @title Stage
   * Shown on screen as one calm word each: Imagine, Learn, Prepare, Remember, Reflect.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Notes
   * @longform
   */
  notes?: string;

  /** @title Trail */
  trail?: {
    /** @title Stage */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: Date;
    /** @title Note */
    note?: string;
  }[];

  /**
   * @title What caught your eye
   * Imagine: the spark, written before you knew anything.
   * @longform
   */
  spark?: string;

  /** @title Where you first met it */
  whereMet?: string;

  /**
   * @title What you found out
   * Learn: a little kitchen diary — one dated note each time you try it.
   */
  learnings?: {
    /** @title When */
    at: Date;
    /** @title Note */
    text: string;
  }[];

  /**
   * @title What it has become
   * Reflect: what it has become in your kitchen.
   * @longform
   */
  reflection?: string;

  /** @title What I'd keep */
  keep?: string;

  /** @title What I'd let go */
  letGo?: string;

  /**
   * @title A photo
   * An invitation on any entry, whatever stage it rests in — never required.
   */
  photo?: _File;
}

/** @title Plan for an occasion */
export interface Plan {
  /** @title Occasion */
  title: string;

  /** @title Stage */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /** @title Recipes I'm making */
  recipes?: Entry[];

  /** @title Lists */
  lists?: {
    /** @title Name */
    title: string;
    /** @title Lines */
    items?: {
      /** @title Line */
      text: string;
      /** @title Done */
      done?: boolean;
    }[];
  }[];

  /**
   * @title What I'd do differently next time
   * Remember: written once the occasion is over, for whoever copies this plan next year.
   * @longform
   */
  afterwards?: string;

  /**
   * @title A photo
   * An invitation on any plan, whatever stage it rests in — never required.
   */
  photo?: _File;

  /** @title Trail */
  trail?: {
    /** @title Stage */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: Date;
    /** @title Note */
    note?: string;
  }[];
}
