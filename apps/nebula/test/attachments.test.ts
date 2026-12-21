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
  ATTACHMENT_TEXT_LIMIT, attachmentKind, attachmentText, chatCompletionsMessages, picturePart, promptAttachments, withPictureBytes,
} from '../src/attachments';
import { toMessagesRequest } from '../src/messages-api';
import type { ChatMessage, SentMessage } from '../src/codegen-loop';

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
    expect(out.pictures, 'the pictures sent').toEqual([{ type: 'image', fileId: 'f-photo-d', mediaType: 'image/webp' }]);
    expect(out.lines, 'the logged lines').toEqual([
      'spec.md (text/markdown, id f-spec): text',
      'photo.png (image/png, id f-photo): picture',
      `Attached notes.docx (${DOCX}, id f-notes): you cannot read this kind of file. Ask for it as Markdown or text.`,
    ]);
  });
});

describe('a picture in a model request', () => {
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const stored: ChatMessage[] = [
    { role: 'system', content: 'You are Studio.' },
    { role: 'user', content: [{ type: 'text', text: 'What is drawn?' }, { type: 'image', mediaType: 'image/png', fileId: 'f1' }] },
  ];

  it('reads each stored picture\'s bytes in, and leaves a message with none as it is', async () => {
    const reads: string[] = [];
    const sent = await withPictureBytes(stored, async (id) => { reads.push(id); return bytes; });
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
