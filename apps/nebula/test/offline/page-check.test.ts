/**
 * The harness's page check, `pageCheck` in `harness/lib/page-check.ts`: which captures fail a
 * scenario. In the offline lane because the check is a pure function of a capture and a
 * scenario's declarations, and a capture built by hand can hold any case at once. That every page
 * a scenario opens reaches the capture is a property of the running browser, which
 * `store-answers-in-values` checks with two contexts.
 */
import { EventEmitter } from 'node:events';
import type { BrowserContext } from 'playwright';
import { describe, expect, it } from 'vitest';
import { hearContext, pageCheck, type PageCapture } from '../../harness/lib/page-check';

const capture = (c: Partial<PageCapture>): PageCapture => ({ errors: [], toasts: [], ...c });

describe('pageCheck', () => {
  // Mutation: let an undeclared line through → the first case answers [].
  it('fails on a page error the scenario did not declare, naming it', () => {
    expect(pageCheck(capture({ errors: ['pageerror: boom'] }), {})).toEqual(['an undeclared page error: pageerror: boom']);
  });

  it('passes the same capture with the error declared', () => {
    expect(pageCheck(capture({ errors: ['pageerror: boom'] }), { expectedPageErrors: [/boom/] })).toEqual([]);
  });

  // Mutation: drop the never-arrived pass → a declaration that outlived its cause passes.
  it('fails on a declared error that never arrived, naming its pattern', () => {
    expect(pageCheck(capture({}), { expectedPageErrors: [/boom/] })).toEqual(['a declared page error never arrived: /boom/']);
  });

  it('passes a capture holding no page error and no toast', () => {
    expect(pageCheck(capture({}), {})).toEqual([]);
  });

  it('judges toasts against expectedToasts the same way', () => {
    expect(pageCheck(capture({ toasts: ['You cannot edit this.'] }), {})).toEqual(['an undeclared toast: You cannot edit this.']);
    expect(pageCheck(capture({ toasts: ['You cannot edit this.'] }), { expectedToasts: [/You cannot edit/] })).toEqual([]);
    expect(pageCheck(capture({}), { expectedToasts: [/You cannot edit/] })).toEqual(['a declared toast never arrived: /You cannot edit/']);
  });

  // Mutation: judge toasts against expectedPageErrors → the toast is declared under the wrong list
  // and passes.
  it('does not take a toast declared as a page error', () => {
    expect(pageCheck(capture({ toasts: ['You cannot edit this.'] }), { expectedPageErrors: [/You cannot edit/] }))
      .toEqual(['a declared page error never arrived: /You cannot edit/', 'an undeclared toast: You cannot edit this.']);
  });

  it('lets one pattern cover every line it matches', () => {
    expect(pageCheck(capture({ errors: ['pageerror: boom 1', 'pageerror: boom 2'] }), { expectedPageErrors: [/boom/] })).toEqual([]);
  });

  it('passes an error of an app that the model writes, and none of Studio\'s', () => {
    const inApp = '[lumenize] uncaught TypeError: s.value.trim is not a function\n    at u (http://sam--dev.groceries.acme.lumenize.localhost:5174/assets/index.js:1:2)';
    const inStudio = '[lumenize] uncaught TypeError: no such tab as //sam--dev.groceries.acme\n    at u (http://groceries.acme.lumenize.localhost:5174/src/App.vue:1:2)';
    expect(pageCheck(capture({ errors: [inApp, 'pageerror: boom (from //dev.groceries.acme.lumenize.dev)'] }), { modelWritesTheApp: true })).toEqual([]);
    expect(pageCheck(capture({ errors: [inApp] }), {})).toHaveLength(1);
    expect(pageCheck(capture({ errors: [inStudio] }), { modelWritesTheApp: true })).toHaveLength(1);
  });

  // Mutation: pass every such toast → the one with no error of the app's behind it is not a finding.
  it('passes the toast that such an error raises, and no other', () => {
    const inApp = '[lumenize] uncaught TypeError: e.trim is not a function\n    at y (http://abby--dev.groceries.acme.lumenize.localhost:5174/assets/index.js:1:2)';
    const broke = 'Something on this page broke.';
    const pass = { modelWritesTheApp: true };
    expect(pageCheck(capture({ errors: [inApp], toasts: [broke] }), pass)).toEqual([]);
    expect(pageCheck(capture({ errors: [inApp], toasts: [broke, broke] }), pass)).toHaveLength(1);
    expect(pageCheck(capture({ errors: [inApp], toasts: ['You do not have permission to make this change.'] }), pass)).toHaveLength(1);
    expect(pageCheck(capture({ toasts: [broke] }), pass)).toHaveLength(1);
    expect(pageCheck(capture({ errors: [inApp], toasts: [broke] }), {}), 'where nobody is writing the app').toHaveLength(2);
  });

  it('refuses a pattern with the g flag, whose test() changes with each call', () => {
    expect(() => pageCheck(capture({}), { expectedToasts: [/x/g] })).toThrow(/g flag/);
  });
});

