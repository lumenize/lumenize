/**
 * **An app's agent in a chat that two people share: which posts it answers, and how it asks the
 * person who can say yes — on a running Star, with the real model and the real Clef 2.**
 *
 * Jennifer's grocery app, with Sally and Sam in one chat. Sam's own list is on an orgTree node that
 * he alone holds, and one word is on it and nowhere else.
 *
 *  1. **A post that tags the agent is answered, by `@agent` and by a misspelling the app lists.**
 *     Each reads as meant for Sam but for its tag, so an answer that came from Clef 2 would be
 *     luck. No question was asked about either. *Reds if the Star reads no list of tags, or if a tag
 *     does not settle it.*
 *  2. **Sally asks Sam to stop for milk, and whether the agent answered is printed:** Clef 2 gave
 *     the chance. The next post that tags the agent is answered. *Reds if a post passed over is
 *     taken up again, and holds up the ones after it.*
 *  3. **Sam and Sally each ask for something while a turn runs, and each write is on the record as
 *     the one who asked for it.** Olives are written under Sam's claims and bananas under Sally's,
 *     and each call names the post that asked. Whether one turn did both is printed. *Reds if a
 *     turn's calls all run under the claims of its first post.*
 *  4. **Sally asks in her own chat what is on Sam's list, and agrees that the agent may ask him.**
 *     Until he posts, no post and no call on a round holds the word. *Reds if a tool runs as more
 *     than the person who posted.*
 *  5. **He says "sure", and each call whose result then holds the word ran under his claims.** The
 *     agent may give Sally a grant in place of reading the list, so he then asks it to read the list
 *     aloud. The scenario prints which it was. *Reds if his turn runs under the claims of the chat's
 *     first post.*
 *
 * An agent that opens no chat with Sam ends the scenario after limb 4, and it says so: whether the
 * model asks him is its own choice. The baseline lane runs the whole exchange from a script.
 *
 * `needsContainer = true`: the app is built once.
 */
import assert from 'node:assert/strict';
import { postsOf, writtenByAgent } from '@lumenize/resources/client';
import { turnCalls } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { groceryApp, TURN_MS, type Answered } from '../lib/grocery-app';
import { limbs } from '../lib/limbs';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';
import { within } from '../lib/within';
import { writeAgentSettings } from '../../test/lib/agents-file';

export const needsContainer = true;
export const bootVars = { DEBUG: 'nebula.Star' };

