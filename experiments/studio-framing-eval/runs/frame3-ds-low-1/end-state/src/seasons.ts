import { ref } from 'vue';

/** The four seasons by date. An entry's colour follows the season it is FOR. */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;

export type Season = (typeof SEASONS)[number];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** A dot, a soft tint and a chip for each season, from the app's theme. */
export const SEASON_DOT: Record<Season, string> = {
  spring: 'bg-spring',
  summer: 'bg-summer',
  autumn: 'bg-autumn',
  winter: 'bg-winter',
};

export const SEASON_TINT: Record<Season, string> = {
  spring: 'bg-spring/8 border-spring/45',
  summer: 'bg-summer/10 border-summer/45',
  autumn: 'bg-autumn/8 border-autumn/45',
  winter: 'bg-winter/8 border-winter/45',
};

export const SEASON_CHIP: Record<Season, string> = {
  spring: 'bg-spring/15 text-spring border-spring/40',
  summer: 'bg-summer/20 text-summer border-summer/45',
  autumn: 'bg-autumn/15 text-autumn border-autumn/40',
  winter: 'bg-winter/15 text-winter border-winter/40',
};

export type Hemisphere = 'north' | 'south';

/**
 * Which hemisphere the person reads the year from. This is a setting for this device,
 * so it lives in localStorage and never in a resource.
 */
const HEMISPHERE_KEY = 'gigi-kaizen.hemisphere';

function readHemisphere(): Hemisphere {
  try {
    return localStorage.getItem(HEMISPHERE_KEY) === 'south' ? 'south' : 'north';
  } catch {
    return 'north';
  }
}

export const hemisphere = ref<Hemisphere>(readHemisphere());

export function setHemisphere(next: Hemisphere): void {
  hemisphere.value = next;
  try {
    localStorage.setItem(HEMISPHERE_KEY, next);
  } catch {
    // This browser keeps no setting; the choice still holds for this visit.
  }
}

const FLIP: Record<Season, Season> = {
  spring: 'autumn',
  summer: 'winter',
  autumn: 'spring',
  winter: 'summer',
};

/** The season a day falls in. Answers null for a value that is not a day. Never throws. */
export function seasonOf(value: unknown, hemi: Hemisphere = hemisphere.value): Season | null {
  if (!value) return null;
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return null;
  const month = date.getMonth();
  const northern: Season =
    month >= 2 && month <= 4 ? 'spring'
    : month >= 5 && month <= 7 ? 'summer'
    : month >= 8 && month <= 10 ? 'autumn'
    : 'winter';
  return hemi === 'south' ? FLIP[northern] : northern;
}

/** The season today, read from the hemisphere setting. */
export function currentSeason(hemi: Hemisphere = hemisphere.value): Season {
  return seasonOf(new Date(), hemi) ?? 'spring';
}

/** A season read back from a value that may be missing or old. Never throws. */
export function seasonChoice(value: unknown): Season | null {
  return SEASONS.includes(value as Season) ? (value as Season) : null;
}
