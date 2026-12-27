/**
 * **The model clones a repo from outside Lumenize, reads it, pulls it and removes it** — with the
 * real model, posting from Studio in a real browser, against a branch of a public GitHub repo that
 * this run makes, commits to and deletes.
 *
 * Limbs, in the order they run. Each later one needs the clone the first made:
 *
 *  1. **The model clones the branch and reads it.** A chapter holds a word drawn at random, and the
 *     reply to a post that asks for it holds the word. The rounds hold a `clone` with exit code 0, and
 *     a `read_file` of the chapter with no error. *Reds when the git tool is gone or the mount does
 *     not read, even if the model finds the word through git itself.*
 *  2. **The model sees a picture in the clone.** The reply names a second word, which is only drawn.
 *     *Reds when the picture answers as text.*
 *  3. **The model pulls.** The chapter changes on the branch, and the reply to a post that asks for a
 *     pull holds the third word. The rounds hold a `pull` with exit code 0, and no `clone` or
 *     `remove_reference` since limb 1. *Reds when a pull brings nothing, even if the model clones
 *     again to find the word.*
 *  4. **The model removes the reference.** The rounds hold a `remove_reference` with no error, and the
 *     `list_files` a last post asks for answers no entry. *Reds when the folder stays.*
 *  5. **Every git call ran under the poster's claims,** with the agent as actor. *Reds when a turn
 *     runs a tool without the post's claims, or when the `clone` or the `pull` is missing.*
 *  6. **The model searches the platform's own docs.** The `grep` a post asks for answers a line of
 *     `.platform/docs/`, and the reply names that page. *Reds when the search looks in the workspace,
 *     where those pages are not.*
 *
 * Which command the model picks cannot be asked of it, so the git tool's refusals gate in the lane
 * that scripts the model (`test/test-apps/baseline/git-tool.test.ts` and `reference-tools.test.ts`).
 *
 * `needsContainer = false`: no limb asks for a build.
 */
import assert from 'node:assert/strict';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import type { TurnCall } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { fixtureBranch } from '../lib/reference-fixture';
import { limbs } from '../lib/limbs';
import { drawWord, openStudioChat, pictureOf, replyText } from '../lib/studio-chat';
import { exitCode, gitCalls } from '../lib/turn-calls';

export const needsContainer = false;
export const needsGalaxy = true;

