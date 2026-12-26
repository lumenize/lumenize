/**
 * The chat HISTORY in the prompt (`.claude/rules/studio-guidance.md`): an append-only
 * bundle projected from the chat's own ordered query — per message its speaker (`agent`,
 * or `human N` in first-appearance order), its `content`, and beside a reply the manifest of
 * what that turn changed, from its `TurnSummary` — never the turn's calls or reasoning, which
 * live on its rounds (whole files ride the calls' args). Driven through the REAL commit path on
 * the baseline test app, whose scripted model captures every prompt it is handed
 * (`takeSeenMessagesForTest`).
 *
 *  - H-f  turn N+1 carries turn N's request text, speaker label, the agent's content and
 *         its appliedPaths; a turn that wrote 400 lines and a turn that wrote nothing yield
 *         bundles identical apart from the `applied=` entry — no calls, no reasoning.
 *  - H-g  the triggering message is never in the history; the request bundle carries it once.
 *  - H-h  turn one emits no history bundle.
 *  - H-i  two messages posted during one generation, then a third turn: the skipped
 *         message rides the history with no reply after it.
 *  - a `TurnSummary` a collaborator writes among the posts is in no prompt.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, MESSAGES_NODE_ID } from '@lumenize/nebula';
import { HISTORY_HEADER } from '../../../src/codegen-loop';
import { universeAdminClient, replyTo } from '../../test-helpers';
import { StudioClientTest } from './index';
import { scriptedApp, collaboratorOf } from './scripted-app';

const uniqueScope = () => `hb-${crypto.randomUUID().slice(0, 8)}.app`;
/** One text-only model round (→ the loop's `no-tool-calls` stop; the text is the reply). */
const round = (content: string) => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: [] } }] });
/** A round that writes `src/App.vue` with `content`, then one that marks complete. */
const writeThenComplete = (content: string) => [
  { choices: [{ message: { content: '', reasoning_content: 'thinking hard', tool_calls: [
    { id: 'w1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content }) } },
  ] } }] },
  { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
    { id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Wrote the wishlist.' }) } },
  ] } }] },
];
const FOUR_HUNDRED_LINES = Array.from({ length: 400 }, (_, i) => `<!-- line ${i} of a long App.vue -->`).join('\n');

async function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
}
async function seed(client: StudioClientTest, scope: string, script: unknown[]) {
  client.callGalaxySeedChatScript(scope, script);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  expect(client.lastError).toBeUndefined();
}
/** Drop every prompt captured so far, so the next read is the next turn's. */
async function drain(client: StudioClientTest, scope: string): Promise<void> {
  client.callGalaxyTakeSeenMessages(scope);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
}
/** Drain, post, then wait for the agent's durable reply to it. */
async function postAndWait(client: StudioClientTest, scope: string, text: string): Promise<string> {
  await drain(client, scope);
  const id = await client.postUserMessage(text);
  await replyTo(client, id);
  return id;
}
/** The system layer (`messages[0]`) and the request (`messages[1]`) of the LAST turn's first round. */
async function lastTurnPrompt(client: StudioClientTest, scope: string): Promise<{ system: string; request: string }> {
  client.callGalaxyTakeSeenMessages(scope);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  const calls = client.lastResult as Array<Array<{ role: string; content: string }>>;
  expect(calls.length).toBeGreaterThan(0);
  const first = calls[0]!;
  return { system: first[0]!.content, request: first[1]!.content };
}
/** The history bundle alone, out of a system layer: from its header to the layer's end. */
const historyOf = (system: string): string | undefined => {
  const at = system.indexOf(HISTORY_HEADER);
  return at < 0 ? undefined : system.slice(at).trimEnd();
};

