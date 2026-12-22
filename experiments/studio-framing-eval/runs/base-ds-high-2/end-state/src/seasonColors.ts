import type { Entry } from './ontology';

// Each season has its own soft paper tint, so an entry feels like its season at a
// glance. The colours themselves live in the theme (src/style.css), never here, so
// restyling the app restyles the seasons with it.
export const SEASON_CARD: Record<Entry['season'], string> = {
  spring: 'bg-spring border-spring-line hover:border-spring-ink/50',
  summer: 'bg-summer border-summer-line hover:border-summer-ink/50',
  autumn: 'bg-autumn border-autumn-line hover:border-autumn-ink/50',
  winter: 'bg-winter border-winter-line hover:border-winter-ink/50',
};

export const SEASON_WASH: Record<Entry['season'], string> = {
  spring: 'bg-spring',
  summer: 'bg-summer',
  autumn: 'bg-autumn',
  winter: 'bg-winter',
};

export const SEASON_INK: Record<Entry['season'], string> = {
  spring: 'text-spring-ink',
  summer: 'text-summer-ink',
  autumn: 'text-autumn-ink',
  winter: 'text-winter-ink',
};

// A season button that is chosen carries that season's own wash and ink.
export const SEASON_CHOSEN: Record<Entry['season'], string> = {
  spring: 'bg-spring border-spring-line text-spring-ink',
  summer: 'bg-summer border-summer-line text-summer-ink',
  autumn: 'bg-autumn border-autumn-line text-autumn-ink',
  winter: 'bg-winter border-winter-line text-winter-ink',
};
