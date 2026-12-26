/**
 * **The model reads what the chat was given: a picture, a Markdown file, and a file it cannot read,
 * and it keeps the Markdown file as the app's spec** — with the real model, from a real browser's
 * uploads through Studio's composer.
 *
 * The owner signs the app up through the rendered form and posts from Studio. Each post waits for
 * the agent's reply before the next, so each one's turn takes up that post.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb), in the order they run:
 *
 *  1. **A post holds a picture of a drawn word and asks for the word, and the reply holds it.** The
 *     word is drawn at random from a list, so a reply cannot hold it by chance. *Reds when the
 *     picture's name is sent without its bytes.*
 *  2. **A post holds a Markdown file with a unique word and asks for it, and the reply holds it.**
 *     *Reds when a text file's line is sent without its text.*
 *  3. **A post holds a `.docx`, and the prompt its turn was sent holds the line that names it
 *     unreadable.** Read from the Galaxy's `attachments` line for the post, which records each line
 *     the prompt says of a file and none of a file's content. *Reds when such a file is sent as
 *     nothing.*
 *  4. **A post asks the model to keep limb 2's Markdown file as the app's spec, and a file under
 *     `docs/spec/` then holds the unique word.** Found among the paths the reply's record says the
 *     turn changed. *Reds when the guidance and the tool are gone, and the model has nowhere to put it.*
 *
 * Which tool the model picks, and with which id, cannot be asked of it, so the refusals of
 * `read_attachment` and `keep_attachment` gate in the lane that scripts the model
 * (`test/test-apps/baseline/attachment-tools.test.ts`). This scenario gates on what holds whatever
 * the model chooses.
 *
 * `needsContainer = false`: no limb asks for a build.
 */
import assert from 'node:assert/strict';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';
import { limbs } from '../lib/limbs';
import { drawWord, openStudioChat, pictureOf, replyText, type FileSpec } from '../lib/studio-chat';

export const needsContainer = false;
export const needsGalaxy = true;

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function run(stack: DevStack): Promise<void> {
  const chat = await openStudioChat(stack, 'seesfile', 'sf');
  try {
    const { limb, finish } = limbs();
    const { post, galaxy, owner: { client } } = chat;
    const tag = () => crypto.randomUUID().slice(0, 8);

    // Mutation: send each picture's line with no picture after it → the reply cannot name the word.
    await limb('a post holds a picture of a drawn word, and the reply names the word', async () => {
      const word = drawWord();
      const buffer = await pictureOf(chat.page, word);
      const { reply } = await post(
        `picture ${tag()} — what single word is written in the attached picture? Reply with that word alone, and change nothing.`,
        [{ name: 'word.png', mimeType: 'image/png', buffer }],
      );
      assert.match(replyText(reply), new RegExp(word, 'i'), `the reply should name ${word}: ${JSON.stringify(replyText(reply))}`);
    });

    const codeWord = `quindle${tag().slice(0, 4)}`;
    const spec: FileSpec = {
      name: 'requirements.md', mimeType: 'text/markdown',
      buffer: Buffer.from(`# Requirements\n\nThe app keeps a reading list. Its code word is ${codeWord}.\n`),
    };
    // Mutation: send a text file's line without its text → the reply cannot give the code word.
    await limb('a post holds a Markdown file with a unique word, and the reply gives the word', async () => {
      const { reply } = await post(
        `markdown ${tag()} — what is the code word in the attached file? Reply with the code word alone, and change nothing.`, [spec],
      );
      assert.ok(replyText(reply).toLowerCase().includes(codeWord), `the reply should give ${codeWord}: ${JSON.stringify(replyText(reply))}`);
    });

    // Mutation: send a file the model cannot read as nothing → the turn's line for it is missing.
    await limb('a post holds a .docx, and its turn\'s prompt names it unreadable', async () => {
      const { post: docxPost } = await post(
        `docx ${tag()} — here are my notes. Reply in one sentence, and change nothing.`,
        [{ name: 'notes.docx', mimeType: DOCX_TYPE, buffer: Buffer.from('PK\u0003\u0004 not a real document') }],
      );
      const file = docxPost.value.attachments![0]!;
      const expected = `Attached notes.docx (${DOCX_TYPE}, id ${file.id}): you cannot read this kind of file. Ask for it as Markdown or text.`;
      const all = await waitForDebugLines(stack, (all) => all.some((l) => isAttachments(l, docxPost.id)), `the attachments line for ${docxPost.id}`);
      const line = all.find((l) => isAttachments(l, docxPost.id))!;
      assert.deepEqual(line.data.lines, [expected], 'the prompt\'s line for the .docx');
    });

    // Mutation: drop keep_attachment from the tools and the guidance → no file under docs/spec/ holds the word.
    await limb('a post asks to keep the Markdown file as the app\'s spec, and a file under docs/spec/ holds its word', async () => {
      const { reply } = await post(
        `keep ${tag()} — keep the requirements.md I attached earlier as this app's spec, where the guidance says a spec goes. Change nothing else, and do not build.`, [],
      );
      const applied = ((reply.value as { codegen?: { appliedPaths?: string[] } }).codegen?.appliedPaths ?? []).filter((path) => path.startsWith('docs/spec/'));
      assert.ok(applied.length > 0, `the turn should change a file under docs/spec/; its reply: ${JSON.stringify(replyText(reply))}`);
      const held = await Promise.all(applied.map((path) => client.lmz.callAsync('GALAXY', galaxy,
        client.ctn<Galaxy>().readSource(path)) as Promise<string>));
      assert.ok(held.some((text) => text.includes(codeWord)), `a file under docs/spec/ should hold ${codeWord}: ${JSON.stringify(applied)}`);
    });
    finish();
  } finally {
    await chat.close();
  }
}

/** The Galaxy's line for what a post's turn was told of its files. */
const isAttachments = (l: DebugLine, postId: string) => l.namespace === 'nebula.Galaxy.turn' && l.message === 'attachments' && l.data.postId === postId;
