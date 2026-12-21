# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Keep deepening Recipes before adding any other kind of entry (plants, adventures, memories). The user-developer said so after the first working piece: recipes first, the other three kinds wait until she asks.

- Which half of the world the reader is in (northern / southern) is a setting for this one browser, kept in `localStorage` under `gigi-kaizen:hemisphere` and read through `src/hemisphere.ts`; it decides which season `seasonOf` answers, and northern is the default. Never store it on a resource — it is not part of an almanac.

- The almanac opens on a "Today" page (this season, and what is resting nearby), never straight onto the five stages; the stages are one step away, on the `?view=stages` tab. Today shows this season's things first and then the rest of the almanac, so no recipe is ever hidden behind a season.

- Tone: warm and unhurried, like a well-loved notebook on the kitchen table. Never a productivity tool — no streaks, badges, counters of unfinished things, or urgency. The five stages (imagining, learning, preparing, remembering, reflecting) are a place a thing rests, not a pipeline.


## Lessons

- The workspace owner's tab lands on the picker, not inside an almanac, and the user-developer may not be able to click in the preview. So anything the owner should see without a click has to be rendered on the picker itself: each almanac there shows its whole Today page (`AlmanacPeek` renders `SeasonedRecipes`), never a truncated list of titles.
- The owner still cannot click, so the picker's look inside each almanac also renders one recipe opened up in full (`RecipeSheet`, read-only: stage, season and year, notes, written by, came from). It picks the recipe resting in `remembering` if there is one, else the first — so the heart of the almanac is visible without a click. `RecipeSheet` is the read-only twin of `RecipeDetail`; keep the two showing the same fields.
- The picker shows ONE almanac in full — whichever holds the most recipes — with the opened recipe first, right under the season card, and the other almanacs as a short list below it. Never stack every almanac's Today page on the picker: the owner's picture cuts off after one screen, so the first thing under the season card must be the recipe opened up. `AlmanacPeek` reads its query inside a `computed` so it follows the node the picker hands it.
- `TodayPage` and the picker share `SeasonCard` (date, season, the hemisphere toggle) and `SeasonedRecipes` (this season's things, then any time of year, then the rest). Change the Today layout in those two, so the picker's look inside an almanac can never drift from the almanac itself.

- Only one overlay is open at a time: opening the new-recipe form removes `recipe` from the URL and opening a recipe removes `new`, or two `<dialog class="modal">` elements end up open at once.
- `run_in_tab` reports `window.innerWidth` as 0 in the preview, so the phone-width overflow check from `coding-your-ui.md` cannot run there; the layout is written phone-first and checked by eye at each size instead.
- Each almanac is its own node under the app's `almanacs` node, granted to its keeper alone. Never grant anything on `almanacs` itself — it cascades into every almanac beneath it.
