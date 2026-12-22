# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- The feeling is the feature: warm and unhurried, like a well-loved kitchen notebook. No streaks, no badges, no guilt, no busy dashboards. The cycle goes round and round; it is never a list of steps to complete.
- A photo is always welcome and never required. Only a recipe's title is required to write one down.
- Every recipe remembers who wrote it down (`author`) and where it came from (`from`, plus `fromNote` for the story) from the very beginning, before any sharing exists.
- Nothing is shared yet: each person has their own almanac node under `almanac`, and no one reads another's. Passing an almanac down is piece 5.
- Stages are shown as gentle invitations, never as "-ing" status words: Imagine, Learn, Prepare, Remember, Reflect. The stored values stay `imagining`…`reflecting`; every display goes through `stageLabel()` in `src/labels.ts`.
- Recipes are the only kind of entry so far. Plants, adventures and memories follow the same shape when they come.

## Lessons

- A recipe's `moves` history is never trimmed or restarted: every stage it has ever entered stays, so a recipe can be seen coming round again year after year. "Its round so far" groups the moves into rounds, a new round beginning each time it enters imagining.
- A named `interface` in `types.d.ts` is a resource type, so a field typed with it is a *reference by id*. To nest a record inside one resource's value (a recipe's `moves`), write the object type inline in the field, never as its own interface.
- `client.resources.invite` needs a non-empty `grants` array; a workspace admin is invited with `client.invite(client.claims.aud, [{ email, scopeAdmin: true }])` instead.
- A person's almanac node is found by the grant they hold on it under `ALMANAC_NODE_ID` — never by slug. An admin holds no grant, so the page makes one for them on first load.

## Lessons
