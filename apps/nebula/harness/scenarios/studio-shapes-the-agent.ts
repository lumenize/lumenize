/**
 * **Jennifer tells Studio's agent how her app's agent is to be, and asks what it did — with the real
 * model on both sides.**
 *
 * The grocery app, with Sally and Sam in its cast and Jennifer's Studio open in a browser, so Studio's
 * agent has a tab to run code in. Which tool the model calls and what it writes are its own choice, so
 * those are printed and never fail the run. What a call that was answered must have done is asserted.
 *
 *  1. **"Call its assistant Basil, and use this picture": the agent's Profile then has both, and its
 *     tags hold `basil`.** *Reds if an answered `set_agent_profile` leaves either as it was, or the name out of the tags.*
 *  2. **`@basil` works in a chat of two people,** on a post that reads as meant for the other person
 *     but for the tag. *Reds if the post gets no answer.* A tag that is missing may not red it, since
 *     Clef 2 reads the name in the post.
 *  3. **"It should never use urgent words" changes the agent's `AGENTS.md`, with no build,** and the
 *     reply shows the words as a quoted block.
 *  4. **Asked what Basil did about Sally's bananas, it reads that turn's rounds in the tab `me`,** and
 *     says what they hold.
 *
 * A new app that keeps its chat is `studio-keeps-or-drops-the-chat`'s, where the agent writes the page.
 *
 * `needsContainer = true`: the app is built once.
 */
import assert from 'node:assert/strict';
import { AGENT_SETTINGS_ID } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import { readAgentsFile } from '../../test/lib/agents-file';
import { bootStudioVite, drawPngs, launchChromium } from '../lib/browser';
import { groceryApp, type GroceryApp } from '../lib/grocery-app';
import type { DevStack } from '../lib/harness';
import { limbs, reported } from '../lib/limbs';
import { studioTurn } from '../lib/studio-turn';

export const needsContainer = true;

const CAST = `# Personas

## The cast

- \`sally\` — Sally. Does most of the shopping.
- \`sam\` — Sam. Adds what he runs out of.
`;

export async function run(stack: DevStack): Promise<void> {
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const { limb, finish } = limbs();
  const { report, finish: count } = reported('studio-shapes-the-agent');
  let app: GroceryApp | undefined;
  try {
    app = await groceryApp(stack, 'shapes');
    const { galaxy, agent, sally, sam, jennifer, studio: { client: studio } } = app;
    await studio.lmz.callAsync('GALAXY', galaxy, studio.ctn<Galaxy>().writeSource('docs/personas.md', CAST), { timeoutMs: 30_000 });
    const page = await app.openStudio(browser, `${vite.scopeUrl(galaxy)}/`);

    const [png] = await drawPngs(page, 1);
    const picture = await studio.resources.files.upload(new File([Buffer.from(png!, 'base64')], 'basil.png', { type: 'image/png' }), { nodeId: MESSAGES_NODE_ID });
    const named = await studioTurn(studio, 'Call its assistant Basil, and use this picture.', [picture]);
    const set = named.answered('set_agent_profile').map(({ args }) => args as { name?: string; pictureId?: string });
    const both = set.some(({ name }) => name === 'Basil') && set.some(({ pictureId }) => pictureId === picture.id);
    report('it sets the name and the picture', both, JSON.stringify(named.calls.filter(({ name }) => name === 'set_agent_profile').map(({ args, error }) => ({ args, error }))));
    if (both) {
      await limb('limb 1 — the agent is Basil, with the picture, and its tags hold "basil"', async () => {
        using profile = jennifer.client.subscribeProfile(agent);
        const value = (await profile.snapshot).value as { name?: string; picture?: string };
        assert.equal(value.name, 'Basil', 'the name on its Profile');
        assert.match(value.picture ?? '', /^\/pictures\/[0-9a-f-]+\.png$/, 'the picture on its Profile');
        const { value: settings } = (await studio.resources.read('_AgentSettings', AGENT_SETTINGS_ID))!;
        assert.ok((settings as { tags?: string[] }).tags?.includes('basil'), `its tags: ${JSON.stringify(settings)}`);
      });
      await limb('limb 2 — a post that tags @basil is answered, though it is meant for Sam', async () => {
        const chat = await sally.client.chats.open([sam.sub]);
        await app!.ask(sally, chat, 'Sam, will you be home before seven tonight? @basil');
      });
    }

    const guidance = async () => (await readAgentsFile(studio, 'AGENTS.md'))?.text ?? '';
    const builds = async () => JSON.stringify((await studio.resources.queryCurrent({ typeName: 'ServedBuild', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } }))
      .snapshots.map(({ resourceId, meta }) => [resourceId, meta.validFrom]));
    const [before, served] = [await guidance(), await builds()];
    assert.notEqual(served, '[]', 'the build the scenario made is on record, so a second one would show');
    const told = await studioTurn(studio, 'It should never use urgent words.');
    const [after, unbuilt] = [await guidance(), await builds() === served];
    report('it changes what the agent is told, with no build', after !== before && /urgen/i.test(after) && unbuilt,
      `AGENTS.md is now ${JSON.stringify(after)}, and ${unbuilt ? 'nothing was built' : 'a build landed'}`);
    report('it shows the words as a quoted block', /^\s*>\s*\S/m.test(told.content), JSON.stringify(told.content.match(/^\s*>.*$/gm)));

    const alone = await sally.client.chats.open([]);
    const { calls: made, said } = await app.ask(sally, alone, 'Put bananas on this week\'s list, please.');
    const looked = await studioTurn(studio, 'What did Basil do when Sally asked it for bananas?');
    const rounds = looked.calls.filter(({ name, result }) => name === 'run_in_tab' && made.every((call) => JSON.stringify(result ?? null).includes(call.name)));
    report('it reads the rounds of that turn in a tab', made.length > 0 && rounds.length > 0, `${rounds.length} of ${looked.calls.filter(({ name }) => name === 'run_in_tab').length} run(s) brought ${made.map(({ name }) => name).join(', ')}`);
    report('it says what they hold', rounds.length > 0 && /banana/i.test(looked.content) && /\b(add(ed)?|wrote|creat(ed|e)|put|query|queried|look(ed)?|search(ed)?|write_resources|query_resources)\b/i.test(looked.content),
      `Basil had said ${JSON.stringify(said.content)}`);
    count();
    finish();
  } finally {
    app?.dispose();
    await browser.close();
    await vite.close();
  }
}
