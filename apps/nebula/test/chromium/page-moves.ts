/**
 * Setup for the `chromium` project: cancels every move of the test's page to another document, and
 * fails the test that made one unless it took the move with `takeMoves()`.
 *
 * A move that went through would take the test's own frame away, and this package's vitest config
 * sets `dangerouslyIgnoreUnhandledErrors`, so vitest would report the dead run as passed. A
 * `HostWait` that left for its host at once, never drawing its wait, passed its test that way.
 * Code these tests drive can move the page with no test asking it to: the store factory reloads on
 * a stale build and sends the page to login when a refresh fails. So every test gets the listener,
 * not only one whose author knew its code navigates.
 *
 * A move within the document, such as a hash change or `history.pushState`, goes through: it keeps
 * the frame.
 *
 * The browser loads this file once as the setup and again as each test's import of `takeMoves`, as
 * two modules. So the list lives on `globalThis`, and only the first load adds the listener and the
 * `afterEach`.
 */
import { afterEach } from 'vitest';

/** The Navigation API's `navigate` event, which this package's DOM types do not declare. */
type NavigateEvent = Event & { destination: { url: string; sameDocument: boolean } };

const KEY = Symbol.for('lumenize.chromium.page-moves');
const shared = globalThis as unknown as { [KEY]?: string[] };
const moves = shared[KEY] ?? install();

function install(): string[] {
  const list: string[] = [];
  shared[KEY] = list;
  const navigation = (globalThis as unknown as { navigation: EventTarget }).navigation;
  navigation.addEventListener('navigate', (e) => {
    const move = e as NavigateEvent;
    if (move.destination.sameDocument) return;
    list.push(move.destination.url);
    move.preventDefault();
  });
  afterEach(() => {
    const left = list.splice(0);
    if (left.length > 0) {
      throw new Error(`the page tried to leave for ${left.join(', ')}; a test that expects a move asserts on takeMoves()`);
    }
  });
  return list;
}

/** The URL of each move to another document since the last call, each one cancelled. A test that
 *  expects its code to move the page asserts on these; any it leaves fail it. */
export function takeMoves(): string[] {
  return moves.splice(0);
}
