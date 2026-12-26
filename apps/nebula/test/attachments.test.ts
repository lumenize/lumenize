/**
 * What the model is sent of an attached file, and the two request shapes a picture takes. Pure, so
 * this is its tier: a kind read off a type, a prompt block, and two mappings. The `/live` scenario
 * `model-sees-a-file` is what shows a real model reads each of them; this pins the cases a run reaches
 * only sometimes, such as a file with no type, a picture with a display copy, and a text file past
 * the bound.
 */
import { describe, it, expect, expectTypeOf } from 'vitest';
import type { _File } from '@lumenize/resources';
import {
  ATTACHMENT_PICTURE_LIMIT, ATTACHMENT_TEXT_LIMIT, attachmentKind, attachmentText, chatCompletionsMessages, picturePart, promptAttachments, TURN_PICTURE_LIMIT, withPictureBytes,
} from '../src/attachments';
import { toMessagesRequest } from '../src/messages-api';
import { DEFAULT_LOOP_CONFIG, rebuildTurn } from '../src/codegen-loop';
import type { ChatMessage, SentMessage } from '../src/codegen-loop';
import type { StoredRound } from '../src/model-reply';

const file = (over: Partial<_File>): _File => ({ id: 'f1', name: 'x', type: '', size: 1, ...over });
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('how the model reads an attached file', () => {
  it('reads each picture type as a picture, text and SVG as text, and the rest not at all', () => {
    // Mutation: drop `TEXT_TYPES` → the SVG reads as unreadable.
    expect(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/markdown', 'text/plain', 'image/svg+xml', 'application/json', DOCX, 'application/pdf', 'image/heic']
      .map((type) => attachmentKind({ name: 'f', type })), 'each type\'s kind')
      .toEqual(['picture', 'picture', 'picture', 'picture', 'text', 'text', 'text', 'text', 'unreadable', 'unreadable', 'unreadable']);
  });

  it('reads a file with no type by its name', () => {
    // Mutation: drop the extension check → a typeless `.md` reads as unreadable.
    expect([attachmentKind({ name: 'spec.md', type: '' }), attachmentKind({ name: 'blob', type: '' })], 'a typeless file\'s kind').toEqual(['text', 'unreadable']);
  });

  it('cuts a text file past the bound and says so', () => {
    const long = new TextEncoder().encode('a'.repeat(ATTACHMENT_TEXT_LIMIT + 10));
    const text = attachmentText(long);
    // Mutation: return the whole decode → the text runs past the bound with no note.
    expect(text.startsWith('a'.repeat(ATTACHMENT_TEXT_LIMIT) + '\n[cut at'), 'the text is cut with a note').toBe(true);
    expect(text.length).toBeLessThan(ATTACHMENT_TEXT_LIMIT + 120);
  });

  it('reads no more of a long text file than it sends', async () => {
    const asked: Array<number | undefined> = [];
    const read = async (_id: string, first?: number) => { asked.push(first); return new Uint8Array(first ?? 1); };
    await promptAttachments([file({ type: 'text/plain' }), file({ type: 'text/plain', size: ATTACHMENT_TEXT_LIMIT * 3 })], read);
    // Mutation: ask for the whole file each time → both are `undefined`.
    expect(asked).toEqual([undefined, ATTACHMENT_TEXT_LIMIT + 1]);
  });
});

describe('a post\'s files in its turn\'s prompt', () => {
  it('holds the text, names the picture by its display copy, and names an unreadable file', async () => {
    const spec = file({ id: 'f-spec', name: 'spec.md', type: 'text/markdown' });
    const photo = file({ id: 'f-photo', name: 'photo.png', type: 'image/png', display: { id: 'f-photo-d', type: 'image/webp', size: 1 } });
    const notes = file({ id: 'f-notes', name: 'notes.docx', type: DOCX });
    const read = async (id: string) => new TextEncoder().encode(id === 'f-spec' ? 'Has ``` three ticks' : '');
    const out = await promptAttachments([spec, photo, notes], read);
    // Mutation: drop `fenced` → the spec's own backticks close the block.
    expect(out.text, 'the prompt block').toBe([
      'Files attached to this request:',
      '- spec.md (text/markdown, id f-spec), whose text is:\n````\nHas ``` three ticks\n````',
      '- photo.png (image/png, id f-photo): picture 1 after this text',
      `- Attached notes.docx (${DOCX}, id f-notes): you cannot read this kind of file. Ask for it as Markdown or text.`,
    ].join('\n'));
    // Mutation: make `shownPicture` ignore `display` → the original is sent.
    expect(out.pictures, 'the pictures sent').toEqual([{ type: 'image', fileId: 'f-photo-d', mediaType: 'image/webp', bytes: 1 }]);
    expect(out.lines, 'the logged lines').toEqual([
      'spec.md (text/markdown, id f-spec): text',
      'photo.png (image/png, id f-photo): picture',
      `Attached notes.docx (${DOCX}, id f-notes): you cannot read this kind of file. Ask for it as Markdown or text.`,
    ]);
  });
});

