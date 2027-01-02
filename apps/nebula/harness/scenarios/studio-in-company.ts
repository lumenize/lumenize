/**
 * **Studio's agent in a chat that two people share: it answers the posts meant for it, and one meant for
 * the other person leaves nothing on either page — with the real model and the real Clef 2.**
 *
 * Jennifer founds the app and has it to herself. Then Austen joins as a collaborator, by the real invite.
 * Each has Studio open in a browser of their own, and each post is typed in its composer.
 *
 *  1. **Alone in the chat, Jennifer is answered whatever they write,** and their page shows the agent
 *     thinking from the post on. Clef 2 is not asked. *Reds if Clef 2 is asked about a post by someone alone.*
 *  2. **Jennifer asks Austen something, and nothing happens.** The agent starts no turn, and neither page
 *     shows it at work, nor says that no reply arrived. The pages are watched for longer than the 90 s
 *     after which Studio gives a turn up, since a page that waits for a reply says so only then. *Reds if
 *     a page waits for the reply to every post it sends, or if the agent shows itself at work before it
 *     knows whom a post is for.*
 *  3. **Austen asks the agent for something, with no tag, and is answered.** Their page shows the turn at
 *     work. *Reds if the agent answers only posts that tag it, or if a page shows no turn once two people
 *     are in the chat.*
 *  4. **A post that tags the agent is answered, with nothing asked of Clef 2, and the answer is from the
 *     post that was passed over.** No reply names that one in `answers`. *Reds if a passed-over post is
 *     left out of what the model reads, or is taken up again by the next turn.*
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import { MESSAGES_NODE_ID, StudioClient } from '@lumenize/nebula/client';
import { postsOf } from '@lumenize/resources/client';
import { TURN_IDLE_MS } from '@lumenize/resources/turn-liveness';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { bootStudioVite, launchChromium } from '../lib/browser';
import { chatCast } from '../lib/chat-cast';
import { scenarioApp } from '../lib/kept-apps';
import { limbs } from '../lib/limbs';
import { threadOf, waitForPost, waitForReply } from '../lib/replies';
import { settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { signInToStudio } from '../lib/studio-chat';

/** The requests ask for words, never for code. */
export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;
export const bootVars = { DEBUG: 'nebula.Galaxy' };

/** A real generation fits well inside this; silence past it is the failure. */
const TURN_TIMEOUT_MS = 240_000;
/** Past the moment a page that waits for a reply says that none came, with its 5 s sweep. */
const PAST_GIVING_UP_MS = TURN_IDLE_MS + 10_000;

