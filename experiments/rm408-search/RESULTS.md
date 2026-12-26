# RM408: how quickly a page finds a word across 5,000 entries

**Question.** `tasks/roadmap-pre-alpha-fast-follow.md`, row RM408: can a page do keyword search by itself in a Star of 5,000 entries, or does the Star need a full-text index? Measured 2026-12-26 on a local stack in a cloud session, at commit `49e9d26`.

## The answer

The figures are middle values for 5,000 entries of about 2 KB of text. The phone is a simulated one, at 20 Mbit/s with a 4x CPU slowdown.

- **The first result on a new load takes 1.1 s on a desktop and 4.5 s on the phone.** Until then the page shows a skeleton and no results. Every new load pays this again, because the page keeps nothing from the last one.
- **Each letter after that takes 71 ms on a desktop and 439 ms on the phone,** with the search a builder would write from our docs. Lower-casing each entry's text once in the page brings that to 9 ms and 38 ms.
- **Someone else's save costs the page about 90 ms on a desktop and 500 ms on the phone,** and a letter typed in that moment waits for it. The improvement does not help here.
- **On the phone, the first result's time goes mostly to the entries arriving:** 2.7 s of the 4.5 s. Storing them takes 0.9 s, the search 0.6 s, and the page itself 0.3 s.
- **Compression decides the phone's figure, and nobody has checked it on Cloudflare.** The local socket shrank the list from 13.8 MB to 3.7 MB. With compression refused, the phone's first result took 8.2 s.

**Do the numbers point to an index?** For the letters, no: a few lines in the page fix them. For the first result on a phone, yes, if 4.5 s (or 8.2 s without compression) on each new load is too slow. That wait is the cost of sending every entry, and no change to the search in the page removes it. At 1,000 entries the same phone takes 1.2 s. Whether 4.5 s is quick enough is Larry's call.

## The numbers

Each cell is *middle / slowest*, in milliseconds unless it says otherwise. **Plain** is the search written from our docs, and **lowered** is the same page with each entry's text lower-cased once.

| | 5,000 × 2 KB | 5,000 × 500 B | 1,000 × 2 KB |
|---|---|---|---|
| **First result, desktop** | | | |
| plain | 1,082 / 1,153 | 579 / 610 | 308 / 351 |
| lowered | 1,104 / 1,131 | 573 / 732 | 341 / 353 |
| **First result, phone** | | | |
| plain | 4,494 / 4,580 | 2,421 / 2,571 | 1,184 / 1,276 |
| lowered | 4,418 / 4,600 | 2,209 / 2,356 | 1,156 / 1,175 |
| plain, socket not compressed | 8,193 / 8,292 | not measured | not measured |
| **Each letter, desktop** | | | |
| plain | 71 / 134 | 57 / 128 | 16 / 30 |
| lowered | 9 / 20 | 6 / 18 | 4 / 22 |
| **Each letter, phone** | | | |
| plain | 439 / 800 | 439 / 778 | 92 / 234 |
| lowered | 38 / 156 | 26 / 81 | 15 / 87 |
| **One save by someone else, from its arrival to its paint** | | | |
| plain, desktop | 89 / 97 | 70 / 81 | 19 / 29 |
| lowered, desktop | 95 / 107 | 83 / 139 | 24 / 30 |
| plain, phone | 522 / 798 | 524 / 1,463 | 101 / 175 |
| lowered, phone | 494 / 635 | 487 / 709 | 101 / 124 |
| **Each letter while someone saves once a second** | | | |
| plain, desktop | 77 / 144 | not measured | not measured |
| lowered, desktop | 11 / 94 | not measured | not measured |
| plain, phone | 588 / 4,384 | not measured | not measured |
| lowered, phone | 119 / 1,363 | not measured | not measured |
| **Memory with every entry loaded** (middle only) | | | |
| JavaScript heap, plain / lowered | 52 / 62 MB | 33 / 36 MB | 12 / 14 MB |
| the page's whole process on the desktop, plain / lowered | 128 / 140 MB | 110 / 110 MB | 81 / 83 MB |
| **Bytes sent for a new load** | | | |
| on the wire, the page's 0.09 MB included | 3.74 MB | 1.30 MB | 0.82 MB |
| the list before compression | 13.83 MB | 5.76 MB | 2.77 MB |

Memory on the phone was within 4 MB of the desktop's. A page with no entries takes 128 ms on the desktop and 318 ms on the phone. It holds 1 MB of heap, in a process of 57 MB.

### Where the first result's time goes

The plain search over 5,000 entries of 2 KB. Middle values, which need not add up exactly.