/**
 * Which of a context's lines `hearContext` keeps. A stand-in context emits what Playwright's would,
 * since the choice is made on each event's text alone.
 */
describe('hearContext', () => {
  const heard = () => {
    const context = new EventEmitter();
    const c = capture({});
    hearContext(context as unknown as BrowserContext, c);
    const say = (type: string, text: string) => context.emit('console', { type: () => type, text: () => text });
    const throwOnPage = (message: string, stack?: string) => context.emit('weberror', { error: () => (stack ? Object.assign(new Error(message), { stack }) : new Error(message)) });
    return { c, say, throwOnPage };
  };

  // Mutation: keep every console line of type `error` → the 404 line lands in `errors`.
  it('keeps nothing from a console line for a 401 or a 404', () => {
    const { c, say } = heard();
    say('error', 'Failed to load resource: the server responded with a status of 404 (Not Found)');
    say('error', 'Failed to load resource: the server responded with a status of 401 (Unauthorized)');
    say('warning', '[Vue warn]: something');
    expect(c).toEqual({ errors: [], toasts: [] });
  });

  // Mutation: drop the `[lumenize] uncaught` branch → the line is not kept.
  it('keeps an uncaught line and a throw no handler caught as page errors', () => {
    const { c, say, throwOnPage } = heard();
    say('error', '[lumenize] uncaught Error: row 3 broke');
    throwOnPage('boom');
    expect(c.errors).toEqual(['[lumenize] uncaught Error: row 3 broke', 'pageerror: boom']);
  });

  it('names the host whose code threw, so an app\'s error can be told from Studio\'s', () => {
    const { c, throwOnPage } = heard();
    throwOnPage('boom', 'Error: boom\n    at https://sam--dev.groceries.acme.lumenize.dev/assets/index.js:1:2');
    const framed = 'Failed to frame https://dev.groceries.acme.lumenize.dev/ in the preview';
    throwOnPage(framed, `Error: ${framed}\n    at show (https://groceries.acme.lumenize.dev/assets/index.js:1:2)`);
    expect(c.errors).toEqual([
      'pageerror: boom (from //sam--dev.groceries.acme.lumenize.dev)',
      `pageerror: ${framed} (from //groceries.acme.lumenize.dev)`,
    ]);
    expect(pageCheck(c, { modelWritesTheApp: true }), 'Studio\'s, though it names the app\'s host').toHaveLength(1);
  });

  // Mutation: keep the toast line whole → the message carries the prefix.
  it("keeps a platform toast's message without its prefix", () => {
    const { c, say } = heard();
    say('warning', '[lumenize] toast You do not have permission to make this change.');
    expect(c.toasts).toEqual(['You do not have permission to make this change.']);
  });
});
