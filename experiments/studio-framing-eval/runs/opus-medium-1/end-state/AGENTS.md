# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- A recipe's "Its story so far" is one unbroken line, oldest first, from its first Imagining up to the stage it rests in now, which is marked "resting here now" (founder, turn 8).

- The cycle is a circle, not a ladder: the app opens on a quiet Today page, and the stages list is one click away (`?view=stages`). Never make a stage list the landing view (founder, turn 3).

- Every entry keeps who wrote it (`writtenBy`) and where it came from (`cameFrom`), so it can one day be passed down into another person's almanac (founder, turn 2). Handing down will copy recipes into the receiver's own almanac node. It won't be a share.
- An entry is in one stage at a time. Its `history` array records each arrival in a stage, with a note. After reflecting, the same entry goes round again to imagining.
- Recipes first: plants, adventures and memories wait until recipes work all the way round the cycle (founder, turn 2).

- Tone (from the founder, turn 1): warm and unhurried, like a kitchen-table notebook. Never productivity-tool UI — no due dates, overdue flags, streaks, scores, progress bars or nagging. See docs/vision.md § Tone and values.

## Lessons

- Season colours must read clearly against the retro paper. A mid-light, low-chroma blue for winter looked "rainy afternoon" grey, so winter is now a light, clearer frost blue with dark lettering (founder, turn 7).

- A recipe belongs to any number of seasons (`seasons`) and takes its season's colour. The colours are theme tokens in `src/style.css` (`--color-spring` and so on), and the class maps are in `src/seasons.ts`. It wears the current season if it belongs to it, otherwise its first season (founder, turn 6). The "Their time has come round again" box on Today is an invitation, never a list of tasks: no counts and no urgency.
- Put a setting line where the founder will look for it. The hemisphere line sat at the bottom of Today (`order-last`), and she couldn't find it under the greeting.

- Resource ids are shared across every type, including `_OrgNode`, so never reuse an almanac's node id as another resource's id. `AlmanacSettings` gets a fresh id and is found by querying the almanac's node (`src/seasons.ts`).
- Seasons go by the date (meteorological: Dec–Feb is northern winter), and each almanac picks northern or southern in its own `AlmanacSettings`. Northern until set (founder, turn 5). Custom season names come later.

- A stage that holds a recipe must always look stronger than an empty one. `btn-soft` on the retro theme came out paler than an empty `btn-ghost bg-base-200`, so the ring looked backwards (founder, turn 4). Filled stages use solid `btn-primary`. Empty stages are dashed and faded.
