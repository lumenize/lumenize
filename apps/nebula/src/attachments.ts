/**
 * What the model is told of a file a person attached to a post: a picture as an image, a text file
 * as its text, and any other file as a line naming it unreadable. The turn that answers the post
 * gets each file this way, and `read_attachment` answers one the same way on a later turn.
 */
import { Buffer } from 'node:buffer';
import { InvalidArgumentError } from '@lumenize/mesh/client';
import type { _File } from '@lumenize/resources';
import { firstBytes } from './tool-output';
import type { ChatMessage, SentImagePart, SentMessage, StoredImagePart } from './model-reply';
import { asJson, fenced } from './prompt-text';

/** The picture types the model reads as an image. An SVG is not among them: it is text, and the model reads it as text. */
const MODEL_PICTURE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** The text types, beside every `text/` type, that the model reads as they are. */
const TEXT_TYPES = new Set(['image/svg+xml', 'application/json']);

/** The names a browser often sends with no type, read as text by their extension. */
const TEXT_EXTENSIONS = /\.(md|markdown|txt|svg|json|csv)$/i;

/**
 * The most bytes of a text file the model is handed in one piece. A file past it is cut there, with a
 * line that says so. A Markdown spec runs to a few KiB, and 64 KiB is about 16,000 tokens.
 */
export const ATTACHMENT_TEXT_LIMIT = 64 * 1024;

/**
 * The most bytes of a picture the model is shown. 3.75 MiB is 5 MB once base64-encoded, the
 * smallest per-image limit Claude's platforms document (Amazon Bedrock's), so a request carrying
 * one is not refused for it. A posted picture with a display copy is shown that copy, which `upload`
 * draws at most 1600 pixels on a side, so of those this bounds a GIF and a picture too small to get
 * one. A picture in a reference has no copy, so this bounds every one of them.
 */
export const ATTACHMENT_PICTURE_LIMIT = 3.75 * 1024 * 1024;

/**
 * The most bytes of pictures one turn is shown, its posts' and those it opens together, since every
 * request of a turn carries all of them. Workers AI refuses a request past 20 MiB, which ends the
 * turn (measured 2026-12-22, over REST and the deployed binding alike: 19.8 MiB passed, 20.1 was
 * refused). 12 MiB is 16 once base64-encoded, and the 4 left hold about as much text as the model's
 * window does.
 */
export const TURN_PICTURE_LIMIT = 12 * 1024 * 1024;

/** The bytes of the stored file `id`, or no more than the `first` of them. */
export type ReadFile = (id: string, first?: number) => Promise<Uint8Array>;

/** A file as the model's lines name it. One in a reference has a path for its name, and no id. */
export type NamedFile = Pick<_File, 'name' | 'type'> & { id?: string };

/** A file as a tool answers it: with its text, or with the picture that the model is shown. */
export type AttachmentRead = { file: NamedFile } & ({ text: string } | { picture: StoredImagePart });

/** How the model reads `file`: as a picture, as text, or not at all (a `.docx`, a PDF). */
export function attachmentKind(file: Pick<_File, 'name' | 'type'>): 'picture' | 'text' | 'unreadable' {
  if (MODEL_PICTURE_TYPES.has(file.type)) return 'picture';
  if (file.type.startsWith('text/') || TEXT_TYPES.has(file.type)) return 'text';
  if (file.type === '' && TEXT_EXTENSIONS.test(file.name)) return 'text';
  return 'unreadable';
}

/** The picture the model is shown of `file`: the display copy when it has one. */
export function shownPicture(file: _File): StoredImagePart & { fileId: string } {
  const shown = file.display ?? file;
  return { type: 'image', fileId: shown.id, mediaType: shown.type, bytes: shown.size };
}

/** `file` by name, type and id, as every line the model reads names it. The id is what the tools take. A
 *  page sends all of them with a post, and nothing checks them there. So the name and the id are in quotes,
 *  and only what looks like a type is shown of the type. */
