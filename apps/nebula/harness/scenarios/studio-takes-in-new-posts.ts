/**
 * A post that comes while Studio's agent works joins the turn at work, whose one reply answers it too.
 *
 * Jennifer asks for three short stories, each in a call of its own, so the model writes for many
 * seconds, and calls it again once they are written. Austen, a collaborator, asks for one file more from
 * her own Studio, a few seconds into the turn.
 *
 *  1. **The turn took Austen's post in.** The Galaxy logs it, and a round after the first has her post in
 *     `posts`. Where her post came during the turn's last call to the model there was nothing to join, so
 *     the run proved nothing, and fails as such.
 *  2. **One reply answers both posts, and no second turn started.** Mutation: have a turn take in no post
 *     once it has begun → a second turn answers Austen.
 *  3. **Each call has the claims on the post it names, with the agent as `act`.** Which post a call names is
 *     the model's choice, so whose claims a call for Austen's post has is `waiting-posts.test.ts`'s,
 *     with the model scripted.
 *  4. **Austen's page shows the turn at work from her post on**, with the time it has run and its steps,
 *     and neither goes back. Mutation: have the page count from her own post → the clock goes back as she
 *     posts. `cast-from-a-tab` holds the same across a turn's runs.
 *  5. **Her post says "Read by Lumenize" once the turn has taken it in**, and no post does once the reply
 *     is there. Mutation: name only the posts the turn began with → hers never says so.
 *  6. **Typing `@` offers Austen everyone else in the chat**, and Enter writes the tag in her box and posts
 *     nothing. Mutation: hand the box no people → no menu opens.
 *  7. **Someone who was invited and has given no name is offered by their address**, before they have come at
 *     all. Mutations: leave `sub` off the invite's record, or leave people with no name out.
 *
 * Recorded, never gated, since the model chooses: whether a call for Austen's file names her post, and
 * whether the reply says what was done for each of them. Then Jennifer asks for one more thing and
 * posts "Sure" late in that turn, and the run records what the agent made of it.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import type { Galaxy } from '@lumenize/nebula';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS, MESSAGES_NODE_ID, roundsOf } from '@lumenize/nebula/client';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { NodeInviteAck } from '@lumenize/resources';
import { postsOf } from '@lumenize/resources/client';
import type { StoredRound } from '../../src/model-reply';
import type { DevStack } from '../lib/harness';
import { readDevVar } from '../lib/harness';
import { chatCast } from '../lib/chat-cast';
import { ARTIFACTS_DIR, bootStudioVite, launchChromium } from '../lib/browser';
import { scenarioApp } from '../lib/kept-apps';
import { threadOf, waitForPost, waitForReply } from '../lib/replies';
import { requireOneTurnOn, secondsOf, signInToStudio, turnLineNow, turnLinesUntil } from '../lib/studio-chat';
import { settleForAbsence, debugLines, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { POST_TOOLS, turnCallsOf } from '../lib/turn-calls';
import { until } from '../lib/until';
import { within } from '../lib/within';

/** It writes files and asks for no build, so a run without Docker warms a box that never comes, which stops nothing. */
export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** Several calls to a model that reasons first; silence past it is the failure. */
const TURN_TIMEOUT_MS = 300_000;
// The stories make the first reply long to write, whether the model writes them one per reply or all in one.
const JENNIFERS = 'Write three stories of about 300 words each, about three different birds, each with a write_file call of its own and one call per reply: '
  + 'docs/one.md, docs/two.md and docs/three.md. Change nothing else, and do not build.';
