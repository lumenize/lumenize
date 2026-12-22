# Plan

The order of work for this app: the pieces of the idea, which one is being built now, and what waits. The `frame-the-app` skill says how to write this file.

## The pieces, in order

1. `done` — **A recipe going all the way round the circle.** Imagine, Learn, Prepare, Remember, Reflect — one stage at a time, never "done". Each recipe has its season, keeps the history of when it moved from one stage to the next, and remembers who wrote it and where it came from. A year later, when its season comes round again, the same recipe starts the circle over.
2. `next` — **The little project plan for preparing.** A plan that points to the recipes being made, with its own lists for shopping, invitations and decorating. When it's over it moves into remembering, with photos and notes on what I'd do differently. Next year I pull up last year's plan, copy it and tweak it.
3. `later` — **Seasons laid out properly.** The almanac seen by season — a season's page — so what belongs to autumn is there when autumn comes.
4. `later` — **Plants**, going round the same circle.
5. `later` — **Adventures**, going round the same circle.
6. `later` — **Memories**, going round the same circle.
7. `later` — **Handing an almanac down.** When Grandma passes on her recipes, each grandchild gets them in their own almanac, still remembering who wrote them and where they came from.

## The piece being built now

Nothing is in build right now. The circle is built and in the preview; the project plan is the next piece.

## What the first piece does

A person writes down a recipe they are imagining, and moves it gently round the circle: Imagine → Learn → Prepare → Remember → Reflect, and back to Imagine. Each recipe belongs to one season and wears that season's colour, remembers who wrote it and where it came from, holds notes and (never required) photos, and keeps the history of every moment it moved on or changed season. A workspace admin sees every almanac in the workspace and can make one of their own.

Leaving for later: the project plan with its shopping, invitations and decorating lists; the season's page; plants, adventures and memories; handing an almanac down.

## Open questions

- **The project plan** — the next piece. It points at the recipes being made, has its own lists for shopping, invitations and decorating, moves into remembering when it's over, and last year's plan can be copied and tweaked. The recipe's `preparing` stage is shaped for it: the plan becomes its own thing that points at recipes by id.
- **Handing an almanac down** — not built. `docs/permissions.md` records the shape it will take: a grant on the almanac's node, with `writtenBy` and `cameFrom` keeping the provenance.
