import type { Season, Stage } from './ontology';

/** The seasons, in the order the year turns. */
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

/** The five stages, in the order an entry moves through them. */
export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

/** How a stage reads in an entry's journey: "imagined in spring". */
export const STAGE_PAST: Record<Stage, string> = {
  imagining: 'imagined',
  learning: 'learned',
  preparing: 'prepared',
  remembering: 'remembered',
  reflecting: 'reflected',
};

/** The next stage round the cycle, wrapping from reflecting back to imagining. */
export function nextStage(stage: Stage): Stage {
  const i = STAGES.indexOf(stage);
  return STAGES[(i + 1) % STAGES.length] ?? 'imagining';
}

/** A season read from the URL, or null for "all seasons". */
export function readSeason(raw: string | null): Season | null {
  return SEASONS.includes(raw as Season) ? (raw as Season) : null;
}
