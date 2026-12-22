// Seasons, stages, and the small helpers every page shares.
import Sparkles from '~icons/lucide/sparkles';
import BookOpen from '~icons/lucide/book-open';
import ClipboardList from '~icons/lucide/clipboard-list';
import Heart from '~icons/lucide/heart';
import Moon from '~icons/lucide/moon';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Hemisphere = 'northern' | 'southern';
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

export const STAGE_INFO: Record<Stage, { label: string; prompt: string }> = {
  imagining: { label: 'Imagining', prompt: 'What caught your eye? A little note is plenty.' },
  learning: { label: 'Learning', prompt: 'Who did you ask, what did you find? Jot down the tricks.' },
  preparing: { label: 'Preparing', prompt: 'The small plan: what to gather, who is coming.' },
  remembering: { label: 'Remembering', prompt: 'How did the day go? What would you do differently?' },
  reflecting: { label: 'Reflecting', prompt: 'What did this mean to you?' },
};

/** Stand-in icons for each stage, until the drawn ones arrive. */
export const STAGE_ICONS: Record<Stage, typeof Sparkles> = {
  imagining: Sparkles,
  learning: BookOpen,
  preparing: ClipboardList,
  remembering: Heart,
  reflecting: Moon,
};

/** The stage after this one; reflecting comes back round to imagining. */
export function nextStage(s: Stage): Stage {
  return STAGES[(STAGES.indexOf(s) + 1) % STAGES.length];
}

/**
 * A phrase set mid-sentence ("…, from scribbled inside her old cookbook"): its first letter
 * is lowered when the first word is an ordinary word, and kept for a name like "Aunt Rosa".
 */
export function midSentence(text: string): string {
  const first = /^[A-Za-z]+/.exec(text)?.[0];
  if (!first || first.length < 2 || first !== first[0] + first.slice(1).toLowerCase()) return text;
  const ordinary = /^(a|an|the|her|his|my|our|their|its|your|from|in|inside|on|at|by|with|off|out|of|an?other|old|one|some|this|that|back|handed|passed|written|scribbled|copied|torn|found|given|taken|cut|clipped)$/i;
  if (ordinary.test(first) || /(ed|ing|ly)$/i.test(first)) return text[0].toLowerCase() + text.slice(1);
  return text;
}

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter',
};

/** Whole class strings, so Tailwind finds each one. */
export const SEASON_CLASSES: Record<Season, { card: string; badge: string; band: string; text: string }> = {
  spring: { card: 'border-l-4 border-spring bg-spring/10', badge: 'bg-spring text-spring-content', band: 'bg-spring/20', text: 'text-spring' },
  summer: { card: 'border-l-4 border-summer bg-summer/10', badge: 'bg-summer text-summer-content', band: 'bg-summer/25', text: 'text-summer' },
  autumn: { card: 'border-l-4 border-autumn bg-autumn/10', badge: 'bg-autumn text-autumn-content', band: 'bg-autumn/20', text: 'text-autumn' },
  winter: { card: 'border-l-4 border-winter bg-winter/10', badge: 'bg-winter text-winter-content', band: 'bg-winter/20', text: 'text-winter' },
};

/** Year and month of a 'YYYY-MM-DD' day or an ISO moment, or null when it cannot be read. */
function yearMonth(date: string | undefined): { y: number; m: number } | null {
  if (!date) return null;
  const match = /^(\d{4})-(\d{2})/.exec(date);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (m < 1 || m > 12) return null;
  return { y, m };
}

const NORTH: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
const SOUTH: Season[] = ['summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter', 'winter', 'winter', 'spring', 'spring', 'spring', 'summer'];

/** The season a date falls in, by month, or null for a date that cannot be read. */
export function seasonOf(date: string | undefined, hemisphere: Hemisphere): Season | null {
  const ym = yearMonth(date);
  if (!ym) return null;
  return (hemisphere === 'southern' ? SOUTH : NORTH)[ym.m - 1];
}

/** "Autumn 2025", or "Winter 2025–26" for a season that spans the new year. */
export function seasonName(date: string | undefined, hemisphere: Hemisphere): string | null {
  const ym = yearMonth(date);
  const season = seasonOf(date, hemisphere);
  if (!ym || !season) return null;
  const spans = (hemisphere === 'northern' && season === 'winter') || (hemisphere === 'southern' && season === 'summer');
  if (!spans) return `${SEASON_LABEL[season]} ${ym.y}`;
  const start = ym.m === 12 ? ym.y : ym.y - 1;
  return `${SEASON_LABEL[season]} ${start}–${String((start + 1) % 100).padStart(2, '0')}`;
}

/** The date a round's season follows: the day itself once set, until then the day it was started. */
export function roundDate(round: { day?: string; moves: { at: string }[] }): string | undefined {
  return round.day || round.moves[0]?.at;
}

/** A friendly date, or null for one that cannot be read. */
export function formatDay(date: string | undefined): string | null {
  if (!date) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return null;
  const d = date.length > 10 ? new Date(date) : new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Today as 'YYYY-MM-DD' in the person's own time zone. */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
