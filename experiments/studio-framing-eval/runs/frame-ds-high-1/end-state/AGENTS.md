# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- **Warm and unhurried, never a productivity tool.** No streaks, no overdue badges, no counts of what is unfinished, no guilt about a thing that has sat in *imagining* for a year. Plain words: "Let this recipe go", not "Delete".
- **A photo is welcome at every stage and never required.** Never make a photo, or any field, required to move a recipe on.
- **The cycle is a circle.** After reflecting comes imagining again; one recipe is kept and comes round each year. Its history is grouped into rounds ("First time round"), never shown as a backlog.
- **Every entry remembers who wrote it and where it came from** (`writtenBy`, `cameFrom`) from the first day — the almanac is written to be inherited.
- **Each entry's colour follows its season**, through the theme's `--color-spring/summer/autumn/winter` tokens in `src/style.css`, never a raw palette colour.
- **Today's heading says "Being prepared"**, not "In preparing" — "In preparing" read like something got cut off. The stage labels on cards stay as they are (Preparing, Imagining, …).

## Lessons

- **An array of inline objects must sit inside an object, not at the top of a field.** `preparing: { lists: {…}[] }` compiles and validates; `rounds: {…}[]` compiled to a *single* object, and every write was refused with `validation-failed` naming `rounds.lists` and `rounds.moves` as `undefined`. So a past round lives at `rounds.past[]` — one wrapper object around the array. The type check cannot see this; only a real write in the tab does.
- **A new round is the same entry, never a copy of it.** `withNewRound()` in `src/rounds.ts` sets the stage back to *imagining*, starts `history` again with one move, copies this round's notes and lists in to tweak, and pushes this round onto `rounds.past`. `allRounds()` merges `rounds.past` with the live `history` for the notebook page.
- **The four kinds each declare their own `rounds`, so the union of them is a union of four array types.** `EntryDetail.vue` reads them once through `computed<PastRound[]>` with a cast, and everything else uses that.
- **Four kinds, one cycle, one set of components.** `Recipe`, `Plant`, `Adventure` and `Memory` are separate resource types with the same shape; `EntryCard.vue`, `EntryDetail.vue` and `NewEntryForm.vue` take a `kind` prop and serve all four. Each kind's own words live in `KIND_WORDS` in `src/kinds.ts` — never hard-code a kind's noun in a component.
- **A kind's preparing page has its own field name** (`recipe`, `growing`, `plan`, `keeping`), given by `KIND_WORDS[kind].planField`; `stageText()` in `src/kinds.ts` is how a card finds the line to show for the stage an entry is in.
- **An entry is addressed in the URL by kind and id** — `?entry=Plant:<id>` — and the new-entry form by kind, `?adding=Memory`. `src/App.vue` splits the kind off and checks it against `KINDS` before using it.
- **`writtenBy` holds a profile id, not a sub.** A person's name is read from their public profile (`store.lmz.profiles[profileId].value.name`), so it stays true the day an almanac is handed down. `WrittenBy.vue` renders it, and treats an old sub value as the current person's own.
- **Today is the way in, and asks nothing of you.** Whatever is in *preparing* right now, then a few things resting in the other stages, one from each, drawn by season rather than by urgency — no counts, no dates, no "not touched since". No `?season=` in the URL means Today.
- **A named type in `src/ontology/types.d.ts` is a reference, not a shape.** A field typed with a type alias or another interface reads in the store as a `string` id, so unions (`'spring' | 'summer' | …`) and inline objects (`preparing: { lists: { title, items }[] }`) must be written out in place in the ontology. The app's own names for them (`Stage`, `Season`, `Move`) live in `src/seasons.ts`.
- **The hemisphere setting is device-local** (`localStorage`, key `gigi-kaizen.hemisphere`), not a resource: it is a setting for this browser, not almanac data.
- **What the person is looking at rides the URL**: `?season=` (absent means Today), `?recipe=`, `?adding=1`, `?settings=1`, read through `src/url.ts` with a `popstate` listener, so Back closes a modal.
- **An opened entry says how to leave it**: "← Back to Today" (or "this summer") at the top of the modal, as well as Escape and the Close button at the bottom.
- **`RecipeCard.vue`, `RecipeDetail.vue` and `NewRecipeForm.vue` are superseded** by `EntryCard.vue`, `EntryDetail.vue` and `NewEntryForm.vue` (piece 2). Nothing imports them; do not extend them.
- **The Inspiration shelf is the app's own words, not a resource.** The starting points live in `src/inspiration.ts` (`TEMPLATES`), so they need no node and no grant. Taking one creates the person's own entry, which keeps the template's slug in `fromTemplate` — the same quiet remembering as `cameFrom` — and `templateBySlug()` turns that slug back into the template's title for the notebook line.
- **A feeling is never a colour.** An entry's colour stays its season's; feelings are only words (`src/feelings.ts`), one main and up to two supporting, and `carriesFeeling()` is the one test both the shelf and the almanac use when wandering through one.
- **A template fills every stage it has words for**, not just imagining: `learning`, the kind's `planField`, and `preparing.lists`. `NewEntryForm.vue` takes an optional `template` prop and does this on save.
- **Wandering rides the URL**: `?inspiration=1&feeling=gather`, and the take-a-template form is `?adding=Recipe&from=soup-pot`. `App.vue` reads `feeling` through `isFeeling()` before using it.
- **A utility class loses to daisyUI's own rule on the same element.** daisyUI's `.modal-box { max-height: 100vh }` is in a later layer than Tailwind's utilities, so `max-h-[90vh]` on the box did nothing and a long notebook page could not be scrolled to its lists and history. `src/style.css` now sets `.modal-box { max-height: 90vh; overflow-y: auto }` unlayered, which wins whatever the layer order. Put a daisyUI override there, not in the markup.

## Lessons
