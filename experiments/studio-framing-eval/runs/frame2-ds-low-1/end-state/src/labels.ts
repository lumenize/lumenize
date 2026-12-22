/** Words and colours the almanac uses for its own fixed lists. */
import type { Archetype, Season, Stage } from './ontology';

export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];
export const ARCHETYPES: Archetype[] = ['dream', 'grow', 'drift', 'roam', 'gather', 'celebrate', 'explore', 'rest'];
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

/** The season's colour, as a class the theme defines. */
export const SEASON_BG: Record<Season, string> = {
  spring: 'bg-spring',
  summer: 'bg-summer',
  autumn: 'bg-autumn',
  winter: 'bg-winter',
};

/** The season's colour, softly, for a background wash. */
export const SEASON_TINT: Record<Season, string> = {
  spring: 'bg-spring/15',
  summer: 'bg-summer/15',
  autumn: 'bg-autumn/15',
  winter: 'bg-winter/15',
};

/**
 * The stages are stored as '-ing' words, but they are shown as gentle invitations:
 * Imagine, Learn, Prepare, Remember, Reflect — a season to rest in, not a status report.
 */
export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagine',
  learning: 'Learn',
  preparing: 'Prepare',
  remembering: 'Remember',
  reflecting: 'Reflect',
};

/** The word a stage is shown by, everywhere in the app. */
export const stageLabel = (s: Stage) => STAGE_LABEL[s] ?? cap(s);

export const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

export const formatDate = (d: Date | string) =>
  new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** The stage after this one. The cycle goes round: reflecting leads back to imagining. */
export const nextStage = (s: Stage) => STAGES[(STAGES.indexOf(s) + 1) % STAGES.length];

/** The stage before this one, for a gentle step back. */
export const prevStage = (s: Stage) => STAGES[(STAGES.indexOf(s) + STAGES.length - 1) % STAGES.length];

/** The season a date falls in, by the northern hemisphere's calendar. */
export const currentSeason = (): Season => {
  const m = new Date().getMonth();
  if (m >= 2 && m <= 4) return 'spring';
  if (m >= 5 && m <= 7) return 'summer';
  if (m >= 8 && m <= 10) return 'autumn';
  return 'winter';
};