const AUSTENS = 'Please also write docs/four.md, holding the word four. Change nothing else, and do not build.';

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'takes', readDevVar('TEST_TOKEN'));
  const cast = await chatCast(stack, app.galaxy, readDevVar('TEST_TOKEN'), app.ownerEmail);
  const { jennifer, austen } = cast;
  const closers: Array<() => Promise<unknown>> = [];
  try {
    const vite = await bootStudioVite(stack.baseUrl);
    const chromium = await launchChromium();
    closers.push(() => chromium.close(), () => vite.close());
    const { page, composer } = await signInToStudio(chromium, vite, app.galaxy, cast.austenEmail);
    using thread = jennifer.client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID)); await thread.ready;
    /** The turn's lines of one kind that name `post`, since a kept app's log may still hold another run's. */
    const turnLines = (all: DebugLine[], message: string, post: string): DebugLine[] =>
      all.filter((l) => l.namespace === 'nebula.Galaxy.turn' && l.message === message && l.data.instanceName === app.galaxy && l.data.posts?.includes(post));

    // The first chunk says that the turn has read the chat and is at work. A log line can't be that sign on
    // a deployed target, where a turn's lines arrive when its invocation ends.
    const firstWords = new Promise<string | undefined>((resolve) => { jennifer.client.onStreamChunk((_stream, _text, post) => { resolve(post); }); });
    const j1 = await jennifer.client.postUserMessage(JENNIFERS);
    const workingFor = await Promise.race([firstWords, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("the turn on Jennifer's post sent no chunk in 90 s")), 90_000))]);
    assert.equal(workingFor, j1, "the first chunk must be of the turn on Jennifer's post");
    // Austen posts once her page has counted a few seconds of the turn, and the looks begin before she does,
    // so a clock that her post set back shows.
    await until(() => turnLineNow(page), (line) => line.clock !== '' && secondsOf(line) >= 3, "Austen's page counting the turn on Jennifer's post", 30_000);
    const waiting = waitForReply(jennifer, thread, j1, TURN_TIMEOUT_MS);
    const looking = turnLinesUntil(page, waiting);
    await composer.fill(AUSTENS);
    await composer.press('Enter');
    const a1 = await waitForPost(austen, thread, cast.austenSub, AUSTENS);
    const marks = page.getByTestId('chat-read');
    const markedRead = page.locator(`[data-testid="chat-post"][data-post="${a1}"]`).getByTestId('chat-read')
      .waitFor({ state: 'visible', timeout: 0 }).then(() => marks.allTextContents(), () => undefined);
    const looks = await looking;
    const reply = await waiting;

    // ── LIMB 1: the turn took Austen's post in ──
    const { snapshots } = await jennifer.client.resources.queryCurrent(roundsOf(reply.id));
    const rounds = snapshots.map(({ value }) => value as unknown as StoredRound).sort((a, b) => a.index - b.index);
    const shownIt = rounds.find(({ posts }) => posts?.some(({ id }) => id === a1));
    assert.ok(shownIt, `INCONCLUSIVE: Austen's post came during the turn's last call to the model, so there was no round left to take it in (${rounds.length} rounds)`);
    assert.ok(shownIt.index > 1, `the turn had begun when Austen posted, so a later round than ${shownIt.index} must be the first to hold her post`);
    const lines = await waitForDebugLines(stack, (all) => turnLines(all, 'turn took in new posts', j1).some((l) => l.data.new?.includes(a1)) && turnLines(all, 'turn replied', a1).length > 0,
      "the line that says the turn took Austen's post in, and the one for its reply");
    console.error(`  ✓ limb 1 — the turn on Jennifer's post took Austen's in, ahead of round ${shownIt.index} of ${rounds.length}`);

    // ── LIMB 2: one reply for both, and one turn ──
    assert.deepEqual(reply.value.answers, [j1, a1], 'the one reply must answer both posts');
    await settleForAbsence();
    const begun = new Set([j1, a1].flatMap((post) => turnLines([...lines, ...debugLines(stack.logs())], 'turn started', post)).map((l) => l.at));
    assert.equal(begun.size, 1, `one turn must have started, and ${begun.size} did`);
    assert.equal((await threadOf(jennifer.client)).filter(({ meta }) => meta.recordedClaims.sub === NEBULA_SUB).length, 1, 'the agent must have posted once');
    console.error('  ✓ limb 2 — one reply answers both posts, and no second turn started');

    // ── LIMB 3: each call under the claims on the post it names ──
    const writers: Record<string, string> = { [j1]: jennifer.sub, [a1]: cast.austenSub };
    const calls = await turnCallsOf(jennifer.client, reply.id);
    const ran = calls.filter((call) => POST_TOOLS.includes(call.name) && call.result !== undefined);
    assert.ok(ran.length >= 3, `Jennifer asked for three files, each in a call of its own, and ${ran.length} call(s) ran`);
    for (const { name, args, messageSnapshot, claims } of ran) {
      const named = (args as { post?: string }).post!;
      assert.ok(named in writers, `a ${name} must name one of the posts to answer, and named ${named}`);
      assert.deepEqual([messageSnapshot?.id, claims?.sub, claims?.act?.sub], [named, writers[named], NEBULA_SUB],
        `a ${name} for the post ${named} must run under that post's claims, with the agent as actor`);
    }
    console.error(`  ✓ limb 3 — ${ran.length} calls ran, each under the claims on the post it names, with the agent as actor`);

    // ── LIMB 4: Austen's page follows the turn from before her post to its end ──
    requireOneTurnOn(looks, "Austen's");
    const last = looks.at(-1)!;
    assert.ok(last.steps > 0, `Austen's page must count the turn's steps, and at the end showed ${JSON.stringify(last)}`);
    console.error(`  ✓ limb 4 — Austen's page showed the turn at work in each of ${looks.length} looks, up to ${last.clock} and ${last.steps} steps`);

    // ── LIMB 5: her page says that her post was read, while the turn runs ──
    const marked = await within(markedRead, "Austen's post marked as read", 5_000);
    assert.deepEqual(marked, ['Read by Lumenize', 'Read by Lumenize'], "both posts must be marked once the turn has taken Austen's in");
    await until(() => marks.count(), (n) => n === 0, 'the marks gone with the reply', 10_000);
    console.error('  ✓ limb 5 — both posts said that Lumenize had read them, until the reply came');

    // ── LIMB 6: the menu of people to tag ──
    await jennifer.client.patchMyProfile({ nickname: 'Jennifer', name: 'Jennifer Baker' });
    await composer.pressSequentially('@');
    const choices = page.getByTestId('tag-choice');
    await until(async () => (await choices.allInnerTexts()).map((text) => text.split('\n').filter((line) => line.length > 1)),
      (all) => JSON.stringify(all) === JSON.stringify([['Lumenize'], ['Jennifer', 'Jennifer Baker']]), 'the menu of Lumenize and Jennifer', 15_000);
    mkdirSync(resolve(ARTIFACTS_DIR, 'tag-menu'), { recursive: true });
    await page.screenshot({ path: resolve(ARTIFACTS_DIR, 'tag-menu', 'studio.png') });
    await composer.pressSequentially('jen');
    await until(() => choices.count(), (n) => n === 1, 'the menu narrowed to Jennifer', 5_000);
    const posted = await page.getByTestId('chat-post').count();
    await composer.press('Enter');
    await until(() => composer.inputValue(), (text) => text === '@Jennifer ', 'the tag in the box', 5_000);
    assert.equal(await page.getByTestId('chat-post').count(), posted, 'the Enter that picks must post nothing');
    await composer.fill('');
    console.error('  ✓ limb 6 — typing @ offered Lumenize and Jennifer, and Enter wrote the tag');

    // ── LIMB 7: someone invited who has given no name ──
    const invited = uniqueTestEmail();
    const ack = await jennifer.client.lmz.callAsync('GALAXY', app.galaxy,
      jennifer.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: invited, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
    assert.deepEqual(ack.errors, [], 'the invite must be accepted');
    await composer.pressSequentially('@');
    await until(async () => (await choices.allInnerTexts()).map((text) => text.split('\n').filter((line) => line.length > 1)[0]),
      (all) => JSON.stringify(all) === JSON.stringify(['Lumenize', 'Jennifer', invited]), `the menu of Lumenize, Jennifer and ${invited}`, 20_000);
    await page.screenshot({ path: resolve(ARTIFACTS_DIR, 'tag-menu', 'studio-invited.png') });
    await composer.pressSequentially(invited.slice(0, 12));
    await until(() => choices.count(), (n) => n === 1, 'the menu narrowed to the one invited', 5_000);
    await composer.press('Enter');
    await until(() => composer.inputValue(), (text) => text === `@${invited} `, 'the address in the box', 5_000);
    assert.equal(await choices.count(), 0, 'the menu must close once the address is written, whose own @ opens none');
    await composer.fill('');
    console.error('  ✓ limb 7 — someone invited who has given no name was offered by their address');

    // ── Recorded, never gated: what the model made of two people's posts ──
    const forAusten = ran.filter(({ messageSnapshot }) => messageSnapshot?.id === a1).map(({ name, args }) => `${name} ${String((args as { path?: string }).path ?? '')}`);
    const four = ran.find(({ args }) => (args as { path?: string }).path?.endsWith('four.md'));
    console.error(`  · recorded — ${forAusten.length > 0 ? `calls for Austen's post: ${forAusten.join(', ')}` : `NO CALL NAMED AUSTEN'S POST${four ? ', and her file was written for Jennifer\'s' : ''}`}`);
    console.error(`  · recorded — the reply: ${JSON.stringify(reply.value.content)}`);

    // ── Recorded, never gated: a "Sure" posted late in a turn whose reply ends in a question ──
    const j2 = await jennifer.client.postUserMessage(
      'Read docs/one.md and docs/two.md, one call per reply. Then tell me in one sentence what you would add to docs/one.md, and ask me whether to add it. Change nothing yet.');
    const isLate = new Promise<void>((resolve) => {
      // Once the second read's own step is written, what follows are the words of the call after it.
      jennifer.client.onStreamChunk((_stream, text, post) => { if (post === j2 && (text.split('read docs/two.md\n')[1] ?? '').trim().length > 20) resolve(); });
    });
    const second = waitForReply(jennifer, thread, j2, TURN_TIMEOUT_MS);
    await Promise.race([isLate, second]);
    const sure = await jennifer.client.postUserMessage('Sure.');
    const asked = await second;
    const answeredWith = asked.value.answers?.includes(sure) ? asked : await waitForReply(jennifer, thread, sure, TURN_TIMEOUT_MS);
    const wrote = answeredWith === asked ? [] : (await turnCallsOf(jennifer.client, answeredWith.id)).filter(({ name }) => ['write_file', 'edit_file'].includes(name));
    console.error(answeredWith === asked
      ? `  · recorded — the "Sure" joined the turn that asked (not exercised as an early yes): ${JSON.stringify(asked.value.content)}`
      : `  · recorded — the "Sure" came before the question ${JSON.stringify(asked.value.content)}, and the next turn ${wrote.length > 0 ? 'TOOK IT FOR THE YES' : 'did not take it for the yes'}: ${JSON.stringify(answeredWith.value.content)}`);
  } finally {
    for (const close of closers) await close().catch(() => { /* already closed */ });
    cast.dispose();
  }
}
