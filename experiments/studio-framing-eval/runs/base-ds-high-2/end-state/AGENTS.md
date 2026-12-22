# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Tone is the product: warm, unhurried, a well-loved notebook on the kitchen table. No pressure, no ticking boxes — no completion percentages, streaks, badges, overdue markers, or "3 of 7 done" counts anywhere in the UI.
- The five stages (imagining, learning, preparing, remembering, reflecting) are a gentle cycle, never a progress bar. Moving back to an earlier stage is always offered as freely as moving forward.
- Time is told in seasons (spring, summer, autumn, winter), not deadlines or due dates.

## Lessons

- **Open threads, for when the conversation comes back to them.** The person wants to talk next about the **Preparing** stage — they have thoughts on how planning a meal should work, so listen before building. Still open: their third question (whether anything belongs in the almanac that is not a recipe, plant, adventure or memory), passing an almanac down to grandchildren, and photos never having been tested from a real file picker. The autumn wash reads a little more peach than terracotta to them — they are happy to leave it, but they would not mind it deepening toward terracotta.


- **The four season colours are theme tokens, not palette colours.** `src/style.css` defines `--color-spring`, `--color-spring-line`, `--color-spring-ink` (and the same three for summer, autumn, winter) inside `@theme`, so `bg-spring`, `border-spring-line` and `text-spring-ink` are real utilities and restyling the theme restyles the seasons. The class strings live once in `src/seasonColors.ts` (`SEASON_CARD`, `SEASON_WASH`, `SEASON_INK`, `SEASON_CHOSEN`) so the card, the open entry's window, the season headings and the season buttons cannot drift apart.

- **The almanac opens on the season we are standing in, and that season follows where the person lives.** A missing `season` in the URL means the current season, worked out in the page from the date and the person's hemisphere: north of the equator Mar–May spring, Jun–Aug summer, Sep–Nov autumn, Dec–Feb winter; south of it the four swap over (December is summer). `?season=all` is the whole year. Clicking the season already open goes to `all`, so the year is never more than a click away. The page re-reads the season on focus and on visibility change, so a page left open across a season's turn follows the year.
- **Where a person lives is an `Almanac` record of its own, on their almanac's shelf, found by a query — never at the shelf's own id.** A record and a shelf share one pool of ids: a create naming the shelf's id is refused (`_OrgNode is a platform type…`), and the refused create leaves a phantom entry in `store.resources.Almanac` at that id, which makes `permissionAt` answer `null` for the person's own almanac and the page offer them "Make my almanac" instead of their entries. A reload clears it. So the record gets a fresh `crypto.randomUUID()`, and the page finds it with `store.queryCurrent({ typeName: 'Almanac', nodeId: myNodeId })`.
- **The hemisphere is assumed north until the person says otherwise**, so an almanac made before this change still opens on the right season with no data to fix.
- **`store.resources.StageMove` only holds the moves the page has read.** To see every move in an almanac, use `client.resources.queryCurrent({ typeName: 'StageMove', nodeId, allowScan: true })` and read `snapshots[].resourceId` (not `.id`); a `delete` op needs `ifUnchangedSince: snapshot.meta.validFrom` when the resource is not in the local store. Checking sample data through the store slice alone once made me add five duplicate moves.


- Say things in plain words: the person we build for is not a programmer, so "the shape of a record" rather than "ontology", and "the shelf a record sits on" rather than "node".
- **A nested array or object inside a resource value breaks every write through the store.** Once a page reads a value holding one, assigning to any field of that resource throws `DataCloneError` from `structuredClone` and the write is lost silently. So the past of an entry is not an array field on it: each stage move is its own `StageMove` record (`entry`, `stage`, `at`), and a moment is an ISO timestamp string, never a `Date`.
- `StageMove` records are created under the entry's own node, one per move, including the stage an entry starts in, so the history is complete. Moving back is recorded exactly as moving on is. An entry kept before moves were recorded shows its current stage alone and gets its starting stage written down at its next move. Deleting an entry deletes its moves in the same transaction.
- The history is read with a `store.queryCurrent` on `StageMove` filtered by `'value.entry'` (hence `@index` on that field), sorted by `at` in the page.
- An open entry closes itself when its record is deleted or gone (`snap === null || snap.meta.deleted`), so a leftover `?entry=` link never opens on something that has been let go.
- The almanac holds **recipes only** for now: no plant, adventure or memory in the sample data until the person asks for that kind.

- One ontology type, `Entry`, carries all four kinds for now (recipes first). `stage` and `season` are literal unions; `writtenBy` and `cameFrom` are plain strings, not references, because they must stay true when an almanac is passed down.
- Each person's almanac is a node under `ALMANACS_NODE_ID`, granted `admin` to them alone, and every Entry attaches to their almanac's node. A person who administers the app holds no grant, so the page finds their node by `permissionAt` and offers them a **Make my almanac** button.
- An optional field bound to a `v-model` goes through a `computed` with a getter that falls back to `''` and a setter that guards on the snapshot, so a blank field is never `undefined` and the input stays writable.
