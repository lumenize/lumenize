/**
 * The agent of an app inviting a person: what its turn does while the Registry has not answered,
 * and what the model reads of each answer.
 *
 * vitest-plugin with the model scripted, and the answer to an invite kept until the test hands it
 * over. No running system can be asked for a restart between an invite and its answer, for a
 * Registry that fails or for one that never answers. The invites are real, and the `/live` scenario
 * `app-agent-sees-and-invites` drives the mail and the real model.
 */
import { describe, it, expect } from 'vitest';
import { CHAT_LABEL, ORG_TREE_QUERY, type OrgNodeValue } from '@lumenize/resources';
import type { InviteSummary } from '@lumenize/mesh/auth';
import { scriptedStar, watchLogs } from './scripted-star';
import type { ModelStep } from './index';

const { logged, untilHeld, untilLogged } = watchLogs();
// The answer is another object's round trip, which can take longer than `poll`'s 1 s on a busy machine.
const REGISTRY_ANSWERS = { timeout: 15_000 };
const untilWaiting = (count = 1): Promise<void> => untilLogged('nebula.Star.turn', 'turn waits for an answer', count);

/** {@link scriptedStar}, with Sally in a chat of her own and an address nobody has. */
async function alone() {
  const app = await scriptedStar();
  const orgTree = async () => (await app.jennifer.client.resources.queryCurrent(ORG_TREE_QUERY)).snapshots
    .map(({ resourceId, value }) => ({ id: resourceId, ...(value as unknown as OrgNodeValue) }));
  return {
    ...app, orgTree,
    chat: await app.sally.client.chats.open([]),
    sue: `sue-${crypto.randomUUID().slice(0, 8)}@example.com`,
    chats: async () => (await orgTree()).filter(({ label }) => label === CHAT_LABEL),
    invite: (...emails: string[]): ModelStep[] => emails.map((email) => ({ tool: 'invite', args: { email } })),
  };
}

