/**
 * types.d.ts — the app's data model as TypeScript types (ADR-001: types ARE the schema).
 * Pages import these types from `./ontology`, through `index.ts`.
 *
 * Gigi Kaizen keeps one almanac per person. For now it holds recipes only; plants,
 * adventures and memories get their own types later, each with its own parts.
 * Who may see or change a recipe is decided by the org tree (each person's almanac is a
 * node), never by a field here. `author` and `source` are provenance, not access.
 */

/**
 * @title Recipe
 * @description One recipe in a person's almanac, moving gently through the cycle: imagining, learning, preparing, remembering, reflecting. It goes round again season after season as the same entry, with each earlier round's pages kept underneath.
 */
export interface Recipe {
  /** @title Name */
  name: string;

  /** @title Season */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Year
   * @description The year of the round it is in now.
   */
  year: number;

  /**
   * @title Page of the cycle
   * @description The page the recipe is on now. Moving it along is turning a page, not completing a task.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Its story so far
   * @description Each time the recipe turned to a page, oldest first, across every round: which page, when (an ISO date and time), whether it turned back, and whether it came round again to imagining for a new round. Kept as a gentle memory, shown as "turned to preparing in early December", never as a deadline.
   */
  turns?: {
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    at: string;
    back?: boolean;
    again?: boolean;
  }[];

  /** @title Ingredients */
  ingredients: { item: string; amount?: string }[];

  /**
   * @title Pages
   * @description A page of notes for each stage of the cycle, for the round it is in now.
   */
  pages: {
    imagining?: string;
    learning?: string;
    preparing?: string;
    remembering?: string;
    reflecting?: string;
  };

  /**
   * @title Earlier rounds
   * @description The rounds it has been through before, oldest first, folded underneath: each one's season and year, the ingredients it used, and its five pages as they were left.
   */
  rounds?: {
    year: number;
    season: 'spring' | 'summer' | 'autumn' | 'winter';
    ingredients: { item: string; amount?: string }[];
    pages: {
      imagining?: string;
      learning?: string;
      preparing?: string;
      remembering?: string;
      reflecting?: string;
    };
  }[];

  /**
   * @title Written by
   * @description Who wrote the recipe, kept as it should be remembered (e.g. "Grandma Rose"). profileId is set when they wrote it in the app. It travels with the recipe when it is handed down.
   */
  author: { name: string; profileId?: string };

  /**
   * @title Came from
   * @description Where the recipe came from, in the keeper's own words: a card in a tin, a cookbook, a friend's kitchen.
   */
  source?: string;

  /**
   * @title Handed down from
   * @description The recipe this one was copied from when it was passed down into this almanac.
   */
  handedDownFrom?: Recipe;
}

/**
 * @title Almanac settings
 * @description How one almanac is kept. One per almanac, attached to the almanac's own node.
 */
export interface AlmanacSettings {
  /**
   * @title Hemisphere
   * @description Which half of the world the seasons follow, so the almanac opens on the season it really is where its keeper lives.
   */
  hemisphere: 'northern' | 'southern';
}
