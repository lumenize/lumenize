/**
 * Two people post in one chat, one of them from Studio while the agent works on the other's post, and each
 * is worked on under their own claims.
 *
 * Jennifer owns the app. Austen is a collaborator, enrolled by the real node invite with `write`
 * at the `messages` node and no admin bit. Each post is stored with the claims its write carried, so when the
 * agent works for Austen it does so under Austen's claims, never under those of whoever happened to
 * post first. The agent itself posts every message as `agent:lumenize`.
 *
 * The model is the real one. Whether one turn answers both posts or two turns do depends on when Austen's
 * post comes, so nothing here gates on it; `studio-takes-in-new-posts` has the scene where one does.
 *
 *  1. **Each post is answered.** Mutation: leave the posts a turn took in after its first out of `answers`,
 *     and Austen's never is.
 *  2. **Every agent message records the agent as its subject, with no `act`.** Mutation: store the reply
 *     under the claims of the post it answers, and Jennifer is the subject.
 *  3. **Each tool call's record names the post it was for and that post's poster, with the agent as
 *     actor, and Studio marks each one with that person.** The marks Austen's Studio renders are
 *     compared with the records. Mutation: build a mark from the message's own record, and Studio
 *     names the agent; leave the claims off a call's record, and a call that ran has none. Every call
 *     that ran is checked, so one with no record fails. The model is asked to read a file, so
 *     there is a call to check; how many it makes is recorded, and none at all is reported as not
 *     exercised.
 *  4. **In Austen's Studio her post ends answered, and never shows as failed.** Austen has
 *     Studio open in a real browser and posts from its composer. Once the agent has answered
 *     her post, the line under the thread goes: no *thinking* and no failure banner. Mutation: let Studio read
 *     only the first post in `answers`, and where one reply answers both, her post shows
 *     *thinking* for good. The banner is watched for from the page's first load to the end, so one that
 *     showed and went fails the limb.
 */
