# lumenize.com

The site at lumenize.com: static pages in `public/`, and a Worker for the invitation form and for old links. There is no build step.

- **See it locally:** `npx wrangler dev` in this folder.
- **Read the requests:** `npx wrangler kv key list --binding INVITES --remote`. Each also arrives by email.
- **The older docs and blog** are the `lumenize-website` Worker, on legacy.lumenize.com. Links to them from here still work.
