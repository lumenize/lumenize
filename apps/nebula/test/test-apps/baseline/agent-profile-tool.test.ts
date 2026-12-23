/**
 * Studio's agent gives an app's agent its name and its picture: `set_agent_profile`.
 *
 * Why this lane: neither the file a post names nor who asks can be put to the real model with a
 * script, and no running system can be made to fail a change that the tool's own check let through.
 * The real model making the call, and `@basil` working after it, is `/live` `studio-shapes-the-agent`.
 */
import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import type { Profile } from '@lumenize/mesh/auth/profile';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import { AGENT_SETTINGS_ID, type _File } from '@lumenize/resources';
import { DEFAULT_CHAT_ID, messagesOf } from '@lumenize/nebula';
import { PICTURE_MAX_BYTES } from '../../../src/profile-pictures';
import { collaboratorOf, PNG, scriptedApp, uploader, type Call } from './scripted-app';
import type { ProfileTest } from './index';

const setProfile = (args: { name?: string; pictureId?: string }): Call => ['set_agent_profile', args];

async function appWithAgent() {
  const app = await scriptedApp();
  const { client, scope } = app;
  const agent = `agent:${scope}`;
  const settings = async () => (await client.resources.read('_AgentSettings', AGENT_SETTINGS_ID))!;
  return {
    ...app, settings,
    profile: env.PROFILE.getByName(agent) as unknown as DurableObjectStub<ProfileTest>,
    shown: async () => (await client.lmz.callAsync('PROFILE', agent, client.ctn<Profile>().read())).value,
    tags: async () => ((await settings()).value as { tags?: string[] }).tags,
    pictures: async () => (await env.BLOBS.list({ prefix: 'profile-pictures/' })).objects.length,
    upload: uploader(client),
    /** The calls of the turn on a post that holds `files`. */
    turnWith: (files: _File[], ...rounds: Call[][]) =>
      app.turnBy({ postUserMessage: (text) => client.postUserMessage(text, files) }, ...rounds),
  };
}

describe('Studio\'s agent gives an app\'s agent its name and its picture', { timeout: 60_000 }, () => {
  // MUTATIONS: set the name and leave the tags. Write the tags in place of what the settings hold.
  // Compare a name with the tags letter for letter. Store the file and not its display copy.
  it('sets both, adds the name to its tags once, and keeps the settings it has', async () => {
    const app = await appWithAgent();
    await app.client.resources.transaction({ [AGENT_SETTINGS_ID]: { op: 'update', typeName: '_AgentSettings', ifUnchangedSince: (await app.settings()).meta.validFrom, value: { tags: ['chef'], suggestionChance: 0.2 } } });
    // A photo over the limit, whose display copy is under it.
    const small = await app.upload(PNG, 'small.png', 'image/png');
    const photo = await app.upload(new Uint8Array(PICTURE_MAX_BYTES + 1), 'photo.png', 'image/png');
    const [call] = await app.turnWith([{ ...photo, display: { id: small.id, type: 'image/png', size: small.size } }], [setProfile({ name: ' Basil ', pictureId: photo.id })]);
    expect([call!.error, call!.result]).toEqual([undefined, { tags: ['chef', 'basil'], note: expect.stringContaining('A failure will be posted') }]);
    await expect.poll(app.shown).toEqual({ name: 'Basil', picture: expect.stringMatching(/^\/pictures\/[0-9a-f-]+\.png$/) });
    const { picture } = await app.shown();
    const stored = (await env.BLOBS.get(picture!.replace('/pictures/', 'profile-pictures/')))!;
    expect([stored.httpMetadata?.contentType, new Uint8Array(await stored.arrayBuffer())]).toEqual(['image/png', PNG]);
    const { value, meta } = await app.settings();
    expect(value).toEqual({ tags: ['chef', 'basil'], suggestionChance: 0.2 });
    expect(meta.recordedClaims).toMatchObject({ sub: app.client.claims.sub, act: { sub: NEBULA_SUB } });

    // A tag that works already is not added again, and a name alone leaves the picture.
    const [again, agents, renamed] = await app.turn([setProfile({ name: 'BASIL' })], [setProfile({ name: 'Agent' })], [setProfile({ name: 'Old Basil' })]);
    expect([again, agents, renamed].map((c) => (c!.result as { tags: string[] }).tags)).toEqual([['chef', 'basil'], ['chef', 'basil'], ['chef', 'basil', 'old basil']]);
    await expect.poll(app.shown).toEqual({ name: 'Old Basil', picture });
    app.dispose();
  });

  // MUTATIONS: store the bytes under the type the file names, and the page is served as HTML from
  // every host. Leave the limit out. Add the tag before looking at the picture.
  it('refuses a file that is no picture and one that is too large, and changes nothing', async () => {
    const app = await appWithAgent();
    const html = await app.upload('<script>alert(1)</script>', 'cat.png', 'image/png');
    const large = await app.upload(Uint8Array.from([...PNG, ...new Uint8Array(PICTURE_MAX_BYTES)]), 'large.png', 'image/png');
    const before = await app.pictures();
    const calls = await app.turnWith([html, large], [setProfile({ name: 'Basil', pictureId: html.id })], [setProfile({ name: 'Basil', pictureId: large.id })],
      [setProfile({ name: 'Basil', pictureId: crypto.randomUUID() })], [setProfile({ name: '  ' })]);
    expect(calls.map(({ error }) => error)).toEqual([
      'cat.png cannot be a picture: PNG, JPEG, GIF or WebP only. Nothing was changed.',
      'large.png cannot be a picture: Pictures are capped at 2097152 bytes. Nothing was changed.',
      expect.stringMatching(/^no post in this chat holds/i),
      'set_agent_profile changes a name or a picture, and was given neither',
    ]);
    expect([await app.shown(), await app.tags(), await app.pictures()]).toEqual([{ name: 'Agent' }, undefined, before]);
    app.dispose();
  });

  // MUTATION: leave the refusal to the Profile, and the tag is there when it comes.
  it('is refused on a collaborator\'s post, and the model reads why', async () => {
    const app = await appWithAgent();
    const austen = await collaboratorOf(app);
    const [call] = await app.turnBy(austen.client, [setProfile({ name: 'Austen\'s agent' })]);
    expect(call!.error).toBe('Changing the app\'s agent needs one of the app\'s admins, and the person this turn is working for is not one. Nothing was changed. Say so, and ask an admin in the chat to ask for it.');
    expect([await app.shown(), await app.tags()]).toEqual([{ name: 'Agent' }, undefined]);
    austen.client[Symbol.dispose]();
    app.dispose();
  });

  // MUTATIONS: name no handler for the Profile's answer. Post what the handler is told of a success.
  it('says so in the chat where the Profile fails once the turn has ended, and says nothing of a success', async () => {
    const app = await appWithAgent();
    const posts = async (): Promise<string[]> => (await app.client.resources.queryCurrent(messagesOf(DEFAULT_CHAT_ID))).snapshots.map(({ value }) => (value as { content: string }).content);
    const [saved] = await app.turn([setProfile({ name: 'Basil' })]);
    expect(saved!.error).toBeUndefined();
    await expect.poll(app.shown).toEqual({ name: 'Basil' });
    const quiet = await posts();
    await app.profile.refuseChangesForTest();
    await app.turn([setProfile({ name: 'Rosemary' })]);
    await expect.poll(posts).toContain('I could not change the name or the picture of your app\'s agent: injected profile failure (test)');
    expect(quiet.filter((text) => /could not|undefined/.test(text))).toEqual([]);
    expect(await app.shown()).toEqual({ name: 'Basil' });
    app.dispose();
  });
});
