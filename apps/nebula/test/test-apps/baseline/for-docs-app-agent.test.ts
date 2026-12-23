// @ts-nocheck — this file backs the @check-example blocks of website/docs/nebula/app-agent.md, which
// are loose JS so that Studio's model reads them uncluttered. `for-docs.test.ts` says why no type
// check reads such a block yet.
/**
 * The examples of `app-agent.md`, run against a real Star whose agent has a scripted model, since the
 * page's example is of a turn that made a particular mistake.
 */
import { describe, expect, it } from 'vitest';
import { APP_CHATS_NODE_ID, postsOf } from '@lumenize/resources';
import { scriptedStar } from './scripted-star';

describe('for-docs: the app\'s agent', { timeout: 60_000 }, () => {
  it('opens a chat with someone and asks there, and reads back what the agent did', async () => {
    const app = await scriptedStar();
    {
      const { client } = app.sally;
      const chatId = { value: undefined };
      await app.clef(0);
      // @doc app-agent.md § Open a chat with someone
      // Sally asks Sam something, in the chat of the two of them
      async function ask(sam: string, content: string) {
        const chat = await client.chats.open([sam]);
        await client.resources.transaction({
          [crypto.randomUUID()]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content } },
        });
        chatId.value = chat;   // the page's `<AppChat v-model:chat="chatId" />` shows it
      }
      // @end-doc
      await ask(app.sam.sub, 'Could I see Party?');
      const { snapshots } = await app.sam.client.resources.queryCurrent(postsOf(chatId.value));
      expect(snapshots.map(({ value, meta }) => [value.content, meta.recordedClaims.sub])).toEqual([['Could I see Party?', app.sally.sub]]);
    }

    // Two replies name bananas, and the block reads the turn behind the newer one.
    const chat = await app.sally.client.chats.open([]);
    await app.script(
      [{ text: 'You like bananas.' }],
      [{ tool: 'query_resources', args: { typeName: 'Item', nodeId: app.lists, filter: { 'value.name': 'Banana' }, allowScan: true } }],
      [{ text: 'I added bananas.' }],
      [{ text: 'You are welcome.' }],
    );
    const { client } = app.jennifer;
    const inTheTab = async () => {
      // @doc app-agent.md § Read back what it did
      // run_in_tab tab: "me"
      const CHATS = '6bdad68b-6cce-47ed-ba1e-c84fc2e5fcf7'; // APP_CHATS_NODE_ID, the node above every chat
      const { snapshots: posts } = await client.resources.queryCurrent({ typeName: '_ChatMessage', nodeId: CHATS, allowScan: true });
      // The agent's newest post with a word of what it got wrong
      const reply = posts.filter(({ value, meta }) =>
        meta.recordedClaims.sub.startsWith('agent:') && /banana/i.test(value.content)).at(-1);
      if (!reply) return posts.slice(-10).map(({ value }) => value.content);
      const { snapshots: rounds } = await client.resources.queryCurrent({
        typeName: '_ChatRound', nodeId: CHATS, filter: { 'value.message': reply.resourceId },
      });
      return { said: reply.value.content, rounds: rounds.map(({ value }) => value) };
      // @end-doc
    };
    expect(await inTheTab()).toEqual(['Could I see Party?']);
    for (const ask of ['What do I like?', 'Put bananas on the list', 'Thanks!']) await app.reply(chat, await app.post(app.sally, chat, ask));
    const { said, rounds } = await inTheTab();
    expect(said).toBe('I added bananas.');
    expect(rounds.map(({ index, calls }) => [index, calls.map(({ raw, result }) => [raw.function.name, result])]))
      .toEqual([[1, [['query_resources', { resources: [] }]]], [2, []]]);
    expect('6bdad68b-6cce-47ed-ba1e-c84fc2e5fcf7').toBe(APP_CHATS_NODE_ID); // the id the page quotes
    app.dispose();
  });
});
