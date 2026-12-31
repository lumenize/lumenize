/**
 * Live self-verification harness — browser driver (Phase 2, exploratory).
 *
 * Lifts the ui-smoke lane's raw-Playwright + vite pieces (`test/ui-smoke/*`) into a reusable,
 * scenario-agnostic form and adds the INSPECT primitives the API driver can't give — the "UX via
 * the browser" half: screenshot, a11y snapshot, console errors, failed network. So a UI/behavior
 * change can be eyeballed against a *running* Studio, not just asserted at the data plane.
 *
 * Runs in plain Node (tsx). Needs the same non-`--local` `wrangler dev` boot as the API driver
 * (`bootDevStack`) PLUS a vite dev server rendering the real Studio SPA.
 *
 * @see tasks/archive/claude-live-verification.md — Phase 2
 */
import assert from 'node:assert/strict';
import { waitForEmail, extractMagicLink } from '@lumenize/email-test/client';
import { existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Locator, type Page, type Request } from 'playwright';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import { hostOrigin } from '@lumenize/mesh/client';
import { ABOUT_ID } from '@lumenize/resources/client';
import { connectDriver } from './harness';
import { hearBrowser } from './page-check';
import { until } from './until';
import { within } from './within';
import { nameOfSlug, recordFoundedAccount, refreshAccessToken, refreshCookieName } from '../../test/lib/email-login';
import { NEW_HOST_TIMEOUT_MS } from './wait-for-host';
import { ANSWERS_IN_A_ROW } from '../../../nebula-studio-ui/src/host-wait';
import type { ScenarioApp } from './kept-apps';
// @ts-expect-error — plain JS with JSDoc types (no build in dev, workflow.md); shared with `npm run dev`.
import { LOCAL_ORIGIN } from '../../scripts/local-config.mjs';
// @ts-expect-error — plain JS with JSDoc types (no build in dev, workflow.md); shared with deploy-test.sh.
import { TEST_ORIGIN } from '../../scripts/test-deploy-config.mjs';

const HARNESS_DIR = dirname(dirname(fileURLToPath(import.meta.url))); // apps/nebula/harness
const NEBULA_DIR = dirname(HARNESS_DIR); // apps/nebula
const STUDIO_UI_DIR = resolve(NEBULA_DIR, '../nebula-studio-ui');
/** Where capture artifacts land (gitignored). */
export const ARTIFACTS_DIR = resolve(HARNESS_DIR, '.artifacts');

/**
 * Chromium executable for the raw-Playwright driver. `undefined` → Playwright's default launch
 * (the pinned build, present after `playwright install`). Falls back to a pre-installed Chromium
 * under `PLAYWRIGHT_BROWSERS_PATH` when the pinned build is absent (the hosted image ships one that
 * may not match).
 *
 * A headless run takes the headless shell, the build Playwright itself launches headless. The full
 * browser asks every page for `/favicon.ico`, which a local stack answers with a 404, and Chromium
 * logs that as a console error, so in a cloud session on 2026-12-22 it failed the two scenarios
 * that check a page logs none.
 */
