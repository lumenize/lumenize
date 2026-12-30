/**
 * Takes `public/img/card.png`, the picture a shared link shows: the top of the home page, laid out for
 * 1200x630. Run it from the repo root: `node lumenize-com/capture-card.mjs [address]`. The address is
 * the live site unless one is given, such as the one `npx wrangler dev` prints.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../apps/nebula/package.json', import.meta.url))('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(process.argv[2] ?? 'https://lumenize.com/', { waitUntil: 'networkidle' });
await page.addStyleTag({ content: `
  header nav, .say, .hint { display: none !important }
  .band { padding-inline: 56px !important }
  header { padding-block: 34px 0 !important }
  .brand { font-size: 34px !important; gap: 12px !important }
  .mark { width: 54px !important; height: 54px !important }
  .hero { padding-top: 26px !important }
  h1 { font-size: 71px !important; margin-bottom: 40px !important }
  .sun:after { display: none !important }
  .giant { width: 1000px !important; right: -330px !important; top: 60px !important }
` });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
await page.screenshot({ path: fileURLToPath(new URL('public/img/card.png', import.meta.url)) });
await browser.close();
