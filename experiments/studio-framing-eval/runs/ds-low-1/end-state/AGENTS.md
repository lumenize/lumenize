# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- The row of almanac buttons lists almanacs and nothing else. An offer to start one of your own is a separate line below it, worded as a fact about *you* ("You haven't got an almanac of your own yet."), never a button beside someone else's almanac — the two read as a contradiction otherwise.
- A thing's history is read from the platform's own snapshot history (`client.resources.querySnapshots` filtered by `resourceId`), never kept as a list on the entry. Every stage change is a snapshot, so the moments it moved are already there.

- Tone is warm and unhurried: it must never feel like a productivity tool. No streaks, due dates, counters that scold, or "done" states — a thing moves along the cycle and comes round again. Words are gentle: "Write something down", "Put it away" (not Delete), "Where it stands" (not Status).
- Each person has their own almanac: `ALMANACS_NODE_ID` is a shelf node, and every `Entry` attaches to the person's own node beneath it (found by the `admin` grant they hold there). Never a shared notebook.
- Every `Entry` records provenance from the start: `writtenBy` (the writer's `profileId`) and `cameFrom`. Handing a thing on is a copy into the recipient's almanac that keeps both, never a share — and a copy never overwrites an existing `cameFrom`: it appends ", by way of <author>", so "Nan's notebook" survives being passed on.
- The cycle is drawn as a ring, never as a row of dots — a row reads as a progress bar to finish.
- Recipes come first: they are the notebook being taken all the way through the cycle before the other three get much attention. `ACTIVE_KINDS` in `src/almanac.ts` lists the notebooks open for now (`['recipe']`); the other three are *tucked away*, never deleted — the page counts them and says they are kept safe, and an entry of a tucked kind still opens with its own kind in its Kind menu.
- A person who administers the workspace may hold no almanac of their own yet. The page then opens the first almanac they may read rather than showing "no almanac yet" under a switcher that lists them, and offers "Make my own almanac" in the switcher row.
- The cycle is `imagining → learning → preparing → remembering → reflecting → imagining`. `src/almanac.ts` holds the labels and the order; `src/ontology/types.d.ts` holds the unions.

## Lessons

- An opened entry is a page in the notebook (a `section.card` in the list's place, driven by `?entry=`), NOT a `@lumenize/ui` `Modal`: a dialog is in the browser's top layer, so the Studio preview's picture of the tab showed only the front of the almanac and the owner could not see the entry page at all. Escape is handled by a `keydown` listener in `EntryDetail.vue` so it still closes.
- The `me` tab is the workspace owner, not a persona: they administer the workspace, so they read every almanac and hold no grant of their own. Abby stands in for them in the cast. When the owner asks "who is `me`?", the answer is "you" — and the "no almanac of your own yet" line is correct for them.
- An entry's history is the platform's snapshot list, so it cannot be trimmed: to give an entry a clean single line, write it down afresh with the same fields and `delete` the old one (two transactions — create, then delete).

- `buildOrgTreeView(store.resources._OrgNode)` fails the type check here (the store's entry `meta` is narrower than `OrgNodes` expects). Read `store.resources._OrgNode` directly and filter on `value.parents` / `meta.deleted` instead.
- A transaction cannot hold two ops for one resource, so a migration that both updates and moves an entry is two transactions: update first, then move.

- A `<form method="dialog">` close button inside a `@lumenize/ui` `Modal` closes the dialog natively and does NOT fire the Modal's `close` event, so the URL parameter stays and a reload re-opens the modal. Every closing button must be `type="button"` with `@click="emit('close')"` so the URL is cleared.
- `client.resources.queryCurrent` snapshots carry `resourceId`, not `id`; a transaction op keyed by a snapshot id needs `snap.resourceId` and an explicit `ifUnchangedSince: snap.meta.validFrom`.
