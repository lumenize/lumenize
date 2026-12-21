import { reactive } from 'vue';

export type Kind = 'recipe' | 'plant' | 'adventure' | 'memory';
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export const KINDS: { value: Kind; label: string }[] = [
  { value: 'recipe', label: 'Recipe' },
  { value: 'plant', label: 'Plant' },
  { value: 'adventure', label: 'Adventure' },
  { value: 'memory', label: 'Memory' },
];

export const STAGES: { value: Stage; label: string; hint: string }[] = [
  { value: 'imagining', label: 'Imagining', hint: 'Dreaming it up' },
  { value: 'learning', label: 'Learning', hint: 'Finding out more' },
  { value: 'preparing', label: 'Preparing', hint: 'Getting ready' },
  { value: 'remembering', label: 'Remembering', hint: 'Writing down how it went' },
  { value: 'reflecting', label: 'Reflecting', hint: 'Looking back' },
];

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const stageLabel = (s: Stage) => STAGES.find((x) => x.value === s)?.label ?? s;
export const kindLabel = (k: Kind) => KINDS.find((x) => x.value === k)?.label ?? k;
export const seasonLabel = (s: Season) => s.charAt(0).toUpperCase() + s.slice(1);

export interface SeasonYear { season: Season; year: number }

export type Hemisphere = 'northern' | 'southern';

/**
 * The seasons in the order a year of the almanac runs through them. A season belongs to the
 * year it starts in, so the season that starts in December carries that December's year.
 */
const ORDER: Record<Hemisphere, Season[]> = {
  northern: ['spring', 'summer', 'autumn', 'winter'],
  southern: ['autumn', 'winter', 'spring', 'summer'],
};

/** The season a date falls in, by meteorological season. December starts a new season. */
export function seasonOf(d: Date, h: Hemisphere = 'northern'): SeasonYear {
  const m = d.getMonth();
  const y = d.getFullYear();
  // Index into ORDER[h]: Mar–May 0, Jun–Aug 1, Sep–Nov 2, Dec–Feb 3.
  if (m <= 1) return { season: ORDER[h][3], year: y - 1 };
  if (m <= 4) return { season: ORDER[h][0], year: y };
  if (m <= 7) return { season: ORDER[h][1], year: y };
  if (m <= 10) return { season: ORDER[h][2], year: y };
  return { season: ORDER[h][3], year: y };
}

const MONTHS = ['March to May', 'June to August', 'September to November', 'December to February'];
/** "March to May" — the months a season spans in this hemisphere. */
export const seasonMonths = (s: Season, h: Hemisphere = 'northern') => MONTHS[ORDER[h].indexOf(s)] ?? '';

export function shiftSeason(s: SeasonYear, by: number, h: Hemisphere = 'northern'): SeasonYear {
  const order = ORDER[h];
  const i = order.indexOf(s.season) + by;
  const yearShift = Math.floor(i / 4);
  return { season: order[((i % 4) + 4) % 4], year: s.year + yearShift };
}

/** A season-year as one number that sorts in time order, for this hemisphere. */
const ordinal = (s: SeasonYear, h: Hemisphere) => s.year * 4 + ORDER[h].indexOf(s.season);

/**
 * The next time a page's own season comes round: the first season of that name from today
 * on that is also after the page's last turn. Autumn's plum cake, opened in winter, gets next autumn.
 */
export function nextTimeRound(last: SeasonYear, h: Hemisphere = 'northern', today = new Date()): SeasonYear {
  let c = seasonOf(today, h);
  for (let i = 0; i < 12; i++) {
    if (c.season === last.season && ordinal(c, h) > ordinal(last, h)) return c;
    c = shiftSeason(c, 1, h);
  }
  return shiftSeason(last, 4, h);
}

export const seasonKey = (s: SeasonYear) => `${s.season}-${s.year}`;

/** "autumn-2025" → { season, year }, or null for anything else. */
export function parseSeasonKey(key: string | null | undefined): SeasonYear | null {
  if (!key) return null;
  const m = /^(spring|summer|autumn|winter)-(\d{4})$/.exec(key);
  return m ? { season: m[1] as Season, year: Number(m[2]) } : null;
}

/** What a recipe page asks at each stage, in place of the plain notes prompt. */
export const RECIPE_PROMPTS: Record<Stage, string> = {
  imagining: "What's drawing you to it? Who would you make it for, and when?",
  learning: 'Where does the recipe come from? Anything to find out, ask or practise first?',
  preparing: 'What to buy, what to borrow, when you’ll make it…',
  remembering: 'How did it turn out? Who was at the table? What did the kitchen smell like?',
  reflecting: 'Looking back: what would you keep, and what would you change next time?',
};

/** Lines of a longform field, blank lines dropped. */
export const linesOf = (text: string | undefined) => (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

/**
 * A picture file shrunk to fit within `max` pixels and turned into a JPEG data URL, small
 * enough to keep on a page. Resolves null for a file that is not a picture it can read.
 */
export async function shrinkPhoto(file: File, max = 1000): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.78);
  } catch {
    return null;
  }
}

export function formatDay(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** What the person is looking at rides the URL. */
export const route = reactive({
  almanac: null as string | null,
  season: null as string | null,
  entry: null as string | null,
});

export function readRoute() {
  const p = new URLSearchParams(location.search);
  route.almanac = p.get('almanac');
  route.season = p.get('season');
  route.entry = p.get('entry');
}
readRoute();

export function setRoute(patch: Partial<typeof route>) {
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(patch)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  history.pushState(null, '', url);
  Object.assign(route, patch);
}
