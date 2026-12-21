import { computed } from 'vue';
import type { Entry } from './ontology';
import { client, store } from './nebula';

export type Season = Entry['season'];
export type Stage = Entry['stage'];
export type Kind = Entry['kind'];

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];
export const KINDS: Kind[] = ['recipe', 'plant', 'adventure', 'memory'];

export type Archetype = Entry['archetype'];
export const ARCHETYPES: Archetype[] = ['dream', 'grow', 'drift', 'roam', 'gather', 'celebrate', 'explore', 'rest'];
export const ARCHETYPE_LABEL: Record<Archetype, string> = {
  dream: 'Dream', grow: 'Grow', drift: 'Drift', roam: 'Roam',
  gather: 'Gather', celebrate: 'Celebrate', explore: 'Explore', rest: 'Rest',
};

/** "Gather, with a little Celebrate": the page's spirit in words, or null when it has none yet. */
export function spiritLine(main: Archetype | undefined, supporting: Archetype[] | undefined): string | null {
  if (!main) return null;
  const rest = (supporting ?? []).filter((a) => a !== main).map((a) => ARCHETYPE_LABEL[a]);
  if (rest.length === 0) return ARCHETYPE_LABEL[main];
  const list = rest.length === 1 ? rest[0] : `${rest.slice(0, -1).join(', ')} and ${rest[rest.length - 1]}`;
  return `${ARCHETYPE_LABEL[main]}, with a little ${list}`;
}

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter',
};
export const KIND_LABEL: Record<Kind, string> = {
  recipe: 'Recipe', plant: 'Plant', adventure: 'Adventure', memory: 'Memory',
};
export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining', learning: 'Learning', preparing: 'Preparing', remembering: 'Remembering', reflecting: 'Reflecting',
};
export const STAGE_HINT: Record<Stage, string> = {
  imagining: 'Dreaming it up',
  learning: 'Finding out more',
  preparing: 'Getting ready',
  remembering: 'How it went',
  reflecting: 'Looking back',
};
export const STAGE_PROMPT: Record<Stage, string> = {
  imagining: 'What are you dreaming of?',
  learning: 'What have you found out?',
  preparing: 'What needs gathering, planning or planting?',
  remembering: 'What happened? What do you want to remember?',
  reflecting: 'Looking back, what would you keep, or change next time?',
};

export type Hemisphere = 'northern' | 'southern';

export const HEMISPHERE_LABEL: Record<Hemisphere, string> = {
  northern: 'Northern hemisphere', southern: 'Southern hemisphere',
};

/** The seasons in the order a calendar year meets them, from March on; the last one holds December. */
export function seasonOrder(h: Hemisphere): Season[] {
  return h === 'southern' ? ['autumn', 'winter', 'spring', 'summer'] : ['spring', 'summer', 'autumn', 'winter'];
}

/** Which months a season covers, in words. */
export function seasonMonths(season: Season, h: Hemisphere): string {
  const spans = ['March to May', 'June to August', 'September to November', 'December to February'];
  return spans[seasonOrder(h).indexOf(season)];
}

/** The almanac's settings, found under its node: `ids` is undefined until the answer, and `[]` before any is made. */
export function settingsQuery(almanacId: string) {
  return store.queryCurrent({ typeName: 'AlmanacSettings', nodeId: almanacId });
}

/** The id of the almanac's settings, or null when none is made yet (or while they arrive). */
export function settingsIdOf(almanacId: string): string | null {
  const ids = settingsQuery(almanacId).ids;
  return ids && ids.length > 0 ? [...ids].sort()[0] : null;
}

/** What the almanac's seasons follow: its settings, or the northern hemisphere until one is chosen. */
export function hemisphereOf(almanacId: string): Hemisphere {
  const id = settingsIdOf(almanacId);
  return (id && store.resources.AlmanacSettings[id]?.value?.hemisphere) || 'northern';
}

/**
 * The season of a date. The season that holds December (winter in the north, summer in the south)
 * is named by the year its December falls in.
 */
export function currentSeason(h: Hemisphere, date = new Date()): { season: Season; year: number } {
  const m = date.getMonth();
  const y = date.getFullYear();
  const order = seasonOrder(h);
  if (m >= 2 && m <= 4) return { season: order[0], year: y };
  if (m >= 5 && m <= 7) return { season: order[1], year: y };
  if (m >= 8 && m <= 10) return { season: order[2], year: y };
  return { season: order[3], year: m === 11 ? y : y - 1 };
}

export function seasonTitle(season: Season, year: number, h: Hemisphere): string {
  if (season === seasonOrder(h)[3]) return `${SEASON_LABEL[season]} ${year}–${String((year + 1) % 100).padStart(2, '0')}`;
  return `${SEASON_LABEL[season]} ${year}`;
}

/** A number that orders seasons through the years, in the order the hemisphere meets them. */
export function seasonKey(season: Season, year: number, h: Hemisphere): number {
  return year * 4 + seasonOrder(h).indexOf(season);
}

export function stepSeason(season: Season, year: number, delta: number, h: Hemisphere): { season: Season; year: number } {
  const key = seasonKey(season, year, h) + delta;
  return { season: seasonOrder(h)[((key % 4) + 4) % 4], year: Math.floor(key / 4) };
}

/** Returns null for anything that is not a season. */
export function parseSeason(text: string | null): Season | null {
  return SEASONS.find((s) => s === text) ?? null;
}

/** Returns null for anything that is not a sensible year. */
export function parseYear(text: string | null | undefined): number | null {
  if (!text || !/^\d{4}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= 1900 && n <= 2200 ? n : null;
}

/** The current person's name, as their profile gives it, for "written by". */
export function useMyName() {
  return computed(() => {
    const profile = store.lmz.profiles[client.claims.profileId]?.value;
    return profile?.name || profile?.nickname || 'Someone';
  });
}
