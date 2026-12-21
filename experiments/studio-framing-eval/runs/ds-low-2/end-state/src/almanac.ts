/**
 * The almanac's own vocabulary: the five stages an entry moves through on its cycle, the
 * four real seasons of the year, and the four kinds of thing it can be. Kept in one place
 * so every view says the same words.
 *
 * "Cycle" is the five stages — Imagining, Learning, Preparing, Remembering, Reflecting —
 * and it is a circle: after Reflecting comes Imagining again. "Season" is only ever the
 * real one: spring, summer, autumn, winter.
 */

import type { Entry } from './ontology';

export const STAGES = [
  { id: 'imagining', label: 'Imagining', blurb: 'a seed of an idea, not yet named' },
  { id: 'learning', label: 'Learning', blurb: 'reading, asking, watching, trying' },
  { id: 'preparing', label: 'Preparing', blurb: 'gathering what it will need' },
  { id: 'remembering', label: 'Remembering', blurb: 'living it, and keeping it' },
  { id: 'reflecting', label: 'Reflecting', blurb: 'what it taught you' },
] as const;

export type StageId = (typeof STAGES)[number]['id'];

export const SEASONS = [
  { id: 'spring', label: 'Spring' },
  { id: 'summer', label: 'Summer' },
  { id: 'autumn', label: 'Autumn' },
  { id: 'winter', label: 'Winter' },
] as const;

export type SeasonId = (typeof SEASONS)[number]['id'];

export const KINDS = [
  { id: 'recipe', label: 'Recipe' },
  { id: 'plant', label: 'Plant' },
  { id: 'adventure', label: 'Adventure' },
  { id: 'memory', label: 'Memory' },
] as const;

export type KindId = (typeof KINDS)[number]['id'];

export const stageLabel = (id?: string): string => STAGES.find((s) => s.id === id)?.label ?? '';
export const stageBlurb = (id?: string): string => STAGES.find((s) => s.id === id)?.blurb ?? '';
export const seasonLabel = (id?: string): string => SEASONS.find((s) => s.id === id)?.label ?? '';
export const kindLabel = (id?: string): string => KINDS.find((k) => k.id === id)?.label ?? '';
export const stageOrder = (id?: string): number => STAGES.findIndex((s) => s.id === id);

/**
 * The class that gives an element its season's gentle tint, or '' when the entry isn't
 * tied to a season. The colours themselves live in `style.css`, beside the theme.
 */
export const seasonClass = (id?: string): string => (SEASONS.some((s) => s.id === id) ? `season-${id}` : '');

/**
 * A day written plainly — "12 October 2025" — from the `YYYY-MM-DD` a making stores.
 * Returns null for anything it cannot read, so a half-typed date never throws.
 */
export const dayLabel = (iso?: string): string | null => {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

/** Today as `YYYY-MM-DD`, in the reader's own time. */
export const todayIso = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * Move an entry to a stage of the cycle, keeping a quiet record of the day it got there.
 * The app never moves an entry by itself: this only runs when a person moves it.
 */
export function moveStage(entry: Entry, to: StageId): void {
  if (entry.stage === to) return;
  entry.stage = to;
  if (!entry.journey) entry.journey = [];
  const last = entry.journey[entry.journey.length - 1];
  if (last && last.stage === to) last.date = todayIso();
  else entry.journey.push({ stage: to, date: todayIso() });
}

/** The stage `offset` steps from `id`, going round the circle — past Reflecting is Imagining. */
export const stageFrom = (id: string | undefined, offset: number): (typeof STAGES)[number] => {
  const i = stageOrder(id);
  const n = STAGES.length;
  return STAGES[(((i < 0 ? 0 : i) + offset) % n + n) % n];
};
