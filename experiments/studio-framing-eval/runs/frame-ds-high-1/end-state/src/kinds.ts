import type { Stage } from './seasons';

/** The four kinds of thing the almanac keeps. Each is its own resource type. */
export type Kind = 'Recipe' | 'Plant' | 'Adventure' | 'Memory';

export const KINDS: Kind[] = ['Recipe', 'Plant', 'Adventure', 'Memory'];

/** One entry on a page: which kind of thing it is, and its id. */
export type EntryRef = { kind: Kind; id: string };

export interface KindWords {
  /** 'recipe' — in the middle of a sentence */
  one: string;
  /** 'Recipe' — on a chip or a heading */
  One: string;
  /** The button that begins one: "Keep a recipe" */
  keepButton: string;
  /** The heading of the form that keeps one */
  newHeading: string;
  namePlaceholder: string;
  imaginingPlaceholder: string;
  learningPlaceholder: string;
  cameFromPlaceholder: string;
  /** The field the preparing page's own words live in. */
  planField: 'recipe' | 'growing' | 'plan' | 'keeping';
  planLabel: string;
  planPlaceholder: string;
  listPlaceholder: string;
  rememberingPlaceholder: string;
  reflectingPlaceholder: string;
  /** Letting it go: "Let this recipe go" */
  letGo: string;
  /** The gentle line under "Preparing" while it is the stage it is in. */
  preparingHint: string;
}

/** The words each kind uses — the same cycle, a little different in the garden. */
export const KIND_WORDS: Record<Kind, KindWords> = {
  Recipe: {
    one: 'recipe',
    One: 'Recipe',
    keepButton: 'Keep a recipe',
    newHeading: 'Something new to keep',
    namePlaceholder: 'Plum cake',
    imaginingPlaceholder: 'A photo I saw somewhere, a smell I remember…',
    learningPlaceholder: 'What you want to try…',
    cameFromPlaceholder: "Grandma's notebook, a friend, a book…",
    planField: 'recipe',
    planLabel: 'The recipe itself',
    planPlaceholder: 'What goes in, and what to do…',
    listPlaceholder: 'Shopping, who to invite, the table…',
    rememberingPlaceholder: 'What happened, and what you would do differently…',
    reflectingPlaceholder: 'A season later — what it meant…',
    letGo: 'Let this recipe go',
    preparingHint: 'The recipe itself, and the little plan around it.',
  },
  Plant: {
    one: 'plant',
    One: 'Plant',
    keepButton: 'Keep a plant',
    newHeading: 'A plant to keep',
    namePlaceholder: 'Tomato',
    imaginingPlaceholder: 'A seed packet seen somewhere, a corner of the garden…',
    learningPlaceholder: 'What it likes, when to sow it…',
    cameFromPlaceholder: "A neighbour's seed, the allotment, a book…",
    planField: 'growing',
    planLabel: 'How to grow it',
    planPlaceholder: 'When to sow, where it likes to be, what it needs…',
    listPlaceholder: 'Seeds to find, jobs in the garden, who to ask…',
    rememberingPlaceholder: 'How it grew, and what you would do differently…',
    reflectingPlaceholder: 'A season later — what it gave, and what it taught…',
    letGo: 'Let this plant go',
    preparingHint: 'How to grow it, and the little plan around it.',
  },
  Adventure: {
    one: 'adventure',
    One: 'Adventure',
    keepButton: 'Keep an adventure',
    newHeading: 'An adventure to keep',
    namePlaceholder: 'A walk along the coast',
    imaginingPlaceholder: 'A path seen on a map, a place someone mentioned…',
    learningPlaceholder: 'What to know before going…',
    cameFromPlaceholder: "A friend's suggestion, a map, a book…",
    planField: 'plan',
    planLabel: 'The plan',
    planPlaceholder: 'Where to go, what to take, who to go with…',
    listPlaceholder: 'What to pack, who to invite, the route…',
    rememberingPlaceholder: 'How it went, and what you would do differently…',
    reflectingPlaceholder: 'A season later — what you still carry from it…',
    letGo: 'Let this adventure go',
    preparingHint: 'The plan itself, and the little lists around it.',
  },
  Memory: {
    one: 'memory',
    One: 'Memory',
    keepButton: 'Keep a memory',
    newHeading: 'A memory to keep',
    namePlaceholder: 'The first frost',
    imaginingPlaceholder: 'Something that happened, a few words to hold it…',
    learningPlaceholder: 'What you have come to understand about it…',
    cameFromPlaceholder: 'Who was there, where it happened…',
    planField: 'keeping',
    planLabel: 'How to keep it',
    planPlaceholder: 'Who to tell, what to write down, which photo to print…',
    listPlaceholder: 'Who to tell, photos to find, things to keep…',
    rememberingPlaceholder: 'What happened, in your own words…',
    reflectingPlaceholder: 'A season later — what it meant…',
    letGo: 'Let this memory go',
    preparingHint: 'How to keep it, and the little lists around it.',
  },
};

/**
 * The one line a card shows for the stage an entry is in: the notebook page
 * that belongs to that stage, or the preparing page's own words.
 */
export function stageText(kind: Kind, value: Record<string, any> | undefined, stage: Stage): string {
  if (!value) return '';
  const field = stage === 'preparing' ? KIND_WORDS[kind].planField : stage;
  const text = value[field];
  return typeof text === 'string' ? text.trim() : '';
}
