/**
 * Drive the rendered Studio through login → post → reload, ASSERTING ON RENDER (the collapse's
 * Phase 4 rewrite — the old optimistic-echo assumption is gone): the posted marker must render from
 * the durable Message SUBSCRIPTION before the reload, and render AGAIN after it (fresh-heap history
 * restore). Captures (screenshot + a11y + console/network) ride every leg.
 *
 * After the reload, two posts made through the API must be listed by their latest write. The
 * earlier carries the higher id, so a thread listing the reload's ids as they came, in id order,
 * reds it.
 *
 * Login uses the REAL magic-link loop (reusing the ui-smoke email helpers) — the proven path. See
 * FINDINGS.md for why cookie/token injection (skip-login) resists: the Studio SPA drives its own
 * cookie-based refresh, so there's no client-side accessToken injection point without editing the SPA.
 *
 * ⚠️ **The profile-completion limbs were REMOVED on 2026-09-02, and that is a design change rather
 * than a coverage cut.** They asserted a blocking "what should we call you?" modal in Studio, plus
 * the byline back-filling on a message posted before the identity had a name. The nickname is now
 * collected once at the consent modal every arrival passes through (`ConsentModal.vue` /
 * `canAccept`), so Studio has no completion gate to assert and a human can no longer reach a thread
 * unnamed — the transient those limbs watched is unreachable by construction. The underlying
 * mechanism (a profile write fans out and updates a live subscriber's byline) is still exercised at
 * the API level by `baseline/profile-subscribe.test.ts` § *the back-fill leg*, which is where it
 * belongs now that only a PROGRAMMATIC identity can be in that state.
 *
 * @see tasks/archive/claude-live-verification.md — Phase 2
 */
import assert from 'node:assert/strict';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import { scenarioApp } from '../lib/kept-apps';
import { bootStudioVite, launchChromium, instrumentedPage, captureArtifacts, holdFrames } from '../lib/browser';
// Reuse the ui-smoke email loop (Node-safe, filters by scope) rather than duplicating it.
import { waitForEmail, extractMagicLink } from '@lumenize/email-test/client';
import { provisionAndLogin } from '../../test/lib/email-login';

/** The galaxy Studio opens, `{u}.{g}`: a leased kept app deployed, a fresh `test-` app locally.
 *  The API driver (`provisionAndLogin`) claims or finds it before the browser drives the SAME
 *  email through the rendered login form, since a login creates no membership. */
let SCOPE: string;
/** Login email — MUST be an `@lumenize-test.dev` address CF Email Routing forwards to the email-test
 *  Worker (the catch-all): a leased app's owner deployed, a fresh address locally unless
 *  `HARNESS_LOGIN_EMAIL` names one. */
let LOGIN_EMAIL: string;

