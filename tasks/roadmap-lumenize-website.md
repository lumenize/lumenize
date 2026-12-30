# lumenize.com

**What this file is.** The work left on [lumenize.com](https://lumenize.com), the site that presents Lumenize to builders and investors. The site went live on 2026-12-28. [rm429-lumenize-com-presents-the-product.md](rm429-lumenize-com-presents-the-product.md) records what it is for, how it looks and what was decided. An item leaves this file when it is live.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number.

**Nobody is sent to the site yet** (Larry, 2026-12-28). There is no advertising, no post and no link from a talk until the product looks as good as the site and "get paid" works. Larry can still give the address to someone he knows.

## What is left

| | Item | What it waits for |
|---|---|---|
| Before anyone is sent to the site | RM444 The pictures of Studio are taken again on `lumenize.dev` | RM50 and RM434 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md) |
| | RM445 A page on how an app stays private | Nothing |
| | RM446 A page of questions and answers | Larry's answers on ownership and price |
| When Larry asks | RM454 A push to `pre-alpha` publishes the site | Larry, in the Cloudflare dashboard |
| | RM447 The bigger picture, for an investor | The first investor he wants to send it to |
| | RM448 Jennifer is on the About page | Larry's word, and Jennifer's own words and photo |
| | RM449 Posts | A subject that needs one |

**What the product owes the site.** It says "Soon" beside selling an app and connecting to other services. Selling needs RM5 and RM322 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md). Connecting needs RM367 of [roadmap-on-demand.md](roadmap-on-demand.md). When one of them works, its "Soon" comes off.

## RM444: The pictures of Studio are taken again on `lumenize.dev`

**Goal:** the home page shows Studio exactly as a builder meets it. Real pictures replaced the illustration on 2026-12-29. They came from a local stack, so the address in them was changed by hand. The words in Studio's chat were written for the site and stay that way (D14 of [rm429-lumenize-com-presents-the-product.md](rm429-lumenize-com-presents-the-product.md)).

**When:** after the wipe (RM50), and after an app's chat has its new look (RM434), since one picture is of that chat.

## RM445: A page on how an app stays private

**Goal:** a careful reader can check what "Leave the security to us" promises, in plain words. The page says how an app starts closed, how sharing works and what the agent may see. It also says what an admin can open, which the home page leaves out. It is the page to link to from a security talk.

## RM446: A page of questions and answers

**Goal:** a builder deciding whether to put months into an app finds the answers a careful customer asks for. Jennifer's review of 2026-12-29 listed these questions. Larry holds the page until more of them have answers (2026-12-29).

| Question | Where it stands on 2026-12-29 |
|---|---|
| Who owns my app and its data? | Larry decides |
| Can I take my app or its data somewhere else? | Larry decides. An app runs only on Lumenize ([strategy.md](../docs/vision/strategy.md) § *The walled garden is the moat*). Downloading one's own data is RM406 of fast-follow |
| What does it cost? | Larry decides, with RM322 of fast-follow |
| Who hosts it? | We do, on Cloudflare |
| Can I use my own domain? | Planned for beta: RM246 of [roadmap-backlog.md](roadmap-backlog.md) |
| Can I undo what the agent did? | Studio has no undo. The agent has git, and nobody has tested asking it to put a change back |
| What happens if my app is a success? | Not written |
| Can my customers pay me? | Planned: RM322 of fast-follow |
| Is my data used to train AI? | [Cloudflare does not train on it](https://developers.cloudflare.com/workers-ai/platform/data-usage/), and it runs the model Studio uses. Our own promise is Larry's to decide |

## RM454: A push to `pre-alpha` publishes the site

**Goal:** Larry approves a change from a cloud session and it goes live, with no Mac involved. A cloud session has no Cloudflare login, so until then someone on the Mac pulls `pre-alpha` and runs `npx wrangler deploy` in `lumenize-com/`. Larry put this off on 2026-12-30.

**How:** connect the `lumenize-com` Worker to the repo with [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/). The production branch is `pre-alpha`, the root directory is `lumenize-com`, and the watch paths limit it to that folder. Its price is not checked. From then on a push is what publishes, so Larry sees a change before it is pushed. `lumenize-com/README.md` and `.claude/rules/lumenize-com.md` then need to say so.

## RM447: The bigger picture, for an investor

**Goal:** an investor finds why now, what protects the business and Larry's history on one page, with a way to write to him. Larry sends the link himself.

## RM448: Jennifer is on the About page

**Goal:** a visitor sees who is building Lumenize. The page lists people, so Jennifer is one more entry.

## RM449: Posts

**Goal:** a subject too long for the site has a place to be read. Most of the questions in Jennifer's review are for RM446 instead (Larry, 2026-12-29). The [Manifesto for AI Agency](../docs/vision/manifesto.md) is the first candidate. The old blog, on `legacy.lumenize.com`, is written for developers who use Mesh.
