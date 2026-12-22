# Vision

What this app is for, who uses it, and how it should feel. The master of the app's declarations: `personas.md` holds the cast and `permissions.md` the sharing decisions, and this file links to them where the story needs it.

## Purpose

Gigi Kaizen is a personal seasonal almanac. One person keeps the recipes, plants, adventures and memories they care about in it, and tends each one through a gentle cycle — imagining it, learning about it, preparing it, remembering it, reflecting on it — season after season.

It is not a task manager. Nothing is ever "done", late or overdue. A thing rests in the stage it is in, and comes round again with the year.

## People

One person keeps their own almanac, and nobody shares in this first round. The cast is named in `personas.md`; the sharing decisions are in `permissions.md`.

Passing an almanac down is wanted later — a grandmother's recipes received into each grandchild's own almanac — so every entry carries `writtenBy` and `cameFrom` from the beginning, as plain words rather than links, even though nothing reads them for sharing yet.

## What is kept

One shape for everything — an **Entry** — so the cycle is identical everywhere. Recipes come first; plants, adventures and memories join when they are asked for.

An entry belongs to the season it **returns** in, year after year: a recipe made every autumn belongs to autumn, stays with you all year, and comes round when the season does. That returning is the heart of it.

An entry rests in one stage at a time, and **the way it has travelled is kept**: every move from one stage to another is written down with the month it happened, so the almanac can say that the tomato sauce went from learning to preparing last October. Moving back is written down as freely as moving on, and the history is never shown as a count or a progress — it is a quiet list of where it has rested, ending with "resting here now".

## The front page is the season you are standing in

The almanac opens on the season the year is in now, so the first thing a person sees is what comes round this season. The rest of the year is one click away: the season buttons sit beside **All year**, and the season we are in now is marked "now". A link with no season in it means this season; `?season=all` means the whole year.

**The seasons follow where the person lives.** December is winter north of the equator and summer south of it, so each person says which half of the world they are in, and their almanac turns the year the way their own year turns. Until they say, the northern half is assumed. It is one quiet choice, changeable at any time, and only the four seasons by date — fancier seasons of a person's own can wait.

## Each season has its own colour

An entry's card is tinted with the season it returns in, so the seasons are felt at a glance: spring a soft leaf green, summer a warm straw, autumn a terracotta wash, winter a cool pale blue. The colours are washes, never loud — the ink stays the theme's dark ink, and each season also has a quiet line colour and an ink for its own words (the season heading, the season named on the card, the chosen season button). They live in the theme in `src/style.css` as `--color-spring`, `--color-spring-line`, `--color-spring-ink` and the same three for each of the other seasons, and the classes that use them are named once in `src/seasonColors.ts`. The window an entry opens in carries the same wash as its card, and follows the season when the person changes it there.

## Tone and values

- **Warm and unhurried** — a well-loved notebook on the kitchen table, not a productivity tool.
- **No pressure, no ticking boxes** — no completion percentages, streaks, badges, overdue markers, or counts of what is left undone.
- **The five stages are a cycle, not a progress bar.** Moving back to an earlier stage is as natural as moving forward.
- **Seasons, not deadlines.** Time is told in spring, summer, autumn and winter.
- **The person's own words** for their own things, shown plainly and gently.