/** Its subject is one Galaxy's chat in Studio, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'browser', testToken);
  SCOPE = app.galaxy;
  LOGIN_EMAIL = app.leased ? app.ownerEmail : (process.env.HARNESS_LOGIN_EMAIL ?? app.ownerEmail);

  // 0. PROVISION through the real claim path (API): claims the universe for LOGIN_EMAIL and
  //    creates the workspace galaxy beneath it. Login never mints, so a browser login only
  //    works for an email with a membership — this is what creates it, by the same path a
  //    real user's first visit does.
  const login = await provisionAndLogin({ baseUrl: stack.baseUrl, scope: SCOPE, email: LOGIN_EMAIL, testToken });
  const api = await connectDriver(stack, { scope: SCOPE, session: { accessToken: login.accessToken, sub: login.sub } });

  const { viteBaseUrl, scopeUrl, close: closeVite } = await bootStudioVite(stack.baseUrl);
  const browser = await launchChromium();

  try {
    const inst = await instrumentedPage(browser);
    const { page } = inst;

    // 1. The front door is the AUTH SPA, not Studio. Studio no longer carries a login of its own —
    //    a person proves their address first and chooses a destination afterwards, so there is no
    //    scope to name here and nothing about the address is known before the click.
    await page.goto(`${viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });

    // 2. Real-email login: arm the waiter, drive the form, extract the link.
    //    The email loop is a real external dependency (CF Email Sending → Routing → email-test Worker)
    //    and its latency varies — a generous timeout keeps the harness from flaking on a slow delivery
    //    (a `No email received` timeout here is that flake, NOT a code defect). See FINDINGS.md.
    //    ⚠️ `_scopeless`: the request names no scope, so its mail carries no scope tag.
    const waiter = waitForEmail({ testToken, instance: '_scopeless', to: LOGIN_EMAIL, timeout: 120_000 });
    let link: string;
    try {
      await page.getByPlaceholder('you@example.com').fill(LOGIN_EMAIL);
      await page.getByRole('button', { name: /Email me a link/ }).click();
      await page.getByText(/Check your email/).waitFor({ state: 'visible', timeout: 30_000 });
      link = extractMagicLink(await waiter.emailPromise);
    } finally {
      waiter.cleanup();
    }
    // 2b. Open the letter on its own page and press Continue, which lands on HOME — the real
    //     journey. Home renders no row to pick: a lone accepted account holding one app
    //     fast-forwards into that app's Studio (`fastForwardTarget`).
    await page.goto(link, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('link-continue').click();
    await page.waitForURL((u) => u.origin === scopeUrl(SCOPE), { timeout: NEW_HOST_TIMEOUT_MS });

    // 3. Connected → the chat input renders. This is the harness's real gate (login worked).
    //    On failure, capture the page + console + network FIRST — "never connected" has many
    //    causes and the artifacts disambiguate (transient-surface discipline, testing.md).
    try {
      await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 30_000 });
    } catch (e) {
      await captureArtifacts(inst, 'studio-chat-connect-failed');
      throw e;
    }

    // 4. Submit a chat turn with a marker. There is NO optimistic echo any more (the
    //    collapse's Phase 4): the sender's own message renders from the durable Message
    //    SUBSCRIPTION like everyone else's — so this wait ASSERTS the whole
    //    post → commit → fanout → subscription-render pipeline, capable of failing.
    const marker = `harness browser check ${Date.now()}`;
    // Visible text only: the model's reasoning often quotes the request, and the stream transcript
    // holding it is a hidden <pre>, so `.first()` alone can pick that and wait on it until timeout.
    // Deployed, the reply has usually started streaming by the time this looks (2026-10-07).
    const shown = () => page.getByText(marker).filter({ visible: true });
    await page.getByPlaceholder('Describe a change…').fill(marker);
    await page.getByPlaceholder('Describe a change…').press('Enter');
    await shown().first().waitFor({ state: 'visible', timeout: 20_000 });
    // 4b. ORDER — a query's ids carry no order, so Studio lists the thread by each post's latest
    //     write. Two posts through the API, the earlier given the higher id: the reload's fresh read
    //     answers the ids in id order, so a thread that kept them as they came would show these two
    //     reversed. Live, they arrive in write order, which is why the check waits for the reload.
    const [earlierId, laterId] = [`ffffffff${crypto.randomUUID().slice(8)}`, `00000000${crypto.randomUUID().slice(8)}`];
    const [earlier, later] = [`order earlier ${Date.now()}`, `order later ${Date.now()}`];
    for (const [id, content] of [[earlierId, earlier], [laterId, later]] as const) {
      const outcome = await api.client.resources.transaction({
        [id]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content } },
      } as never);
      assert.equal(outcome.kind, 'committed', `an order post did not commit: ${JSON.stringify(outcome)}`);
    }
    // 5a. CAPTURE BEFORE reload — proof of what the turn actually produced on screen (or that it
    //     didn't echo). Without this, "empty after reload" is ambiguous (never-posted vs lost).
    const before = await captureArtifacts(inst, 'studio-chat-before-reload');

    // 5b. RELOAD — the fresh-heap path: the SPA reconnects, re-opens the thread
    //    subscription, and the marker renders AGAIN from the durable Message (history
    //    restore). Asserted, not reported — this is exactly what the old scenario's
    //    optimistic echo could not distinguish.
    //    The reload's socket stalls at the first frame carrying a post, and holds every frame after
    //    it, so the thread's answer waits: the thread shows a skeleton there, never the hint that
    //    the chat is empty. Mutation: let the empty hint test `!ids?.length` → it shows while held.
    const STALL_MS = 4_000;
    const hold = await holdFrames(page, { stall: (f) => f.includes(earlier), stallMs: STALL_MS });
    await page.goto(`${scopeUrl(SCOPE)}/`, { waitUntil: 'domcontentloaded' });
    await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 30_000 });
    const deadline = Date.now() + 30_000;
    while (hold.held === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    assert.ok(hold.held > 0, `the stall held no frame: ${hold.seen.join(' | ')}`);
    await page.locator('[data-testid="thread-loading"], [data-testid="thread-empty"]').first().waitFor({ state: 'visible', timeout: STALL_MS });
    const whileHeld = {
      loading: await page.getByTestId('thread-loading').count(),
      empty: await page.getByTestId('thread-empty').count(),
      posts: await page.getByText(earlier).filter({ visible: true }).count(),
      releasedBy: hold.releasedBy,
    };
    assert.deepEqual(whileHeld, { loading: 1, empty: 0, posts: 0, releasedBy: undefined }, 'while the thread\'s answer is held, it shows a skeleton and neither the empty hint nor a post');
    await shown().first().waitFor({ state: 'visible', timeout: 20_000 });
    assert.equal(hold.releasedBy, 'timer', 'the stall must be let go by its timer');
    assert.ok((hold.heldMs ?? 0) >= STALL_MS, `the stall held ${hold.heldMs} ms, under the ${STALL_MS} it set`);
    assert.equal(await page.getByTestId('thread-loading').count(), 0, 'the skeleton must go once the thread answers');
    const after = await captureArtifacts(inst, 'studio-chat-after-reload');
    // 5c. The reload's fresh read, in id order, must still list the earlier post first.
    const top = async (text: string) => {
      const el = page.getByText(text).filter({ visible: true }).first();
      await el.waitFor({ state: 'visible', timeout: 20_000 });
      return (await el.boundingBox())!.y;
    };
    assert.ok(await top(earlier) < await top(later), 'the thread must list posts by their latest write, not by id');
    const renderedAfterReload = (await shown().count()) > 0;

    // ⚠️ No dialog may be open on a settled Studio. Asserted on the [open] ATTRIBUTE, not on
    // visibility — daisyUI transitions `visibility` over .3s, so isVisible() can catch the tail of a
    // closing flash. Studio has no completion gate any more (see the header), so this is the
    // regression guard against one coming back by accident.
    assert.equal(await page.locator('dialog.modal[open]').count(), 0,
      'a settled Studio must show no blocking dialog — the nickname is taken at consent, not here');

    // Assert the HARNESS produced BOTH captures (capable-of-failing on the harness, not the feature).
    const { existsSync, statSync } = await import('node:fs');
    for (const cap of [before, after]) {
      assert.ok(existsSync(cap.screenshotPath) && statSync(cap.screenshotPath).size > 0,
        `${cap.label}: harness must produce a non-empty screenshot`);
      assert.ok(existsSync(cap.a11yPath) && statSync(cap.a11yPath).size > 0,
        `${cap.label}: harness must produce an a11y snapshot`);
    }

    console.error(`[studio-chat-reload] turn rendered via the subscription, pre- AND post-reload`);
    console.error(`[studio-chat-reload] turn present after reload:  ${renderedAfterReload}`);
    console.error(`[studio-chat-reload] captures → ${before.dir} , ${after.dir}`);
    const refresh401 = after.failedRequests.filter((r) => r.url.includes('/refresh-token'));
    console.error(`[studio-chat-reload] cumulative console errors: ${after.consoleErrors.length}, failed requests: ${after.failedRequests.length} (refresh-token failures: ${refresh401.length})`);
  } finally {
    await browser.close().catch(() => {});
    await closeVite().catch(() => {});
    api.client[Symbol.dispose]();
  }
}
