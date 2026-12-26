# rm389-pdf: can an app Studio builds save one recipe as a PDF?

**Question.** Someone asks Studio, in one post, for an app of recipes with photos, where they can save a recipe as a PDF. They want a preview first, and to pick what goes in it. Does the agent find a way without being told how, and is the PDF right? This is the check that `tasks/roadmap-pre-alpha.md` § *RM389: A generated app saves an entry as a PDF* asks for.

**Answer.** The browser's own print is enough, and the agent finds it every time. The guidance is not enough yet: one run of four made a complete PDF. Two PDFs stopped at the end of page 1, and one had no photos. Nothing on the page said so. In all four, nothing the cook left unpicked got in. Both faults have a small fix, and each worked when tried by hand in a built app.

The rest of this file says how the check was run and what each run printed. It then gives the cause of each fault, what to change, and what is still unchecked.

## Method

- **Commit:** `533e4cbd18ab3babe1e966ba4309144dc9dc5879`, the head of `pre-alpha` on 2026-12-26. The guidance the agent reads was not changed in any run.
- **Stack:** the local one, in a cloud session. `studio-builds-photo-journal` passed there first, unchanged.
- **Model:** Studio's default, `@cf/deepseek-ai/deepseek-v4.1-flash-1214`.
- **The turn:** the scenario `recipe-pdf-turn` signs up a home cook and types one post in Studio. The post asks for the preview and the picks, and for "an old cookbook, with a pretty font for the titles". It does not say how to make a PDF.
- **The answer:** in every run the agent first asked what else the cook pictured and whose recipes they were. The scenario answered once: only the cook's, and please build it.
- **The recipe:** entered as the persona Abby in the built app. It has 16 ingredients, 18 steps, two photos, a note, a reflection, a person and a place. Each private part has text found nowhere else.
- **The picks:** the note and the place. The reflection and the person were left out.
- **The PDF:** Playwright's `page.pdf()` in Chromium, on Letter paper with 0.4 in margins unless the app's own `@page` rule says otherwise. The app's print button was clicked first, and it called `window.print()` in every run.

A second PDF of each run was made with nothing private picked.

## What each run built

| Run | Agent's time, rounds | Where the preview sits | What prints |
|---|---|---|---|
| 1 | 376 s, 40 | a `Modal` | a second copy of the recipe, hidden until print |
| 2 | 394 s, 36 | a `Modal` | the preview inside the `Modal` |
| 3 | 358 s, 35 | a page of its own | that page, with everything else `print:hidden` |
| 4 | 439 s, 65 | a `Modal` | the preview inside the `Modal` |

- **All four used `window.print()` and a print stylesheet.** Nothing in `website/docs/nebula/` or `apps/nebula/platform/` mentions printing. In run 3 the agent told the cook why before it built: an app cannot reach an outside service to make a PDF.
- **All four left the note, the reflections, the people and the place unticked to begin with,** as asked.
- **No agent saw its own PDF.** In runs 1, 2 and 3 it told the cook it had not seen a real print. In run 4 it did not say so. In runs 1 and 4 it said it could not see a photo draw, because the tab it checks from has no size.

## What each PDF held

| Run | Pages | Ingredients | Steps | Picked note | Picked place | Unpicked parts | App's buttons or navigation | Photos |
|---|---|---|---|---|---|---|---|---|
| 1 | 3 | 16 of 16 | 18 of 18 | yes | yes | none | none | **both missing** |
| 2 | 5, four of them blank | 16 of 16 | **1 of 18** | **missing** | yes | none | none | both |
| 3 | 3 | 16 of 16 | 18 of 18 | yes | yes | none | none | both |
| 4 | 1 | 16 of 16 | **2 of 18** | **missing** | **missing** | none | none | both |

With nothing private picked, no PDF held any private text. Runs 2 and 4 cut off the page where most of it would be, so their PDFs alone do not prove that. Run 4's page printed in full, with only the note picked, held no other private part. Run 2's preview showed only what was picked.

`run-3/` is the good run: its PDF, its page images, and the app's whole source in `run-3/app/`. The folders of the other runs hold their PDF, page images and the files that print.

## How the pages looked

- **Photos.** They print sharp, from the 1600-pixel display copy. Every run crops them to a fixed height with `object-cover`, so a tall photo loses its top and bottom.
- **Page breaks.** No run cut a line in half except run 4, whose page 1 ends partway through step 3. Run 1 left the heading "Method" alone at the bottom of page 1. Run 3 left the label "Place" at the bottom of page 2 and put "Tamarack Cabin" alone on page 3. Run 2 has rules that keep a heading with its text, but it printed too little to show them.
- **Fonts.** The title font printed in every run, and is embedded in the PDF. Text can be selected and searched. Runs 1, 2 and 4 also chose EB Garamond for the body. Run 3 chose a font only for the titles, so its body is the computer's own sans-serif.
- **Blank lines.** Run 1 printed an empty bullet and an empty step 19, because its form starts with an empty line and its page prints it.

