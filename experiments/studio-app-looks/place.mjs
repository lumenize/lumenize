// Says where each app that render.mjs built puts the chat, at the widths that matter: a phone, Studio's preview on a
// laptop, a small laptop's window, and a desktop's.
//
//   node experiments/studio-app-looks/place.mjs [<words a folder's name has to hold>]
//
// "beside" shares the window with the page's own content, "under" starts below it, and "hidden" takes a click to open.
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';

const SITES = new URL('./dist/sites/', import.meta.url).pathname, WIDTHS = [390, 896, 1180, 1440];
const names = readdirSync(SITES).filter((n) => new RegExp(process.argv[2] ?? '').test(n) && existsSync(`${SITES}${n}/out/index.html`)).sort();
const browser = await chromium.launch(), counts = {};
for (const n of names) {
  const row = [];
  for (const width of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 720 } });
    await context.route('**/*', (r) => { const u = new URL(r.request().url()), f = SITES + decodeURIComponent(u.pathname.slice(1)); return u.host === 'app.test' && existsSync(f) ? r.fulfill({ path: f }) : r.abort(); });
    const page = await context.newPage(); await page.goto(`http://app.test/${n}/out/index.html`, { waitUntil: 'load' }); await page.waitForTimeout(250);
    const at = await page.evaluate(() => {
      const chat = [...document.querySelectorAll('section')].find((s) => s.querySelector(':scope > h2')?.textContent === 'Assistant');
      if (!chat?.checkVisibility()) return 'hidden';
      const c = chat.getBoundingClientRect();
      if (c.left >= innerWidth || c.right <= 0) return 'hidden';
      // Anything of the page's own that is level with the chat puts the two side by side.
      const level = [...document.querySelectorAll('h1,h2,h3,p,li,input,button')].some((e) => { const b = e.getBoundingClientRect(); return !chat.contains(e) && !e.closest('header') && b.width > 0 && b.right <= c.left + 1 && b.bottom > c.top && b.top < c.bottom; });
      return level ? 'beside' : c.top > 200 ? 'under' : 'alone';
    });
    row.push(at); (counts[width] ??= {})[at] = (counts[width][at] ?? 0) + 1; await context.close();
  }
  console.log(n.padEnd(24), row.join('  '));
}
console.log(counts); await browser.close();
