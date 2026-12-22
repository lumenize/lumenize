# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Remembering belongs to each occasion, not to the recipe: `plans[i].remembering` and `plans[i].photos`. Reflecting is the recipe's own, over the years. A copied plan starts with a clean remembering page, and shows the source plan's remembering beside it (found by `copiedFrom.planId`).
- A page shows only the person's own almanac — the node under `ALMANAC_NODE_ID` that grants them `admin`. Never list or open another person's almanac, the workspace admin's included.
- Nothing nags: no streaks, no counts of days, no "overdue", no progress bars, no empty-state that scolds. An entry may rest in its season.
- A photo is always welcome and never required. No form makes one mandatory.
- Each person's almanac is private to them: one node per person under `ALMANAC_NODE_ID`, found by the `admin` grant on it. Never query at `ALMANAC_NODE_ID` for a person's recipes.
- An entry's season is chosen by the person; the season an occasion falls in is shown beside the plan's date as a hint only.
- The look is warm and notebook-like: the `almanac` daisyUI theme in `src/style.css`, Fraunces for headings, and each entry's colour from its season (`text-season-*`, `border-season-*` in `src/seasons.ts`).

## Lessons

- An exported `interface Plan` in `types.d.ts` makes `plans: Plan[]` a list of *ids*, not embedded plans. A plan lives and dies with its recipe, so it is an inline object in the type; its TypeScript shape for components lives in `src/shapes.ts` instead.
- `v-model` on a field of an inline object inside an array (`plans[i].occasion`) cannot write through the store's path trap reliably. Bind `:value` and `@change` to a handler that writes the whole array back in one `client.resources.transaction` — that is what `PlanCard.vue` does.
- A `Date` written into a value round-trips as a `Date`, but one read back through a snapshot may arrive as a string. `dayInput` and `dayWords` in `src/seasons.ts` accept both.
- A workspace admin holds `admin` at every node by the platform's rule, so no node and no grant can hide an almanac from them. Privacy here is the page's doing (finding an almanac by its `admin` grant), not enforcement. Real privacy from the workspace owner needs a platform change.
- A plan needs its own `id` so a copy can point back at it (`copiedFrom.planId`). `copyPlan` mints one and writes it onto the source plan in the same update, so an older plan with no id gets one the first time it is copied.
