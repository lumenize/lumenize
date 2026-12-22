# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Stages are a cycle, never steps: no numbers, no "done" shading, no straight line. They are drawn as a circle (`StageCircle.vue`) where reflecting leads back to imagining; from reflecting, "Round again to imagining" starts a fresh round that remembers this one. Stage icons are stand-ins (`STAGE_ICONS` in `src/seasons.ts`) until the drawn ones arrive.
- "Where it came from" is shown mid-sentence through `midSentence()`, which lowers a leading ordinary word but keeps a name ("Aunt Rosa's tin").

- Tone: warm, unhurried words ("Not now", "Take away", "put away"); never streaks, counts of what's undone, deadlines or nagging. A photo is always invited, never required.
- A round's season follows its `day` once set, else the date of its first move (`roundDate` in `src/seasons.ts`). Season colours are theme tokens (`spring`/`summer`/`autumn`/`winter` in `src/style.css`), used through `SEASON_CLASSES`.
- Each person has their own almanac: a node under `almanac` (`ALMANAC_NODE_ID`) granting them `admin`, found by `myAlmanacNodeId()` and made on first need by `ensureMyAlmanac()` (`src/almanac.ts`). Pages query at that node (or a record's `meta.nodeId`), never at `almanac` itself. Settings are `settings-<nodeId>`. The view rides the URL as `?recipe=` or `?round=` (`src/nav.ts`).
- A recipe page reads as a story, not a form: name and "whose, from where" first, then the latest round in its season colour, earlier rounds, then the recipe as a readable card with "Write in it" to edit.

## Lessons
- One shared app node for a "private notebook" made every member open the same almanac (the user on Me saw Kara's recipes). Private-per-person data needs a node per person from the first build.
