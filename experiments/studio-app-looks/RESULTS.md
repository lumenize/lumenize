# What flattens the look of an app Studio builds

Run on 2026-12-28 with `run.mjs`, at commit `823e9cb`, on DeepSeek V4.1 Flash 1214 with Studio's own settings. Each run sends Studio's real prompt and tools for the first message on a new app, and stops at the first `build`. `render.mjs` then draws each app over made-up data.

**Nothing asks for a look, and that alone is the cause.** One paragraph that asks the first build to choose a look changed every app.

| Version of the prompt | Apps built | Set theme colors | Set a typeface |
|---|---|---|---|
| `tree`: as it is today | 10 of 10 | 0 | 0 |
| `norule`: without the rule that ties a theme to what the user wants | 9 of 10 | 0 | 0 |
| `lessdata`: without the long section on resources and access | 10 of 10 | 0 | 0 |
| `stylesheet`: `src/style.css` says that the look is still to be chosen | 10 of 10 | 1 | 0 |
| `ask`: one paragraph asks for a look | 10 of 10 | 10 | 10 |
| `varied`: the same, and it asks for colors from the app's own subject | 12 of 12 | 12 | 12 |

The first five versions ran five times on each of two requests, a wishlist and a month-end app. `varied` ran three times on each of four, which add a chore chart and a climbing log.

- **`ask` made every app look the same.** All ten have a cream page and Fraunces headings (`wishlist.png`, `papers.png`).
- **`varied` fixed that.** It told the model to name three things from the app's world and take the colors from them, and it named the cream page with Fraunces as what to avoid. None of its twelve apps uses Fraunces. Their looks run from a dark climbing log to a pale green ledger (`varied.png`).
- **Three of those 22 styled apps lost part of their styling.** While adding its theme, the model removed lines from the top of `src/style.css`. `ask-wishlist-0` and `varied-chores-2` lost both Tailwind and daisyUI, and `varied-papers-1` lost daisyUI. None of the 39 other apps in the table did, since almost none edited the file.
- **It took no more work.** The median turn made 24 calls with `ask` and 28 with `varied`, against 25 today.

## What this cannot see

- **The drawings use stand-ins for the store and for `AppChat`.** They show the look, and nothing about whether an app works. The grey bars in `varied-climbs-0` and `stylesheet-wishlist-3` probably come from the stand-in store.
- **No build ran inside a turn.** A real turn reads the build's report and may go on to change the page.
- **Two of `varied`'s requests have no `ask` run beside them**, so the comparison of the two rests on the wishlist and the month-end app.
- **Two trial runs are left out of the table.** They used an earlier wording of the month-end request, which the model answered with questions.