describe('an invite by the agent', { timeout: 60_000 }, () => {
  // MUTATIONS: wait for the answer in memory, and the restart loses the turn. Run the turn again as
  // it is taken up, and a call that waits is told it was cut off. Keep the wait once its answer is
  // in, and a restart after that waits again. Drop the Profile that the answer names, and the page
  // has no name for her.
  it('goes on with its answer after a restart, and opens one chat for the person it names', async () => {
    const app = await alone();
    await app.star().keepInvitesForTest();
    await app.script(app.invite(app.sue));
    const post = await app.post(app.sally, app.chat, `add my sister, ${app.sue}`);
    await untilWaiting();
    await app.restart();
    // The Registry's answer comes on its own, before the restart or after it.
    await expect.poll(async () => (await app.star().keptInvitesForTest()).length, REGISTRY_ANSWERS).toBe(1);
    const kept = await app.star().keptInvitesForTest();
    const { sub, profileId, outcome } = kept[0]!.answer.results[0]!;
    expect(outcome).toBe('invited');
    expect((await app.requests()).length).toBe(1);
    const before = (await app.chats()).length;

    await app.script([{ hold: true }, { text: 'Never said.' }]);
    await app.star().deliverInviteForTest();
    await untilHeld();
    await app.script([{ tool: 'open_chat', args: { people: [sub], text: 'Sally invited her sister.' } }], [{ text: 'Done.' }]);
    await app.restart();
    expect((await app.reply(app.chat, post)).value.content).toBe('Done.');
    const [invited, opened] = (await app.rounds()).flatMap(({ calls }) => calls);
    expect(invited).toMatchObject({ result: { sub, outcome: 'invited' }, claims: { sub: app.sally.sub, act: { sub: app.agent } }, messageSnapshot: { id: post } });
    expect(invited!.error).toBeUndefined();
    const chats = await app.chats();
    expect(chats.length).toBe(before + 1);
    const { grants } = chats.find(({ id }) => id === (opened!.result as { opened: string }).opened)!;
    expect(grants[sub]).toMatchObject({ permission: 'write', profileId });
    expect(grants[app.sally.sub]).toMatchObject({ permission: 'write', profileId: app.sally.profileId });
    expect((await app.postsOn((opened!.result as { opened: string }).opened)).map(({ value }) => value.content)).toEqual(['Sally invited her sister.']);
    app.dispose();
  });

  // MUTATIONS: hand the first answer to every call of the round. Read "already a member" as a
  // failure. Grant to her without the Profile that her invite named.
  it('waits for each of two in one round, and names the sub that a member already has', async () => {
    const app = await alone();
    await app.script(app.invite(app.sam.email, app.sue), [{ text: 'Sam is here already.' }]);
    const { said, calls } = await app.ask(app.sally, app.chat, 'add Sam and my sister');
    expect(said).toBe('Sam is here already.');
    expect(calls.map(({ result }) => result)).toEqual([{ sub: app.sam.sub, outcome: 'already-member' }, { sub: expect.any(String), outcome: 'invited' }]);
    expect((calls[1]!.result as { sub: string }).sub).not.toBe(app.sam.sub);
    // What the model read of them, each beside the call it answers.
    const [, second] = await app.requests();
    expect(second!.filter(({ role }) => role === 'tool').map(({ content }) => JSON.parse(content))).toEqual(calls.map(({ result }) => result));

    // A grant is the first thing in the orgTree to name her, and it holds the Profile the invite named.
    const { sub } = calls[1]!.result as { sub: string };
    await app.script([{ tool: 'grant', args: { nodeId: app.lists, sub, permission: 'read' } }], [{ text: 'Shared.' }]);
    const jennifers = await app.jennifer.client.chats.open([]);
    expect((await app.ask(app.jennifer, jennifers, 'let Sally\'s sister see the lists')).said).toBe('Shared.');
    expect((await app.orgTree()).find(({ id }) => id === app.lists)!.grants[sub]).toEqual({ permission: 'read', profileId: expect.any(String) });
    app.dispose();
  });

  // MUTATIONS: take an Error for an answer. Read an answer with an entry in `errors` as an invite made.
  it('reads as an error where the Registry failed, and where it refused the address', async () => {
    const app = await alone();
    const before = (await app.chats()).length;
    await app.star().keepInvitesForTest();
    const refused: InviteSummary = { results: [], errors: [{ email: app.sue, error: 'That is no address' }] };
    for (const [i, [instead, error]] of ([[new Error('The Registry is out'), 'The Registry is out'], [refused, 'That is no address']] as const).entries()) {
      await app.script(app.invite(app.sue), [{ text: 'I couldn\'t invite her.' }]);
      const asked = app.ask(app.sally, app.chat, 'add my sister');
      await untilWaiting(i + 1);
      await expect.poll(async () => (await app.star().keptInvitesForTest()).length, REGISTRY_ANSWERS).toBe(1);
      await app.star().deliverInviteForTest(instead);
      const { said, calls: [call, ...more] } = await asked;
      expect(said).toBe('I couldn\'t invite her.');
      expect([call!.error, call!.result, more]).toEqual([error, undefined, []]);
    }
    expect((await app.chats()).length).toBe(before);
    app.dispose();
  });

  // MUTATIONS: set no limit, and neither post is ever answered. Set none as the Star starts. Take
  // an answer that comes after the limit for the call that waits now.
  it.each([['', false], [', and the Star restarted meanwhile', true]])('goes on once its time is up, where no answer came%s', async (_, restarts) => {
    const app = await alone();
    await app.star().keepInvitesForTest();
    await app.star().setWaitForTest(restarts ? 60_000 : 1_500);
    await app.script(app.invite(app.sue));
    const first = await app.post(app.sally, app.chat, 'add my sister');
    await untilWaiting();
    const next = await app.post(app.sally, app.chat, 'and what is on the list?');
    await app.script([{ text: 'I heard nothing back. The list has milk.' }], app.invite(app.sue), [{ text: 'She is in.' }]);
    if (restarts) {
      await app.star().setWaitForTest(1_500);
      await app.restart();
    }
    // The post that came while it waited is before the model as the turn goes on.
    expect((await app.reply(app.chat, first)).value).toEqual({ content: 'I heard nothing back. The list has milk.', answers: [first, next] });
    expect((await app.rounds()).flatMap(({ calls }) => calls)[0]!.error).toMatch(/nobody knows whether the invite was sent/);

    // A later turn waits for an invite of its own when the first one's answer comes.
    await app.star().setWaitForTest(60_000);
    const later = await app.post(app.sally, app.chat, 'try my sister again');
    await untilWaiting(2);
    await expect.poll(async () => (await app.star().keptInvitesForTest()).length, REGISTRY_ANSWERS).toBe(2);
    await app.star().deliverInviteForTest();
    await untilLogged('nebula.Star.turn', 'an answer came after its turn had gone on');
    expect((await app.record(app.chat))?.turn?.waiting).toBeDefined();
    await app.star().deliverInviteForTest();
    expect((await app.reply(app.chat, later)).value.content).toBe('She is in.');
    expect(logged('nebula.Star.turn', 'turn went on').length).toBe(2);
    app.dispose();
  });
});