const NAME = 'fixture';
const CHAPTER = 'chapters/01-first.md';
/** The reads of the chapter through the mount that answered, among `calls`. */
const chapterReads = (calls: TurnCall[]): TurnCall[] => calls.filter((c) => c.name === 'read_file' && c.error === undefined
  && (c.args as { path?: string }).path?.replace(/^\.\//, '') === `.references/${NAME}/${CHAPTER}`);
const chapterWith = (word: string) => `# Chapter 1\n\nThe code word of this chapter is ${word}.\n`;

export async function run(stack: DevStack): Promise<void> {
  const fixture = await fixtureBranch();
  try {
    const chat = await openStudioChat(stack, 'pullsref', 'pr');
    try {
      const { limb, finish } = limbs();
      const first = drawWord();
      const second = drawWord(first);
      const third = drawWord(first, second);
      const names = (text: string, word: string) => assert.match(text, new RegExp(word, 'i'), `the reply should name ${word}: ${JSON.stringify(text)}`);
      const all: TurnCall[] = [];
      /** Post `text`, and answer the reply's text and its turn's calls, which `all` keeps too. */
      const ask = async (text: string) => {
        const { reply } = await chat.post(`${crypto.randomUUID().slice(0, 8)} — ${text}`);
        const calls = await chat.callsOf(reply);
        all.push(...calls);
        return { text: replyText(reply), calls };
      };
      const sinceClone: TurnCall[] = [];
      await fixture.commit(CHAPTER, chapterWith(first));
      await fixture.commit('pics/word.png', await pictureOf(chat.page, second));

      // Mutation: drop `git` from the tools → the model has no way to the word.
      // Mutation: have a reference's text file answer an error → no read of the chapter answers.
      await limb('the model clones the branch and reads a chapter\'s drawn word', async () => {
        const { text, calls } = await ask(`Clone ${fixture.address}, branch ${fixture.branch}, as the reference .references/${NAME}. Then read its ${CHAPTER} with read_file, and tell me the code word in it. Reply with that word alone, and change nothing in the app.`);
        assert.ok(chapterReads(calls).length > 0, `the turn should read the chapter through the mount: ${JSON.stringify(calls.map((c) => [c.name, c.args, c.error]))}`);
        names(text, first);
        assert.ok(gitCalls(calls, 'clone').some((c) => exitCode(c) === 0), `the turn should clone: ${JSON.stringify(calls.map((c) => [c.name, c.args, c.error]))}`);
      });

      // Mutation: answer a reference's picture as text → the model cannot see the word.
      await limb('the model names the word drawn in a picture of the clone', async () => {
        const { text, calls } = await ask(`What single word is written in the picture pics/word.png of the reference .references/${NAME}? Reply with that word alone, and change nothing.`);
        sinceClone.push(...calls);
        names(text, second);
      });

      // Mutation: run every command at the workspace's root → the pull is the workspace's, and fails.
      await limb('the model pulls, and reads the word a new commit brought', async () => {
        await fixture.commit(CHAPTER, chapterWith(third));
        const { text, calls } = await ask(`That repo has a new commit. Run git -C .references/${NAME} pull, then read its ${CHAPTER} again with read_file, and tell me the code word in it now. Reply with that word alone, and change nothing in the app.`);
        sinceClone.push(...calls);
        assert.ok(chapterReads(calls).length > 0, 'the turn should read the chapter through the mount');
        names(text, third);
        assert.ok(gitCalls(calls, 'pull').some((c) => exitCode(c) === 0), `the turn should pull with exit code 0: ${JSON.stringify(gitCalls(calls, 'pull'))}`);
        const again = [...gitCalls(sinceClone, 'clone'), ...sinceClone.filter((c) => c.name === 'remove_reference')];
        assert.deepEqual(again, [], 'nothing should clone or remove the reference again');
      });

      // Mutation: have `remove_reference` answer without deleting → the list still names the folder.
      await limb('the model removes the reference, and the mount lists nothing', async () => {
        const { calls } = await ask(`We are done with the reference ${NAME}. Remove it with remove_reference, and change nothing else.`);
        const removed = calls.filter((c) => c.name === 'remove_reference');
        assert.ok(removed.some((c) => c.error === undefined && c.result !== undefined), `the turn should remove it: ${JSON.stringify(removed)}`);
        const { calls: after } = await ask('Call list_files on .references and tell me what it answers. Change nothing.');
        const listed = after.filter((c) => c.name === 'list_files' && /^(\.\/)?\.references\/?$/.test((c.args as { path?: string }).path ?? ''));
        assert.ok(listed.length > 0, `the turn should list the mount: ${JSON.stringify(after.map((c) => [c.name, c.args]))}`);
        assert.deepEqual(listed.map((c) => (c.result as { entries?: string } | undefined)?.entries), listed.map(() => ''), 'the mount after the removal');
      });

      // Mutation: run a tool without `actForPost` → its record holds no claims.
      await limb('every git call ran under the owner\'s claims, with the agent as actor', async () => {
        const sub = chat.owner.client.claims!.sub;
        for (const command of ['clone', 'pull']) assert.ok(gitCalls(all, command).length > 0, `no ${command} was recorded`);
        const calls = all.filter((c) => c.name === 'git' && c.result !== undefined);
        assert.deepEqual(calls.map((c) => [c.claims?.sub, c.claims?.act?.sub]), calls.map(() => [sub, NEBULA_SUB]), 'whose claims each git call ran under');
      });

      // Mutation: look for `.platform/` in the workspace → the search answers an error.
      await limb('the model searches the platform\'s own docs', async () => {
        const { text, calls } = await ask('Call grep on .platform/docs for the text MissingFileImagesError, and tell me which page of the docs explains it. Change nothing.');
        const searches = calls.filter((c) => c.name === 'grep' && /^(\.\/)?\.platform\b/.test((c.args as { path?: string }).path ?? ''));
        assert.ok(searches.some((c) => /^\.platform\/docs\/coding-your-ui\.md:\d+:/m.test((c.result as { matches?: string } | undefined)?.matches ?? '')),
          `a search of the docs should answer a line: ${JSON.stringify(calls.map((c) => [c.name, c.args, c.error]))}`);
        names(text, 'coding.your.ui');
      });
      finish();
    } finally {
      await chat.close();
    }
  } finally {
    await fixture.remove();
  }
}
