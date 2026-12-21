/**
 * The model reads what a post was given: the turn that takes up a post gets its attachments in its
 * prompt, and `read_attachment` and `keep_attachment` open and copy one on a later round.
 *
 * Why this lane: which tool the real model calls, and with which id or path, cannot be asked of it,
 * so a refusal here could not fail against a running stack. These drive a real Client, real uploads
 * to the Galaxy's files route, a real Message and the real commit hook, with only the model scripted
 * (`GalaxyTest.seedChatScriptForTest`). `model-sees-a-file` runs the scene with the real model.
 * workerd has no `createImageBitmap`, so the picture here has no display copy.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, DEFAULT_CHAT_ID, MESSAGES_NODE_ID, messagesOf } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import type { Snapshot, _File } from '@lumenize/resources';
import { universeAdminClient, turnCallsOf } from '../../test-helpers';
import { ATTACHMENT_PICTURE_LIMIT } from '../../../src/attachments';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const uniqueScope = () => `att-${crypto.randomUUID().slice(0, 8)}.app`;

/** One model round that calls one tool. */
const call = (name: string, args: object) => ({
  choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
    { id: crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } },
  ] } }],
});

type ToolCall = { name: string; args?: Record<string, unknown>; result?: Record<string, unknown>; error?: string };
type Part = { type: string; text?: string; image_url?: { url: string } };
type Seen = Array<{ role: string; content: string | Part[] }>;

// A spec with a carriage return and a character past ASCII, so a copy that re-encodes or normalises
// the text is told apart from one that keeps the bytes.
const SPEC = '# Spec\r\n\r\nEvery entry keeps a quokkaberry — and a date.\n';
// A one-pixel PNG.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** An owner of a fresh app with Studio open, and the files `upload` stored for them. */
async function owner(scope: string) {
  const { client } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, `owner-${crypto.randomUUID().slice(0, 8)}@example.com`, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  const upload = (bytes: Uint8Array | string, name: string, type: string): Promise<_File> =>
    client.resources.files.upload(new File([bytes as BlobPart], name, { type }), { nodeId: MESSAGES_NODE_ID });
  return { client, upload };
}

/** The calls of the agent message whose content is `content`, once it has landed. */
async function callsOf(client: StudioClientTest, scope: string, ids: () => readonly string[], content: string): Promise<ToolCall[]> {
  let found: string | undefined;
  await vi.waitFor(async () => {
    for (const id of ids()) {
      const snap = await client.resources.read('Message', id) as Snapshot | null;
      if (snap && snap.meta.recordedClaims.sub === NEBULA_SUB && (snap.value as { content: string }).content === content) found = id;
    }
    expect(found).toBeDefined();
  }, { timeout: 20_000, interval: 250 });
  return await turnCallsOf(client, scope, found!) as ToolCall[];
}

const textOf = (content: string | Part[]): string =>
  typeof content === 'string' ? content : content.map((p) => p.text ?? '').join('\n');
const images = (content: string | Part[]): string[] =>
  typeof content === 'string' ? [] : content.flatMap((p) => (p.type === 'image_url' && p.image_url ? [p.image_url.url] : []));

describe('the turn that takes up a post gets its attachments', () => {
  // Mutation: send the picture's name without its bytes → the request holds no image.
  // Mutation: send a text file's line without its text → the request holds no spec.
  // Mutation: send an unreadable file as nothing → its line is missing.
  it('a picture as an image, a Markdown file as its text, and a .docx as a line naming it unreadable', async () => {
    const scope = uniqueScope();
    const { client, upload } = await owner(scope);
    using chat = client.resources.subscribeCurrent(messagesOf(DEFAULT_CHAT_ID)); await chat.ready;
    const spec = await upload(SPEC, 'spec.md', 'text/markdown');
    const dot = await upload(PNG, 'dot.png', 'image/png');
    const docx = await upload('PK\u0003\u0004 not a real document', 'notes.docx', DOCX_TYPE);
    await client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().takeSeenMessagesForTest());
    await client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().seedChatScriptForTest([call('mark_complete', { message: 'Seen.' })]));
    await client.postUserMessage('Here are my files.', [spec, dot, docx]);
    await callsOf(client, scope, () => chat.resourceIds!, 'Seen.');

    const seen = await client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().takeSeenMessagesForTest()) as Seen[];
    const user = seen[0]!.find((m) => m.role === 'user')!;
    const text = textOf(user.content);
    expect(text).toContain('User request (human 1): Here are my files.');
    expect(text).toContain(`spec.md (text/markdown, id ${spec.id})`);
    expect(text, 'the prompt holds the spec\'s text').toContain(SPEC);
    expect(text, 'the prompt names the .docx unreadable').toContain(`Attached notes.docx (${DOCX_TYPE}, id ${docx.id}): you cannot read this kind of file. Ask for it as Markdown or text.`);
    expect(text).toContain(`dot.png (image/png, id ${dot.id})`);
    expect(images(user.content), 'the prompt\'s pictures').toEqual([`data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`]);
    client[Symbol.dispose]();
  });
});

