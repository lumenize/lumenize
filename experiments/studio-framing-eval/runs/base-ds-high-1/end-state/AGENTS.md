# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Each entry's card is tinted by the season it **belongs to** (not the season it was written in): the four pale washes live as theme tokens in `src/style.css` (`--color-spring`, `--color-summer`, `--color-autumn`, `--color-winter`, each with a `-line` border shade) and are reached through `SEASON_TINT` in `src/almanac.ts`. Change the shades there, never in a component. Keep them pale enough for the notebook's dark ink to stay readable, and gentle — nothing loud.

- The seasons follow the keeper's hemisphere: `Preferences` (one per person, keyed by `client.claims.sub`, created at their own almanac node) holds `hemisphere: 'northern' | 'southern'`, read through `useHemisphere()` in `src/hemisphere.ts`. In the south the months turn the other way — December is summer. Custom seasons are not built.


- Gigi Kaizen must feel like a well-loved notebook, never a productivity tool: no checkboxes, streaks, due dates, progress bars, "unfinished" counts, or nudges. The five stages (imagining, learning, preparing, remembering, reflecting) are places an entry can rest, not steps to complete. See `docs/vision.md`.
- A photo is invited gently and never required: no "add a photo" nag, no placeholder that looks unfinished. An entry's journey (`journey`) is a record to look back on, never a progress bar.
- The notebook knows what time of year it is: "By season" opens on the season we are actually in (`seasonsFromNow()` in `src/almanac.ts`) and goes round the year from there — in December, Winter first, then Spring, Summer, Autumn. Never always Spring at the top.

## Lessons

- The preview's headless browser never fires a `<dialog>`'s `close` event, so a `Modal`'s `@close` never reaches the page there. A Close button emits `close` itself instead of relying on `<form method="dialog">`; Escape still goes through `Modal`'s `@close`.
- A workspace admin holds `'admin'` at every node, so `permissionAt` can never find "my own notebook". A keeper's almanac node is found by the grant naming them, `node.value.grants[me] === 'admin'` beneath `ALMANACS_NODE_ID`.
- Writing an array of objects back to the store (an entry's `journey`) must copy each item into a **plain** object first. Spreading the store's own items keeps their reactive proxies, and the write's `structuredClone` throws `DataCloneError` — the move silently fails to save.
- A `modal-box` scrolls its own content, so anything at the end of a long entry (the Close button) can fall below the fold. Keep the action bar `sticky bottom-0` with `bg-base-100` and a top border, so it stays in reach however much is written.
- An entry's `stage` is an enum, so it commits eagerly, while a `journey` array is debounced. Assign `journey` **before** `stage`: the eager write carries the whole value, so the day it arrived lands with the move instead of a beat later.
