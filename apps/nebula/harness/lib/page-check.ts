/**
 * What the pages a scenario opened said that the scenario did not declare. Every browser a
 * scenario drives comes from `launchChromium`, which hands each context it makes to
 * {@link hearContext}, so the check hears every page in every context, a frame's included. Two
 * kinds of line count:
 *
 * - **A page error:** a throw no handler caught (`weberror`), or a console line starting
 *   `[lumenize] uncaught`, which `@lumenize/ui`'s Vue error handler writes. A console line for a
 *   401 or a 404 is neither.
 * - **A platform toast:** a console line starting `[lumenize] toast`, which `addPlatformToast`
 *   writes for each toast it adds. An app's own toasts write nothing.
 *
 * A scenario exports what it causes on purpose, `expectedPageErrors` and `expectedToasts`, and
 * `drive.ts` runs {@link pageCheck} once it ends, so no scenario calls it. A line no pattern
 * matches fails the scenario, and so does a pattern no line matched, so a declaration cannot
 * outlive its cause.
 *
 * **Where the model writes the app, its code may throw while the model still tries it,** and the
 * model then mends it. A scenario of that kind exports `modelWritesTheApp`, and an error thrown by
 * code of the app's own `.dev` page is printed and fails nothing, and neither does the toast that
 * `@lumenize/ui`'s Vue error handler adds for it. One from Studio's page still does.
 * Our own components are part of that `.dev` page's code, so an error in `AppChat` is printed there
 * too. `app-chat-page` has it on a page nobody is writing, and fails on it.
 *
 * `HARNESS_PAGE_CHECK=record` prints the findings and fails nothing, for one
 * scenario at a time: a sweep refuses it.
 */
import type { Browser, BrowserContext } from 'playwright';

/** What the pages said, in arrival order. */
export interface PageCapture {
  errors: string[];
  /** Each toast's message, without the line's prefix. */
  toasts: string[];
}

/** What a scenario declares it causes on purpose. A pattern with the `g` flag is refused. */
export interface PageExpectations {
  expectedPageErrors?: RegExp[];
  expectedToasts?: RegExp[];
  modelWritesTheApp?: boolean;
}

/** The capture of the one scenario this process runs. */
export const pageCapture: PageCapture = { errors: [], toasts: [] };

const UNCAUGHT = '[lumenize] uncaught';
const TOAST = '[lumenize] toast ';
/** What `createLumenizeUi`'s error handler adds a toast of, once for each error it logs. */
const PAGE_BROKE = 'Something on this page broke.';
const heard = new WeakSet<BrowserContext>();

/** Hear `context`'s pages into `capture`. Hearing one context twice adds nothing. */
export function hearContext(context: BrowserContext, capture: PageCapture = pageCapture): void {
  if (heard.has(context)) return;
  heard.add(context);
  context.on('weberror', (e) => {
    const { message, stack } = e.error();
    // From an `at` line, since the stack begins with the message, which may name a host of its own.
    const host = stack && /^\s*at .*?https?:(\/\/[^/:\s]+)/m.exec(stack)?.[1];
    capture.errors.push(`pageerror: ${message}${host ? ` (from ${host})` : ''}`);
  });
  context.on('console', (m) => {
    const text = m.text();
    if (text.startsWith(UNCAUGHT)) capture.errors.push(text);
    else if (text.startsWith(TOAST)) capture.toasts.push(text.slice(TOAST.length));
  });
}

/**
 * Make every context `browser` opens heard. `Browser.newPage` opens its page's context through
 * `this.newContext`, so this one wrapper covers both.
 */
export function hearBrowser(browser: Browser, capture: PageCapture = pageCapture): Browser {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args: Parameters<Browser['newContext']>) => {
    const context = await newContext(...args);
    hearContext(context, capture);
    return context;
  };
  return browser;
}

/** Whether a page error was thrown by code served from an app's `.dev` Star, a persona's page included.
 *  A host the message merely names doesn't count. */
export const isFromDevApp = (line: string): boolean => /(?:^\s*at [^\n]*?|\(from )\/\/(?:[\w-]+--)?dev\./m.test(line);

/**
 * One sentence per line no pattern declared, and per declared pattern no line matched; empty when
 * the capture holds exactly what the scenario declared.
 */
export function pageCheck(capture: PageCapture, expected: PageExpectations): string[] {
  const findings: string[] = [];
  const judge = (kind: string, lines: string[], patterns: RegExp[] = []) => {
    for (const p of patterns) if (p.global) throw new Error(`a declared ${kind} pattern carries the g flag, which makes test() stateful: ${p}`);
    const matched = new Set<RegExp>();
    for (const line of lines) {
      const p = patterns.find((q) => q.test(line));
      if (p) matched.add(p);
      else findings.push(`an undeclared ${kind}: ${line.length > 300 ? `${line.slice(0, 300)}…` : line}`);
    }
    for (const p of patterns) if (!matched.has(p)) findings.push(`a declared ${kind} never arrived: ${p}`);
  };
  // A toast says nothing of the page it is on, so as many are passed as the app's own errors account for.
  const passed = expected.modelWritesTheApp ? capture.errors.filter(isFromDevApp) : [];
  let toastsPassed = passed.filter((line) => line.startsWith(UNCAUGHT)).length;
  judge('page error', capture.errors.filter((line) => !passed.includes(line)), expected.expectedPageErrors);
  judge('toast', capture.toasts.filter((toast) => !(toast === PAGE_BROKE && toastsPassed-- > 0)), expected.expectedToasts);
  return findings;
}
