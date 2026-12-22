# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- The almanac is entered three ways only: Today, Inspiration, Season. Never a shelf or a page per kind of thing, never a dashboard.
- Nothing counts, scores, streaks or scolds. No "you have not touched this in N days", no progress bars, no totals.
- A plan is never edited in place when a new year comes: copy it, so the old one stays exactly as it was, and the copy keeps `copiedFrom` pointing at the plan it came from.
- Each entry's colour follows its season, never a per-entry colour the person picks. The season colours are `--color-spring/summer/autumn/winter` in `src/style.css`.
- Photos are always optional; never require one to move an entry along.
- Reflecting is sitting with it, not a post-mortem: "what went wrong / what I'd do differently" belongs to Remembering, and Reflecting holds quiet thoughts on what it has come to mean, with the years of plans listed beside it.
- An entry's season is the person's to choose (it starts at the season it is now). It is never derived from a plan's date or an occasion.
- The hemisphere setting is read for the season of *today* only. An entry's own season is what the person chose for it.

## Lessons

- The org tree arrives a moment after the page mounts, so anything that reads `permissionAt` or looks for the person's own node must wait for it — a `watch` on the computed node id, not a one-shot `onMounted` call. A one-shot call silently skipped the workspace admin's own almanac.
- A person's own almanac node is found as the child of `ALMANACS_NODE_ID` whose `grants` name them `admin`; the workspace admin holds no grant, so `ensureMyAlmanac` makes their node for them when `permissionAt(ALMANACS_NODE_ID) === 'admin'`.
- `Plan` is its own resource type referencing `Entry` by id, and `Entry.plans` holds the ids in order. That is what makes `copiedFrom` a real reference rather than a stale embedded copy.


## Lessons