## What caused each fault

- **A `Modal` prints one screen's worth (runs 2 and 4).** daisyUI gives the `<dialog>` the height of the window and hides what overflows. Both agents freed the box inside it and not the dialog itself. With `height: auto`, `max-height: none` and `overflow: visible` on run 4's dialog, the same page printed in full on 2 pages: `run-4/dialog-freed-by-hand.pdf`.
- **Hiding the app with `visibility: hidden` leaves its space on paper (run 2).** That most likely made the four blank pages. `display: none` leaves none.
- **`FileImage` fetches a photo only near the window (run 1).** Its hidden copy was never near, so both photos printed as a broken picture with the file's name. The same happened in run 4's app in a very short window, before the photos were scrolled to. Scrolling to each one and waiting for it loaded both.
- **Tailwind's breakpoints read the paper's width (run 3).** On landscape paper, or on portrait with no margins, the app's three-column layout came back. The recipe printed in one narrow column on 5 pages: `run-3/landscape-as-built.pdf`. With the grid turned off for print it took 3.
- **The page's title is the app's, not the recipe's (all runs).** The PDF is titled "My Recipes", and Chrome offers a page's title as the file name. Chrome's dialog also adds the date, that title and the page's full address to each page unless the person turns them off. The address was reproduced in a test print, with the recipe's id in it.

## What is missing, as proposed rows

- **The agent is told how to print.** Add the section below to `website/docs/nebula/coding-your-ui.md`, then run `recipe-pdf-turn` three times or more to see whether it helps.
- **What is inside a `Modal` prints in full.** Give `@lumenize/ui`'s `Modal` print styles that free the dialog's height and overflow and hide the page behind it. Then an app that prints from one needs no rule of its own.
- **A `FileImage` can be made ready for print.** Give it a way to load at once, wherever it sits on the page, and give the page a way to wait until every picture has loaded.
- **Studio's agent sees what a page looks like on paper.** Give it a tool that prints the preview to a PDF and returns the page images. It could see none of these faults.
- **`FileImage` reports an error for a photo that was just added.** It asks for the new photo under the version from before the write, and the Star refuses with "holds no file". The photo then shows once the write commits. Larry saw this on an iPhone the same day, and 4 of 12 adds did it in run 4's app.

## Wording proposed for the guidance

This was not tried on the agent. The task allows a guidance change only when every run fails for the same reason, and run 3 did not fail. Each instruction was checked by hand on a built app or a test page, except the title and the `break-` classes, which are standard browser behaviour.

> ## Print, or save as a PDF
>
> The browser's own print saves a page as a PDF. `window.print()` opens its dialog, and the person chooses "Save as PDF" there. An app can load no PDF library.
>
> - **Give the preview a page of its own, opened by the URL, and print that page.** Put `print:hidden` on everything else: the header, the list, the picks, the buttons and the chat. Do not preview in a `Modal`: a dialog prints one screen's worth and cuts off the rest.
> - **Print the preview itself, never a second copy that is hidden until print.** A `FileImage` fetches its picture only near the viewport, so a hidden copy prints with none.
> - **Load every picture before you print.** For each `<img>` in the preview, call `scrollIntoView()` and wait until its `naturalWidth` is above zero, for a few seconds at most.
> - **Turn off the wide layout.** Breakpoints read the paper's width, so a `md:grid-cols-…` comes back on landscape paper. Put `print:block` on each grid around the preview.
> - **Keep together what belongs together.** Put `break-after-avoid` on each heading, and `break-inside-avoid` on each step, each picture and each label with its value.
> - **Name the file.** Set `document.title` to the entry's title before `window.print()`, and put it back on `afterprint`. The browser offers it as the file's name.
> - **Leave out blank lines,** such as an empty ingredient the person has not filled in.

## Still unchecked

- **Safari on a Mac, and iPhone and iPad.** Safari's own print, its page breaks and its sharing of a PDF may all differ. `run-3/app/` is the page to try there.
- **Firefox and Edge.**
- **Chrome's real print dialog.** Playwright makes the PDF without it. So the file name it offers, and its default margins with the app's `@page` rule, were not seen.
- **Printing from inside Studio's preview,** which is a frame.
- **A real printer, and a photo from a real camera.** The photos here are drawn test pictures at a phone's size.
- **Paper other than Letter.** Run 3 was also printed on A4 and came out the same. Runs 1 and 2 were not printed on landscape paper.
- **Whether the proposed wording changes what the agent builds.**

## The files here

- `run-1/` to `run-4/`: `recipe.pdf`, a PNG of each page, and `preview.png`, the preview on screen.
- `tools/`: the scripts that drove the apps, and the recipe. They hold paths and app addresses from the session that ran them, so they are a record and not something to rerun as they are.
- `apps/nebula/harness/scenarios/recipe-pdf-turn.ts`, on this branch, is the scenario. With `HARNESS_HOLD_FILE` set, it keeps the built app up until that file exists.