function resolveChromiumExecutable(headless: boolean): string | undefined {
  if (existsSync(chromium.executablePath())) return undefined;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!root || !existsSync(root)) return undefined;
  const shell = ['chromium_headless_shell-', ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']] as const;
  const full = ['chromium-', ['chrome-linux64/chrome', 'chrome-linux/chrome']] as const;
  for (const [prefix, subs] of headless ? [shell, full] : [full]) {
    for (const dir of readdirSync(root).filter((d) => d.startsWith(prefix))) {
      for (const sub of subs) {
        const candidate = resolve(root, dir, sub);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

/** Launch a headless chromium (default headless; `HARNESS_HEADED=1` to watch). */
export async function launchChromium(): Promise<Browser> {
  const headless = process.env.HARNESS_HEADED !== '1';
  // Every page the browser opens is heard by the page check `drive.ts` runs at the scenario's end.
  return hearBrowser(await chromium.launch({
    executablePath: resolveChromiumExecutable(headless),
    headless,
    // Every host of a local stack is a `*.lumenize.localhost` name on loopback. Chromium resolves
    // `*.localhost` there itself; the rule makes that explicit, so no resolver is ever asked.
    args: ['--host-resolver-rules=MAP *.lumenize.localhost 127.0.0.1, MAP lumenize.localhost 127.0.0.1',
      // `HARNESS_CDP_PORT` lets a second process attach to this browser and drive its pages by hand.
      ...(process.env.HARNESS_CDP_PORT ? [`--remote-debugging-port=${process.env.HARNESS_CDP_PORT}`] : [])],
  }));
}

/**
 * Boot a vite dev server rendering the real Studio SPA and the auth app, proxying the Worker's
 * paths (and every request on a Star's host) to the booted worker. `NEBULA_WORKER_URL` is read by
 * the Studio's `vite.config.ts` at config load, so it MUST be set before `createViteServer`. Lifted
 * from `test/ui-smoke/global-setup.ts`.
 *
 * `workerBaseUrl` is any URL on the worker's port. The answer's `viteBaseUrl` is the PLATFORM host
 * on vite's port — where login, Home and a link's page live — and `scopeUrl` spells a scope's host
 * on the same port.
 */
export async function bootStudioVite(workerBaseUrl: string): Promise<{
  viteBaseUrl: string; scopeUrl: (scope: string) => string; close: () => Promise<void>;
}> {
  // A deployed target serves Studio and the auth screens itself, on its own hosts, so there is
  // nothing to boot: the hosts it answers are the deployment's.
  const target = process.env.HARNESS_TARGET_URL;
  if (target) {
    return {
      viteBaseUrl: hostOrigin({ kind: 'platform' }, TEST_ORIGIN, target),
      scopeUrl: (scope) => hostOrigin({ kind: 'scope', scope }, TEST_ORIGIN, target),
      close: async () => {},
    };
  }
  // wrangler's `assets` block hard-errors without a dir; an empty one satisfies it (we serve via vite).
  mkdirSync(resolve(STUDIO_UI_DIR, 'dist'), { recursive: true });
  // The proxy target is the worker's port on loopback; the browser's own `Host` rides through.
  // ⚠️ 127.0.0.1, never `localhost`, here and for vite's own socket below: on Linux Node resolves
  // `localhost` to `::1` first, so a server bound to it listens on IPv6 alone, while
  // `launchChromium` maps every `*.lumenize.localhost` host to 127.0.0.1. Measured in
  // `node:24-slim` on 2026-10-03, where it refused every ui-smoke page; macOS lists 127.0.0.1 first
  // and cannot show it.
  const worker = new URL(workerBaseUrl);
  process.env.NEBULA_WORKER_URL = `${worker.protocol}//127.0.0.1:${worker.port}`;
  process.env.LUMENIZE_ORIGIN = LOCAL_ORIGIN;
  const vite: ViteDevServer = await createViteServer({
    root: STUDIO_UI_DIR,
    // The config imports the shared host parse from a TypeScript workspace package, which the
    // default bundling loader hands to Node unresolved; the runner loader transforms it.
    configLoader: 'runner',
    configFile: resolve(STUDIO_UI_DIR, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 5174, strictPort: false },
    logLevel: 'warn',
  });
  await vite.listen();
  const raw = (vite.resolvedUrls?.local?.[0] ?? 'http://localhost:5174/').replace(/\/$/, '');
  return {
    viteBaseUrl: hostOrigin({ kind: 'platform' }, LOCAL_ORIGIN, raw),
    scopeUrl: (scope) => hostOrigin({ kind: 'scope', scope }, LOCAL_ORIGIN, raw),
    close: () => vite.close(),
  };
}

/** A page with live console/network capture attached. */
export interface InstrumentedPage {
  page: Page;
  /** Console `error` messages + uncaught page errors, in arrival order. */
  consoleErrors: string[];
  /** Requests that failed outright or returned a 4xx/5xx. `errorText` carries Chromium's reason
   *  for the outright failures — without it a `failed` entry is undiagnosable, and several are
   *  benign (`net::ERR_ABORTED` is what a keep-alive socket teardown looks like). */
  failedRequests: Array<{ url: string; status: number | 'failed'; method: string; errorText?: string; sentFrom?: string }>;
}

/**
 * Attach console/network capture to a fresh page. MUST be called before navigation — listeners only
 * see events after they're registered. Returns the page + the (mutating) capture arrays.
 */
export async function instrumentedPage(browser: Browser): Promise<InstrumentedPage> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const failedRequests: InstrumentedPage['failedRequests'] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
  // `/cdn-cgi/` is Cloudflare's own path on a proxied zone, such as the Web Analytics beacon it
  // injects into pages on `lumenize-test.dev`; what happens to those requests says nothing about ours.
  const ours = (url: string) => !new URL(url).pathname.startsWith('/cdn-cgi/');
  // The page a request was sent from, read when it was sent. A navigation aborts what the page it
  // leaves had in flight, so an aborted request is diagnosable only by which page sent it: by the
  // time it fails, `page.url()` is already the next page's.
  const sentFrom = new WeakMap<Request, string>();
  page.on('request', (req) => { try { sentFrom.set(req, req.frame().url()); } catch { /* a service worker's request has no frame */ } });
  page.on('requestfailed', (req) => {
    if (!ours(req.url())) return;
    failedRequests.push({
      url: req.url(), status: 'failed', method: req.method(),
      errorText: req.failure()?.errorText ?? '(no reason reported)',
      sentFrom: sentFrom.get(req),
    });
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && ours(res.url())) {
      failedRequests.push({ url: res.url(), status: res.status(), method: res.request().method() });
    }
  });

  return { page, consoleErrors, failedRequests };
}

/** What {@link captureArtifacts} produced — paths + the inspection summary. */
export interface CaptureResult {
  label: string;
  dir: string;
  screenshotPath: string;
  a11yPath: string;
  consoleErrors: string[];
  failedRequests: InstrumentedPage['failedRequests'];
}

/**
 * Capture the current UI state for inspection: a full-page screenshot, the accessibility-tree
 * snapshot (JSON), and the console/network captures accumulated so far. Writes them under
 * `.artifacts/<label>/` and returns the paths + summary. This is Phase 2's deliverable — it
 * succeeds regardless of what the page renders (the harness bar, not a feature bar).
 */
export async function captureArtifacts(inst: InstrumentedPage, label: string): Promise<CaptureResult> {
  const dir = resolve(ARTIFACTS_DIR, label);
  mkdirSync(dir, { recursive: true });
  const screenshotPath = resolve(dir, 'screenshot.png');
  const a11yPath = resolve(dir, 'a11y.yaml');

  await inst.page.screenshot({ path: screenshotPath, fullPage: true });
  // `page.accessibility.snapshot()` was removed in Playwright 1.49+; the ARIA snapshot
  // (`Locator.ariaSnapshot()`) is the current a11y-tree capture — a YAML-ish role/name tree.
  const a11y = await inst.page.locator('body').ariaSnapshot();
  writeFileSync(a11yPath, a11y);
  writeFileSync(resolve(dir, 'console-errors.json'), JSON.stringify(inst.consoleErrors, null, 2));
  writeFileSync(resolve(dir, 'failed-requests.json'), JSON.stringify(inst.failedRequests, null, 2));

  return {
    label,
    dir,
    screenshotPath,
    a11yPath,
    consoleErrors: inst.consoleErrors,
    failedRequests: inst.failedRequests,
  };
}

/** The deployment every scope host is spelled beneath: the local stack's, or the deployed target's. */
const STACK_ORIGIN = process.env.HARNESS_TARGET_URL === undefined ? LOCAL_ORIGIN : TEST_ORIGIN;

/**
 * Sign a NEW account up through the rendered pages, exactly as a person does: their email on the
 * signup page, the letter that really arrives, the link followed AS SENT, the form that founds the
 * account and its first app, and the page the app is waited for on, which opens Studio by itself. An
 * account and an app are each named `accountName` and `appName`, their slugs made into words by
 * default. Ends in the app's Studio, showing the app's name.
 *
 * The form founds neither without a name. So `nameless` takes both names off again as the owner, and
 * presses Later on the form Studio then opens, which leaves each showing its slug.
 *
 * Performs only steps production performs — a helper here MUST NOT bridge a difference between this
 * stack and production (`live.md`).
 */
export async function signUpInBrowser(
  inst: InstrumentedPage,
  viteBaseUrl: string,
  opts: {
    universe: string; appSlug: string; email: string; nickname: string; testToken: string;
    accountName?: string; appName?: string; nameless?: boolean;
  },
): Promise<void> {
  const { page } = inst;
  const { universe, appSlug, email } = opts;
  const appName = opts.appName ?? nameOfSlug(appSlug);
  await openSignupForm(page, viteBaseUrl, opts);
  await fillSignupForm(page, {
    nickname: opts.nickname, accountName: opts.accountName ?? nameOfSlug(universe), slug: universe, appName, appSlug,
  });
  await submitSignupForm(page, { universe, email });
  const galaxy = `${universe}.${appSlug}`;
  const studio = new URL(hostOrigin({ kind: 'scope', scope: galaxy }, STACK_ORIGIN, viteBaseUrl)).hostname;
  // A deployed app's host answers once its certificate is issued. A local host answers at once.
  await page.waitForURL((u) => u.hostname === studio, { timeout: NEW_HOST_TIMEOUT_MS });
  await shows(page, 'studio-app-name', appName);
  if (!opts.nameless) return;
  const owner = await connectDriver({ baseUrl: viteBaseUrl, origin: STACK_ORIGIN }, {
    scope: universe, session: await sessionInBrowser(page, viteBaseUrl, universe, universe),
  });
  try {
    for (const { resources } of [owner.client, owner.client.at({ bindingName: 'GALAXY', instanceName: galaxy })]) {
      const about = await resources.read('_About', ABOUT_ID);
      assert.ok(about, 'every mesh node holds an _About');
      const { name: _name, ...rest } = about.value as { name?: string };
      await resources.transaction({ [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: about.meta.validFrom, value: rest } });
    }
  } finally {
    owner.dispose();
  }
  await answerAboutForm(page, 'later');
}

/** Accept the membership `page` asks about on its consent card, as `nickname`. */
export async function acceptConsent(page: Page, nickname: string): Promise<void> {
  await page.getByTestId('consent-checkbox').check();
  await page.getByTestId('consent-nickname').fill(nickname);
  await page.getByTestId('consent-accept').click();
}

/**
 * Sign the superuser in to a browser: as the owner of an account it signs up for, and then, by an
 * emailed link, as the holder of the platform membership. In that order, because a browser already
 * acting as the superuser is not given the names the form held for the account's founder, and is asked
 * for both again. Ends on Home.
 *
 * The membership waits to be accepted on every local boot. A deployed target keeps its superuser, so
 * after the first run it is accepted already, and Home heads the list of accounts with its name.
 */
export async function superuserInBrowser(
  inst: InstrumentedPage, viteBaseUrl: string, who: { universe: string; appSlug: string; email: string; nickname: string; testToken: string },
): Promise<void> {
  const { page } = inst;
  await signUpInBrowser(inst, viteBaseUrl, who);
  await signInByLetter(page, viteBaseUrl, who);
  const platform = page.getByRole('button', { name: /All accounts/ });
  const accounts = page.getByTestId('home-heading');
  await platform.or(accounts).waitFor({ state: 'visible', timeout: 30_000 });
  if (await accounts.isVisible()) return;
  await platform.click();
  await acceptConsent(page, who.nickname);
  await page.getByTestId('consent-checkbox').waitFor({ state: 'detached', timeout: 30_000 });
  await shows(page, 'home-heading', 'All accounts');
}

/**
 * Bring a person to the form that founds an account, and resolve with the link that led there once
 * the form shows whose account it will be. They type `email` on the signup page, and the letter that
 * really arrives is followed AS SENT, straight onto the form. In a browser where someone else is
 * signed in, the page opens on their form, so it is asked for another email first.
 */
export async function openSignupForm(page: Page, viteBaseUrl: string, { email, testToken }: { email: string; testToken: string }): Promise<string> {
  await page.goto(`${viteBaseUrl}/auth/signup`, { waitUntil: 'domcontentloaded' });
  const whose = page.getByTestId('signup-email');
  await emailField(page).or(whose).waitFor({ state: 'visible', timeout: 30_000 });
  if (await whose.isVisible()) await page.getByTestId('signup-another-email').click();
  const link = await letterLink(testToken, email, () => askForLink(page, email));
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await shows(page, 'signup-email', email);
  return link;
}

/** The field a page asks for an email in, on the login page and the signup page alike. */
const emailField = (page: Page) => page.getByPlaceholder('you@example.com');

/** Type `email` on the login or signup page `page` shows, press the button, and wait for it to say a link is on its way. */
export async function askForLink(page: Page, email: string): Promise<void> {
  await emailField(page).fill(email);
  await page.getByRole('button', { name: /Email me a link/ }).click();
  await page.getByText(/Check your email/).waitFor({ state: 'visible', timeout: 30_000 });
}

/**
 * Sign in from the login page, as far as the press on the emailed link's own page, and resolve with the
 * link, which was followed AS SENT. Where the press lands is the server's answer: Home, a page that asked
 * for the login, or the signup form for someone new.
 */
export async function signInByLetter(page: Page, viteBaseUrl: string, who: { email: string; testToken: string }): Promise<string> {
  await page.goto(`${viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
  return signInFromHere(page, who);
}

/** The same from a login page already on show, whose address may name a page to go back to. */
export async function signInFromHere(page: Page, { email, testToken }: { email: string; testToken: string }): Promise<string> {
  const link = await letterLink(testToken, email, () => askForLink(page, email));
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('link-continue').click();
  return link;
}

/** What a person types on the signup form. An address left out is the one the page makes from its name. */
export interface SignupAnswers { nickname: string; accountName: string; slug?: string; appName: string; appSlug?: string }

/** Fill in the signup form a page shows, in the order it asks. Nothing is submitted. */
export async function fillSignupForm(page: Page, { nickname, accountName, slug, appName, appSlug }: SignupAnswers): Promise<void> {
  await page.getByTestId('signup-nickname').fill(nickname);
  await page.getByTestId('signup-account-name').fill(accountName);
  if (slug !== undefined) await page.getByTestId('signup-account-slug').fill(slug);
  await page.getByTestId('signup-app-name').fill(appName);
  if (appSlug !== undefined) await page.getByTestId('signup-app-slug').fill(appSlug);
}

/** Press the signup form's button. The harness deletes the account `universe` it founds for `email`,
 *  noted before the press: a browser that never hears the answer has still founded it. */
export async function submitSignupForm(page: Page, { universe, email }: { universe: string; email: string }): Promise<void> {
  recordFoundedAccount(universe, email);
  await page.getByTestId('signup-submit').click();
}

/** The session `page`'s browser holds for `account`, with an access token for the page of `scope`. */
export async function sessionInBrowser(page: Page, baseUrl: string, account: string, scope: string) {
  const name = refreshCookieName(account);
  const cookie = (await page.context().cookies()).find((c) => c.name === name);
  assert.ok(cookie, `the browser holds no ${name} cookie`);
  return refreshAccessToken(baseUrl.replace(/\/$/, ''), { refreshToken: cookie.value, authScope: account }, scope);
}

/** The trimmed text at `testId`, each run of spaces as one, or `undefined` while the page has none. */
export async function textOf(page: Page, testId: string): Promise<string | undefined> {
  const text = await page.getByTestId(testId).first().textContent({ timeout: 1_000 }).catch(() => null);
  return text?.replace(/\s+/g, ' ').trim();
}

/** Wait until `page` shows `expected` at `testId`. */
export async function shows(page: Page, testId: string, expected: string): Promise<void> {
  let last: string | undefined;
  await until(async () => (last = await textOf(page, testId)), (shown) => shown === expected, `${testId} to show ${expected}`)
    .catch(() => assert.fail(`${testId} must show ${JSON.stringify(expected)}, shows ${JSON.stringify(last)} at ${page.url()}`));
}

/**
 * Open the scenario's app in the browser as its owner, ending in the app's Studio. A leased kept app
 * already exists, so its owner signs in through the login form, follows the emailed link as sent and
 * presses Continue, and Home moves them into their one app. A fresh app is signed up
 * ({@link signUpInBrowser}), its slugs taken from `app.galaxy`. `nickname` names a fresh account's
 * owner only: a leased owner keeps the name they founded it with.
 */
export async function openAppInBrowser(
  inst: InstrumentedPage, viteBaseUrl: string, app: ScenarioApp, opts: { nickname: string; testToken: string },
): Promise<void> {
  const [universe, appSlug] = app.galaxy.split('.') as [string, string];
  if (!app.leased) {
    await signUpInBrowser(inst, viteBaseUrl, { universe, appSlug, email: app.ownerEmail, nickname: opts.nickname, testToken: opts.testToken });
    return;
  }
  const { page } = inst;
  await signInByLetter(page, viteBaseUrl, { email: app.ownerEmail, testToken: opts.testToken });
  const host = new URL(hostOrigin({ kind: 'scope', scope: app.galaxy }, TEST_ORIGIN, viteBaseUrl)).hostname;
  await page.waitForURL((u) => u.hostname === host, { timeout: NEW_HOST_TIMEOUT_MS });
}

/**
 * Answer the form a page opens for its own name once it finds none: type `name` and Save, or press
 * Later. Waits for the form to open and then to close.
 */
export async function answerAboutForm(page: Page, answer: string | 'later'): Promise<void> {
  await page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
  if (answer === 'later') {
    await page.getByTestId('about-later').click();
  } else {
    await page.getByTestId('about-name').fill(answer);
    await page.getByTestId('about-save').click();
  }
  await page.getByTestId('about-name').waitFor({ state: 'hidden', timeout: 30_000 });
}

/** A letter as it arrived. */
export type Letter = Awaited<ReturnType<typeof waitForEmail>['emailPromise']>;

/** The letter `to` receives once `send` has sent it. The waiter starts before `send`, so a fast letter
 *  is not missed. */
export async function letterTo(testToken: string, to: string, send: () => Promise<unknown>): Promise<Letter> {
  const waiter = waitForEmail({ testToken, to, timeout: 120_000 });
  try {
    await send();
    return await waiter.emailPromise;
  } finally {
    waiter.cleanup();
  }
}

/** The link in `letter`, with the letter's `&amp;` read as `&`. */
export const linkIn = (letter: Letter): string => extractMagicLink(letter).replace(/&amp;/g, '&');

/** The link in the letter `to` receives once `send` has sent it. */
export const letterLink = async (testToken: string, to: string, send: () => Promise<unknown>): Promise<string> =>
  linkIn(await letterTo(testToken, to, send));

/**
 * Run `act`, and fail when it sends `to` a letter. The waiter starts before `act`, since a letter takes
 * about a second to arrive and one sent early in `act` would otherwise come and go unheard. It listens
 * for 8 seconds at least, 3 of them after `act` is done, and fails if it never got to listen at all.
 */
export async function noLetterDuring<T>(testToken: string, to: string, act: () => Promise<T>): Promise<T> {
  const waiter = waitForEmail({ testToken, to, timeout: 600_000 });
  const began = Date.now();
  try {
    const done = await act();
    const quiet = new Promise<undefined>((resolve) => setTimeout(resolve, Math.max(3_000, began + 8_000 - Date.now()), undefined));
    const letter = await Promise.race([waiter.emailPromise, quiet]);
    assert.equal(letter?.subject, undefined, `${to} must be sent no letter`);
    assert.ok(waiter.marks.wsOpenAt, 'the waiter never connected, so it could have heard no letter');
    return done;
  } finally {
    waiter.cleanup();
  }
}

/** What Chromium logs for a request answered 401. The status text is the protocol's: HTTP/1.1 sends
 *  "Unauthorized" locally, and a deployed Worker answering over HTTP/2 sends none. */
export const CONSOLE_401 = /^Failed to load resource: the server responded with a status of 401 \((Unauthorized)?\)$/;

/** The email of each session the signup page offers to sign up with, in the order of the alphabet. */
export async function offeredEmails(page: Page): Promise<string[]> {
  return (await page.getByTestId('signup-signed-in').evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.email ?? ''))).sort();
}

/** `n` PNGs of `width`×`height`, each one color and no two alike, drawn in `page` and returned as base64. */
export function drawPngs(page: Page, n: number, width = 64, height = 64): Promise<string[]> {
  return within(page.evaluate(async ({ n, width, height }) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const canvas = new OffscreenCanvas(width, height);
      const g = canvas.getContext('2d')!;
      g.fillStyle = `hsl(${(i * 9) % 360} 70% 50%)`;
      g.fillRect(0, 0, width, height);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      out.push(btoa(String.fromCharCode(...bytes)));
    }
    return out;
  }, { n, width, height }), 'drawing the pictures');
}

/** `page` at `url`, once its page's Client is connected, as an app waits on the factory's `ready`. */
export async function openConnected(page: Page, url: string): Promise<Page> {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await within(page.waitForFunction(() => (window as unknown as { __lmz?: { client?: { connectionState?: string } } }).__lmz?.client?.connectionState === 'connected', undefined, { timeout: 0 }),
    `the page's client connecting at ${page.url()}`, 65_000);
  return page;
}

/** A page at `url` in a browser context of its own, which holds none of our cookies. */
export async function freshPage(browser: Browser, url: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}

/** The address of each page Back can lead to from `page`, and of `page` itself, the last. */
export async function historyOf(page: Page): Promise<string[]> {
  const { entries } = await (await page.context().newCDPSession(page)).send('Page.getNavigationHistory');
  return entries.map((e) => e.url);
}

/** The row of `scope` on the Home that `page` shows. */
export const homeRow = (page: Page, scope: string): Locator => page.locator(`[data-testid="home-row"][data-scope="${scope}"]`);

/** Fail when `page`'s address or an entry of its history holds `token`, a link's. */
export async function assertTokenGone(page: Page, token: string): Promise<void> {
  assert.ok(!page.url().includes(token), 'the token must leave the address bar');
  const entries = await historyOf(page);
  assert.ok(entries.length > 1, 'the history must hold the pages the person came through');
  assert.deepEqual(entries.filter((url) => url.includes(token)).map((url) => new URL(url).pathname), [], 'no entry in the history may hold the token');
}

/**
 * Follow an emailed invite as sent, in a browser context of its own, and accept it on the consent
 * card as `nickname`, as an invitee does. Resolves with the page once it has landed on the invite's
 * scope at `scopeOrigin`.
 */
export async function acceptInviteInBrowser(browser: Browser, invite: string, nickname: string, scopeOrigin: string): Promise<Page> {
  const page = await freshPage(browser, invite);
  await acceptConsent(page, nickname);
  await page.waitForURL((u) => u.origin === scopeOrigin, { timeout: 60_000 });
  return page;
}

/** What {@link steerHost} did with a page's requests to one host, filled in as they are made. */
export interface HostSteering {
  /** Each request in order, up to the page's own move to the host: whether it was failed or let
   *  through, and `opened` for that move. */
  log: ('failed' | 'answered' | 'opened')[];
  /** Fail no request from here on. */
  answer(): void;
}

/**
 * Fail a page's requests to `origin`, its move there included, until `answer()` is called, or those
 * `fails` picks by their number, counted from 1. A new app's host refuses connections this way until
 * its certificate is served, which a local stack never waits for. Every answer that arrives is the
 * host's own. Only a local limb may use it, since a deployed host has the real wait, and it asserts
 * on `log` ({@link movedOnceReady}).
 */
export async function steerHost(page: Page, origin: string, fails: (n: number) => boolean = () => true): Promise<HostSteering> {
  const log: HostSteering['log'] = [];
  await page.route((url) => url.origin === origin, async (route) => {
    if (log.includes('opened')) return route.continue();
    if (fails(log.length + 1)) { log.push('failed'); return route.abort('connectionclosed'); }
    log.push(route.request().isNavigationRequest() ? 'opened' : 'answered');
    return route.continue();
  });
  return { log, answer: () => { fails = () => false; } };
}

/** Fails unless the page met a failure from the host, then as many answers in a row as make a host
 *  ready, and only then moved there. */
export function movedOnceReady({ log }: HostSteering): void {
  const ready = Array<string>(ANSWERS_IN_A_ROW).fill('answered');
  assert.ok(log.includes('failed'), `the page must have met a failure from the host: ${log.join(', ')}`);
  assert.deepEqual(log.slice(log.lastIndexOf('failed') + 1), [...ready, 'opened'],
    `after its last failure the host must answer ${ready.length} times, and then the page moves: ${log.join(', ')}`);
}

/** What {@link holdFrames} did, filled in as the page's frames arrive. */
export interface FrameHold {
  /** How many frames it held back. */
  held: number;
  /** Whether a frame matching `until` let them go, the give-up timer did, or a stall's own timer did. */
  releasedBy?: 'until' | 'timeout' | 'timer';
  /** Whether a hold has sent on what it held. It goes on holding for `settleMs` after `releasedBy`
   *  is set, so a count of what it held is final only once this is true. */
  letGo?: boolean;
  /** For a stall: how long it held, from the frame that started it to the release. */
  heldMs?: number;
  /** The start of each frame it held, and of the frame that let them go, to read when a limb fails. */
  seen: string[];
}

/**
 * Hold back the frames a page's mesh socket receives that match `hold`, until a frame matching
 * `until` has reached the page, and let them through `settleMs` after it, in the order they came.
 * This picks which of two answers reaches the page first, an order the network can produce in
 * either venue. It builds no state: every frame is the server's own, sent whole, and what the page
 * sends goes through untouched. Call it before the page loads. A limb asserts on what it returns,
 * since a predicate that matches nothing would leave the order to chance.
 */
export async function holdFrames(
  page: Page,
  opts: { hold: (frame: string) => boolean; until: (frame: string) => boolean; settleMs: number; giveUpMs?: number }
    | { stall: (frame: string) => boolean; stallMs: number },
): Promise<FrameHold> {
  const result: FrameHold = { held: 0, seen: [] };
  if ('stall' in opts) return stallFrames(page, opts, result);
  await page.routeWebSocket(/\/gateway\//, (ws) => {
    const server = ws.connectToServer();
    const held: (string | Buffer)[] = [];
    let holding = true;
    let releasing = false;
    const release = (by: 'until' | 'timeout') => {
      if (releasing) return;
      releasing = true;
      result.releasedBy ??= by;
      setTimeout(() => {
        holding = false;
        for (const frame of held.splice(0)) ws.send(frame);
        result.letGo = true;
      }, by === 'until' ? opts.settleMs : 0);
    };
    const giveUp = setTimeout(() => release('timeout'), opts.giveUpMs ?? 20_000);
    server.onMessage((frame) => {
      const text = typeof frame === 'string' ? frame : frame.toString();
      if (holding && opts.hold(text)) {
        held.push(frame);
        result.held++;
        result.seen.push(`held: ${text.slice(0, 160)}`);
        return;
      }
      ws.send(frame);
      if (holding && !releasing && opts.until(text)) {
        result.seen.push(`until: ${text.slice(0, 160)}`);
        clearTimeout(giveUp);
        release('until');
      }
    });
  });
  return result;
}

/** Assert that a stall held the page's frames for the `stallMs` it was given. A timer and the clock
 *  that times it can disagree by a millisecond or two, so a few are allowed for. */
export function assertStalled(hold: FrameHold, stallMs: number): void {
  assert.equal(hold.releasedBy, 'timer', 'the stall must be let go by its timer');
  assert.ok((hold.heldMs ?? 0) >= stallMs - 10, `the stall held ${hold.heldMs} ms, under the ${stallMs} it set`);
}

/**
 * The stall form of {@link holdFrames}: the first frame a page's mesh socket receives that matches
 * `stall` starts the hold, and from then on every frame that socket receives is held, so their
 * order is kept, as one host sending on one socket keeps it. A timer started at that frame lets
 * them through after `stallMs`, in the order they came, and records `heldMs`. A page stalls once.
 */
async function stallFrames(page: Page, opts: { stall: (frame: string) => boolean; stallMs: number }, result: FrameHold): Promise<FrameHold> {
  let stalled = false;
  await page.routeWebSocket(/\/gateway\//, (ws) => {
    const server = ws.connectToServer();
    const held: (string | Buffer)[] = [];
    let holding = false;
    server.onMessage((frame) => {
      const text = typeof frame === 'string' ? frame : frame.toString();
      if (!holding && !stalled && opts.stall(text)) {
        stalled = holding = true;
        const start = Date.now();
        setTimeout(() => {
          result.heldMs = Date.now() - start;
          result.releasedBy = 'timer';
          holding = false;
          for (const f of held.splice(0)) ws.send(f);
        }, opts.stallMs);
      }
      if (holding) {
        held.push(frame);
        result.held++;
        result.seen.push(`held: ${text.slice(0, 160)}`);
        return;
      }
      ws.send(frame);
    });
  });
  return result;
}
