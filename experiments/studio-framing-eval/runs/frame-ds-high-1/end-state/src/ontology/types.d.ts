/**
 * types.d.ts — the app's data model as TypeScript types.
 *
 * Gigi Kaizen is a personal seasonal almanac. It keeps four kinds of thing —
 * recipes, plants, adventures and memories — and all four move through the same
 * cycle: imagining, learning, preparing, remembering, reflecting. Each comes
 * round again with the seasons.
 *
 * Every union and inline object is written out in place: a field typed with a
 * named type alias or interface reads in the store as a reference id (a string),
 * so the shapes live inline here and the app's own types live in src/seasons.ts,
 * src/kinds.ts and src/feelings.ts.
 */

/**
 * @title Recipe
 * @description Something to cook, kept through the seasons.
 */
export interface Recipe {
  /** @title Name */
  title: string;

  /**
   * @title Season
   * @description Which season it belongs to — its colour follows this.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Stage
   * @description Where it is in the cycle now. One stage at a time.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Imagining
   * @longform
   */
  imagining?: string;

  /**
   * @title Learning
   * @longform
   */
  learning?: string;

  /**
   * @title The recipe
   * @longform
   */
  recipe?: string;

  /**
   * @title Remembering
   * @longform
   */
  remembering?: string;

  /**
   * @title Reflecting
   * @longform
   */
  reflecting?: string;

  /**
   * @title Preparing
   * @description The little project plan: its own lists — shopping, who to invite, the table.
   */
  preparing?: {
    /** @title Lists */
    lists: {
      /** @title Name */
      title: string;
      /** @title Lines */
      items: string[];
    }[];
  };

  /** @title Photos */
  photos?: _File[];

  /**
   * @title How it has come round
   * @description Every move through the cycle, with the moment it moved.
   */
  history: {
    /** @title Stage */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: Date;
  }[];

  /**
   * @title Written by
   * @description The profile id of whoever wrote it, so the name is read from their profile.
   */
  writtenBy?: string;

  /** @title Where it came from */
  cameFrom?: string;

  /**
   * @title Feeling
   * @description The one feeling it carries — dream, grow, drift, roam, gather, celebrate, explore or rest.
   */
  feeling?: 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

  /**
   * @title Also feels like
   * @description A couple of supporting feelings, if it carries more than one.
   */
  supporting?: ('dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest')[];

  /**
   * @title Began from
   * @description The slug of the template on the Inspiration shelf it was taken from, if it began there.
   */
  fromTemplate?: string;

  /**
   * @title Rounds gone by
   * @description Each time round already put to rest — its notes, its lists and the dates it moved — kept so you can look back on it.
   */
  rounds?: {
    /** @title Rounds gone by */
    past: {
      /** @title Imagining */
      imagining?: string;
      /** @title Learning */
      learning?: string;
      /** @title The recipe */
      recipe?: string;
      /** @title Remembering */
      remembering?: string;
      /** @title Reflecting */
      reflecting?: string;
      /** @title Lists */
      lists: {
        /** @title Name */
        title: string;
        /** @title Lines */
        items: string[];
      }[];
      /** @title How it came round */
      moves: {
        /** @title Stage */
        stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
        /** @title When */
        at: Date;
      }[];
    }[];
  };
}

/**
 * @title Plant
 * @description Something growing, kept through the seasons.
 */
export interface Plant {
  /** @title Name */
  title: string;

  /**
   * @title Season
   * @description Which season it belongs to — its colour follows this.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Stage
   * @description Where it is in the cycle now. One stage at a time.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Imagining
   * @longform
   */
  imagining?: string;

  /**
   * @title Learning
   * @longform
   */
  learning?: string;

  /**
   * @title How to grow it
   * @longform
   */
  growing?: string;

  /**
   * @title Remembering
   * @longform
   */
  remembering?: string;

  /**
   * @title Reflecting
   * @longform
   */
  reflecting?: string;

  /**
   * @title Preparing
   * @description The little plan around it: its own lists — seeds to find, jobs in the garden, who to ask.
   */
  preparing?: {
    /** @title Lists */
    lists: {
      /** @title Name */
      title: string;
      /** @title Lines */
      items: string[];
    }[];
  };

  /** @title Photos */
  photos?: _File[];

  /**
   * @title How it has come round
   * @description Every move through the cycle, with the moment it moved.
   */
  history: {
    /** @title Stage */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: Date;
  }[];

  /**
   * @title Written by
   * @description The profile id of whoever wrote it, so the name is read from their profile.
   */
  writtenBy?: string;

  /** @title Where it came from */
  cameFrom?: string;

  /**
   * @title Feeling
   * @description The one feeling it carries — dream, grow, drift, roam, gather, celebrate, explore or rest.
   */
  feeling?: 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

  /**
   * @title Also feels like
   * @description A couple of supporting feelings, if it carries more than one.
   */
  supporting?: ('dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest')[];

  /**
   * @title Began from
   * @description The slug of the template on the Inspiration shelf it was taken from, if it began there.
   */
  fromTemplate?: string;

  /**
   * @title Rounds gone by
   * @description Each time round already put to rest — its notes, its lists and the dates it moved — kept so you can look back on it.
   */
  rounds?: {
    /** @title Rounds gone by */
    past: {
      /** @title Imagining */
      imagining?: string;
      /** @title Learning */
      learning?: string;
      /** @title How to grow it */
      growing?: string;
      /** @title Remembering */
      remembering?: string;
      /** @title Reflecting */
      reflecting?: string;
      /** @title Lists */
      lists: {
        /** @title Name */
        title: string;
        /** @title Lines */
        items: string[];
      }[];
      /** @title How it came round */
      moves: {
        /** @title Stage */
        stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
        /** @title When */
        at: Date;
      }[];
    }[];
  };
}