describe('read_attachment and keep_attachment', () => {
  // Mutation: answer a picture as its name alone → the next request holds no image.
  // Mutation: have keep_attachment write the text decoded and encoded again with `\r\n` folded →
  //   the kept bytes differ.
  // Mutation: drop the kind check in keepAttachment → the picture and the .docx are kept.
  // Mutation: drop `assertModelPath` from keepAttachment → the `.nebula/` path is written.
  // Mutation: look the id up anywhere but this chat's posts → the other app's file opens.
  // Mutation: leave the attachments out of the history → the later turn's history names none.
  it('open and copy a post\'s file, and refuse a picture, a .docx, a refused path and another app\'s file', async () => {
    const scope = uniqueScope();
    const { client, upload } = await owner(scope);
    using chat = client.resources.subscribeCurrent(messagesOf(DEFAULT_CHAT_ID)); await chat.ready;
    const spec = await upload(SPEC, 'spec.md', 'text/markdown');
    const dot = await upload(PNG, 'dot.png', 'image/png');
    const docx = await upload('PK\u0003\u0004 not a real document', 'notes.docx', DOCX_TYPE);
    // A GIF one byte past the bound, which `upload` draws no display copy of.
    const big = await upload(new Uint8Array(ATTACHMENT_PICTURE_LIMIT + 1), 'big.gif', 'image/gif');
    // The first post's turn ends at once, so the second post's turn runs the tools on its own.
    await client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().seedChatScriptForTest([call('mark_complete', { message: 'Got them.' })]));
    await client.postUserMessage('Here are my files.', [spec, dot, docx, big]);
    await callsOf(client, scope, () => chat.resourceIds!, 'Got them.');
    // The other app's owner posts a file of their own, whose id this chat's tools must refuse.
    const otherScope = uniqueScope();
    const other = await owner(otherScope);
    const theirs = await other.upload('their notes', 'theirs.md', 'text/markdown');
    await other.client.lmz.callAsync('GALAXY', otherScope, other.client.ctn<GalaxyTest>().seedChatScriptForTest([call('mark_complete', { message: 'Theirs.' })]));
    await other.client.postUserMessage('Mine.', [theirs]);

    await client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().seedChatScriptForTest([
      call('read_attachment', { id: spec.id }),
      call('read_attachment', { id: dot.id }),
      call('read_attachment', { id: docx.id }),
      call('keep_attachment', { id: spec.id, path: 'docs/spec/requirements.md' }),
      call('keep_attachment', { id: dot.id, path: 'docs/spec/dot.png' }),
      call('keep_attachment', { id: docx.id, path: 'docs/spec/notes.docx' }),
      call('keep_attachment', { id: spec.id, path: '.nebula/spec.md' }),
      call('read_attachment', { id: theirs.id }),
      call('keep_attachment', { id: theirs.id, path: 'docs/spec/theirs.md' }),
      call('read_attachment', { id: big.id }),
      call('mark_complete', { message: 'Kept the spec.' }),
    ]));
    await client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().takeSeenMessagesForTest());
    await client.postUserMessage('Keep the spec.');
    const calls = await callsOf(client, scope, () => chat.resourceIds!, 'Kept the spec.');

    expect(calls[0]).toMatchObject({ name: 'read_attachment', result: { id: spec.id, name: 'spec.md', type: 'text/markdown' } });
    expect(calls[0]!.error).toBeUndefined();
    expect(calls[1], 'read_attachment of the picture').toMatchObject({ name: 'read_attachment', result: { id: dot.id, picture: { fileId: dot.id, mediaType: 'image/png' } } });
    expect(calls[2]!.error).toBe(`notes.docx (${DOCX_TYPE}, id ${docx.id}): you cannot read this kind of file. Ask for it as Markdown or text.`);
    expect(calls[3], 'keep_attachment of the spec').toMatchObject({ name: 'keep_attachment', result: { kept: 'docs/spec/requirements.md' } });
    expect(calls[4]!.error, 'keeping the picture').toBe('keep_attachment copies a text, Markdown or SVG file, and dot.png is a picture');
    expect(calls[5]!.error, 'keeping the .docx').toBe(`keep_attachment copies a text, Markdown or SVG file, and notes.docx is a file you cannot read`);
    expect(calls[6]!.error, 'keeping at a refused path').toMatch(/\.nebula/);
    expect(calls[7]!.error, 'reading another app\'s file').toBe(`no post in this chat holds the file ${theirs.id}`);
    expect(calls[8]!.error, 'keeping another app\'s file').toBe(`no post in this chat holds the file ${theirs.id}`);
    // Mutation: drop the size check in `openAttachment` → the GIF answers as a picture.
    expect(calls[9]!.error, 'reading a picture past the bound').toBe(`big.gif (image/gif, id ${big.id}): this picture is too large to show you. Ask for a smaller copy, such as a JPEG under 3.75 MiB.`);

    // The model read the spec's text in the tool's result, and saw the picture in the message after it.
    const seen = await client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().takeSeenMessagesForTest()) as Seen[];
    const last = seen.at(-1)!;
    // The later turn's history names the first post's files, and holds none of their bytes.
    const history = textOf(seen[0]!.find((m) => m.role === 'system')!.content);
    expect(history, 'the history\'s attachment line').toContain(`  - attached spec.md (text/markdown, id ${spec.id})`);
    expect(history).not.toContain('quokkaberry');
    // Mutation: leave the content out of the rebuilt tool result → the model never reads the spec.
    expect(last.some((m) => m.role === 'tool' && textOf(m.content).includes(JSON.stringify(SPEC).slice(1, -1))), 'the spec\'s text in the tool result').toBe(true);
    expect(last.flatMap((m) => images(m.content)), 'the picture after read_attachment').toEqual([`data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`]);

    const kept = await client.lmz.callAsync('GALAXY', scope, client.ctn<Galaxy>().readSource('docs/spec/requirements.md')) as string;
    expect(new TextEncoder().encode(kept), 'the kept bytes').toEqual(new TextEncoder().encode(SPEC));
    await expect(Promise.resolve(client.lmz.callAsync('GALAXY', scope, client.ctn<Galaxy>().readSource('docs/spec/dot.png')))).rejects.toThrow();
    client[Symbol.dispose](); other.client[Symbol.dispose]();
  });
});
