/**
 * An app whose turns run a scripted model through the real loop, for a test of what a tool answers
 * or refuses. The Client, the posts, the commit hook, and the Galaxy's own file system and git are
 * real.
 */
import { env, runInDurableObject } from 'cloudflare:test';
import type { GitCliResult } from '@cloudflare/computer/git';
import { expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS, DEFAULT_CHAT_ID, MESSAGES_NODE_ID, messagesOf } from '@lumenize/nebula';
import type { _File } from '@lumenize/resources';
import { createInvitedClient, universeAdminClient, turnCallsSaying } from '../../test-helpers';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

export type GitResult = GitCliResult;
export type ToolCall = { name: string; args?: unknown; result?: unknown; error?: string };
/** A tool the scripted model calls, and its arguments. */
export type Call = [name: string, args: object];

/** Store `bytes` as a file that a post in Studio's chat can hold. */
export const uploader = (client: StudioClientTest) => (bytes: Uint8Array | string, name: string, type: string): Promise<_File> =>
  client.resources.files.upload(new File([bytes as BlobPart], name, { type }), { nodeId: MESSAGES_NODE_ID });

/** One model round that makes `calls`. */
const round = (calls: Call[]) => ({
  choices: [{ message: { content: '', reasoning_content: '', tool_calls: calls.map(([name, args]) => (
    { id: crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } })) } }],
});

/** An owner of a fresh app with Studio open. */
export async function scriptedApp() {
  const scope = `scripted-${crypto.randomUUID().slice(0, 8)}.app`;
  const { client } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, `owner-${crypto.randomUUID().slice(0, 8)}@example.com`, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  const probe = (remote: (g: any) => unknown): Promise<any> =>
    client.lmz.callAsync('GALAXY', scope, remote(client.ctn<GalaxyTest>()) as never);
  // Past the tools' own checks: a test's setup, and what it reads afterward.
  const inside = <T>(fn: (galaxy: any) => Promise<T>): Promise<T> =>
    (runInDurableObject as any)(env.GALAXY.getByName(scope), fn);
  const chat = client.resources.subscribeCurrent(messagesOf(DEFAULT_CHAT_ID));
  await chat.ready;
  const turnBy = async (poster: Pick<StudioClientTest, 'postUserMessage'>, ...rounds: Call[][]): Promise<ToolCall[]> => {
    const message = `done ${crypto.randomUUID()}`;
    await probe((g) => g.seedChatScriptForTest([...rounds.map(round), round([['mark_complete', { message }]])]));
    await poster.postUserMessage('Go.');
    return (await turnCallsSaying(client, scope, () => chat.resourceIds!, message, 30_000) as ToolCall[]).slice(0, -1);
  };
  return {
    scope, client, probe, inside,
    /** Post, and answer the calls of the turn it starts: one scripted round per entry of `rounds`. */
    turn: (...rounds: Call[][]): Promise<ToolCall[]> => turnBy(client, ...rounds),
    /** {@link turn}, on a post of `poster`'s. */
    turnBy,
    exists: (path: string): Promise<boolean> => inside((g) => g.workspaceFs().lstat(path).then(() => true, () => false)),
    read: (path: string): Promise<string> => inside((g) => g.workspaceFs().readFile(path, 'utf8')),
    /** Write a file at an absolute path, its folders made, as a clone would leave it. */
    put: (path: string, content: string | Uint8Array): Promise<void> => inside(async (g) => {
      await g.workspaceFs().mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
      await g.workspaceFs().writeFile(path, content);
    }),
    /** Run a git command in an absolute folder. */
    raw: (cwd: string, ...argv: string[]): Promise<GitResult> => inside(async (g) => {
      const { stdout, stderr, exitCode } = await g.workspaceGit().cli({ argv, cwd });
      return { stdout, stderr, exitCode };
    }),
    head: (): Promise<{ oid: string; author: string; committer: string }> => probe((g) => g.headCommitForTest()),
    dispose: () => { chat[Symbol.dispose](); client[Symbol.dispose](); },
  };
}

/** A collaborator of `app`'s, with Studio open. */
export async function collaboratorOf({ scope, probe }: Awaited<ReturnType<typeof scriptedApp>>) {
  const email = `austen-${crypto.randomUUID().slice(0, 8)}@example.com`;
  expect(await probe((g) => g.resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email, grants: COLLABORATOR_GRANTS }]))).toEqual({ accepted: 1, errors: [] });
  const { client, payload } = await createInvitedClient(StudioClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION);
  expect(payload.access?.scopeAdmin).toBeFalsy();
  await vi.waitFor(async () => expect(await probe((g) => g.grantsForTest(payload.sub))).toEqual(expect.arrayContaining([{ nodeId: MESSAGES_NODE_ID, permission: 'write' }])));
  return { client, sub: payload.sub };
}

/** A one-pixel PNG. */
export const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

/** One part of a message as the default lane sends it. */
export type Part = { type: string; text?: string; image_url?: { url: string } };
/** The pictures a sent message holds, each as its data address. */
export const images = (content: string | Part[]): string[] =>
  typeof content === 'string' ? [] : content.flatMap((p) => (p.type === 'image_url' && p.image_url ? [p.image_url.url] : []));
