# Plan

The order of work for this app: the pieces of the idea, which one is being built now, and what waits. The `frame-the-app` skill says how to write this file.

## The pieces, in order

1. **done** — **A recipe, all the way through its cycle.** A person keeps a recipe in their own almanac: gives it its season, adds a photo if they like, and moves it gently from imagining to learning to preparing to remembering to reflecting — with the history of when it moved kept, and each time round the circle shown as its own round. Preparing carries its own little lists: shopping, who to invite, the table. The almanac is shown as seasons — this season's things, with last season's resting nearby — and a setting says northern or southern hemisphere. Each recipe's colour follows its season.
2. **done** — **Plants, adventures and memories.** The other three follow the recipe's lead: the same cycle, the same seasons, the words a little different in the garden. Each is its own resource type (`Plant`, `Adventure`, `Memory`), and one card, one notebook page and one form serve all four, with each kind's own words in `src/kinds.ts`.
3. **done** — **Today.** The way in for the day itself, and the page that asks nothing of you: whatever is in *preparing* right now, then a few things resting in the other stages, drawn by season rather than by urgency. No counts, no dates, no "not touched since".
4. **done** — **Inspiration.** A small shelf of curated starting points (a classic plum cake, a tomato for a sunny bed, a first-frost walk). Taking one makes the person's own copy, which quietly remembers the template's slug in `fromTemplate`. Every entry also carries a feeling — one main, and up to two supporting — from the eight (Dream, Grow, Drift, Roam, Gather, Celebrate, Explore, Rest), so a person can wander through "Gather" on a cold evening and see what calls to them.
5. **done** — **Last year's plan, copied and tweaked.** A new round of the same entry: the plum cake is one plum cake that keeps coming back. Beginning another round copies this round's notes and its little lists in to tweak, and puts this round to rest in `rounds.past` with the dates it moved, so last year's plan stays there to look back on.
6. **later** — **Handing an almanac down.** Each grandchild receives Grandma's recipes into their own almanac. Every entry already remembers who wrote it and where it came from, from the first day.
7. **later** — **Custom seasons.** The seasons follow the calendar for now.

## The piece being built now

Nothing — pieces 1 to 5 are done. The next piece is piece 6, **Handing an almanac down**.

## What piece 5 settled

- **A new round of the same entry, never a copy of it.** "The plum cake is one plum cake that keeps coming back." `withNewRound()` in `src/rounds.ts` does it: the stage goes back to *imagining*, `history` starts again with one move, this round's notes and its lists are copied in to tweak, and this round is pushed onto `rounds.past` with its own notes, lists and moves.
- **A round put to rest keeps its notes, not just its dates.** Each entry of `rounds.past` holds the five notebook pages as they stood, its lists, and the moves that made up that round — so last year's plan is there to look back on, not only the dates it moved.
- **The notebook page shows every round, oldest first**, the ones put to rest with their notes and lists, and the one going on now marked "going on now". `allRounds()` in `src/rounds.ts` merges `rounds.past` with the live `history`.
- **Beginning another round asks first**, in the page rather than a modal: "Begin another round, back at imagining?" — because it moves the entry and starts a new round.

## What Inspiration settled

- **The shelf is the app's own words, not a resource.** The starting points live in `src/inspiration.ts` (`TEMPLATES`), so they are the same for everyone and need no node or grant. Taking one creates the person's own entry in the almanac, with `fromTemplate` holding the template's slug — the same quiet way `cameFrom` remembers "from Grandma's notebook".
- **A template fills every stage it has words for.** Its `imagining` goes in the imagining page, its `learning` in learning, its `plan` in the kind's `planField` (the recipe itself, how to grow it, …), and its `lists` into `preparing.lists`. The copy starts in *imagining*, and the person changes anything they like.
- **Feelings are one main and up to two supporting**, from the eight in `src/feelings.ts`. They are never a colour: an entry's colour stays its season's. `carriesFeeling()` is how a wander through one finds both the shelf's starting points and the person's own entries.
- **Wandering rides the URL** — `?inspiration=1&feeling=gather` — so a shared link lands on the same wander, and `?adding=Recipe&from=soup-pot` opens the form already holding a template.

## What piece 2 settled

- **Four kinds, one cycle.** Recipes, plants, adventures and memories are four resource types with the same shape, so one card (`EntryCard.vue`), one notebook page (`EntryDetail.vue`) and one form (`NewEntryForm.vue`) serve all four. Each kind's own words live in `src/kinds.ts` (`KIND_WORDS`), never in the components.
- **Each kind names its own preparing page.** A recipe has "The recipe itself", a plant "How to grow it", an adventure "The plan", a memory "How to keep it" — the field name differs (`recipe`, `growing`, `plan`, `keeping`), so `KIND_WORDS[kind].planField` says which one the preparing page's text goes in.
- **An entry is addressed in the URL by kind and id**: `?entry=Plant:<id>`, and the form by kind: `?adding=Memory`. So a shared link lands on the same entry.

## What Today settled

- **Today asks nothing of you.** It opens with whatever is in *preparing* right now — the one stage with a day attached — then a few things resting in the other stages, one from each, round the circle. This season's come first, and when this season is quiet the others rest nearby, each in its own colour.
- **Drawn by season, never by urgency.** No counts, no "you haven't touched this in X days", no ordering by date.
- **Today is the way in**, so the almanac opens on it; a season's page is one step beside it in the same nav (`?season=spring|summer|autumn|winter`, and no `season` means Today).

## What piece 1 settled

- **The cycle is a circle, not steps you finish.** One recipe comes round again each year; its history keeps every time round, so the plum cake imagined last winter and imagined again this winter shows two rounds.
- **Preparing's own little lists belong to the recipe's life**, so they were built with the recipe rather than left for later.
- **Every recipe remembers who wrote it** (`writtenBy`) and **where it came from** (`cameFrom`), from the first day, for the day an almanac is handed down.

## Open questions

- **Handing an almanac down** (piece 6) is the next piece. Nothing is open about it yet: every entry already remembers `writtenBy` and `cameFrom`.
