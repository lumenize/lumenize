import type { Stage } from './stages';

/** The four kinds of entry an almanac holds. All four move through the same five stages. */
export const KINDS = ['recipe', 'plant', 'adventure', 'memory'] as const;

export type Kind = (typeof KINDS)[number];

export const KIND_LABEL: Record<Kind, string> = {
  recipe: 'Recipe',
  plant: 'Plant',
  adventure: 'Adventure',
  memory: 'Memory',
};

/** How the button that starts one reads: "A recipe", "A plant". */
export const KIND_PROMPT: Record<Kind, string> = {
  recipe: 'A recipe',
  plant: 'A plant',
  adventure: 'An adventure',
  memory: 'A memory',
};

/** A quiet outline badge for each kind, from the app's theme. */
export const KIND_BADGE: Record<Kind, string> = {
  recipe: 'badge-primary',
  plant: 'badge-success',
  adventure: 'badge-info',
  memory: 'badge-secondary',
};

/** What goes into each stage, which is the one thing that differs by kind. */
export const KIND_STAGE_BLURB: Record<Kind, Record<Stage, string>> = {
  recipe: {
    imagining: 'The seed of the idea — a photo, a few words.',
    learning: 'The recipe itself, and what you found out about it.',
    preparing: 'The little plan for the day — what to buy, who to ask, how to set the table.',
    remembering: 'How it went, while it is fresh.',
    reflecting: 'What you would do differently next time round.',
  },
  plant: {
    imagining: 'Where you first saw it, and why you want to grow it.',
    learning: 'When to sow it, how much sun and water it wants.',
    preparing: 'Seeds, pots, and the spot by the fence.',
    remembering: 'How it did — the flowers, the beans, the harvest.',
    reflecting: 'Whether to grow it again next spring.',
  },
  adventure: {
    imagining: 'Somewhere you have been meaning to go.',
    learning: 'What the way there is like, and when to go.',
    preparing: 'What to bring, who to ask along, the way there.',
    remembering: 'How the day went, while it is fresh.',
    reflecting: 'What to do again, and what to leave out next time.',
  },
  memory: {
    imagining: 'A moment you want to keep.',
    learning: 'What you remember of it, and who was there.',
    preparing: 'Who to gather, what to bring out, the story to tell.',
    remembering: 'The day itself, written down while it is fresh.',
    reflecting: 'What it meant, looking back.',
  },
};

/** The gentle prompt inside each stage's textarea, by kind. */
export const KIND_PLACEHOLDER: Record<Kind, Record<Stage, string>> = {
  recipe: {
    imagining: 'The first spark of the idea…',
    learning: 'The recipe itself, and what you found out about it…',
    preparing: 'The little plan for the day…',
    remembering: 'How it went, while it is fresh…',
    reflecting: 'What you would do differently next time round…',
  },
  plant: {
    imagining: 'Where you saw it, and why you want to grow it…',
    learning: 'When to sow, how much sun, how much water…',
    preparing: 'The little plan for the patch…',
    remembering: 'How it did this year…',
    reflecting: 'Whether to grow it again next spring…',
  },
  adventure: {
    imagining: 'Somewhere you have been meaning to go…',
    learning: 'What the way there is like, and when to go…',
    preparing: 'The little plan for the day out…',
    remembering: 'How the day went…',
    reflecting: 'What you would do again, or leave out…',
  },
  memory: {
    imagining: 'The moment you want to keep…',
    learning: 'What you remember of it, and who was there…',
    preparing: 'Who to gather, and what to bring out…',
    remembering: 'The day itself, written down while it is fresh…',
    reflecting: 'What it meant, looking back…',
  },
};

/** The lists a new entry of each kind starts with, beside its little plan. */
export const KIND_LISTS: Record<Kind, string[]> = {
  recipe: ['Shopping', 'Invitations', 'Decorating'],
  plant: ['Seeds & plants', 'Pots & soil', 'A spot for it'],
  adventure: ['What to bring', 'Who to ask', 'The way there'],
  memory: ['Who to gather', 'What to bring out', 'The story to tell'],
};

/** A kind read back from a value that may be old or missing. Never throws. */
export function kindOf(value: unknown): Kind {
  return KINDS.includes(value as Kind) ? (value as Kind) : 'recipe';
}
