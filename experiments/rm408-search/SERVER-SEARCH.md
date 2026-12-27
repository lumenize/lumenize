# RM408, part two: the Star does the search

**Question.** Larry, 2026-12-26: can the Star search every entry without being told which fields to search, and what would an index cost on each save? The page's own search is in [RESULTS.md](RESULTS.md), and Larry has called its 4.5 s quick enough for now. This part was measured the same day, on a local Worker in a cloud session. Nothing in the product was changed or deployed.

## The answer

The figures are for 5,000 entries of about 2 KB of text, with nobody naming a field.

- **It works, and with no index at all.** The Star reads every entry and answers in 40 ms for a rare word and up to 103 ms for a common one. A save writes nothing extra, and the ontology needs no annotation.
- **Four times the entries is where that stops being good.** At 20,000 entries the same search takes 164 ms for a rare word and up to 759 ms for a common one. The Star does nothing else while it searches.
- **Index explosion need not happen.** One full-text index holds the text of every field, arrays included. It adds one billed row to each save, the same as one `@index` does today. A type with ten text fields would still add one.
- **An index has a cost that the billed row hides.** Inside its own tables, each save changed 16 to 99 rows on average. Cloudflare's docs say it bills from the counter that shows one. If that ever changed, an index would cost up to a hundred times more.
- **An index that matches inside words gives the same answers as no index, for three letters or more.** An index of whole words does not: "berries" finds no strawberries.

**What this suggests:** if the Star ever does the search, start with no index and no annotation. Add one opt-in annotation per type when an app outgrows it, backed by the index that matches inside words. Turning it on would then change the speed and not the results. Nothing here is needed before Jennifer publishes.

## The numbers

Times are *middle / slowest* in milliseconds, for one request over loopback. About 3 ms of each is the request itself.

| | No index | Lower-cased copy | Word index | Small word index | Inside-word index |
|---|---|---|---|---|---|
| **Search, 5,000 entries** | | | | | |
| "peach", in 10 entries | 40 / 44 | 17 / 21 | 4 / 8 | 4 / 8 | 5 / 9 |
| "butter", in 3,289 | 80 / 95 | 20 / 26 | 14 / 17 | 14 / 22 | 15 / 18 |
| "p", in all of them | 89 / 172 | 19 / 23 | 26 / 40 | 21 / 26 | 94 / 100 |
| "peach", just after a restart | 43 / 44 | 18 / 18 | 5 / 9 | 5 / 5 | 5 / 5 |
| **Search, 20,000 entries** | | | | | |
| "peach", in 10 entries | 164 / 189 | 59 / 63 | 5 / 11 | 5 / 8 | 6 / 11 |
| "butter", in 13,186 | 531 / 548 | 63 / 66 | 39 / 40 | 40 / 58 | 42 / 44 |
| "p", in all of them | 701 / 731 | 60 / 74 | 86 / 87 | 67 / 67 | 715 / 724 |
| **Each save, 5,000 entries** | | | | | |
| rows written, as Cloudflare counts them | 4 | 5 | 5 | 5 | 5 |
| rows changed in the index's own tables, on average | none | none | 38 | 16 | 99 |
| the most in one save | none | none | 1,320 | 1,018 | 2,735 |
| **Storage, 5,000 entries** | 24 MB | 48 MB | 30 MB | 26 MB | 54 MB |
| **Writing all 5,000 entries** | 0.8 s | 1.2 s | 1.9 s | 1.8 s | 4.0 s |

- **No index:** SQLite throws out the entries whose stored text cannot match, and the Worker decodes the rest and checks each string. A common word is slow because most entries pass the first test.
- **Lower-cased copy:** a plain table with each entry's text joined and lower-cased. It is not an index, and still reads every row.
- **Word index:** FTS5 with its usual tokenizer. It matches whole words, and the beginning of the last one typed. The small one also leaves out the position of each word.
- **Inside-word index:** FTS5 with its trigram tokenizer. It cannot look up one or two letters, so those searches ran with no index, and took as long.
- **Today's `@index`,** measured beside these: a save wrote 5 rows with one and 6 with two. One on the title added 0.6 MB, and a second on the note 2.5 MB more.
- **A save took about 3 ms in every column.** The local disk is not Cloudflare's, so only the lack of a difference means anything.

### What it would cost