export function attachmentLabel(file: NamedFile): string {
  return `${asJson(file.name)} (${/^[\w.+-]+\/[\w.+-]+/.exec(file.type)?.[0] ?? 'no type'}${file.id === undefined ? '' : `, id ${asJson(file.id)}`})`;
}

/** What the model is told of a picture past {@link ATTACHMENT_PICTURE_LIMIT}, and what to ask for instead. */
function tooLargeToShow(file: NamedFile): string {
  return `${attachmentLabel(file)}: this picture is too large to show you. Ask for a smaller copy, such as a JPEG under ${ATTACHMENT_PICTURE_LIMIT / (1024 * 1024)} MiB.`;
}

/** Why a picture of `bytes` is not shown to a turn already shown `shown` bytes of pictures, or
 *  `undefined` when it is within {@link TURN_PICTURE_LIMIT}. */
function pastTurnLimit(bytes: number, shown: number): string | undefined {
  if (shown + bytes <= TURN_PICTURE_LIMIT) return undefined;
  return `this picture is ${bytes} bytes, and the pictures of this turn already come to ${shown} of the ${TURN_PICTURE_LIMIT} bytes one turn may be shown. Work from those you have seen, and say which you have not: a later turn can open them.`;
}

/** Throw where a picture of `bytes`, named by `label`, would take a turn past what it may be shown. */
export function requireRoom(label: string, bytes: number, shown: number): void {
  const refused = pastTurnLimit(bytes, shown);
  if (refused !== undefined) throw new Error(`${label}: ${refused}`);
}

/** The size of every picture in `messages`, together. */
export function pictureBytesOf(messages: ChatMessage[]): number {
  return messages.flatMap(({ content }) => (typeof content === 'string' ? [] : content))
    .reduce((sum, part) => sum + ('bytes' in part ? part.bytes : 0), 0);
}

/** The picture that a tool's result shows the model, if it shows one. */
export function pictureIn(result: unknown): PictureOpened | undefined {
  const { file, picture } = (result ?? {}) as Partial<PictureOpened>;
  return file && picture?.type === 'image' ? { file, picture } : undefined;
}
type PictureOpened = Extract<AttachmentRead, { picture: unknown }>;

/** What the model is told of a file it cannot read, and what to ask for instead. */
function cannotRead(file: NamedFile): string {
  return `${attachmentLabel(file)}: you cannot read this kind of file. Ask for it as Markdown or text.`;
}

/** A text file's content for the model, cut at {@link ATTACHMENT_TEXT_LIMIT} with a line saying so.
 *  `bytes` may stop just past the limit, where the file runs on to `size`. */
export function attachmentText(bytes: Uint8Array, size = bytes.length): string {
  const head = firstBytes(bytes, ATTACHMENT_TEXT_LIMIT);
  return size <= ATTACHMENT_TEXT_LIMIT ? head : `${head}\n[cut at ${ATTACHMENT_TEXT_LIMIT} of ${size} bytes]`;
}

/**
 * A picture's bytes as an image part the model reads. It is the one place a picture becomes
 * something the model sees, whether it came from a post or from a reference.
 */
