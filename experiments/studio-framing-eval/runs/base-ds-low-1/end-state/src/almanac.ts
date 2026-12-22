// The cycle, the seasons and the kinds, named once for the whole app.
// The unions come from the ontology so the words on screen and the data can never drift.
import type { Entry } from './ontology';

export type Kind = Entry['kind'];
export type Stage = Entry['stage'];
export type Season = Entry['season'];

/** The cycle, in the order a person's attention moves through it. */
export const STAGES: readonly Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];
export const KINDS: readonly Kind[] = ['recipe', 'plant', 'adventure', 'memory'];
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

export const KIND_LABEL: Record<Kind, string> = {
  recipe: 'Recipe',
  plant: 'Plant',
  adventure: 'Adventure',
  memory: 'Memory',
};

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/**
 * Each season's colour, drawn from the theme so the whole almanac restyles with it.
 * Autumn things feel autumnal; nothing names a colour of its own.
 */
export const SEASON_THEME: Record<Season, { card: string; panel: string; badge: string; rule: string }> = {
  spring: {
    card: 'bg-secondary/10 border-secondary/30',
    panel: 'bg-base-100 border-secondary/40',
    badge: 'badge-secondary',
    rule: 'bg-secondary',
  },
  summer: {
    card: 'bg-accent/15 border-accent/40',
    panel: 'bg-base-100 border-accent/50',
    badge: 'badge-accent',
    rule: 'bg-accent',
  },
  autumn: {
    card: 'bg-primary/10 border-primary/30',
    panel: 'bg-base-100 border-primary/40',
    badge: 'badge-primary',
    rule: 'bg-primary',
  },
  winter: {
    card: 'bg-info/10 border-info/30',
    panel: 'bg-base-100 border-info/40',
    badge: 'badge-info',
    rule: 'bg-info',
  },
};

/**
 * What a recipe's page invites at each stage. The fields are the same wherever the page
 * sits; what changes is what the page offers you. Never an instruction — an invitation.
 */
export const RECIPE_INVITATION: Record<Stage, string> = {
  imagining: 'A dish you have only heard of. Who mentioned it? What might it be like?',
  learning: 'Where it came from, and what you found out. A first attempt can go here.',
  preparing: 'What you need and how it goes — the page to glance at with floury hands.',
  remembering: 'How it turned out. A photo, and a note for the season.',
  reflecting: 'What you would do differently. Next season’s preparing starts here.',
};

/**
 * What a plan's page invites at each stage — the same fields wherever it sits, and only
 * what the page offers changes. Never an instruction.
 */
export const PLAN_INVITATION: Record<Stage, string> = {
  imagining: 'An occasion you are only thinking about. What might it be?',
  learning: 'What you have found out about it — who came last time, what worked.',
  preparing: 'The recipes it needs and the lists it carries. The plan for the day.',
  remembering: 'How it went. A photo, and a note for the season.',
  reflecting: 'What you would do differently. Next year’s plan is tweaked from here.',
};

/**
 * Where each stage sits on the ring: Imagining at the top, then round clockwise, with
 * Reflecting leading gently back to Imagining. Returned as CSS percentages so the ring
 * works at any size.
 */
export function stageRingPosition(index: number): { left: string; top: string } {
  const angle = ((-90 + index * (360 / STAGES.length)) * Math.PI) / 180;
  const radius = 32; // percent of the ring's own box, leaving room for the labels
  return {
    left: `${50 + radius * Math.cos(angle)}%`,
    top: `${50 + radius * Math.sin(angle)}%`,
  };
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * A moment written as a person would say it: "October", or "October 2024" when it was
 * another year. Returns null for anything that is not a date, so a template can fall back.
 */
export function momentLabel(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const month = MONTHS[d.getMonth()];
  return d.getFullYear() === new Date().getFullYear() ? month : `${month} ${d.getFullYear()}`;
}

/** Spring first, winter last — the order a year turns in. */
export const SEASON_ORDER: Record<Season, number> = { spring: 0, summer: 1, autumn: 2, winter: 3 };

/** The season a date falls in, in the northern year: March–May spring, and so on. */
export function seasonOf(date: Date): Season {
  const month = date.getMonth();
  if (month === 11 || month <= 1) return 'winter';
  if (month <= 4) return 'spring';
  if (month <= 7) return 'summer';
  return 'autumn';
}

/** The years a person may file an entry under: a little ahead, and a long way back. */
export function yearChoices(thisYear: number): number[] {
  return Array.from({ length: 60 }, (_, i) => thisYear + 1 - i);
}

/**
 * The node of one person's almanac, worked out from their `sub` alone.
 *
 * Every almanac hangs under the app's `almanacs` node, and each person's is theirs alone.
 * A page has to find its own person's node without asking anyone, and an admin of the
 * workspace holds `admin` at every node (so "the node I may administer" names nothing for
 * them). Deriving the id from the person's own id gives every person exactly one almanac,
 * the same one on every device and on every page load.
 */
export async function almanacNodeId(sub: string): Promise<string> {
  const bytes = new TextEncoder().encode('gigi-kaizen-almanac:' + sub);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const b = digest.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The slug of one person's almanac node, unique among the almanacs' children. */
export function almanacSlug(nodeId: string): string {
  return `almanac-${nodeId.slice(0, 8)}`;
}