describe('a picture past the bound', () => {
  it('is a line when it has no display copy, and its display copy is shown when it has one', async () => {
    const gif = file({ id: 'f-gif', name: 'big.gif', type: 'image/gif', size: ATTACHMENT_PICTURE_LIMIT + 1 });
    const photo = file({ id: 'f-photo', name: 'photo.jpg', type: 'image/jpeg', size: 20 * 1024 * 1024, display: { id: 'f-small', type: 'image/jpeg', size: 300_000 } });
    // Mutation: drop the size check → the GIF is sent as a picture.
    const built = await promptAttachments([gif, photo], async () => new Uint8Array());
    expect(built.lines, 'the lines past the bound').toEqual([
      'Attached big.gif (image/gif, id f-gif): this picture is too large to show you. Ask for a smaller copy, such as a JPEG under 3.75 MiB.',
      'photo.jpg (image/jpeg, id f-photo): picture',
    ]);
    // Mutation: measure the original in place of what is shown → the photo becomes a line.
    expect(built.pictures, 'the display copy shown').toEqual([{ type: 'image', mediaType: 'image/jpeg', fileId: 'f-small', bytes: 300_000 }]);
  });

  it('is a line once the post\'s pictures before it leave no room in the turn, and one that fits is still shown', async () => {
    const pictures = [1, 2, 3, 4].map((n) => file({ id: `f${n}`, name: `${n}.png`, type: 'image/png', size: ATTACHMENT_PICTURE_LIMIT }));
    // Mutation: never add a shown picture's bytes → the fourth is sent, and the request is refused.
    const built = await promptAttachments([...pictures, file({ id: 'f5', name: '5.png', type: 'image/png' })], async () => new Uint8Array());
    expect(built.pictures.map((p) => 'fileId' in p && p.fileId), 'the pictures sent').toEqual(['f1', 'f2', 'f3', 'f5']);
    expect(built.lines[3], 'the fourth\'s line').toBe(`Attached 4.png (image/png, id f4): this picture is ${ATTACHMENT_PICTURE_LIMIT} bytes, and the pictures of this turn already come to ${3 * ATTACHMENT_PICTURE_LIMIT} of the ${TURN_PICTURE_LIMIT} bytes one turn may be shown. Work from those you have seen, and say which you have not: a later turn can open them.`);
    expect(built.text).toContain('- 5.png (image/png, id f5): picture 4 after this text');
  });
});

describe('a text file whose bytes cannot be read', () => {
  it('gets a line in the prompt, and the prompt is still built', async () => {
    const spec = file({ id: 'f-spec', name: 'spec.md', type: 'text/markdown' });
    // Mutation: let the read's rejection through → the prompt is never built.
    const built = await promptAttachments([spec], async () => { throw new Error('no stored file'); });
    expect(built.lines, 'the unread line').toEqual(['Attached spec.md (text/markdown, id f-spec): its bytes could not be read.']);
    expect(built.text).toContain('its bytes could not be read');
  });
});