export function picturePart(bytes: Uint8Array, mediaType: string): SentImagePart {
  return { type: 'image', mediaType, data: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64') };
}

/**
 * `file` as the model reads it: its text, the picture it is shown, or `unreadable`, the line saying
 * why it cannot read the file. `read_attachment` and a turn's prompt both open a file here, so they
 * cannot differ.
 */
export async function openAttachment(
  file: _File, read: ReadFile,
): Promise<AttachmentRead | { file: NamedFile; unreadable: string }> {
  const named: NamedFile = { id: file.id, name: file.name, type: file.type };
  const kind = attachmentKind(file);
  if (kind === 'picture') {
    const picture = shownPicture(file);
    if (picture.bytes > ATTACHMENT_PICTURE_LIMIT) return { file: named, unreadable: tooLargeToShow(named) };
    return { file: named, picture };
  }
  if (kind === 'text') {
    const cut = file.size > ATTACHMENT_TEXT_LIMIT;
    return { file: named, text: attachmentText(await read(file.id, cut ? ATTACHMENT_TEXT_LIMIT + 1 : undefined), cut ? file.size : undefined) };
  }
  return { file: named, unreadable: cannotRead(named) };
}

/** `file` as `read_attachment` answers it, which refuses one the model cannot read. */
export async function readAttachment(file: _File, read: ReadFile): Promise<AttachmentRead> {
  const opened = await openAttachment(file, read);
  if ('unreadable' in opened) throw new InvalidArgumentError(opened.unreadable);
  return opened;
}

/** `text`, with the pictures it speaks of after it where there are any. */
export function withPictures(text: string, pictures: StoredImagePart[]): ChatMessage['content'] {
  return pictures.length > 0 ? [{ type: 'text', text }, ...pictures] : text;
}

/** What a tool's result says of a picture, which is no part of a result: a result is text. */
export const SHOWN_AFTER = 'as the picture in a message after the results';

/** The message a picture a tool opened rides in, sent after every result of its round: both lanes
 *  refuse a user message between the results that answer one message's calls. */
export function shownPictureMessage(label: string, picture: StoredImagePart): ChatMessage {
  return { role: 'user', content: withPictures(`The picture ${label}:`, [picture]) };
}

/**
 * Posts' attachments as a turn's prompt carries them: a block of text, the pictures after it,
 * and the lines its log records, which name each file and hold none of its content.
 * `read` answers the bytes of a text file, and `shown` is the size of the pictures that the turn has
 * been shown already.
 */
export async function promptAttachments(files: readonly _File[], read: ReadFile, shown = 0): Promise<{
  text: string; pictures: StoredImagePart[]; lines: string[];
}> {
  const items: string[] = [];
  const pictures: StoredImagePart[] = [];
  const lines: string[] = [];
  // A text file whose bytes cannot be read gets a line, so the turn still runs and answers the post.
  const unread = (file: _File) => {
    const named: NamedFile = { id: file.id, name: file.name, type: file.type };
    return { file: named, unreadable: `${attachmentLabel(named)}: its bytes could not be read.` };
  };
  for (const answer of await Promise.all(files.map((file) => openAttachment(file, read).catch(() => unread(file))))) {
    const label = attachmentLabel(answer.file);
    const refused = 'picture' in answer ? pastTurnLimit(answer.picture.bytes, shown) : undefined;
    const opened = refused === undefined ? answer : { file: answer.file, unreadable: `${label}: ${refused}` };
    if ('picture' in opened) {
      shown += opened.picture.bytes;
      pictures.push(opened.picture);
      items.push(`- ${label}: picture ${pictures.length} after this text`);
      lines.push(`${label}: picture`);
    } else if ('text' in opened) {
      items.push(`- ${label}, whose text is:\n${fenced(opened.text)}`);
      lines.push(`${label}: text`);
    } else {
      const line = `Attached ${opened.unreadable}`;
      items.push(`- ${line}`);
      lines.push(line);
    }
  }
  return { text: items.length > 0 ? `Files attached to this request:\n${items.join('\n')}` : '', pictures, lines };
}

/**
 * `messages` with every stored picture's bytes read in, as a model call sends them. A message with
 * no picture is passed on as it is. `read` answers a stored picture's bytes.
 */
export async function withPictureBytes(
  messages: ChatMessage[], read: (picture: StoredImagePart) => Promise<Uint8Array>,
): Promise<SentMessage[]> {
  return Promise.all(messages.map(async ({ content, ...m }): Promise<SentMessage> => {
    if (typeof content === 'string') return { ...m, content };
    return { ...m, content: await Promise.all(content.map(async (p) =>
      p.type === 'image' && !('data' in p) ? picturePart(await read(p), p.mediaType) : p)) };
  }));
}

/** `messages` in the chat-completions shape the default lane sends: a picture as an `image_url` part holding a `data:` address. */
export function chatCompletionsMessages(messages: SentMessage[]): unknown[] {
  return messages.map((m) => (typeof m.content === 'string' ? m : { ...m, content: m.content.map((p) =>
    p.type === 'text' ? p : { type: 'image_url', image_url: { url: `data:${p.mediaType};base64,${p.data}` } }) }));
}
