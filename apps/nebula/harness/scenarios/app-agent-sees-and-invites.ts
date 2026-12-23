/**
 * **An app's agent reads a picture, keeps it where it belongs, and brings a person in — on a
 * running Star, with the real model and real mail.**
 *
 * Jennifer's grocery app, with Sally in a chat of her own and in one with Sam. Each picture is one
 * of a word drawn at random, so a reply can't hold it by chance.
 *
 *  1. **Sally posts a picture and asks what it says, and the reply holds the word.** *Reds if the
 *     turn sends the model the post's text alone.*
 *  2. **She posts another "for the cobbler recipe", and the recipe then holds the post's own
 *     `_File`.** The id is the same, so no bytes were copied. *Reds if a write stores the file under
 *     another id.*
 *  3. **In her chat with Sam, which holds no picture, she asks what the recipe's picture says, and
 *     the reply holds that word.** The turn's rounds hold an answered `read_attachment` that names
 *     the recipe's `_File`. *Reds if the agent can open only a post's files.*
 *  4. **She says "add my sister", with an address. The mail comes and names her, and before anyone
 *     accepts it a chat grants the two of them and holds the agent's post.** *Reds if the turn ends
 *     at the invite, or if the invite carries no name.*
 *  5. **Sue follows the mail, and her page lists that chat and shows the post.** *Reds if the grant
 *     was made to another `sub` than the one her acceptance signs her in as.*
 *  6. **Sam asks the same about Sue, now a member, and the chat that opens grants the `sub` she
 *     had.** *Reds if an invite to a member makes a new one.*
 *
 * What the agent's first post to Sue says is the model's own, so the scenario prints whether it
 * says who invited her.
 *
 * `needsContainer = true`: the app is built once.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { writtenByAgent } from '@lumenize/resources/client';
import type { _File } from '@lumenize/resources/client';
import { invitedLink, launchChromium } from '../lib/browser';
import { groceryApp, HOUSEHOLD_NODE_ID, type Answered } from '../lib/grocery-app';
import { readDevVar, type DevStack } from '../lib/harness';
import { limbs } from '../lib/limbs';
import { drawWord, pictureOf } from '../lib/studio-chat';
import { acceptInviteAndLogin, lookupLink } from '../../test/lib/email-login';

export const needsContainer = true;
export const bootVars = { DEBUG: 'nebula.Star' };

export async function run(stack: DevStack): Promise<void> {
  const app = await groceryApp(stack, 'sees');
  const browser = await launchChromium();
  const { limb, finish } = limbs();
  try {
    const { sally, sam, dev } = app;
    const alone = await sally.client.chats.open([]);
    const both = await sally.client.chats.open([sam.sub]);
    const drawing = await browser.newPage();
    const picture = async (name: string, word: string): Promise<_File> => sally.client.resources.files.upload(
      new File([new Uint8Array(await pictureOf(drawing, word))], name, { type: 'image/png' }), { nodeId: alone });
    const says = ({ said }: Answered, word: string): void => assert.match(said.content, new RegExp(word, 'i'), 'the word in the reply');
    const posted = drawWord();
    const onRecipe = drawWord(posted);

    await limb('limb 1 — the agent reads the word in a picture a post holds', async () => {
      says(await app.ask(sally, alone, 'What does this say?', [await picture('note.png', posted)]), posted);
    });

    const recipe = crypto.randomUUID();
    await sally.client.resources.transaction({ [recipe]: { op: 'create', typeName: 'Recipe', nodeId: HOUSEHOLD_NODE_ID, value: { title: 'Cobbler' } } });
    const card = await picture('card.png', onRecipe);
    await limb('limb 2 — a picture posted for a recipe is on it, as the file the post holds', async () => {
      await app.ask(sally, alone, 'This one is for the cobbler recipe.', [card]);
      const { value } = (await sally.client.resources.read('Recipe', recipe))!;
      assert.deepEqual((value as { photo?: _File }).photo, card, 'the photo on the recipe');
    });

    await limb('limb 3 — in another chat, the agent opens the picture that the recipe holds', async () => {
      const answered = await app.ask(sally, both, '@agent what does the picture on the cobbler recipe say?');
      says(answered, onRecipe);
      const opened = answered.calls.filter(({ name, error }) => name === 'read_attachment' && error === undefined).map(({ args }) => args);
      assert.ok(opened.some((args) => (args as { resourceId?: string }).resourceId === recipe && (args as { fileId?: string }).fileId === card.id),
        `an answered read_attachment that names the recipe's picture: ${JSON.stringify(answered.calls.map(({ name, args, error }) => ({ name, args, error })))}`);
    });

    /** The one chat of exactly these people, with its first post. */
    const chatOf = async (...subs: string[]) => {
      const found = await app.chats(...subs);
      assert.equal(found.length, 1, `one chat of ${subs.join(' and ')}`);
      const [first] = (await app.posts(found[0]!.id)).sort((a, b) => a.meta.validFrom.localeCompare(b.meta.validFrom));
      assert.ok(first && writtenByAgent(first.meta), 'its first post is the agent\'s');
      return { chat: found[0]!.id, opening: (first.value as { content: string }).content };
    };
    const invited = ({ calls }: Answered): { sub: string; outcome: string } => {
      const answer = calls.find(({ name, result }) => name === 'invite' && result)?.result as { sub: string; outcome: string } | undefined;
      assert.ok(answer, `an invite that was answered: ${JSON.stringify(calls.map(({ name, error }) => [name, error]))}`);
      return answer;
    };
    const printWhoInvited = (opening: string, inviter: string): void =>
      console.error(`  ${new RegExp(inviter, 'i').test(opening) ? '✓' : '⚠️ NOT'} (reported) — the first post says who invited her: ${JSON.stringify(opening)}`);

    const sue = uniqueTestEmail();
    let inviteLink = '';
    let sueSub = '';
    let opening = '';
    await limb('limb 4 — an invite is mailed in Sally\'s name, and a chat waits for the person it is to', async () => {
      inviteLink = await invitedLink(readDevVar('TEST_TOKEN'), sue, async () => {
        const answer = invited(await app.ask(sally, alone, `Add my sister to the app, please. Her address is ${sue}`));
        assert.equal(answer.outcome, 'invited');
        sueSub = answer.sub;
      });
      const { pending } = await lookupLink(inviteLink);
      assert.deepEqual([pending?.scope, pending?.invitedByName], [dev, 'Sally'], 'what the mail\'s page says of the invite');
      ({ opening } = await chatOf(sally.sub, sueSub));
      printWhoInvited(opening, 'Sally');
    });

    await limb('limb 5 — she follows the mail, and her page has that chat with its post', async () => {
      const { refreshToken } = await acceptInviteAndLogin({ baseUrl: stack.baseUrl.replace(/\/$/, ''), inviteLink, scope: dev, names: { nickname: 'Sue' } });
      const page = await app.openPage(browser, { refreshToken, authScope: dev });
      await page.getByTestId('chat-in-list').first().click();
      const shown = page.getByTestId('chat-post').first();
      await shown.waitFor({ state: 'visible', timeout: 30_000 });
      const plain = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      assert.ok(plain(await shown.innerText()).includes(plain(opening)), `the post on her page: ${JSON.stringify(await shown.innerText())}`);
      await page.context().close();
    });

    await limb('limb 6 — Sam asks the same about her, and the chat that opens grants the sub she had', async () => {
      const answer = invited(await app.ask(sam, await sam.client.chats.open([]), `Add my friend Sue to the app, please, and open a chat for the two of us. Her address is ${sue}`));
      assert.deepEqual(answer, { sub: sueSub, outcome: 'already-member' });
      printWhoInvited((await chatOf(sam.sub, sueSub)).opening, 'Sam');
    });
    finish();
  } finally {
    await browser.close();
    app.dispose();
  }
}
