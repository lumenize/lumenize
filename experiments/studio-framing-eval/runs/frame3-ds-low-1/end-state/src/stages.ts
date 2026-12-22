/** The five stages of the cycle, in the order they come round. */
export const STAGES = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'] as const;

export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

export const STAGE_BLURB: Record<Stage, string> = {
  imagining: 'The seed of the idea — a photo, a few words.',
  learning: 'What you found out: where it comes from, how it works.',
  preparing: 'The little plan — what to buy, who to ask, how to set the table.',
  remembering: 'How it went, while it is fresh.',
  reflecting: 'What you would do differently next time round.',
};

/** A dot or badge colour for each stage, from the app's theme. */
export const STAGE_DOT: Record<Stage, string> = {
  imagining: 'bg-secondary',
  learning: 'bg-info',
  preparing: 'bg-accent',
  remembering: 'bg-success',
  reflecting: 'bg-warning',
};

export const STAGE_BADGE: Record<Stage, string> = {
  imagining: 'badge-secondary',
  learning: 'badge-info',
  preparing: 'badge-accent',
  remembering: 'badge-success',
  reflecting: 'badge-warning',
};

/** A day, written the way a person would write it. Never throws. */
export function formatDay(value: unknown): string {
  if (!value) return '';
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}