| Step | Desktop | Phone | Phone, not compressed |
|---|---|---|---|
| The page loads and asks for the list | 100 ms | 282 ms | 273 ms |
| The entries arrive | 693 ms | 2,668 ms | 6,404 ms |
| The last of them is unpacked and all are stored | 178 ms | 917 ms | 873 ms |
| The first search | 102 ms | 558 ms | 548 ms |
| The result is painted | 19 ms | 80 ms | 89 ms |
| **Total** | **1,082 ms** | **4,494 ms** | **8,193 ms** |

- **The list comes in three messages of up to 4.9 MB, and the page asks for each only once it has unpacked the one before.** Its unpacking takes 0.6 s of the phone's 2.7 s. The bytes alone need 1.5 s at 20 Mbit/s. The rest is the Star's reading and the compressing, which were not timed apart.
- **No result shows while entries are arriving.** The store applies the whole list in one step after the last message, so every run's first result came after it.
- **The page does say that the list is not here yet, but only by its skeleton.** `ids` is `undefined` until the whole list has landed, and our docs tell a builder to show a skeleton then. Nothing says how much has arrived.
- **The phone stops answering for about 1.5 s once the last message lands.** The unpacking, storing and first search are one unbroken piece of work. It took 1,549 ms in the middle and 1,634 at the slowest. A key pressed then waits. On the desktop it is 0.3 s.

### Why each letter is slow, and what the improvement does

- **The time goes to reading entries from the store, not to looking for the word.** With the text ready in an array, searching all 10 MB takes 4 ms on the desktop and 18 ms on the phone. Reading every entry from the store and lower-casing it takes about 80 ms and 430 ms, and the plain search does that on each letter. Entries a quarter the size cost the phone the same 439 ms.
- **From reading the code, not from a profile:** each read under `store.resources` goes through the store's own proxy and Vue's, which track what the page reads (`packages/resources/src/frontend/create-nebula-client.ts`).
- **The slowest letter with the improvement is one that draws a new list of 50 entries.** Deleting back to "pea" took the phone 96 ms in the middle and 156 at the slowest. Showing fewer entries would shorten it.
- **The improvement does nothing for the first result, or for a save.** The page still reads every entry once on a load, and again whenever any entry changes. So a letter that lands during a save waits for that work.
- **The plain search on the phone cannot keep up with someone else's saves.** With a save every second and a letter every 730 ms, letters queued in two of the five runs. Several then painted together, the latest 4.4 s after its key. The improvement kept up, but half its letters took over 100 ms. A save every second is a stress test, not a guess at real use.
- **Fast typing would outrun the plain search on the phone even with nobody saving.** That follows from 439 ms a letter, and was not measured: every measured letter waited until the page was idle, or came 730 ms after the one before.

## How it was measured

- **The stack** is `wrangler dev`, booted by the `/live` harness with `HARNESS_LOCAL=1` and a real email login. The app was written with `writeSource` and built with `buildNow`. No chat turn was started, and the Workers AI token was blanked. Nothing was deployed.
- **The entries** were created by ordinary transactions of 100, all in one `.dev` Star, each set at a node of its own. The Star therefore held 11,000 entries, and each page queried the node of one set. `entries.mjs` makes the text from a seed. It deflates 3.15 times, and this repo's own prose deflates 2.3 to 2.9 times, so a real almanac may send somewhat more on the wire.
- **The known entries:** ten in each set hold "peach". Three have it in the title, one of those in capitals. Four have it only in an ingredient, one in a step and two in the note. Every first result was checked to be exactly those ten. Every painted letter was checked against a count worked out in Node.
- **The page** is in `app/`: `store.queryCurrent` with no filter, a search box, a computed list and the first 50 matches. Two `performance` calls time the search itself. The first word comes from the URL, `?q=peach`, so a new load needs no typing.
- **The runs:** five for each cell, each in a fresh Chromium 159 with an empty profile, one at a time. A letter's figure covers 100 presses: five runs of "peach" deleted and typed twice. A save's covers 25.
- **A letter's time** runs from the key event's own timestamp to the first task after the frame that shows the result. Chromium's Event Timing gives the same figures to within its 8 ms steps, wherever the time is above the 16 ms it starts at.
- **Letters during saves** were sent on a fixed clock, 730 ms apart, so a key could land at any point of a save's work. A first version asked the page a question before each key, which waited for the page to be idle and hid the delay. Its figures were thrown away.
- **The saves** came from a second connection of the same person, editing an entry the page was showing.
- **Memory** was read after two forced garbage collections. The process figure is its proportional share of memory (PSS).
- **The driver** is plain CDP, not Playwright, whose network tracking copies every WebSocket frame out of the page.

