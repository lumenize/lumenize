# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Warm and unhurried, never a productivity tool: no streaks, no counts of what is unfinished, no due dates, no checkboxes, no guilt in an empty state.
- Two words, never swapped: the **cycle** is the five stages (Imagining, Learning, Preparing, Remembering, Reflecting — the `stage` field), and a **season** is only ever a real one (spring, summer, autumn, winter — the `season` field). Say "stage of the cycle" in the UI; never call the five "seasons". The cycle is a circle: every move along it wraps, in both directions (`stageFrom` in `src/almanac.ts`).
- Recipes come first: a recipe is built properly, all the way through the cycle, before plants, adventures and memories get their own detail. Ingredients and steps are inline parts of the `Entry` value, not separate resources.
- Edits write straight through the store as you type. No Save button, no form to submit; a new entry asks only for a title and a shelf.
- An opened entry reads like a recipe card, not a form: no grey uppercase labels, no rows of boxes. Prose and fields sit as plain text and become a box only when tapped (`src/components/EditableText.vue`, which blurs back to reading); kind, stage and season are quiet ghost selects in one line of words. Gigi asked for this directly — "a lot of boxes with grey capital labels, one after another" felt like filling in a form.
- The look lives in the daisyUI `almanac` theme in `src/style.css` (warm paper, terracotta, sage) plus the `Fraunces` / `Karla` fonts loaded once in `index.html`. Change the theme, not the markup.
- An entry's colour follows its season, as a gentle tint and never loud: the four `.season-*` classes in `src/style.css` set `--season-wash` / `--season-line` / `--season-ink`, and markup only ever names the season through `seasonClass()` in `src/almanac.ts`. A card and an opened entry take the wash and line; the season badge takes the ink.

## Lessons

- A recipe's **makings** (`Entry.makings`, `{ date, note }[]`, newest first) are the dated notes of what you noticed each time you made it — the Remembering/Reflecting heart of the almanac. They are part of the `Entry` value, shown only for `kind === 'recipe'`, and read like the rest of the card: a quiet date (`input.quiet-date`) over prose tapped into via `EditableText`. "Made it today" adds one dated `todayIso()`; a date is never required, and `dayLabel()` returns `null` for anything unreadable.

- To show a person a particular entry in the preview, push the URL the page reads (`?stage=<stage>&entry=<id>`) with `history.pushState` and then `dispatchEvent(new PopStateEvent('popstate'))` — the page's `popstate` handler re-reads the URL and opens the entry.
- A `Close` button written as `<form method="dialog">` inside `@lumenize/ui`'s `Modal` closes the dialog natively and never emits `close`, so a URL parameter the modal rides on stays behind. Use a plain `@click="emit('close')"` button, and the page's handler clears the URL.
- The preview's `run_in_tab` sees `window.innerWidth` as 0, so the too-wide check reports nothing; read the page's text and markup instead when checking a layout.
- A daisyUI `select` draws its own arrow as a background image and reserves padding for it, so even a `select-ghost` looks like a box with an arrow sitting on the words. The quiet line under an entry's title uses `.quiet-select` (`src/style.css`): appearance none, no background image, no padding, no border. It is declared after the `.season-*` rules so it also cancels the season wash a season class puts on the select.
- A day never shows as a date picker at rest: `src/components/QuietDate.vue` reads it plainly ("12 October 2025" via `dayLabel`) and only becomes an `<input type="date">` when tapped. Gigi read "10/12/2025" as 10 December and said the numbers felt like a form again.
- The stage never moves by itself — the cycle goes at the person's own pace. Every move a person makes (the quiet stage select, the card's earlier/onward buttons) goes through `moveStage()` in `src/almanac.ts`, which also appends `{ stage, date }` to `Entry.journey`; the opened entry shows it as a quiet "Its journey" list, oldest first.
- A recipe with steps offers "Cooking it": `?entry=<id>&cook=1` opens `src/components/CookView.vue` — ingredients and one step at a time, large, nothing editable. `closeEntry()` clears `cook` too, so closing the entry never leaves the cooking view behind.
- The ingredient amount column is `w-24 sm:w-32` so a phrase like "a good pinch" stays on one line; keep it wide rather than letting amounts wrap.
