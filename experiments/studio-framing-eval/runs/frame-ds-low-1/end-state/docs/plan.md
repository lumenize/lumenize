# Plan

The order of work for this app: the pieces of the idea, which one is being built now, and what waits.

## The pieces, in order

1. **now — A recipe, all the way round.** Write a recipe into the almanac — its ingredients, how to make it, the story of where it came from, a photo if there is one — give it a season, and move it gently from imagining through learning, preparing, remembering and reflecting. Each entry remembers who wrote it and where it came from. The almanac shows what belongs to the season you are in now, with the four seasons by date, a setting for northern or southern hemisphere, and each entry's colour following its season.
2. **later — Plants, adventures and memories.** Each with its own bits — where a plant grows, who came on an adventure — once we know how different they should be.
3. **later — The gathering.** A plan of its own that points at the recipes you will make, with its own lists (shopping, who to invite, decorating), moving to remembering with photos and notes on what you would do differently, and copying last year's plan for next year.
4. **later — Passing it down.** An almanac handed on, each recipe arriving in a grandchild's own almanac with who wrote it and where it came from.

## The piece being built now

Piece 1 is built: a recipe, all the way round.

A person keeps their recipes in their own almanac, each one resting in one part of the cycle with the trail of when it moved, each one belonging to a season and coloured by it, and opens the almanac to see what belongs to the season they are in now. Photos are held as a list (`Recipe.photos: _File[]`), so a recipe may hold none, one or several — a photo is always invited and never required.

Next up is piece 2, once we know how different plants, adventures and memories should be from a recipe.

## Open questions

- What bits do plants, adventures and memories each hold, and how different should they be from a recipe?
- ~~Can a thing hold more than one photo, or just one?~~ Settled: a list, so none, one or several.
- Does the gathering have its own season, or does it take the season of the recipes under it?