/** Someone's Studio, and what it has shown of a turn since `shown` was last emptied. */
interface Watched { page: Page; send(text: string): Promise<void>; shown: Set<string> }

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'company', testToken);
  const { limb, finish } = limbs();
  const closers: Array<() => unknown> = [];
  try {
    const vite = await bootStudioVite(stack.baseUrl);
    closers.unshift(() => vite.close());
    const chromium = await launchChromium();
    closers.unshift(() => chromium.close());
    /** Studio, signed in to by a real emailed link, with a watch on it from before it loads anything. */
    const studioOf = async (email: string): Promise<Watched> => {
      const shown = new Set<string>();
      const { page, composer } = await signInToStudio(chromium, vite, app.galaxy, email, async (page) => {
        await page.exposeFunction('harnessSaw', (what: string) => { shown.add(what); });
        // A string, since tsx wraps a named inner function in a helper the page does not have.
        await page.addInitScript(`(() => {
          const look = () => {
            const line = document.querySelector('[data-testid="turn-line"]');
            if (line) window.harnessSaw('at work');
            if (document.body?.innerText.includes('No reply arrived')) window.harnessSaw('gave up');
          };
          const start = () => { new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, characterData: true }); look(); };
          if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
        })()`);
      });
      return { page, shown, send: async (text) => { await composer.fill(text); await composer.press('Enter'); } };
    };
    const about = (post: string, message: string) => ({ data, message: said }: DebugLine) => said === message && (data.post === post || data.posts?.includes(post));
    const drawn = (on: Watched, post: string) => on.page.locator(`[data-testid="chat-post"][data-post="${post}"]`).waitFor({ state: 'visible', timeout: 30_000 });

    // ── Jennifer alone, with a Client of their own beside the page to read the chat through ──
    const founder = await connectDriver(stack, { scope: app.galaxy, Client: StudioClient, email: app.ownerEmail });
    closers.unshift(() => founder.dispose());
    using thread = founder.client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID)); await thread.ready;
    const jennifers = await studioOf(app.ownerEmail);
    const alone = 'I am off to bed now. Good night!';
    await limb('limb 1 — alone in the chat, a person is answered whatever they write, with nothing asked of Clef 2', async () => {
      await jennifers.send(alone);
      const post = await waitForPost(founder, thread, founder.sub, alone);
      await jennifers.page.getByTestId('turn-line').waitFor({ state: 'visible', timeout: 10_000 });
      await waitForReply(founder, thread, post, TURN_TIMEOUT_MS);
      const lines = await waitForDebugLines(stack, (all) => all.some(about(post, 'turn replied')), 'the end of the turn on it');
      assert.deepEqual(lines.filter(about(post, 'asked whom a post is for')), [], 'what Clef 2 was asked about it');
    });

    // ── Austen joins ──
    const cast = await chatCast(stack, app.galaxy, testToken, app.ownerEmail);
    closers.unshift(() => cast.dispose());
    const austens = await studioOf(cast.austenEmail);

    const between = '@Austen can you pick up the plum cake from the bakery on your way over tonight?';
    let passedOver: string | undefined;
    await limb('limb 2 — a post for the other person starts no turn, and leaves nothing on either page', async () => {
      const before = (await threadOf(founder.client)).length;
      for (const { shown } of [jennifers, austens]) shown.clear();
      await jennifers.send(between);
      const post = passedOver = await waitForPost(founder, thread, founder.sub, between);
      await Promise.all([drawn(jennifers, post), drawn(austens, post)]);
      const lines = await waitForDebugLines(stack, (all) => all.some((line) => about(post, 'post passed over')(line) || about(post, 'turn started')(line)), 'what became of the post');
      console.log(`  Clef 2 gave it a chance of ${lines.find(about(post, 'asked whom a post is for'))?.data.chance}`);
      assert.ok(lines.some(about(post, 'post passed over')), 'the agent must pass it over');
      await new Promise((r) => setTimeout(r, PAST_GIVING_UP_MS));
      await settleForAbsence();
      assert.deepEqual({ jennifers: [...jennifers.shown], austens: [...austens.shown] }, { jennifers: [], austens: [] }, 'what each page showed of a turn');
      assert.equal((await threadOf(founder.client)).length, before + 1, 'the posts in the chat, with that one');
    });

    await limb('limb 3 — a request to the agent is answered with no tag', async () => {
      austens.shown.clear();
      const request = 'What does the app show on its front page so far? Tell me in one sentence, and change no code.';
      await austens.send(request);
      const post = await waitForPost(founder, thread, cast.austenSub, request);
      const reply = await waitForReply(founder, thread, post, TURN_TIMEOUT_MS);
      assert.deepEqual(reply.value.answers, [post], 'the posts it answers');
      assert.deepEqual([...austens.shown], ['at work'], "what Austen's page showed of the turn");
      const lines = await waitForDebugLines(stack, (all) => all.some(about(post, 'asked whom a post is for')), 'what Clef 2 was asked about it');
      console.log(`  Clef 2 gave it a chance of ${lines.find(about(post, 'asked whom a post is for'))!.data.chance}`);
    });

    await limb('limb 4 — a post that tags the agent is answered from the one it passed over, which no reply answers', async () => {
      const request = '@lumenize what did Jennifer ask me to pick up? Answer in a few words, and change no code.';
      await austens.send(request);
      const post = await waitForPost(founder, thread, cast.austenSub, request);
      const reply = await waitForReply(founder, thread, post, TURN_TIMEOUT_MS);
      assert.match(reply.value.content, /plum cake/i, 'the answer');
      const lines = await waitForDebugLines(stack, (all) => all.some(about(post, 'turn replied')), 'the end of the turn on it');
      assert.deepEqual(lines.filter(about(post, 'asked whom a post is for')), [], 'what Clef 2 was asked about it');
      assert.ok(passedOver, 'limb 2 posted nothing');
      const answered = (await threadOf(founder.client)).filter(({ meta }) => meta.recordedClaims.sub === NEBULA_SUB).flatMap(({ value }) => value.answers ?? []);
      assert.ok(!answered.includes(passedOver), 'the post for Austen must be in no reply\'s `answers`');
    });
    finish();
  } finally {
    for (const close of closers) await Promise.resolve(close()).catch(() => { /* already closed */ });
  }
}
