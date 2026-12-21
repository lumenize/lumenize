/** The five resting places of the cycle, and the four seasons. Shared by the pages. */

export const STAGES = [
  { key: 'imagining', label: 'Imagining', blurb: 'a seed of an idea' },
  { key: 'learning', label: 'Learning', blurb: 'reading, asking, watching' },
  { key: 'preparing', label: 'Preparing', blurb: 'gathering and making ready' },
  { key: 'remembering', label: 'Remembering', blurb: 'kept from a good day' },
  { key: 'reflecting', label: 'Reflecting', blurb: 'looking back on it' },
] as const;

export type StageKey = (typeof STAGES)[number]['key'];

export const SEASONS = [
  { key: 'spring', label: 'Spring' },
  { key: 'summer', label: 'Summer' },
  { key: 'autumn', label: 'Autumn' },
  { key: 'winter', label: 'Winter' },
] as const;

export type SeasonKey = (typeof SEASONS)[number]['key'];

/** Which half of the world the reader is in. A setting for this device, not for the almanac. */
export type Hemisphere = 'north' | 'south';

/** A few unhurried words for each season, for the Today page. */
export const SEASON_NOTES: Record<SeasonKey, string> = {
  spring: 'Things begin to stir. A good time for seeds, first tries, and asking questions.',
  summer: 'Long days, the kitchen warm, the garden loud with bees. A good time for making and going.',
  autumn: 'The light turns golden and the table fills. A good time for gathering and keeping.',
  winter: 'The quiet months. A good time for looking back, and for the things that warm the house.',
};

/** The same four seasons, half a year apart, for the other side of the world. */
const OPPOSITE: Record<SeasonKey, SeasonKey> = {
  spring: 'autumn',
  summer: 'winter',
  autumn: 'spring',
  winter: 'summer',
};

/** Which season it is where the almanac is being read. Months are counted from 0. */
export function seasonOf(date: Date, hemisphere: Hemisphere = 'north'): SeasonKey {
  const month = date.getMonth();
  const north: SeasonKey =
    month >= 2 && month <= 4
      ? 'spring'
      : month >= 5 && month <= 7
        ? 'summer'
        : month >= 8 && month <= 10
          ? 'autumn'
          : 'winter';
  return hemisphere === 'south' ? OPPOSITE[north] : north;
}
