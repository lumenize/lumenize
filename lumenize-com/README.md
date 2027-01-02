# lumenize.com

The site at lumenize.com: static pages in `public/`, and a Worker for the invitation form and for old links. There is no build step.

- **See it locally:** `npx wrangler dev` in this folder.
- **Read the requests:** `npx wrangler kv key list --binding INVITES --remote`. Each also arrives by email.
- **The older docs and blog** are at legacy.lumenize.com, and links to them from here still work. Their files are the `lumenize-website` Worker's. The Worker in `legacy/` corrects each page as it is served and adds the banner.
- **The picture a shared link shows** is `public/img/card.png`, a capture of the top of the home page. `node lumenize-com/capture-card.mjs`, from the repo root, takes it. `.claude/rules/lumenize-com.md` says when to, and what else a change to the site touches.
- **To deploy,** run `npx wrangler deploy` in this folder or in `legacy/`. Set `CLOUDFLARE_ACCOUNT_ID` to the account that holds `lumenize.com`, since one login holds two.
- **The pictures of Studio** come from `npx tsx lumenize-com/pictures/take.ts --replace-local-data`, from the repo root. It runs Big Day, the wedding planner's app, on a local stack with today's code, and deletes any local data that is there. It does not take Rosie's picture.
- **To check a page in a browser,** run `node lumenize-com/check-live.mjs [address]` from the repo root.

## Working from a cloud session

1. Pick the **Lumenize in cloud** environment. A session starts on `pre-alpha` as GitHub has it.
2. Run `bash scripts/claude-web-session.sh` first. It writes `.dev.vars`, which the pictures need.
3. Run `git pull --rebase origin pre-alpha` before a picture is taken and before each push, since other sessions push there too.
4. Change only this folder, the site's task file and its roadmap. That is what keeps the merges free of conflicts.
5. Push to `pre-alpha`. The session has no Cloudflare login, so it cannot run `wrangler deploy`.