describe('the chat history in the prompt', () => {
  it('H-h + H-g + H-f: turn one carries no history; turn two carries turn one — request, label, reply, applied — and never the trigger', async () => {
    const scope = uniqueScope();
    const { client } = await devClient(scope);

    await seed(client, scope, writeThenComplete(FOUR_HUNDRED_LINES));
    const m1 = await postAndWait(client, scope, 'Build me a wishlist app.');
    const t1 = await lastTurnPrompt(client, scope);
    // (h) turn one: no history bundle at all — omitted, not rendered empty.
    expect(historyOf(t1.system)).toBeUndefined();
    expect(t1.request).toContain('User request (human 1): Build me a wishlist app.');

    await seed(client, scope, [round('Sure — what else?')]);
    await postAndWait(client, scope, 'Now add a remove button.');
    const t2 = await lastTurnPrompt(client, scope);
    const history = historyOf(t2.system);
    expect(history).toBeDefined();
    // (f) turn one's request text, its speaker label and its post's id, then the agent's
    // content, the post it answers and its appliedPaths. The agent is labelled as itself.
    // Mutations: drop the post id from a person's entry → the first line reds; label every
    // speaker by its sub → the agent reads `human 2` and the second line reds.
    expect(history).toContain(`- human 1 (post ${m1}): Build me a wishlist app.`);
    expect(history).toContain(`- agent (answers ${m1}): Wrote the wishlist. [stop=complete rounds=2 applied=src/App.vue sourceCommit=`);
    expect(history).toMatch(/sourceCommit=[0-9a-f]{40}\]$/);
    // The history is the system layer's LAST bundle: nothing lists which posts can be acted on,
    // since every waiting post can. Mutation: append a block of held posts after the history →
    // the layer no longer ends with the history's last line.
    expect(t2.system.endsWith(history!)).toBe(true);
    // Never the tool calls' args (400 lines of App.vue), and never the model's reasoning.
    expect(t2.system).not.toContain('line 7 of a long App.vue');
    expect(t2.system).not.toContain('thinking hard');
    // (g) the triggering message is not in the history, and the request bundle carries it once.
    expect(history).not.toContain('Now add a remove button.');
    expect(t2.request.split('Now add a remove button.').length - 1).toBe(1);
    expect(t2.request).toContain('User request (human 1): Now add a remove button.');

    client[Symbol.dispose]();
  });

  it('H-f: a turn that wrote 400 lines and a turn that wrote nothing yield history bundles identical apart from the applied entry', async () => {
    // Two Galaxies, same conversation; only turn one's tool use differs. Mutation: carry the
    // turn's calls, read from its rounds, in the projection → bundle A carries 400 lines and
    // the diff is not one entry → red. Drop the speaker → the owner's line and a peer's aside are one string.
    const [a, b] = [uniqueScope(), uniqueScope()];
    const bundles: string[] = [];
    for (const [scope, script] of [[a, writeThenComplete(FOUR_HUNDRED_LINES)], [b, [round('Wrote the wishlist.')]]] as const) {
      const { client } = await devClient(scope);
      await seed(client, scope, [...script]);
      await postAndWait(client, scope, 'Build me a wishlist app.');
      await seed(client, scope, [round('ok')]);
      await postAndWait(client, scope, 'And then?');
      const { system } = await lastTurnPrompt(client, scope);
      bundles.push(historyOf(system)!);
      client[Symbol.dispose]();
    }
    const [withWrite, withoutWrite] = bundles;
    expect(withWrite).not.toBe(withoutWrite);
    // Strip the manifest bracket and each post's id from both: what remains is identical —
    // the speakers, the texts, the order — so the 400 lines never entered the bundle.
    const stripManifest = (s: string) => s.replace(/ \[stop=[^\]]*\]/g, '').replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'ID');
    expect(stripManifest(withWrite)).toBe(stripManifest(withoutWrite));
    expect(withWrite).toMatch(/applied=src\/App\.vue/);
    expect(withoutWrite).not.toMatch(/applied=/);
    expect(withWrite.length).toBeLessThan(800); // a few hundred bytes a turn, not four hundred lines
  });

  it('H-i: two messages posted during one generation, then a third turn — the waiting message rides the history with no reply after it', async () => {
    const scope = uniqueScope();
    const { client } = await devClient(scope);

    // A slow first generation spanning both commits: m2 lands while m1's turn runs, and waits.
    // The decision that follows each turn finds the script spent, so its model call fails and
    // it posts nothing: m2 stays unanswered throughout.
    await seed(client, scope, [{ __delayMs: 1500 }, round('reply to the first')]);
    const m1 = await client.postUserMessage('first');
    const m2 = await client.postUserMessage('second, during the generation');
    await replyTo(client, m1);
    // The third turn's history: m1, its reply, then m2 — and NOTHING after m2 (the third
    // message is the trigger and is excluded). Mutation: project only replied-to pairs →
    // m2 vanishes → red.
    await seed(client, scope, [round('third reply')]);
    await postAndWait(client, scope, 'third');
    const { system } = await lastTurnPrompt(client, scope);
    const history = historyOf(system)!;
    const lines = history.split('\n').slice(1); // drop the header
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(`- human 1 (post ${m1}): first`);
    expect(lines[1]).toMatch(/^- agent \(answers [0-9a-f-]{36}\): reply to the first \[stop=no-tool-calls rounds=1 sourceCommit=[0-9a-f]{40}\]$/);
    expect(lines[2]).toBe(`- human 1 (post ${m2}): second, during the generation`);

    client[Symbol.dispose]();
  });

  // A collaborator's `write` sits at `messages`, where any type of the chat's ontology may be
  // created, so Austen can store a `TurnSummary` naming the agent's reply there.
  // Mutation: read the summaries with no `nodeId` → Austen's `applied=src/stolen.vue` is in the prompt.
  it('a TurnSummary a collaborator writes among the posts, naming the agent\'s reply, is not in the next turn\'s prompt', async () => {
    const app = await scriptedApp();
    const austen = await collaboratorOf(app);
    await seed(app.client, app.scope, [round('Here is what I think.')]);
    const first = await postAndWait(app.client, app.scope, 'What do you think?');
    const { id: replyId } = await replyTo(app.client, first);
    const forged = await austen.client.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'TurnSummary', nodeId: MESSAGES_NODE_ID, value: {
        message: replyId, model: 'forged', rounds: 9, stop: 'complete', appliedPaths: ['src/stolen.vue'],
      } },
    });
    // The control: it is stored, so its absence below is the read's doing.
    expect(forged.kind).toBe('committed');

    await seed(app.client, app.scope, [round('ok')]);
    await postAndWait(app.client, app.scope, 'And now?');
    const { system } = await lastTurnPrompt(app.client, app.scope);
    expect(historyOf(system)).toContain(`- agent (answers ${first}): Here is what I think. [stop=no-tool-calls rounds=1`);
    expect(system).not.toContain('src/stolen.vue');
    austen.client[Symbol.dispose]();
    app.dispose();
  });
});
