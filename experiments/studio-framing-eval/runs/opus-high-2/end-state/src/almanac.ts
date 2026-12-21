// Words and order for the seasons and the pages of the cycle, shared by the components.

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

export const SEASONS: { key: Season; label: string }[] = [
  { key: 'spring', label: 'Spring' },
  { key: 'summer', label: 'Summer' },
  { key: 'autumn', label: 'Autumn' },
  { key: 'winter', label: 'Winter' },
];

export const STAGES: { key: Stage; label: string; prompt: string }[] = [
  { key: 'imagining', label: 'Imagining', prompt: 'What draws you to it? What do you picture when you think of it?' },
  { key: 'learning', label: 'Learning', prompt: 'What are you finding out: techniques, stories, little questions?' },
  { key: 'preparing', label: 'Preparing', prompt: 'The gathering and the doing of it. What you bought, what you tried.' },
  { key: 'remembering', label: 'Remembering', prompt: 'How it went. Who was there. How the kitchen smelled.' },
  { key: 'reflecting', label: 'Reflecting', prompt: 'What you would keep, and what you might try differently another time.' },
];

export function isStage(x: unknown): x is Stage {
  return STAGES.some((s) => s.key === x);
}

export function isSeason(x: unknown): x is Season {
  return SEASONS.some((s) => s.key === x);
}

export function stageLabel(stage: Stage | undefined): string {
  return STAGES.find((s) => s.key === stage)?.label ?? '';
}

export function seasonLabel(season: Season | undefined): string {
  return SEASONS.find((s) => s.key === season)?.label ?? '';
}

/**
 * A gentle "when" for a past moment: "early December", "late October 2024" (the year only when it
 * isn't this one). Returns null for a date it cannot read.
 */
export function gentleWhen(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getDate();
  const part = day <= 10 ? 'early' : day <= 20 ? 'mid' : 'late';
  const month = d.toLocaleString('en', { month: 'long' });
  const year = d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${part} ${month}${year}`;
}

export type Hemisphere = 'northern' | 'southern';

const SOUTHERN_ZONES = new Set([
  'Pacific/Auckland', 'Pacific/Chatham', 'Pacific/Fiji', 'Pacific/Tongatapu', 'Pacific/Apia', 'Pacific/Noumea',
  'Pacific/Efate', 'Pacific/Tahiti', 'Pacific/Rarotonga', 'Pacific/Norfolk',
  'Africa/Johannesburg', 'Africa/Maputo', 'Africa/Harare', 'Africa/Lusaka', 'Africa/Windhoek', 'Africa/Gaborone',
  'Africa/Maseru', 'Africa/Mbabane', 'Africa/Lubumbashi', 'Africa/Blantyre', 'Africa/Luanda',
  'Indian/Antananarivo', 'Indian/Mauritius', 'Indian/Reunion',
  'America/Sao_Paulo', 'America/Santiago', 'America/Punta_Arenas', 'America/Montevideo', 'America/Asuncion',
  'America/La_Paz', 'America/Lima', 'America/Campo_Grande', 'America/Cuiaba', 'America/Bahia', 'America/Recife',
  'America/Maceio', 'Atlantic/Stanley',
]);

/** A first guess at the hemisphere from the device's time zone, until the keeper chooses one. */
export function guessHemisphere(): Hemisphere {
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    tz = '';
  }
  if (/^(Australia|Antarctica)\//.test(tz) || tz.startsWith('America/Argentina/') || SOUTHERN_ZONES.has(tz)) {
    return 'southern';
  }
  return 'northern';
}

/** The season the calendar is in now where the keeper lives, used only as a starting choice. */
export function currentSeason(hemisphere: Hemisphere = 'northern'): Season {
  const m = new Date().getMonth();
  let s: Season;
  if (m >= 2 && m <= 4) s = 'spring';
  else if (m >= 5 && m <= 7) s = 'summer';
  else if (m >= 8 && m <= 10) s = 'autumn';
  else s = 'winter';
  if (hemisphere === 'northern') return s;
  const opposite: Record<Season, Season> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };
  return opposite[s];
}
