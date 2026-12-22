# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Passing an almanac down is a `read` grant on the giver's almanac node, never a second parent and never `write`: the receiver reads it, then takes a copy into their own almanac (`handedDown: true`, `from` pointing back, in Learning, with the recipe and who wrote it, and their own empty kind lists). The giver's almanac is never written by the receiver.
- A copied entry shows the earlier entry's Reflecting notes beside Preparing as "Last time you said…" — read from the `from` entry, never copied into this year's own reflections.

- "Take it round again" copies an entry forward for a new year: a NEW entry in the same almanac, in `preparing`, carrying `preparing.plan`, `preparing.lists` (items un-ticked) and `learning.notes`, with `from` pointing back at the original. Photos, `remembering` and `reflecting` stay with the old entry — a copy never carries last year's memories forward. The button shows only when there is something to carry.

- No counts beside a stage on the front page, and no "nothing here" line for an empty stage: the front page shows only the stages that hold something.
- An entry's colour follows the season it is FOR, which the person chooses: `entry.season`. It starts as the season it was jotted down in, and a picker on the entry changes it (plum jam dreamed up in December is summer). Never derive the colour from `moves[0].at` or `meta.validFrom`.
- The hemisphere setting is a setting for this device, so it lives in `localStorage` (`gigi-kaizen.hemisphere`), never in a resource.

- Recipes, plants, adventures and memories all move through the same five stages; only what goes into each stage differs by kind. One resource type, `Entry`, with a `kind` field — never a type per kind. The per-kind wording and the starting lists live in `src/kinds.ts`.
- An entry's Preparing lists are its own, named for its kind (`preparing.lists: { title, items }[]`), not three fixed keys — so a plant gets "seeds & plants" where a recipe gets "shopping", and a list can be added, renamed or removed.
- No streaks, no guilt, no busy dashboards, no scores. The cycle is a circle, not a checklist.
- Every entry records who wrote it and where it came from from the very start — the almanac is meant to be passed down (Grandma's recipes into each grandchild's own almanac).
- Seasons matter: the four seasons by date, with a setting for northern or southern hemisphere; an entry's colour follows its season.
- An entry sits in one stage at a time (imagining, learning, preparing, remembering, reflecting), and the almanac remembers when it moved between stages.
- For now everyone keeps their own almanac; nothing is shared between people yet.

## Lessons

- A `daisyUI` `input` with `input-ghost px-0` shrinks to its content width and cuts a long value off; give it `w-full` so a long title shows in full.
- An entry in someone else's almanac opens through `?shared=<id>` (a read-only view, `SharedEntry.vue`), never `?entry=<id>` — that one is the editable page for your own entries.

- A component whose content depends on the URL's id must be keyed by it (`<EntryDetail :key="openEntry" :id="openEntry" />`), or a pushState inside it leaves the old props mounted. After `history.pushState`, re-read the URL by dispatching `new PopStateEvent('popstate')` — the same handler Back uses.
- `store.resources.Entry[id]` keeps a deleted entry's key around with no `value`, so a list built from `Object.keys(store.resources.Entry)` can show a phantom row; read the list from `store.queryCurrent(...).ids` instead.

- Sample photos are drawn on a `<canvas>` in the tab, turned into a `File` with `toBlob`, and uploaded through `client.resources.files.upload` — a real `_File`, so `FileImage` shows it. A placeholder colour block is not a picture and reads as a bug.
- `FileImage` fetches only when its picture nears the viewport, and a `run_in_tab` tab reports `window.innerWidth === 0`, so its observer never fires until you call `img.scrollIntoView()` in the tab and wait a moment. Then `naturalWidth` is non-zero.

- A `_File` field nested inside an inline object (e.g. `imagining.photo`) stores fine but its bytes cannot be resolved: `client.resources.files.url` and `FileImage` both answer `InvalidArgumentError` "holds no file". Keep every `_File` / `_File[]` field at the TOP LEVEL of the resource (`ideaPhoto`, `rememberPhotos`), never inside `imagining: { … }`.
- A persona's name is read from `store.lmz.profiles[client.claims.profileId]`, which only subscribes if a template or `computed` reads it. Read it in the template (the header shows it) or a click handler that reads it gets `undefined` and writes an empty `wroteBy`.
- `run_in_tab` tabs report `window.innerWidth === 0`, so `FileImage`'s viewport observer never fires there and its `<img>` stays empty. Check the picture path with `client.resources.files.url(...)` returning a `blob:` address instead.
- After `resetDevData()` the `me` tab still holds the old ontology version and every call answers `OntologyStaleError` — reload `me` before rebuilding the cast. Persona tabs also need a reload after the wipe before their tree shows the new grants (before that, `permissionAt` answers `null` at every node).
- A `run_in_tab` run that clicks a link and then waits can lose its answer to the tab reloading; click in one run, read in the next.
- A persona who administers the workspace (`abby`) gets `permissionAt` `'admin'` at EVERY node, so finding "my own almanac" by `permissionAt(...) === 'admin'` picks whichever node comes first — and her record lands in someone else's almanac. In a cast run, find a person's own node by `node.value.grants[client.claims.sub] === 'admin'`; in the app, `permissionAt` is right (an admin may use every almanac).
