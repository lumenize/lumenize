import type { Kind } from './kinds';
import type { Season } from './seasons';
import type { Feeling } from './feelings';

/**
 * The Inspiration shelf: a small, curated set of starting points. They are the app's
 * own words rather than anyone's data, so they live here and not in a resource.
 * Taking one makes the person's own copy, which keeps the template's slug in
 * `fromTemplate` so it quietly remembers where it began.
 */
export interface Template {
  /** What the copy remembers: the slug of the starting point it came from. */
  slug: string;
  title: string;
  kind: Kind;
  season: Season;
  feeling: Feeling;
  supporting?: Feeling[];
  /** A few words to begin with, in the imagining page. */
  imagining: string;
  learning?: string;
  /** The preparing page's own words — goes in the kind's planField. */
  plan?: string;
  lists?: { title: string; items: string[] }[];
}

export const TEMPLATES: Template[] = [
  {
    slug: 'plum-cake',
    title: 'A classic plum cake',
    kind: 'Recipe',
    season: 'summer',
    feeling: 'celebrate',
    supporting: ['gather'],
    imagining: 'A plum cake on a kitchen table, still warm, with the smell of vanilla in the room.',
    learning: 'Which plums hold their shape, and how much sugar they need when they are sharp.',
    plan: 'Cream the butter and sugar, fold in the flour, lay the halved plums cut side up, and bake until the edges catch.',
    lists: [
      { title: 'Shopping', items: ['Plums — a little under-ripe', 'Butter, flour, sugar', 'Vanilla'] },
      { title: 'Who to invite', items: ['Anyone who will sit a while'] },
      { title: 'The table', items: ['A linen cloth', 'A jug of cream'] },
    ],
  },
  {
    slug: 'soup-pot',
    title: 'A pot of soup for a cold evening',
    kind: 'Recipe',
    season: 'autumn',
    feeling: 'gather',
    supporting: ['rest'],
    imagining: 'A big pot on the stove, and the windows gone dark early.',
    learning: 'What is in the garden and the cupboard already, and what the soup wants to be.',
    plan: 'Soften the onions slowly, add what you have, cover with stock, and let it sit as long as it likes.',
    lists: [
      { title: 'Shopping', items: ['Onions and garlic', 'Stock', 'Bread to go with it'] },
      { title: 'Who to invite', items: ['Whoever is nearby on a cold night'] },
    ],
  },
  {
    slug: 'sunny-tomato',
    title: 'A tomato for a sunny bed',
    kind: 'Plant',
    season: 'spring',
    feeling: 'grow',
    supporting: ['dream'],
    imagining: 'A seed packet seen somewhere, and a warm wall with nothing against it yet.',
    learning: 'How much sun it wants, when to sow it, and how tall it will get.',
    plan: 'Sow indoors in early spring, pot on when the roots show, and plant out once the nights are warm.',
    lists: [
      { title: 'Seeds to find', items: ['A tomato that suits a sunny bed'] },
      { title: 'Jobs in the garden', items: ['Turn the bed over', 'Find the canes'] },
    ],
  },
  {
    slug: 'wildflowers',
    title: 'A corner left to wildflowers',
    kind: 'Plant',
    season: 'summer',
    feeling: 'rest',
    supporting: ['drift'],
    imagining: 'A corner of the garden nobody has decided about, left alone for a summer.',
    learning: 'What already grows there, and what a patch left alone turns into.',
    plan: 'Scatter a little seed, then do nothing at all until the autumn.',
    lists: [{ title: 'Seeds to find', items: ['A wildflower mix', 'Cornflowers'] }],
  },
  {
    slug: 'frost-walk',
    title: 'A first-frost walk',
    kind: 'Adventure',
    season: 'winter',
    feeling: 'explore',
    supporting: ['roam'],
    imagining: 'Out early, before anyone else, with the grass white and the path hard underfoot.',
    learning: 'Which path is sheltered, and where the sun reaches first.',
    plan: 'Go out at first light, walk the low path, and be home before the frost lifts.',
    lists: [
      { title: 'What to pack', items: ['Warm gloves', 'A flask'] },
      { title: 'The route', items: ['The low path out', 'Back along the hedge'] },
    ],
  },
  {
    slug: 'slow-train',
    title: 'A slow train somewhere new',
    kind: 'Adventure',
    season: 'autumn',
    feeling: 'roam',
    supporting: ['drift'],
    imagining: 'A train that stops everywhere, and a town you have never stepped off at.',
    learning: 'Which line has the best windows, and what is worth seeing at the far end.',
    plan: 'Take the slow train out, wander for an afternoon, and come back in the dark.',
    lists: [
      { title: 'What to pack', items: ['A book', 'A sandwich'] },
      { title: 'The route', items: ['Out on the slow line', 'Back in the evening'] },
    ],
  },
  {
    slug: 'first-spring-day',
    title: 'The first day of spring',
    kind: 'Memory',
    season: 'spring',
    feeling: 'dream',
    supporting: ['grow'],
    imagining: 'The first day you notice it is warm enough to sit outside.',
    learning: 'What was in flower that day, and who you told about it.',
    plan: 'Write down what you saw, and keep one small thing from the day.',
    lists: [{ title: 'Things to keep', items: ['A few words', 'A photo of the garden'] }],
  },
  {
    slug: 'long-lunch',
    title: 'A long lunch that ran late',
    kind: 'Memory',
    season: 'summer',
    feeling: 'gather',
    supporting: ['celebrate'],
    imagining: 'A table that stayed out all afternoon, and nobody looking at the time.',
    learning: 'Who was there, and what was said that you want to remember.',
    plan: 'Write down who came, what was on the table, and what made everyone laugh.',
    lists: [{ title: 'Who to tell', items: ['Everyone who was there'] }],
  },
];

export function templateBySlug(slug: string | undefined): Template | undefined {
  return slug ? TEMPLATES.find((t) => t.slug === slug) : undefined;
}

/** Whether a thing carrying these feelings answers to the one being wandered through. */
export function carriesFeeling(
  feeling: Feeling | undefined,
  supporting: Feeling[] | undefined,
  wanted: Feeling,
): boolean {
  return feeling === wanted || (supporting ?? []).includes(wanted);
}
