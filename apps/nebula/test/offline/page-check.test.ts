/**
 * The harness's page check, `pageCheck` in `harness/lib/page-check.ts`: which captures fail a
 * scenario. In the offline lane because the check is a pure function of a capture and a
 * scenario's declarations, and a capture built by hand can hold any case at once. That every page
 * a scenario opens reaches the capture is a property of the running browser, which
 * `store-answers-in-values` checks with two contexts.
 */
import { describe, expect, it } from 'vitest';
import { pageCheck, type PageCapture } from '../../harness/lib/page-check';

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

  // A browser logs a console line for each 404, and the launcher never puts one in `errors`: this
  // is the capture such a page leaves.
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

  it('refuses a pattern with the g flag, whose test() changes with each call', () => {
    expect(() => pageCheck(capture({}), { expectedToasts: [/x/g] })).toThrow(/g flag/);
  });
});
