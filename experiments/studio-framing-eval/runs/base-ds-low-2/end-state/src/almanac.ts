/** The cycle, in its order, and the seasons — the words a person reads on the page. */

export const STAGES = [
  { key: 'imagining', label: 'Imagine', since: 'imagining', line: 'something you have heard of and want to try' },
  { key: 'learning', label: 'Learn', since: 'learning', line: 'reading about it, asking how it is done' },
  { key: 'preparing', label: 'Prepare', since: 'preparing', line: 'gathering what it needs' },
  { key: 'remembering', label: 'Remember', since: 'remembering', line: 'you made it — here is how it went' },
  { key: 'reflecting', label: 'Reflect', since: 'reflecting', line: 'looking back on it, season after season' },
] as const;

export const SEASONS = [
  { key: 'spring', label: 'Spring' },
  { key: 'summer', label: 'Summer' },
  { key: 'autumn', label: 'Autumn' },
  { key: 'winter', label: 'Winter' },
] as const;

export type StageKey = (typeof STAGES)[number]['key'];
export type SeasonKey = (typeof SEASONS)[number]['key'];

/** The plain word on a button: Imagine, Learn, Prepare, Remember, Reflect. */
export const stageLabel = (key?: string) => STAGES.find((s) => s.key === key)?.label ?? key ?? '';

/**
 * The word in the history line, where it follows "since": "learning since 20 October".
 * The plain word would read like a command there, so the history keeps the -ing form.
 */
export const sinceLabel = (key?: string) => STAGES.find((s) => s.key === key)?.since ?? key ?? '';

export const seasonLabel = (key?: string) => SEASONS.find((s) => s.key === key)?.label ?? '';

/** A day as a person would write it in the margin: "3 October", with the year when it is not this one. */
export function formatDay(when: Date | string): string {
  const d = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}
