/**
 * Checks the home page in a browser at four widths: each picture loads, each tab works, by keyboard
 * too, and nothing scrolls sideways. From the repo root: `node lumenize-com/check-live.mjs [address]`.
 * The address is the live site unless one is given. Exits non-zero when a check fails.
 */
import { createRequire } from 'node:module';

const { chromium } = createRequire(new URL('../apps/nebula/package.json', import.meta.url))('playwright');
const address = process.argv[2] ?? 'https://lumenize.com/';
const browser = await chromium.launch();
const failures = [];
await Promise.all([1440, 1024, 768, 375].map(async (width) => {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const fail = (what) => failures.push(`${width}: ${what}`);
  page.on('response', (r) => { if (r.status() >= 400) fail(`${r.status()} ${new URL(r.url()).pathname}`); });
  await page.goto(address, { waitUntil: 'networkidle' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (overflow > 0) fail(`scrolls sideways by ${overflow}px`);
  const check = async (tab) => {
    await page.waitForTimeout(500);
    const [shown, loaded] = await page.evaluate((t) => {
      const image = document.querySelector(`#v-${t} img`);
      return [['me', 'betty', 'charlie'].filter((x) => !document.getElementById(`v-${x}`).hidden).join(), image.complete && image.naturalWidth > 0];
    }, tab);
    if (shown !== tab) fail(`the ${tab} tab shows ${shown}`);
    if (!loaded) fail(`the ${tab} picture did not load`);
  };
  for (const tab of ['me', 'charlie', 'betty']) { await page.click(`#t-${tab}`); await check(tab); }
  await page.focus('#t-charlie');
  await page.keyboard.press('Enter');
  await check('charlie');
}));
await browser.close();
console.log(failures.length ? failures.join('\n') : `${address} passes at every width`);
process.exit(failures.length ? 1 : 0);
