/**
 * Browser commands, which run in Node beside the browser, over `paper/main.ts` opened in a tab of its
 * own. A test's own page has no stylesheet, and can't be printed, since it is a frame inside vitest's.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Page } from 'playwright';
import type { BrowserCommand, BrowserCommandContext } from 'vitest/node';
import type {} from '@vitest/browser-playwright'; // gives a command its `page` and `context`
import { readPdf, type PrintedPdf } from './read-pdf.ts';

async function onPaper<T>({ context, page: runner }: BrowserCommandContext, query: string, use: (page: Page) => Promise<T>): Promise<T> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // `createLumenizeUi` hears what a component throws, and logs it.
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  try {
    await page.route('**/paper?*', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Paper</title><div id="app"></div><script type="module" src="/test/chromium/paper/main.ts"></script>',
    }));
    await page.goto(new URL(`/paper?${query}`, runner.url()).href);
    return await use(page);
  } catch (error) {
    throw new Error(`${(error as Error).message}\nThe page's own errors: ${errors.join('; ') || 'none'}`, { cause: error });
  } finally {
    await page.close();
  }
}

export interface Moves { anyone: string[]; reduced: string[] }

/** What {@link printPaper} saw: the PDF, the title the browser would name its file by, the title after, and what the page said was missing. */
export interface Printed extends PrintedPdf {
  printedAs: string;
  titleAfter: string;
  missing?: string;
}

/** Press the page's Print button, then "Print without them" where the page offers it, and print the page once it asks to. */
export const printPaper: BrowserCommand<[query: string]> = (ctx, query): Promise<Printed> => onPaper(ctx, query, async (page) => {
  await page.evaluate(() => { window.print = () => { document.documentElement.dataset.printed = document.title; }; });
  await page.getByRole('button', { name: 'Print', exact: true }).click({ timeout: 20_000 });
  const asked = page.locator('html[data-printed]');
  const alert = page.getByRole('alert').filter({ hasText: 'Not here' });
  await asked.or(alert).first().waitFor({ state: 'attached', timeout: 20_000 });
  const missing = await alert.count() > 0 ? await alert.innerText() : undefined;
  if (missing) {
    if (await asked.count() > 0) throw new Error('the page printed before anyone asked for it without the picture');
    await alert.getByRole('button', { name: 'Print without them' }).click();
  }
  const printedAs = (await asked.getAttribute('data-printed', { timeout: 20_000 }))!;
  const pdf = await page.pdf({ format: 'Letter' });
  await page.evaluate(() => { dispatchEvent(new Event('afterprint')); });
  const titleAfter = await page.title();
  // Kept beside the lane's failure screenshots, so a person can look at the pages a test read.
  const kept = `test/chromium/__screenshots__/paper/${new URLSearchParams(query).get('where')}.pdf`;
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, pdf);
  return { ...readPdf(pdf), printedAs, titleAfter, missing };
});

/**
 * Name each property of the page's `Modal`, or of what is in it, that is changing just after it opens
 * from a closed one already drawn, which is when daisyUI slides and scales its box as well as fading
 * it: for anyone, and for a person who asked for reduced motion.
 */
export const whatMovesAsModalOpens: BrowserCommand<[query: string]> = (ctx, query): Promise<Moves> => onPaper(ctx, query, async (page) => {
  await page.locator('dialog[open]').waitFor({ timeout: 20_000 });
  const moves = async (reducedMotion: 'reduce' | 'no-preference'): Promise<string[]> => {
    await page.emulateMedia({ reducedMotion });
    return page.evaluate(async () => {
      const dialog = document.querySelector('dialog')!;
      dialog.close();
      await new Promise((closed) => setTimeout(closed, 500));
      dialog.showModal();
      await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
      return document.getAnimations()
        .filter(({ effect }) => dialog.contains((effect as KeyframeEffect).target))
        .map((animation) => (animation as CSSTransition).transitionProperty);
    });
  };
  return { anyone: await moves('no-preference'), reduced: await moves('reduce') };
});
