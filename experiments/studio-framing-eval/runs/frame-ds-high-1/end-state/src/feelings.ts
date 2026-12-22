/**
 * The eight feelings a thing can carry — one main, and a couple of supporting ones.
 * A feeling is never a colour of its own: an entry's colour is its season's.
 */
export type Feeling =
  | 'dream'
  | 'grow'
  | 'drift'
  | 'roam'
  | 'gather'
  | 'celebrate'
  | 'explore'
  | 'rest';

export const FEELINGS: Feeling[] = [
  'dream',
  'grow',
  'drift',
  'roam',
  'gather',
  'celebrate',
  'explore',
  'rest',
];

export const FEELING_LABEL: Record<Feeling, string> = {
  dream: 'Dream',
  grow: 'Grow',
  drift: 'Drift',
  roam: 'Roam',
  gather: 'Gather',
  celebrate: 'Celebrate',
  explore: 'Explore',
  rest: 'Rest',
};

/** A gentle line for each, shown when wandering through one. */
export const FEELING_HINT: Record<Feeling, string> = {
  dream: 'Things you have only begun to imagine.',
  grow: 'Things you are tending, a little at a time.',
  drift: 'Things with no hurry in them at all.',
  roam: 'Somewhere to go, and the way there.',
  gather: 'Bringing people round a table.',
  celebrate: 'The day itself, and everything around it.',
  explore: 'Somewhere you have not been yet.',
  rest: 'Things that ask nothing of you.',
};

export function isFeeling(value: unknown): value is Feeling {
  return typeof value === 'string' && (FEELINGS as string[]).includes(value);
}

/** A feeling's name, or nothing at all for a value the app does not know. */
export function feelingLabel(value: unknown): string {
  return isFeeling(value) ? FEELING_LABEL[value] : '';
}
