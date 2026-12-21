# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Warm and unhurried, always: nothing nags, nothing counts down, nothing turns red. No streaks, no due dates, no "days since". The only `error` colour in the app is a refusal or a failed save.
- Seasons, not dates. An entry belongs to a season and a stage, never to a deadline.
- Plain human words in the interface — the same words the keeper would use ("Begin a recipe", "Let this one go", "Move along to…"), never "create", "delete" or "status".
- One stage at a time, and every move is appended to the entry's `journey` as `{ stage, season }` so the entry keeps its history ("imagined in spring, prepared in autumn").
- Every entry remembers `writtenBy` and `cameFrom` — the almanac is meant to be passed down one day. `fromWhom` is the person the recipe really comes from (Grandma), `writtenBy` is who wrote it down (Greta); both are kept, because passing an almanac on needs both.
- A recipe opens as a page to read — title, notes, journey, provenance laid out softly. The input boxes are tucked behind an "Edit" button, and `editing` is local state (what someone is doing, not what they are looking at), so it stays out of the URL.
- Recipe is the only kind built so far. Plant, Adventure and Memory come later, one at a time, each all the way through the cycle.
- Each person has their own almanac and nobody shares; the cast is `abby` (workspace admin) and `greta` (a keeper).
- Seasons carry their own colours, not one shared badge colour: autumn is amber and russet, and spring, summer and winter each get their own too. Do it in the theme / a season colour map, never a raw Tailwind palette class. (Asked for, not yet built.)
- The cycle goes round: reflecting is not the end of the line. Moving on from reflecting begins imagining again, and the button says "Begin imagining it again" rather than naming a stage.

## Lessons

- The person you are working for has an almanac of their own with two recipes in it ("Sunday morning pancakes", "Lemon and thyme roast chicken"); the three sample recipes live in `greta`'s tab.
- A workspace admin may look into any almanac: `?almanac=<nodeId>` puts someone else's almanac on the table (the node picker appears only when `permissionAt` allows more than one). `?almanac=…&recipe=…` lands on their almanac with a recipe open. A keeper only ever sees their own. Editing is decided by `permissionAt(viewedNodeId)`, never by "is this mine".

- A workspace admin holds no grant, so a page must never find "their" almanac by `grants[me]`. Find it by grant for an ordinary keeper; for an admin, fall back to the node under `almanacs` that nobody was granted — that is the one they opened for themself.
- A `Modal` from `@lumenize/ui` does not emit `close` when a `<form method="dialog">` button inside it is clicked. A Close button inside a modal emits the component's own `close` event instead, which is what takes the parameter out of the URL.
- `store.lmz.profiles[client.claims.profileId]` is often `undefined` at the moment a form opens. When a field must be filled from it (such as `writtenBy`), await `client.subscribeProfile(...).snapshot` rather than leaving the field blank.
- Assigning a plain object into `store.resources.<Type>[id].value` can throw `DataCloneError` in the tab; write through `client.resources.transaction` with a spread of the current value instead.
- Waiting for a later day (the person asked to come back fresh): a gentle, optional way to add a photo to a recipe — "never required, just invited" — and the seasonal colours above. Neither is built yet; the app as it stands is the state they were happy to stop at.
