---
paths:
  - "lumenize-com/**"
---

# lumenize.com — what a change to the site also changes

`lumenize-com/README.md` says how to run and deploy the site. The Decisions table of
[rm429-lumenize-com-presents-the-product.md](../../tasks/rm429-lumenize-com-presents-the-product.md) says
what the site may say and why. Read both before an edit. This file is what gets forgotten.

## Before it goes live

- **Larry MUST see a change to the words, the look or a picture before it is live,** unless he gave the
  exact change. Show it on a Worker named `experiment-lumenize-com-preview`, with `public/` as its assets
  and `X-Robots-Tag: noindex` added to its `_headers`. It has no invitation form.
- **When the top of the home page changes, the picture a shared link shows MUST be taken again,** in the
  same change. `node lumenize-com/capture-card.mjs <address>` takes it from a page that already has the
  change, such as a local one. Then raise the number after `?v=` in every page that names `card.png`.
  Apps keep a picture they have fetched, so the same address goes on showing the old one. Bit
  2026-12-29: the page showed a wedding planner's app, and iMessage still showed the bookkeeping one.
- **When the words change, the page's other copies of them MUST be read:** `description`,
  `og:title`, `og:description`, each image's `alt`, and the same facts on the About page.
- **A change to a picture of Studio SHOULD check the click areas over its tabs.** `site.css` places
  them by percentage, so they miss when Studio's tabs change width.

## After a deploy

- **The live site MUST be checked in a browser** at a phone's, a tablet's and a desktop's width: each
  picture loads, each tab works, and nothing scrolls sideways. `node lumenize-com/check-live.mjs` does it.
- **The files served MUST be compared with the files here, until they match several times in a row.** For
  about a minute after a deploy, Cloudflare answers with the old and the new version in turn.
- **An error about an inline script is expected.** Cloudflare adds a bot check to every page, and the
  Content-Security-Policy refuses it. The policy MUST NOT be loosened for it.
- **The preview's address MUST be turned off,** by deploying it again with `workers_dev: false`.
- **What was decided MUST be recorded** in the task file's Decisions table, and an item that is done
  leaves [roadmap-lumenize-website.md](../../tasks/roadmap-lumenize-website.md).
