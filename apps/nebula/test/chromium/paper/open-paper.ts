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

/** Where the album sits. `paper/Paper.vue` lays out each. */
export type Where = 'page' | 'modal' | 'closing-modal' | 'over-a-modal' | 'under-a-hidden-modal' | 'hidden-modal' | 'modal-in-hidden';

const PRINT = 'button:text-is("Print")';

/** Stand in for the print dialog: count each time the page asks for it, under the title it would name the file by. */
const countDialogs = (page: Page) => page.evaluate(() => {
  const asked = document.documentElement.dataset;
  window.print = () => { asked.printed = document.title; asked.dialogs = `${Number(asked.dialogs ?? 0) + 1}`; };
});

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

/** What {@link printPaper} saw. */
export interface Printed extends PrintedPdf {
  /** The title the browser would name the file by, and the page's title once the dialog closes. */
  printedAs: string;
  titleAfter: string;
  /** How many print dialogs opened for two presses. */
  dialogs: number;
  /** What the button said between the presses and the dialog. */
  buttonMeanwhile: string;
  /** What the page said was missing. */
  missing?: string;
}

/**
 * Press the page's Print button twice, as an impatient person does, then "Print without them" where
 * the page offers it, and print the page once it asks to.
 */
export const printPaper: BrowserCommand<[query: string]> = (ctx, query): Promise<Printed> => onPaper(ctx, query, async (page) => {
  await countDialogs(page);
  // Sent to the button itself, since a `Modal` in front keeps a real press from it.
  const buttonMeanwhile = await page.locator(PRINT).evaluate(async (button: HTMLElement) => {
    button.click();
    button.click();
    await new Promise((drawn) => requestAnimationFrame(drawn));
    return button.innerText;
  }, undefined, { timeout: 20_000 });
  const asked = page.locator('html[data-printed]');
  const alert = page.getByRole('alert').filter({ hasText: 'Not here' });
  await asked.or(alert).first().waitFor({ state: 'attached', timeout: 20_000 });
  const missing = await alert.count() > 0 ? await alert.innerText() : undefined;
  if (missing) {
    if (await asked.count() > 0) throw new Error('the page printed before anyone asked for it without the picture');
    await alert.getByRole('button', { name: 'Print without them' }).click();
  }
  const printedAs = (await asked.getAttribute('data-printed', { timeout: 20_000 }))!;
  const dialogs = Number(await asked.getAttribute('data-dialogs'));
  const pdf = await page.pdf({ format: 'Letter', margin: { top: '0.4in', right: '0.4in', bottom: '0.4in', left: '0.4in' } });
  await page.evaluate(() => { dispatchEvent(new Event('afterprint')); });
  const titleAfter = await page.title();
  // Kept beside the lane's failure screenshots, so a person can look at the pages a test read.
  const kept = `test/chromium/__screenshots__/paper/${new URLSearchParams(query).get('where')}.pdf`;
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, pdf);
  return { ...readPdf(pdf), printedAs, titleAfter, dialogs, buttonMeanwhile, missing };
});

/** Press Print, close the album's `Modal` while its pictures load, and count the print dialogs that open. */
export const closeWhilePicturesLoad: BrowserCommand<[query: string]> = (ctx, query): Promise<number> => onPaper(ctx, query, async (page) => {
  await countDialogs(page);
  await page.locator(PRINT).evaluate((button: HTMLElement) => { button.click(); button.closest('dialog')!.close(); }, undefined, { timeout: 20_000 });
  await page.locator('dialog').waitFor({ state: 'detached', timeout: 20_000 });
  await page.waitForTimeout(1_000); // every picture comes within 100 ms, so a dialog would have opened by now
  return Number(await page.locator('html').getAttribute('data-dialogs'));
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