- **At Cloudflare's prices one row written costs as much as 1,000 read.** So one search of 5,000 entries with no index costs about as much as 5 rows written: half a thousandth of a cent.
- **An index does not always read less.** "peach" read 50 rows with either kind and 5,010 without. "butter" read 13,206 with one and 5,050 without, because this query looks up each match to check that it is current.
- **The largest index adds 30 MB,** about half a cent a month.
- **Turning an index on for a Star that already has entries takes time.** Going by the last row of the table, about 3 s for 5,000 entries with the inside-word index, and 15 s for 20,000.

### Which texts each one finds

| Search | No index | Lower-cased copy | Word index | Inside-word index |
|---|---|---|---|---|
| "berries" in "strawberries" | yes | yes | **no** | yes |
| "peach" in "4 RIPE PEACHES" | yes | yes | yes | yes |
| "peach cobbler" in "peach and basil cobbler" | no | no | yes | no |
| "crème" in "CRÈME BRÛLÉE" | **no** | yes | yes | yes |
| "creme" in "CRÈME BRÛLÉE" | no | no | yes | no |
| "タルト" in "桃のタルト" | yes | yes | **no** | yes |

The "crème" miss is a fault in this experiment's first test, not a limit of the approach. SQLite's `lower()` changes only the letters A to Z. A real version would have to handle it.

## What a person would notice

**From adding up measured parts, not from a measurement:** the phone's first result would drop from 4.5 s to about half a second. An empty page takes 318 ms there, the search 40 ms, and 24 KB of answer about 10 ms at 20 Mbit/s. A real network's delay comes on top.

**Each letter would be no faster than in a page that lower-cases its text once.** That page takes 38 ms on the phone. A search in the Star takes 40 to 103 ms, and each letter also crosses the network.

**Many people searching at once would queue.** One Star answers one request at a time, so ten people who each type a letter in the same moment would wait up to a second for the last answer with no index. That is arithmetic too.

## A trap for whoever builds this

**The stored JSON does not hold every string as a string.** `@lumenize/structured-clone` writes a list of distinct strings as the keys of an object once it passes 256 bytes, which `isLongDistinctStringList` in its `preprocess.ts` decides. A first version of the no-index search used SQLite's `json_tree` to look at text values. It found 5 of the 10 entries that hold "peach", and missed all 5 where the word was in an array. Searching the raw JSON is wrong the other way: "title" matched all 5,000 entries, because it is a field's name, where 142 hold the word. Decoding the value avoids both.

## How it was measured

- **The Worker** in `server/` is a Durable Object by itself, not a Star. Its `Snapshots` table, that table's indexes and the two statements of a save are copied from `packages/resources/src/snapshots.ts`. Values are stored through the same `@lumenize/structured-clone`.
- **The text** comes from walking each value for its strings, so nothing names a field. In a real app that would also pick up ids and fixed values such as `open`, which the ontology could leave out.
- **The entries** are those of `entries.mjs`, the same 5,000 as the page's, and 20,000 more made the same way.
- **Each time** is taken outside the Worker, whose own clock stands still while it computes. A middle covers 20 searches at 5,000 entries and 8 at 20,000, with the approaches taking turns. Saves are 500 an approach, and restarts 5.
- **Each answer** held the first 50 matching entries, and the id of every match. The ids made up to 190 KB of a common word's answer, and a real one would send a count in their place.
- **Every result was checked** against the matches worked out in Node. No index, the copy and the inside-word index found exactly those, for all eight words tried. The word index missed only those where the word starts inside another.
- **The rows an index changes** were counted by comparing every row of FTS5's own tables before and after each of 128 saves. FTS5 merges its tables now and then, which is what the large saves are.
- **The billing counter** is the cursor's `rowsWritten`. [Cloudflare's docs](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), read 2026-12-26, say it is used for billing, and that writes to a virtual table count. The prices are from its [pricing page](https://developers.cloudflare.com/durable-objects/platform/pricing/), read the same day.

## What is not checked

- **Anything deployed:** Cloudflare's processors and disks, the network, and a real bill for an index.
- **A real Star.** The access check on the asking person, other types' records and other work at the same time are all left out.
- **A page that uses it.** None was built, so the half second is arithmetic.
- **Results that stay current** as others save, sorting, ranking the best match first, and entries being deleted.
- **The app's agent.** Reading the code shows that its queries cannot look inside an array. No turn was run.

## Run it again

```bash
node experiments/rm408-search/server/bench.mjs 5000x2k
```

It takes about two minutes, and writes `raw/server.5000x2k.json`. The other sizes are `1000x2k` and `20000x2k`.
