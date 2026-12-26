// Drives a built app through the held scenario's browser. Usage: tsx step.mts
import { chromium } from '/home/user/lumenize/node_modules/playwright/index.mjs';
import type { Page } from '/home/user/lumenize/node_modules/playwright/index.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
export const D = '/tmp/claude-0/s/473692137808/scratchpad';
export const recipe = JSON.parse(readFileSync(`${D}/recipe.json`, 'utf8'));
export const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
export const ctx = browser.contexts().find((c) => c.pages().some((p) => /lumenize/.test(p.url())))!;
export async function open(url: string, size = { width: 1100, height: 900 }): Promise<Page> {
  // Attached over CDP, Playwright opens a page in the browser's default context, which holds no
  // session. So the page is made in the context of the cook's own Studio page.
  const cdp = await browser.newBrowserCDPSession();
  const { targetInfos } = await cdp.send('Target.getTargets');
  const studio = targetInfos.find((t) => t.type === 'page' && /\/\/recipes\./.test(t.url))!;
  const arrived = ctx.waitForEvent('page');
  await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId: studio.browserContextId });
  const page = await arrived;
  page.setDefaultTimeout(12_000);
  await page.setViewportSize(size);
  await page.addInitScript(() => {
    (window as any).__prints = [];
    window.print = () => { (window as any).__prints.push({ url: location.href, title: document.title, at: Date.now() }); };
  });
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [console]', m.text().slice(0, 300)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message.slice(0, 300)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}
/** The browser's own print, saved: once bare, and once with the date, title, address and page number Chrome's dialog adds by default. */
export async function pdf(page: Page, out: string) {
  mkdirSync(out.replace(/\/[^/]*$/, ''), { recursive: true });
  const margin = { top: '0.4in', bottom: '0.4in', left: '0.4in', right: '0.4in' };
  await page.pdf({ path: `${out}.pdf`, format: 'Letter', margin, preferCSSPageSize: true });
  await page.pdf({ path: `${out}-dialog.pdf`, format: 'Letter', margin, preferCSSPageSize: true, displayHeaderFooter: true });
  execFileSync('pdftoppm', ['-r', '60', '-png', `${out}.pdf`, out]);
  console.log(execFileSync('pdftotext', ['-layout', `${out}.pdf`, '-']).toString());
  console.log(execFileSync('pdffonts', [`${out}.pdf`]).toString());
  console.log(execFileSync('pdfimages', ['-list', `${out}.pdf`]).toString());
  console.log('header/footer:', execFileSync('pdftotext', ['-layout', '-l', '1', `${out}-dialog.pdf`, '-']).toString().split('\n').filter((l) => /http|\/\d\d,|\d\/\d/.test(l)).join(' | '));
}
export const done = () => process.exit(0); // leaves the held browser up