describe('a picture in a model request', () => {
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const stored: ChatMessage[] = [
    { role: 'system', content: 'You are Studio.' },
    { role: 'user', content: [{ type: 'text', text: 'What is drawn?' }, { type: 'image', mediaType: 'image/png', fileId: 'f1', bytes: 4 }] },
  ];

  it('reads each stored picture\'s bytes in, and leaves a message with none as it is', async () => {
    const reads: string[] = [];
    const sent = await withPictureBytes(stored, async (p) => { reads.push('fileId' in p ? p.fileId : p.oid); return bytes; });
    // Mutation: return the part unchanged → nothing is read.
    expect(reads, 'the bytes read').toEqual(['f1']);
    expect(sent[0]).toEqual(stored[0]);
    expect(sent[1]!.content, 'the picture read in').toEqual([{ type: 'text', text: 'What is drawn?' }, picturePart(bytes, 'image/png')]);
    expect(picturePart(bytes, 'image/png').data).toBe(btoa(String.fromCharCode(...bytes)));
  });

  it('is an image_url with a data address on the default lane, and an image block on the Messages lane', async () => {
    const sent = await withPictureBytes(stored, async () => bytes);
    const url = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
    expect(chatCompletionsMessages(sent)[1], 'the default lane\'s message').toEqual({
      role: 'user', content: [{ type: 'text', text: 'What is drawn?' }, { type: 'image_url', image_url: { url } }],
    });
    // Mutation: map a picture to nothing in `userBlocks` → the image block is gone.
    expect(toMessagesRequest(sent, []).messages, 'the Messages lane\'s blocks').toEqual([{ role: 'user', content: [
      { type: 'text', text: 'What is drawn?' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: btoa(String.fromCharCode(...bytes)) } },
    ] }]);
  });

  it('refuses, at type-check, a picture still kept by its id on either lane', () => {
    // A lane takes only a SentMessage, so a stored picture reaching one is a type error, which
    // `npm run type-check` reds. Mutation: widen either lane back to ChatMessage → this fails to compile.
    expectTypeOf(stored).not.toMatchTypeOf<SentMessage[]>();
    expectTypeOf(chatCompletionsMessages).parameter(0).toEqualTypeOf<SentMessage[]>();
    expectTypeOf(toMessagesRequest).parameter(0).toEqualTypeOf<SentMessage[]>();
  });
});

describe('a picture read in a round of several calls', () => {
  // The model reads several files in one round, as the tool contract asks. Both lanes refuse a user
  // message between the results answering one assistant message, so the picture comes after them.
  const call = (id: string, name: string, args: unknown) => ({ raw: { id, type: 'function', function: { name, arguments: JSON.stringify(args) } } });
  const round: StoredRound = { index: 1, text: '', calls: [
    { ...call('c1', 'read_attachment', { id: 'f1' }), result: { id: 'f1', name: 'dot.png', type: 'image/png', picture: { type: 'image', mediaType: 'image/png', fileId: 'f1', bytes: 1 } } },
    { ...call('c2', 'read_file', { path: 'src/App.vue' }), result: { path: 'src/App.vue', oid: 'o1' } },
  ] };

  it('puts every tool result first, then the picture, on both lanes', async () => {
    const { messages } = rebuildTurn({
      prompt: [{ role: 'user', content: 'Match the picture.' }], rounds: [round], interrupted: [],
      blobs: new Map([['o1', '<template />']]), config: DEFAULT_LOOP_CONFIG,
    });
    // Mutation: push the picture's user message where its tool result is → the order reds.
    expect(messages.map((m) => m.role), 'the rebuilt order').toEqual(['user', 'assistant', 'tool', 'tool', 'user']);
    const sent = await withPictureBytes(messages, async () => new Uint8Array([1]));
    expect(toMessagesRequest(sent, []).messages.at(-1)!.content.map((b) => b.type), 'the Messages lane\'s last turn')
      .toEqual(['tool_result', 'tool_result', 'text', 'image']);
    expect(chatCompletionsMessages(sent).map((m) => (m as { role: string }).role)).toEqual(['user', 'assistant', 'tool', 'tool', 'user']);
  });

  it('puts the picture before the next round, and after a round the turn ended in', () => {
    const rebuilt = (rounds: StoredRound[]) => rebuildTurn({
      prompt: [{ role: 'user', content: 'Match the picture.' }], rounds, interrupted: [],
      blobs: new Map([['o1', '<template />']]), config: DEFAULT_LOOP_CONFIG,
    }).messages.map((m) => m.role);
    // Mutation: hold the picture to the end of the turn → it lands after round 2's message.
    expect(rebuilt([round, { index: 2, text: 'It matches.', calls: [] }]), 'the picture before round 2')
      .toEqual(['user', 'assistant', 'tool', 'tool', 'user', 'assistant']);
    const ended: StoredRound = { ...round, calls: [...round.calls, { ...call('c3', 'mark_complete', { message: 'Done.' }), result: { ok: true } }] };
    // Mutation: drop the flush after the rounds → a picture in the round that ended the turn is lost.
    expect(rebuilt([ended]), 'the picture after a closing round').toEqual(['user', 'assistant', 'tool', 'tool', 'tool', 'user']);
  });
});
