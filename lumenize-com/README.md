# lumenize.com

The site at lumenize.com: static pages in `public/`, and a Worker for the invitation form and for old links. There is no build step.

- **See it locally:** `npx wrangler dev` in this folder.
- **Read the requests:** `npx wrangler kv key list --binding INVITES --remote`. Each also arrives by email.
- **The older docs and blog** are at legacy.lumenize.com, and links to them from here still work. Their files are the `lumenize-website` Worker's. The Worker in `legacy/` corrects each page as it is served and adds the banner.
- **The picture a shared link shows** is `public/img/card.png`, a capture of the top of the home page. Make a new one when that changes, and raise the number after `?v=` in each page that names it. Apps keep a picture they have fetched, and the new address makes them fetch it again.
- **To deploy,** run `npx wrangler deploy` in this folder or in `legacy/`. Set `CLOUDFLARE_ACCOUNT_ID` to the account that holds `lumenize.com`, since one login holds two.
