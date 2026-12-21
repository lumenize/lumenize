// Seasons and the five steps of the cycle — pure helpers, no data.

export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Hemisphere = 'northern' | 'southern';

export const STAGES: { key: Stage; label: string; hint: string }[] = [
  { key: 'imagining', label: 'Imagining', hint: 'What draws you to it? A taste you remember, a picture in a book…' },
  { key: 'learning', label: 'Learning', hint: 'Where does it come from? What did you find out, and who did you ask?' },
  { key: 'preparing', label: 'Preparing', hint: 'The ingredients gathered, the method, the little tricks.' },
  { key: 'remembering', label: 'Remembering', hint: 'How it turned out, who was at the table, what was said.' },
  { key: 'reflecting', label: 'Reflecting', hint: "What you'd keep, or change, when it comes round again." },
];

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const SEASON_EMOJI: Record<Season, string> = { spring: '🌸', summer: '☀️', autumn: '🍂', winter: '❄️' };

export interface SeasonYear { season: Season; year: number }

/** 0 = Mar–May, 1 = Jun–Aug, 2 = Sep–Nov, 3 = Dec–Feb. */
function quarterOf(season: Season, hemisphere: Hemisphere): number {
  const i = SEASONS.indexOf(season);
  return hemisphere === 'northern' ? i : (i + 2) % 4;
}
function seasonAtQuarter(q: number, hemisphere: Hemisphere): Season {
  return hemisphere === 'northern' ? SEASONS[q] : SEASONS[(q + 2) % 4];
}

/** The season a date falls in, by the usual meteorological months. */
export function seasonOf(date: Date, hemisphere: Hemisphere): SeasonYear {
  const m = date.getMonth();
  const q = Math.floor(((m + 10) % 12) / 3);
  return { season: seasonAtQuarter(q, hemisphere), year: m <= 1 ? date.getFullYear() - 1 : date.getFullYear() };
}

export function shiftSeason(s: SeasonYear, by: 1 | -1, hemisphere: Hemisphere): SeasonYear {
  let q = quarterOf(s.season, hemisphere) + by;
  let year = s.year;
  if (q > 3) { q = 0; year += 1; }
  if (q < 0) { q = 3; year -= 1; }
  return { season: seasonAtQuarter(q, hemisphere), year };
}

/** A number that sorts seasons in time. */
export function seasonOrder(s: SeasonYear, hemisphere: Hemisphere): number {
  return s.year * 4 + quarterOf(s.season, hemisphere);
}

export function seasonLabel(s: SeasonYear, hemisphere: Hemisphere): string {
  const name = s.season[0].toUpperCase() + s.season.slice(1);
  const spans = quarterOf(s.season, hemisphere) === 3;
  const years = spans ? `${s.year}–${String((s.year + 1) % 100).padStart(2, '0')}` : String(s.year);
  return `${SEASON_EMOJI[s.season]} ${name} ${years}`;
}

export function seasonKey(s: SeasonYear): string {
  return `${s.season}-${s.year}`;
}

/** Reads `spring-2025` from the URL; null for anything else. */
export function parseSeasonKey(key: string | null | undefined): SeasonYear | null {
  const m = /^(spring|summer|autumn|winter)-(\d{4})$/.exec(key ?? '');
  return m ? { season: m[1] as Season, year: Number(m[2]) } : null;
}