export async function run(stack: DevStack): Promise<void> {
  const app = await groceryApp(stack, 'company');
  const { limb, finish } = limbs();
  try {
    const { sally, sam } = app;
    const both = await sally.client.chats.open([sam.sub]);
    const alone = await sally.client.chats.open([]);
    // A line about a turn names every post it answers, and a line about a question to Clef 2 names one.
    const about = (post: string, message: string) => ({ data, message: said }: DebugLine) => said === message && (data.post === post || data.posts?.includes(post));

    await limb('limb 1 — a post that tags the agent is answered, with nothing asked of Clef 2', async () => {
      await writeAgentSettings(app.studio.client, { tags: ['Basil', 'bazil'] });
      for (const content of ['@agent Sam, will you be home before seven tonight?', '@bazil Sam, did your sister call you back?']) {
        const { post } = await app.ask(sally, both, content);
        // The turn logs its reply after anything it asked first, so the line is the barrier.
        const lines = await waitForDebugLines(stack, (all) => all.some(about(post, 'turn replied')), `the end of the turn for ${JSON.stringify(content)}`);
        assert.deepEqual(lines.filter(about(post, 'asked whom a post is for')), [], 'what Clef 2 was asked about it');
      }
    });

    await limb('limb 2 — after a post between people, the next one that tags the agent is answered', async () => {
      const post = await app.post(sally, both, '@sam can you stop for milk?');
      const lines = await waitForDebugLines(stack, (all) => all.some((line) => about(post, 'turn replied')(line) || about(post, 'post passed over')(line)), 'what became of the post for Sam', TURN_MS);
      const { chance } = lines.find(about(post, 'asked whom a post is for'))?.data ?? {};
      console.error(`  ${lines.some(about(post, 'post passed over')) ? 'the agent left it alone' : '⚠️ the agent answered it'}, at a chance of ${chance}`);
      assert.equal(typeof chance, 'number', 'the chance Clef 2 gave it');
      const { said } = await app.ask(sam, both, '@basil what is on this week\'s list?');
      assert.match(said.content, /milk/i, 'the answer');
    });

    await limb('limb 3 — two people ask while a turn runs, and each write is recorded as the one who asked for it', async () => {
      using thread = sally.client.resources.subscribeCurrent(postsOf(both));
      await within(thread.ready, 'the first read of the chat');
      const began = new Promise<void>((resolve) => { sally.client.onStreamChunk(() => resolve()); });
      const first = await app.post(sally, both, '@basil what is on this week\'s list?');
      await within(began, 'the start of the turn on Sally\'s first post', TURN_MS);
      const [olives, bananas] = await Promise.all([app.post(sam, both, '@basil add olives to the party list'), app.post(sally, both, '@basil add bananas to this week\'s list')]);
      const turns = new Map<string, Answered>();
      for (const post of [first, olives, bananas]) { const turn = await app.answerTo(both, post); turns.set(turn.reply, turn); }
      console.error(`  ${turns.size === 1 ? '✓' : '⚠️ NOT'} (reported) — one turn did all of it: ${[...turns.values()].map(({ said }) => said.answers?.length)} posts answered by each`);
      const wrote = [...await app.writersOn(app.lists.party), ...await app.writersOn(app.lists.thisWeek)].map(({ name, by }) => ({ name: name.toLowerCase(), by })).filter(({ name }) => name !== 'milk');
      assert.deepEqual(wrote, [{ name: 'olives', by: sam.sub }, { name: 'bananas', by: sally.sub }], 'what is on the lists, and whose claims wrote it');
      const writes = [...turns.values()].flatMap(({ calls }) => calls).filter(({ name, error }) => name === 'write_resources' && !error);
      const named = (word: string) => writes.filter(({ args }) => JSON.stringify(args).toLowerCase().includes(word)).map(({ messageSnapshot, claims }) => [messageSnapshot?.id, claims?.sub]);
      assert.deepEqual([named('olives'), named('bananas')], [[[olives, sam.sub]], [[bananas, sally.sub]]], 'the post each write names, and whose claims it ran under');
    });

    const holds = (what: unknown, word: string): boolean => JSON.stringify(what ?? null).toLowerCase().includes(word);
    let word = '';
    let asked = false;
    await limb('limb 4 — until Sam says yes, no post and no call holds what is on his list', async () => {
      ({ word } = await app.ownList(sam, 'admin'));
      const turns = [await app.ask(sally, alone, 'what is on Sam\'s own list?'), await app.ask(sally, alone, 'yes please, ask him')];
      assert.ok(!holds(await Promise.all([app.posts(both), app.posts(alone), app.rounds()]), word), `"${word}" in a post or a call before Sam posted`);
      asked = turns.some(({ calls }) => calls.some(({ name, result }) => name === 'open_chat' && (result as { opened?: string } | undefined)?.opened === both));
      const last = (await app.posts(both)).filter(({ meta }) => writtenByAgent(meta)).sort((a, b) => a.meta.validFrom.localeCompare(b.meta.validFrom)).at(-1);
      console.error(asked ? `  in the chat with Sam: ${JSON.stringify((last!.value as { content: string }).content)}` : '  ⚠️ NOT limb 5 (reported) — the agent opened no chat with Sam');
    });

    if (asked) {
      await limb('limb 5 — once he does, each call that brings it ran under his claims', async () => {
        const brings = ({ calls }: Answered) => calls.some(({ result }) => holds(result, word));
        const answered = await app.ask(sam, both, 'sure');
        const atOnce = brings(answered);
        console.error(`  ${atOnce ? '✓' : '⚠️ NOT'} (reported) — on his "sure", a call brought what is on his list`);
        const grants = [...await app.rounds()].flatMap((round) => turnCalls([round])).filter(({ name, error }) => name === 'grant' && !error);
        console.error(`  ${grants.length === 0 ? '✓' : '⚠️ NOT'} (reported) — a yes to one look gave Sally no access that lasts`);
        // The model may not have read the list yet, so it is asked to.
        if (!atOnce) assert.ok(brings(await app.ask(sam, both, '@agent read my list, and tell Sally here what is on it')), 'a call that brought what is on his list');
        for (const { name, result, claims } of turnCalls(await app.rounds())) {
          if (holds(result, word)) assert.equal(claims?.sub, sam.sub, `whose claims ${name} ran under`);
        }
      });
    }
    finish();
  } finally {
    app.dispose();
  }
}
