/**
 * The menu of people that `MessageInput` opens as someone types a tag, from the keyboard and the pointer.
 *
 * In the `chromium` project for the same reason `message-input` is: where the caret and the focus are
 * decides what the menu does. What counts as a tag, and who is offered for it, is a plain function with
 * many cases, so those are asked of it directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from '@vitest/browser/context';
import { createLumenizeUi, MessageInput, type Shown } from '@lumenize/ui';
import type { FactoryResult } from '@lumenize/resources/frontend';
import { openTag, tagTextOf, whoToOffer } from '../../../../packages/ui/src/tag-menu';
import { bootstrapFactory } from './factory-harness';
import { mountAsApp, unmountAll } from './mount-as-app';

const basil: Shown = { name: 'Basil', agent: true };
const baker: Shown = { name: 'Dave', fullName: 'David Baker', agent: false };
const cook: Shown = { name: 'Dave', fullName: 'Davina Cook', agent: false };
const mary: Shown = { name: 'Mary Ann', fullName: 'Mary Ann Jones', agent: false };
const everyone = [basil, baker, cook, mary];

describe('what counts as a tag being typed', () => {
  // MUTATIONS: let a letter stand ahead of the `@`; let a tag end in a space; read past the caret.
  it.each<[string, string | undefined]>([
    ['@', ''], ['@da', 'da'], ['Thanks, @da', 'da'], ['(@da', 'da'], ['@mary a', 'mary a'],
    ['sue@agent', undefined], ['a_@da', undefined], ['@da ', undefined], ['@ da', undefined], ['hello', undefined], ['@da\nmore', undefined], ['@da @b', 'b'],
  ])('%j is %j', (text, typed) => {
    expect(openTag(text, text.length)?.typed).toBe(typed);
  });
  it('is read up to the caret, from its own `@`', () => {
    expect(openTag('Hi @dave, and @mary', 6)).toEqual({ at: 3, typed: 'da' });
  });
});

describe('who is offered for it', () => {
  // MUTATIONS: match the nickname alone, or the start of the whole name alone; keep the menu once a
  // tag is whole; close it for a tag that two people share.
  it.each<[string, Shown[]]>([
    ['', everyone], ['d', [baker, cook]], ['DAVINA', [cook]], ['cook', [cook]], ['mary j', []], ['ann j', [mary]], ['x', []], ['ave', []],
    ['basi', [basil]], ['basil', []], ['Mary Ann', []], ['dave', [baker, cook]], ['david baker', []],
  ])('%j offers the ones whose names have a word that starts with it', (typed, offered) => {
    expect(whoToOffer(typed, everyone)).toEqual(offered);
  });
  // MUTATION: write the nickname whoever else has it.
  it('is tagged by nickname, and by full name where two share one', () => {
    expect(everyone.map((one) => tagTextOf(one, everyone))).toEqual(['Basil', 'David Baker', 'Davina Cook', 'Mary Ann']);
    expect(tagTextOf(baker, [basil, baker])).toBe('Dave');
  });
});

describe('the menu in the box', () => {
  let page: FactoryResult;
  let host: HTMLElement;
  const sent = vi.fn<(message: { text: string }) => void>();
  beforeEach(async () => {
    page = bootstrapFactory();
    await page.ready;
    sent.mockReset();
    ({ host } = mountAsApp(MessageInput, { plugin: createLumenizeUi({ store: page.store }), props: { nodeId: 'a-node', people: everyone, onSend: sent } }));
  });
  afterEach(async () => {
    unmountAll();
    document.getElementById('lumenize-ui')?.remove();
    await page.dispose();
  });
  const box = () => host.querySelector('textarea')!;
  const choices = () => [...host.querySelectorAll('[data-testid="tag-choice"]')];
  const names = () => choices().map((one) => one.textContent!.replace(/\s+/g, ' ').trim());
  const markedNow = () => choices().findIndex((one) => one.getAttribute('aria-selected') === 'true');
  const untilOffered = (count: number) => vi.waitFor(() => { expect(names()).toHaveLength(count); });

  // MUTATIONS: send on the Enter that picks; leave out the space after a tag; leave out the full name.
  it('opens at `@`, narrows as someone types, and Enter writes the tag without sending', async () => {
    await userEvent.type(box(), 'Hi @');
    await untilOffered(4);
    await userEvent.keyboard('da');
    await untilOffered(2);
    expect(names()[0]).toContain('David Baker');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await untilOffered(0);
    expect([box().value, sent.mock.calls.length]).toEqual(['Hi @Davina Cook ', 0]);
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard('look{Enter}');
    await vi.waitFor(() => { expect(sent.mock.calls).toEqual([[{ text: 'Hi @Davina Cook look', attachments: [] }]]); });
  });

  // MUTATIONS: keep the menu for a whole tag → the first Enter only closes it.
  it('stays out of the way of someone who types the whole tag by hand', async () => {
    await userEvent.type(box(), '@basil{Enter}');
    await vi.waitFor(() => { expect(sent.mock.calls.map(([{ text }]) => text)).toEqual(['@basil']); });
  });

  // MUTATIONS: write the tag at the end of the text; lose the text after the caret; leave out `mousedown.prevent`.
  it('writes a tag with Tab or a click, where the caret is', async () => {
    await userEvent.type(box(), '@m thanks');
    box().setSelectionRange(2, 2);
    box().dispatchEvent(new KeyboardEvent('keyup'));
    await untilOffered(1);
    await userEvent.keyboard('{Tab}');
    await vi.waitFor(() => { expect(box().value).toBe('@Mary Ann thanks'); });
    expect(box().selectionStart).toBe('@Mary Ann'.length);
    await userEvent.fill(box(), '');
    await userEvent.type(box(), '@');
    await untilOffered(4);
    await userEvent.click(choices()[0]!);
    await vi.waitFor(() => { expect(box().value).toBe('@Basil '); });
    expect(document.activeElement).toBe(box());
  });

  // The box loses focus as the page takes it away, when there is no box left to ask.
  // MUTATION: ask the box where its caret is as it loses focus.
  it('goes with its page while someone types, and throws nothing', async () => {
    const errors = vi.spyOn(console, 'error');
    await userEvent.type(box(), '@');
    await untilOffered(4);
    unmountAll();
    expect(errors.mock.calls).toEqual([]);
    errors.mockRestore();
  });

  // MUTATIONS: keep the menu closed for the next tag too; let the mark stay where a shorter list ends.
  it('closes on Escape for that tag alone, and marks the first of each new list', async () => {
    await userEvent.type(box(), '@');
    await untilOffered(4);
    await userEvent.keyboard('{ArrowUp}');
    await vi.waitFor(() => { expect(markedNow()).toBe(3); });
    await userEvent.keyboard('d');
    await untilOffered(2);
    expect(markedNow()).toBe(0);
    await userEvent.keyboard('{Escape}');
    await untilOffered(0);
    await userEvent.keyboard('a');
    await new Promise((done) => requestAnimationFrame(done));
    expect(names()).toEqual([]);
    await userEvent.keyboard(' @b');
    await untilOffered(2);
  });
});
