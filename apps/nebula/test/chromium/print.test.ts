/**
 * What a long page of pictures holds once it is printed, on the page itself and in a `Modal` over
 * another page, under Tailwind and daisyUI as an app builds them; and what moves as a `Modal` opens.
 *
 * In the `chromium` project because only a browser lays a page out on paper. `paper/` holds the page
 * and the commands that print it.
 */
import { describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { pageEndpoints } from './factory-harness';
import type { Moves, Printed, Where } from './paper/open-paper';

declare module 'vitest/browser' {
  interface BrowserCommands {
    printPaper(query: string): Promise<Printed>;
    closeWhilePicturesLoad(query: string): Promise<number>;
    whatMovesAsModalOpens(query: string): Promise<Moves>;
  }
}

const paper = (where: Where) =>
  `${new URLSearchParams({ where, ...pageEndpoints() })}`;
const numbers = (length: number) => Array.from({ length }, (_, i) => i + 1);

describe('a long page of pictures, printed', () => {
  // MUTATIONS: resolve `loadFileImages()` at once, and the page holds 1 picture of 40. Leave out the
  // `loading = 'eager'`, and the browser never loads the rest. Leave out the height or the overflow
  // the `Modal` frees, and its lines stop at the first sheet. Leave the page behind to print. Print the toasts.
  // Print every open `Modal`, or none that has another in front.
  it.each(['page', 'modal', 'over-a-modal', 'under-a-hidden-modal'] as const)('%s: holds every picture and every line, and nothing else', async (where) => {
    const pdf = await commands.printPaper(paper(where));
    expect(numbers(40).filter((n) => !pdf.text.includes(`Line${n}ofthealbum.`)), 'lines not in the PDF').toEqual([]);
    expect(numbers(40).filter((n) => !pdf.pictureWidths.includes(100 + n)), 'pictures not in the PDF').toEqual([]);
    expect(pdf.text, 'the page behind').not.toContain('thepagebehind');
    expect(pdf.text, 'another Modal').not.toContain('TheModal');
    expect(pdf.text, 'a toast').not.toContain('Atoast');
    expect([pdf.printedAs, pdf.titleAfter]).toEqual(['The album', 'Paper']);
    // MUTATION: leave out the page's `loading` guard, and two presses open two dialogs.
    expect([pdf.buttonMeanwhile, pdf.dialogs]).toEqual(['Loading the pictures…', 1]);
  });

  // MUTATION: leave out the page's `closed`, and the dialog opens over the page behind.
  it('does not print once the Modal is closed', async () => {
    expect(await commands.closeWhilePicturesLoad(paper('closing-modal'))).toBe(0);
  });

  // MUTATION: print at the first press whatever is missing, and nobody is told.
  it('says which picture did not come, and prints without it when asked', async () => {
    const { missing, pictureWidths } = await commands.printPaper(`${paper('page')}&gone=7.png`);
    expect(missing).toContain('Not here: 7.png.');
    expect(numbers(40).filter((n) => !pictureWidths.includes(100 + n))).toEqual([7]);
  });

  // MUTATIONS: hide the page behind every open `Modal`, and an app that prints the page itself gets a
  // blank sheet. Look for `print:hidden` on the `Modal` alone, or only on what holds it.
  it.each(['hidden-modal', 'modal-in-hidden'] as const)('%s: holds the page behind when the Modal is print:hidden', async (where) => {
    const { text } = await commands.printPaper(paper(where));
    expect(numbers(100).filter((n) => !text.includes(`Row${n}ofthepagebehind.`)), 'rows not in the PDF').toEqual([]);
    expect(text).not.toContain('ofthealbum');
  });
});

describe('a Modal as it opens', () => {
  // MUTATION: leave out any one selector of the `prefers-reduced-motion` rule.
  it('moves, and not for a person who asked for reduced motion', async () => {
    const { anyone, reduced } = await commands.whatMovesAsModalOpens(paper('modal'));
    expect(anyone).toEqual(expect.arrayContaining(['scale', 'opacity']));
    expect(reduced).toEqual([]);
  });
});
