# Plan

The order of work for this app: the pieces of the idea, which one is being built now, and what waits. The `frame-the-app` skill says how to write this file.

## The pieces, in order

1. **done — One entry, all the way round the circle.** A recipe you write down: its name, a few words about it, a photo if you like, its season's colour, its one main archetype and supporting ones, who wrote it and where it came from. You move it through imagining → learning → preparing → remembering → reflecting and round again, and you can see when it moved. Your own almanac, private to you, with the northern/southern hemisphere setting.
2. **next — A preparing plan as a little project.** A plan points to the cake and other recipes, and holds its own lists for shopping, invitations and decorating. After the occasion it becomes a memory with photos and notes on what to do differently.
3. **later — Starting from a lovely ready-made template.** Your copy remembers which template it came from.
4. **later — Last year's plan, copied and tweaked.** A year later, when plums come round again, pull up last year's plan and copy it.
5. **later — Plants, adventures and memories as their own kinds of entry.** Each with what that kind needs.
6. **later — Handing an almanac down.** All the grandchildren receive Grandma's recipes, each into their own almanac — built on the who-wrote-it and where-it-came-from every entry already keeps.
7. **later — A gentle companion.** Notices patterns and brings things back at the right season: "you made this soup last November."

## The piece being built now

**Nothing in progress — piece 1 is built.** The next piece is the preparing plan (piece 2), waiting for the go-ahead.

What piece 1 left in place, for whoever builds the next one:

- `Almanac` — one per person, keyed by their `sub`, holding `hemisphere` and the ids of its `entries`.
- `Recipe` — the entry: `title`, `about`, `day`, `writtenBy`, `cameFrom`, `photo`, `mainArchetype`, `supportingArchetypes`, `stage`, `history`.
- `src/seasons.ts` — the seasons, the eight archetypes and the five stages, with the date helpers every view shares. The recipe list in `App.vue` is grouped by season, the season we are in now first (`seasonNow`), the other seasons below.
- The cast and the privacy model are in `personas.md` and `permissions.md`.

## Open questions

- None blocking. Still open for later: whether a preparing plan is its own resource type pointing at recipes, or a stage of the recipe itself. (Assumed so far: its own type, as piece 2 describes.)
