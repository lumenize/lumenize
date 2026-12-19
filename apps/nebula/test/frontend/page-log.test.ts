/**
 * The page's log: what a dev Star's page keeps for code Studio runs in its tab (jsdom `frontend`
 * project).
 *
 * In-lane because the module is a buffer with no running system behind it: what it keeps, in what
 * order, tagged how, and what it does with a value that cannot cross windows. A real persona's tab
 * handing its log to Studio is a limb of the `/live` scenario `persona-tabs`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { debug } from '@lumenize/debug';
import { keepPageLog, notePageError, pageLog, PAGE_LOG_LIMIT } from '../../../../packages/resources/src/frontend/page-log';

let stop: (() => void) | undefined;
afterEach(() => { stop?.(); stop = undefined; vi.restoreAllMocks(); });

describe('the page log', () => {
  // Mutation: drop `setDebugListener(add)` from `keepPageLog` → the logger's entry is not kept.
  it('keeps what a logger outputs and what the page threw, oldest first', () => {
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    stop = keepPageLog();
    debug('test.page-log').error('a send failed', { error: new Error('socket closed') });
    window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('row is undefined'), message: 'row is undefined' }));
    notePageError('uncaught in a component', new RangeError('too deep'));

    const log = pageLog();
    expect(log.map((e) => [e.namespace, e.level, e.message])).toEqual([
      ['test.page-log', 'error', 'a send failed'],
      ['page', 'error', 'uncaught error'],
      ['page', 'error', 'uncaught in a component'],
    ]);
    expect((log[1].data as Error).message).toBe('row is undefined');
    expect(log[2].stack).toContain('RangeError');
    expect(log.every((e) => !('persona' in e)), 'a person\'s own page tags nothing').toBe(true);
  });

  // Mutation: drop the `unhandledrejection` listener → the entry is missing.
  it('keeps a rejection nobody handled', () => {
    stop = keepPageLog();
    const event = new Event('unhandledrejection') as Event & { reason?: unknown };
    event.reason = new Error('fetch failed');
    window.dispatchEvent(event);
    expect(pageLog().map((e) => [e.message, (e.data as Error).message])).toEqual([['unhandled rejection', 'fetch failed']]);
  });

  // Mutation: push the entry untagged → `persona` is absent.
  it('tags each entry with the persona whose page wrote it', () => {
    stop = keepPageLog({ persona: 'gerry' });
    notePageError('uncaught error', new Error('boom'));
    expect(pageLog()[0].persona).toBe('gerry');
  });

  // Mutation: drop the splice → the first entry is still held.
  it('holds the newest entries up to its limit', () => {
    stop = keepPageLog();
    for (let i = 0; i < PAGE_LOG_LIMIT + 5; i++) notePageError('uncaught error', new Error(`e${i}`));
    const log = pageLog();
    expect(log).toHaveLength(PAGE_LOG_LIMIT);
    expect((log[0].data as Error).message).toBe('e5');
    expect((log.at(-1)!.data as Error).message).toBe(`e${PAGE_LOG_LIMIT + 4}`);
  });

  // Mutation: return the entry as kept → the symbol reaches the reader, and the codec refuses the whole answer.
  it('hands data the codec cannot hold back as text, and leaves the other entries whole', () => {
    stop = keepPageLog();
    notePageError('uncaught error', { tag: Symbol('no codec holds this') });
    notePageError('uncaught error', new Error('kept whole'));
    const log = pageLog();
    expect(typeof log[0].data).toBe('string');
    expect((log[1].data as Error).message).toBe('kept whole');
  });

  // Mutation: keep the entries after `stop` → the note is held.
  it('keeps nothing on a page that keeps no log, and nothing after it stops', () => {
    notePageError('uncaught error', new Error('before'));
    expect(pageLog()).toEqual([]);
    stop = keepPageLog();
    stop();
    stop = undefined;
    notePageError('uncaught error', new Error('after'));
    expect(pageLog()).toEqual([]);
  });
});
