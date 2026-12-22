# Plan

The order of work for this app: the pieces of the idea, which one is being built now, and what waits. The `frame-the-app` skill says how to write this file.

Write this when: the app is new, or a request is more than one turn can build well. Edit it when a turn finishes a piece, changes the order or learns of a new part.

## The pieces, in order

1. now: Recipes, all the way through the cycle (imagine, learn, prepare, remember, reflect), in each person's own almanac.
2. later: Plants, through the same cycle.
3. later: Adventures, through the same cycle.
4. later: Memories, through the same cycle.
5. later: Passing an almanac down: Grandma's recipes go to each grandchild, each into their own almanac.

## The piece being built now

Recipes through the whole cycle, one person's own almanac, nothing shared yet. A person can:

- Start a recipe entry (e.g. Grandma's plum cake) and tie it to a season (e.g. late summer), with the occasion they imagine it for.
- Learn: jot down tips (e.g. from an aunt), and maybe start from a template.
- Prepare: a little plan with the recipe itself, a shopping list, who to invite and how to set the table.
- Remember: photos and notes on what they'd do differently.
- Reflect, and when that season comes round again, pull up last year's plan, copy it and tweak it.
- An entry sits in one stage at a time, and the person can see when it moved from one stage to the next.

Must hold from the start, for passing down later: every entry remembers who wrote it and where it came from.

Settled: four seasons by the date, with a northern/southern hemisphere setting per almanac (custom seasons later). Going round again makes a new entry for the new year that remembers last year's; last year's stays as it was, so a recipe has a row of years.

Status: first version built (recipes through the whole cycle, hemisphere setting, row of years, photos). Waiting on the person's feedback.

Second round: the stages show as a ring (Reflect leads back to Imagine, no numbers), with stand-in icons until the proper ones are drawn. Each card takes its season's colour. Templates are a few curated ones the app offers (`src/templates.ts`); starting from one makes the person's own copy, which remembers the template's name in `fromTemplate`.

Third round: three ways in (`?view=`): Today (where it opens: a soft welcome for the day, a page from an earlier year of this season, this season's recipes), Inspiration (the curated templates, this season's first, each with "Start from this"), and Season (the season-by-season list, hemisphere setting, new recipe). Template and season choices are buttons now, not drop-downs, since the drop-down would not open for the person.

Fourth round: "written by" now always takes the person's real name (it had said "Me"). Remember invites a photo with a gentle, optional prompt; one or more photos, never required.

Next, agreed: a small, quiet list of every move on each recipe, like margin notes in an old cookbook ("Imagine, 22 December", "Remember, 22 December"), read from `stageLog`. The ring stays free to wander (a stage can be skipped), which is why the full history matters. After that, plants.

## Open questions

- What else belongs on Today and in Inspiration as plants, adventures and memories arrive.

- The proper stage icons, once drawn (stand-ins from Lucide for now).
- Later: custom seasons.