import assert from 'node:assert/strict';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import { MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import { postsOf } from '@lumenize/resources/client';
import type { DevStack } from '../lib/harness';
import { readDevVar } from '../lib/harness';
import { bootStudioVite, launchChromium } from '../lib/browser';
import { chatCast } from '../lib/chat-cast';
import { scenarioApp } from '../lib/kept-apps';
import { threadOf, waitForPost, waitForReply } from '../lib/replies';
import { signInToStudio } from '../lib/studio-chat';
import { POST_TOOLS, turnCallsOf } from '../lib/turn-calls';
import { until } from '../lib/until';

/** Chat and auth only: the requests ask for a file to be read and for words, never for code. */
export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** A real generation fits well inside this; silence past it is the failure. */
const TURN_TIMEOUT_MS = 240_000;

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'waits', readDevVar('TEST_TOKEN'));
  SCOPE = app.galaxy;
  const cast = await chatCast(stack, SCOPE, readDevVar('TEST_TOKEN'), app.ownerEmail);
  const { jennifer } = cast;
  const closers: Array<() => Promise<unknown>> = [];
  try {
    // ── Austen opens Studio in a browser, signed in by a real emailed link ──
    const vite = await bootStudioVite(stack.baseUrl);
    const chromium = await launchChromium();
    closers.push(() => chromium.close(), () => vite.close());
    // What Austen's Studio ever showed, kept across the whole run: a banner that came and went
    // is a failure a read at the end cannot see. The page reports to the harness through an
    // exposed function, which outlives every navigation. The script is a string because tsx
    // wraps a named inner function in a helper the page does not have.
    const saw = { watching: false, failed: false, working: false };
    const { page, composer } = await signInToStudio(chromium, vite, SCOPE, cast.austenEmail, async (page) => {
      await page.exposeFunction('harnessSaw', (what: keyof typeof saw) => { saw[what] = true; });
      await page.addInitScript(`(() => {
        const report = (what) => { try { window.harnessSaw(what); } catch (e) { /* not installed in this frame */ } };
        const look = () => {
          if (!document.body) return;
          report('watching');
          if (document.body.innerText.includes('No reply arrived')) report('failed');
          if (document.querySelector('[data-testid="turn-line"]')) report('working');
        };
        const start = () => { new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, characterData: true }); look(); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
      })()`);
    });
    using thread = jennifer.client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID)); await thread.ready;

    // ── The two posts, one after the other ──
    const j1 = await jennifer.client.postUserMessage('@agent Read AGENTS.md with read_file, then reply with the one word READY and nothing else. Do not change any code.');
    // Austen posts from her Studio's composer, as a person does.
    const austenText = '@agent When you get to me, reply with the one word SET and nothing else. Do not change any code.';
    await composer.fill(austenText);
    await composer.press('Enter');
    const a1 = await waitForPost(jennifer, thread, cast.austenSub, austenText);

    // ── LIMB 1: each post is answered ──
    const replies = [await waitForReply(jennifer, thread, j1, TURN_TIMEOUT_MS), await waitForReply(jennifer, thread, a1, TURN_TIMEOUT_MS)];
    const all = await threadOf(jennifer.client);
    const agentMessages = all.filter(({ id }) => id !== j1 && id !== a1);
    const writerOf = (id: string): string | undefined => all.find((m) => m.id === id)?.meta.recordedClaims.sub;
    assert.deepEqual([writerOf(j1), writerOf(a1)], [jennifer.sub, cast.austenSub], 'each post must be its own poster\'s');
    console.error(`  ✓ limb 1 — each post is answered, ${replies[0]!.id === replies[1]!.id ? 'both by one reply' : 'each by a reply of its own'}`);

    // ── LIMB 2: the agent posts as itself ──
    for (const { id, meta } of agentMessages) {
      assert.equal(meta.recordedClaims.sub, NEBULA_SUB, `message ${id} must be the agent's own`);
      assert.equal(meta.recordedClaims.act, undefined, 'nobody acts for the agent on its own post');
    }
    console.error(`  ✓ limb 2 — ${agentMessages.length} agent message(s), each recorded as the agent with no act`);

    // ── LIMB 3: each tool call's record, and Studio's mark for it ──
    // Every call of a tool that ran, whether or not it recorded anything: one with no record
    // is the failure, so the list cannot be built from the records.
    const recorded = (await Promise.all(agentMessages.map(({ id }) => turnCallsOf(jennifer.client, id)))).flat()
      .filter((call) => POST_TOOLS.includes(call.name) && call.error === undefined)
      .map((call) => call as typeof call & { claims?: { sub?: string; act?: { sub?: string } } });
    for (const call of recorded) {
      assert.ok(call.messageSnapshot && call.claims, `a ${call.name} that ran must record the post it acted for and the claims it ran under, and recorded ${JSON.stringify({ messageSnapshot: call.messageSnapshot, claims: call.claims })}`);
      assert.equal(call.claims!.sub, writerOf(call.messageSnapshot!.id), `a ${call.name} for post ${call.messageSnapshot!.id} must record its poster's claims`);
      assert.equal(call.claims!.act?.sub, NEBULA_SUB, 'with the agent as actor');
      assert.deepEqual(Object.keys(call.claims!).filter((k) => k === 'access' || k === 'aud').sort(), ['access', 'aud'], "and whole, as a snapshot's recorded claims are (ADR-016)");
    }
    // The page reads a turn's rounds when its disclosure is opened, and the marks come with them.
    const disclosures = page.getByTestId('thought-process').locator('summary');
    await until(() => disclosures.count(), (n) => n === agentMessages.length, "a disclosure for each of the agent's posts", 30_000);
    for (const disclosure of await disclosures.all()) await disclosure.click();
    const marksLocator = page.getByTestId('tool-call-mark');
    await until(() => marksLocator.count(), (n) => n >= recorded.length, `a mark for each of the ${recorded.length} recorded tool call(s)`, 30_000);
    const marks = await marksLocator.evaluateAll((els) => els.map((el) => ({ message: el.getAttribute('data-message'), sub: el.getAttribute('data-sub') })));
    assert.equal(marks.length, recorded.length, `Studio must mark each of the ${recorded.length} recorded tool call(s), and marked ${marks.length}`);
    for (const mark of marks) assert.equal(mark.sub, writerOf(mark.message!), `the mark on a call for post ${mark.message} must name its poster`);
    console.error(recorded.length > 0
      ? `  ✓ limb 3 — ${recorded.length} tool call(s) recorded under their post's poster, and Studio marked each with that person`
      : '  ✓ limb 3 — the model called no tool that acts, so no record was checked (not exercised)');

    // ── LIMB 4: in Austen's Studio her post ends answered, and never shows as failed ──
    assert.equal(saw.watching, true, "the watch on Austen's Studio never ran, so it cannot say what the page showed");
    assert.equal(saw.failed, false, "Austen's Studio must never show her post as failed, at any moment of the run");
    assert.equal(saw.working, true, "Austen's Studio never showed a turn at work, so its absence now would say nothing");
    assert.equal(await page.getByText('No reply arrived').count(), 0, "Austen's post must not show as failed");
    for (const deadline = Date.now() + 30_000; await page.getByTestId('turn-line').count() > 0;) {
      assert.ok(Date.now() < deadline, "Austen's Studio still shows her post as thinking, though an agent message answers it");
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.equal(await page.getByText('No reply arrived').count(), 0);
    console.error(`  ✓ limb 4 — Austen's Studio shows her post answered: no thinking, no failure banner${replies[0]!.id === replies[1]!.id ? '' : ' (one reply for both was not exercised)'}`);
  } finally {
    for (const close of closers) await close().catch(() => { /* already closed */ });
    cast.dispose();
  }
}
