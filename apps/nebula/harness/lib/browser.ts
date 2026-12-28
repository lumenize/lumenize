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
import { chromium, type Browser, type Page, type Request } from 'playwright';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import { hostOrigin } from '@lumenize/mesh/client';
import { hearBrowser } from './page-check';
import { until } from './until';
import { within } from './within';
import { claimedUniverses, nameOfSlug, refreshAccessToken, refreshCookieName } from '../../test/lib/email-login';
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

/**
 * Sign a NEW account up through the rendered auth screens, exactly as a person does: the login
 * form's create-account affordance taking the account's and its first app's addresses, the letter
 * that really arrives, the link followed AS SENT, consent with a nickname on the link's own page.
 * The claim's link returns to the account's page, whose form asks for the account's name; the
 * founder clicks their app there, and Studio's form asks for the app's. Each form is answered with
 * the name given, the slug made into words by default, or with Later on both when `later` is set,
 * leaving each showing its slug. Ends in the app's Studio. Performs only steps production performs
 * — a helper here MUST NOT bridge a difference between this stack and production (`live.md`).
 */
export async function signUpInBrowser(
  inst: InstrumentedPage,
  viteBaseUrl: string,
  opts: {
    universe: string; appSlug: string; email: string; nickname: string; testToken: string;
    accountName?: string; appName?: string; later?: boolean;
  },
): Promise<void> {
  const { page } = inst;
  await page.goto(`${viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Create a new account/ }).click();
  await page.getByPlaceholder('you@example.com').fill(opts.email);
  await page.getByPlaceholder('acme').fill(opts.universe);
  await page.getByPlaceholder('crm').fill(opts.appSlug);
  // Armed BEFORE the click, filtered by the unique recipient only (`live.md`).
  const waiter = waitForEmail({ testToken: opts.testToken, to: opts.email, timeout: 120_000 });
  let link: string;
  try {
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.getByText(/Check your email/).waitFor({ state: 'visible', timeout: 30_000 });
    claimedUniverses.push({ universe: opts.universe, email: opts.email }); // the harness deletes it
    link = extractMagicLink(await waiter.emailPromise);
  } finally {
    waiter.cleanup();
  }
  if (!link.startsWith(viteBaseUrl)) throw new Error(`emailed link names ${new URL(link).origin}, page is ${viteBaseUrl}`);
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('consent-checkbox').check();
  await page.getByTestId('consent-nickname').fill(opts.nickname);
  await page.getByTestId('consent-accept').click();
  const deployed = process.env.HARNESS_TARGET_URL !== undefined;
  const hostOf = (scope: string) => new URL(hostOrigin({ kind: 'scope', scope }, deployed ? TEST_ORIGIN : LOCAL_ORIGIN, viteBaseUrl)).hostname;
  const galaxy = `${opts.universe}.${opts.appSlug}`;
  // The account's host answers as soon as the account exists, in both venues.
  await page.waitForURL((u) => u.hostname === hostOf(opts.universe), { timeout: 30_000 });
  await answerAboutForm(page, opts.later ? 'later' : (opts.accountName ?? nameOfSlug(opts.universe)));
  // A deployed app's host answers once its certificate is issued. The founder waits that out on the
  // app's setup page, which opens Studio by itself. A local host answers at once.
  await page.locator(`[data-testid="universe-app"][data-scope="${galaxy}"]`).click({ timeout: 30_000 });
  await page.waitForURL((u) => u.hostname === hostOf(galaxy), { timeout: NEW_HOST_TIMEOUT_MS });
  await answerAboutForm(page, opts.later ? 'later' : (opts.appName ?? nameOfSlug(opts.appSlug)));
}

/**
 * Bring a person with no account to the signup form as they come to it: `email` typed on the login
 * page, the letter that really arrives followed AS SENT, and its button pressed. Resolves with the
 * link once the form shows whose account it will be.
 */
export async function openSignupForm(page: Page, viteBaseUrl: string, opts: { email: string; testToken: string }): Promise<string> {
  await page.goto(`${viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
  const link = await letterLink(opts.testToken, opts.email, async () => {
    await page.getByPlaceholder('you@example.com').fill(opts.email);
    await page.getByRole('button', { name: /Email me a link/ }).click();
    await page.getByText(/Check your email/).waitFor({ state: 'visible', timeout: 30_000 });
  });
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('link-continue').click();
  await page.getByTestId('signup-email').filter({ hasText: opts.email }).waitFor({ state: 'visible', timeout: 30_000 });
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

/** Press the signup form's button. The harness deletes the account `universe` it founds for `email`. */
export async function submitSignupForm(page: Page, { universe, email }: { universe: string; email: string }): Promise<void> {
  claimedUniverses.push({ universe, email });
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
 * owner only: a leased owner keeps the name their first claim gave them.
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
  await page.goto(`${viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
  // ⚠️ `_scopeless`: the request names no scope, so its mail carries no scope tag.
  const waiter = waitForEmail({ testToken: opts.testToken, instance: '_scopeless', to: app.ownerEmail, timeout: 120_000 });
  let link: string;
  try {
    await page.getByPlaceholder('you@example.com').fill(app.ownerEmail);
    await page.getByRole('button', { name: /Email me a link/ }).click();
    await page.getByText(/Check your email/).waitFor({ state: 'visible', timeout: 30_000 });
    link = extractMagicLink(await waiter.emailPromise);
  } finally {
    waiter.cleanup();
  }
  if (!link.startsWith(viteBaseUrl)) throw new Error(`emailed link names ${new URL(link).origin}, page is ${viteBaseUrl}`);
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('link-continue').click();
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

/**
 * The link in the letter `to` receives once `send` has sent it, with the letter's `&amp;`
 * read as `&`. The waiter starts before `send`, so a fast letter is not missed.
 */
export async function letterLink(testToken: string, to: string, send: () => Promise<unknown>): Promise<string> {
  const waiter = waitForEmail({ testToken, to, timeout: 120_000 });
  try {
    await send();
    return extractMagicLink(await waiter.emailPromise).replace(/&amp;/g, '&');
  } finally {
    waiter.cleanup();
  }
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

/**
 * Follow an emailed invite as sent, in a browser context of its own, and accept it on the consent
 * card as `nickname`, as an invitee does. Resolves with the page once it has landed on the invite's
 * scope at `scopeOrigin`.
 */
export async function acceptInviteInBrowser(browser: Browser, invite: string, nickname: string, scopeOrigin: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(invite, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('consent-checkbox').check();
  await page.getByTestId('consent-nickname').fill(nickname);
  await page.getByTestId('consent-accept').click();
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
