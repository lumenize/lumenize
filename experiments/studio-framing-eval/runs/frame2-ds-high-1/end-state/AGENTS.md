# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- **Warm and unhurried, never nagging.** No streaks, no counts of what was missed, no points, no busy dashboards, no "overdue". The circle is a circle, not a checklist to finish. Copy is an invitation, never an instruction.
- **The look is the `almanac` theme in `src/style.css`** — warm paper, terracotta primary, Fraunces for headings. Seasons are theme colours (`bg-spring`, `border-autumn`, …) and an entry takes its season from its `day`. Never a raw Tailwind palette colour.
- **An entry is never finished.** Moving it round the circle appends to `history` with an optional note; nothing is ever marked complete or archived.
- **`writtenBy` and `cameFrom` are separate fields**, and both are optional. Who wrote it is a person's name of its own, because handing an almanac down later needs to say "Grandma wrote this" after a grandchild has edited their copy. Where it came from is one free line.
- **Hemisphere is one choice for the whole almanac**, stored on `Almanac.hemisphere`, never per entry.
- **A turn round the circle is confirmed, never instant.** Clicking a stage only opens the note for that turn (`pendingStage` in `EntryView.vue`); the stage and the line are written together when the person confirms, so the note is part of the move and never an afterthought.
- **The almanac opens on the season we are in now.** The recipe list is grouped under season headings, the current season first (always shown, with "Where the year is now" under it, and a gentle line when it holds nothing yet), then the other seasons in the order a year turns, each only when it holds something. A season heading takes a deeper tone of its own colour (`SEASON_TEXT`, `SEASON_RULE` in `src/seasons.ts`, `--color-<season>-ink` in `src/style.css`). `seasonNow(hemisphere)` reads today on the reader's own clock.
- **An entry the person was refused has no season to sit under**, so its refusal is shown above the season groups rather than being dropped from the list.
- **No photo means an inviting empty space**, never a placeholder picture or a broken-looking frame. The photo picker sits right under it.

## Lessons

- **A stored `day` is a moment at UTC midnight.** Read its month with `getUTCMonth()` and format it with `timeZone: 'UTC'` (see `seasonOf` and `formatDay` in `src/seasons.ts`), or a reader west of Greenwich sees the previous day and the wrong season. `history[].at` is a real instant, so `formatMoment` uses the reader's own clock.
- **`withoutUndefined` before every write.** The ontology uses `field?: T`, and a key holding `undefined` is not the same as an absent key to the validator. `writeValue` in `EntryView.vue` rebuilds the whole value from the snapshot plus a patch, so a field edit never clobbers the photo or the history.
- **A field edit goes through `transaction`, not `v-model` on the store**, for `day`, `photo`, `mainArchetype` and `supportingArchetypes` — they need a whole-value write or an upload first. Only `title`, `about`, `writtenBy` and `cameFrom` are bound straight to the store.
- **Each person's almanac hangs on a node of its own beneath `almanacs`**, found by `permissionAt(id) === 'admin'`, never by slug. A grant on `almanacs` itself would cascade into everybody's almanac, so nobody is granted anything there.
- **The open entry rides the URL as `?entry=<id>`**, pushed with `history.pushState` and read back on `popstate`, so a shared link lands on the same entry and Back closes it.

## Lessons