**The phone's network goes through a proxy, because Chromium's own throttle is wrong for a WebSocket.** `prove-throttle.mjs` sent 5,000,000 bytes, which take 2.00 s at 20 Mbit/s:

| Throttle set to 20 Mbit/s | `fetch`, random bytes | WebSocket, random bytes | WebSocket, text that deflates to 0.83 MB |
|---|---|---|---|
| Chromium's emulation | 2.04 s | 5.31 s | 2.30 s |
| `throttle.mjs`, the proxy used here | 2.01 s | 2.01 s | 0.48 s |

Chromium held random bytes to 7.5 Mbit/s, and charged deflated text by about its unpacked size. The proxy holds the bytes really on the wire to 20 Mbit/s in each direction, and counts them. It adds no delay. A real network adds a round trip for each of the three messages, and more for the page's own requests.

**The 4x slowdown starts from a fast machine.** Lighthouse's benchmark, run in the page, gave about 2,060 unthrottled and about 450 on the phone. Lighthouse's guide, read 2026-12-26, puts a high-end desktop at 1,500 to 2,000. It puts a high-end phone at 800 to 1,200 and a mid-tier one at 125 to 800. So the simulated phone is a mid-tier one.

## What the guidance would have to say

Proposed wording only: nothing was changed. `website/docs/nebula/api-reference.md` tells an agent to keep a list to what the page shows, so today it argues against this search. An exception after that sentence:

> **Keyword search is the exception.** `$contains` is case-sensitive and no filter looks inside an array, so a page that searches every entry's text loads the whole list, with no filter, and searches it itself. It suits a list of up to a few thousand entries. [Coding your UI § Search a list by keyword] shows how.

And a section in `website/docs/nebula/coding-your-ui.md`:

> ## Search a list by keyword
>
> Join each entry's text and lower-case it once, in a `computed` of its own, and search that. A search that reads `store.resources` on every letter takes about ten times as long.
>
> ```typescript
> const entries = store.queryCurrent({ typeName: 'Entry', nodeId: ENTRIES_NODE_ID });
> const query = ref('');
> const texts = computed(() => (entries.ids ?? []).map((id) => {
>   const { title, ingredients, steps, note } = store.resources.Entry[id].value;
>   return { id, text: [title, ...ingredients, ...steps, note].join('\n').toLowerCase() };
> }));
> const matches = computed(() => {
>   const word = query.value.trim().toLowerCase();
>   return texts.value.filter(({ text }) => text.includes(word)).map(({ id }) => id);
> });
> const shown = computed(() => matches.value.slice(0, 50));
> ```
>
> - **Show the first 50 matches and how many there are,** never all of them.
> - **While `entries.ids` is `undefined`, say that the entries are still loading.** The search finds nothing until all of them have arrived, which can take several seconds on a phone.

The number in "a few thousand" follows from what Larry decides is quick enough.

**Found on the way, for the same file:** it says a large result arrives in parts of about 2 MB. That is the size for a list read once. A live list's parts were up to 4.9 MB here, and `SYNC_PAGE_BYTES` in `packages/resources/src/query-hash.ts` is 4,000,000. Its "10 MB takes about 4 seconds at 20 Mbit/s" counts the bytes sent, uncompressed. 10 MB of entry text is 13.8 MB of messages, since each entry carries about 780 bytes beside its text.

## What is not checked

- **A real phone.** The 4x slowdown slows the processor alone, not the memory or the graphics, and iPhones run Safari, not Chromium. Nothing here shows whether a phone short of memory keeps the page.
- **A real network.** The proxy has no delay, no loss and a steady rate.
- **A deployed Star.** Its read time, its distance and its sharing of a machine are all unmeasured. So is whether its socket compresses, which moves the phone's first result between 4.5 s and 8.2 s.
- **A search in the Star.** This part measures the page alone. [SERVER-SEARCH.md](SERVER-SEARCH.md) measures the Star, with an index and without.
- **The size of a real almanac.** The 5,000 entries and the 2 KB are the roadmap's guesses.
- **Typing while the entries arrive,** sorting the results, highlighting the word, pictures, an entry being added or deleted, and several people saving at once.
- **The Studio preview.** The page was opened by itself, not in Studio's frame.

## Files, and how to run it again

`stack.ts` boots and fills the stack, `run-all.sh` measures, and `summarize.mjs` prints the tables from `raw/`. `prove-throttle.mjs` stands alone. All run under Node 24 from the repo root. `stack.ts` keeps a live session in `$RM408_STATE`, so point that outside the repo.

```bash
HARNESS_LOCAL=1 RM408_STATE=/tmp/rm408 npx tsx experiments/rm408-search/stack.ts
```

```bash
RM408_STATE=/tmp/rm408 bash experiments/rm408-search/run-all.sh
```