/**
 * @title Adventure
 * @description Somewhere to go, kept through the seasons.
 */
export interface Adventure {
  /** @title Name */
  title: string;

  /**
   * @title Season
   * @description Which season it belongs to — its colour follows this.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Stage
   * @description Where it is in the cycle now. One stage at a time.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Imagining
   * @longform
   */
  imagining?: string;

  /**
   * @title Learning
   * @longform
   */
  learning?: string;

  /**
   * @title The plan
   * @longform
   */
  plan?: string;

  /**
   * @title Remembering
   * @longform
   */
  remembering?: string;

  /**
   * @title Reflecting
   * @longform
   */
  reflecting?: string;

  /**
   * @title Preparing
   * @description The little plan around it: its own lists — what to pack, who to invite, the route.
   */
  preparing?: {
    /** @title Lists */
    lists: {
      /** @title Name */
      title: string;
      /** @title Lines */
      items: string[];
    }[];
  };

  /** @title Photos */
  photos?: _File[];

  /**
   * @title How it has come round
   * @description Every move through the cycle, with the moment it moved.
   */
  history: {
    /** @title Stage */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: Date;
  }[];

  /**
   * @title Written by
   * @description The profile id of whoever wrote it, so the name is read from their profile.
   */
  writtenBy?: string;

  /** @title Where it came from */
  cameFrom?: string;

  /**
   * @title Feeling
   * @description The one feeling it carries — dream, grow, drift, roam, gather, celebrate, explore or rest.
   */
  feeling?: 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

  /**
   * @title Also feels like
   * @description A couple of supporting feelings, if it carries more than one.
   */
  supporting?: ('dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest')[];

  /**
   * @title Began from
   * @description The slug of the template on the Inspiration shelf it was taken from, if it began there.
   */
  fromTemplate?: string;

  /**
   * @title Rounds gone by
   * @description Each time round already put to rest — its notes, its lists and the dates it moved — kept so you can look back on it.
   */
  rounds?: {
    /** @title Rounds gone by */
    past: {
      /** @title Imagining */
      imagining?: string;
      /** @title Learning */
      learning?: string;
      /** @title The plan */
      plan?: string;
      /** @title Remembering */
      remembering?: string;
      /** @title Reflecting */
      reflecting?: string;
      /** @title Lists */
      lists: {
        /** @title Name */
        title: string;
        /** @title Lines */
        items: string[];
      }[];
      /** @title How it came round */
      moves: {
        /** @title Stage */
        stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
        /** @title When */
        at: Date;
      }[];
    }[];
  };
}

/**
 * @title Memory
 * @description Something that happened, kept through the seasons.
 */
export interface Memory {
  /** @title Name */
  title: string;

  /**
   * @title Season
   * @description Which season it belongs to — its colour follows this.
   */
  season: 'spring' | 'summer' | 'autumn' | 'winter';

  /**
   * @title Stage
   * @description Where it is in the cycle now. One stage at a time.
   */
  stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

  /**
   * @title Imagining
   * @longform
   */
  imagining?: string;

  /**
   * @title Learning
   * @longform
   */
  learning?: string;

  /**
   * @title How to keep it
   * @longform
   */
  keeping?: string;

  /**
   * @title Remembering
   * @longform
   */
  remembering?: string;

  /**
   * @title Reflecting
   * @longform
   */
  reflecting?: string;

  /**
   * @title Preparing
   * @description The little plan around it: its own lists — who to tell, photos to find, things to keep.
   */
  preparing?: {
    /** @title Lists */
    lists: {
      /** @title Name */
      title: string;
      /** @title Lines */
      items: string[];
    }[];
  };

  /** @title Photos */
  photos?: _File[];

  /**
   * @title How it has come round
   * @description Every move through the cycle, with the moment it moved.
   */
  history: {
    /** @title Stage */
    stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
    /** @title When */
    at: Date;
  }[];

  /**
   * @title Written by
   * @description The profile id of whoever wrote it, so the name is read from their profile.
   */
  writtenBy?: string;

  /** @title Where it came from */
  cameFrom?: string;

  /**
   * @title Feeling
   * @description The one feeling it carries — dream, grow, drift, roam, gather, celebrate, explore or rest.
   */
  feeling?: 'dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest';

  /**
   * @title Also feels like
   * @description A couple of supporting feelings, if it carries more than one.
   */
  supporting?: ('dream' | 'grow' | 'drift' | 'roam' | 'gather' | 'celebrate' | 'explore' | 'rest')[];

  /**
   * @title Began from
   * @description The slug of the template on the Inspiration shelf it was taken from, if it began there.
   */
  fromTemplate?: string;

  /**
   * @title Rounds gone by
   * @description Each time round already put to rest — its notes, its lists and the dates it moved — kept so you can look back on it.
   */
  rounds?: {
    /** @title Rounds gone by */
    past: {
      /** @title Imagining */
      imagining?: string;
      /** @title Learning */
      learning?: string;
      /** @title How to keep it */
      keeping?: string;
      /** @title Remembering */
      remembering?: string;
      /** @title Reflecting */
      reflecting?: string;
      /** @title Lists */
      lists: {
        /** @title Name */
        title: string;
        /** @title Lines */
        items: string[];
      }[];
      /** @title How it came round */
      moves: {
        /** @title Stage */
        stage: 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
        /** @title When */
        at: Date;
      }[];
    }[];
  };
}
