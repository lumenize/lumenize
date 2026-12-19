/**
 * The page's recent log entries, kept where code Studio runs in the tab can return them.
 *
 * A browser's console is in no Worker's log, so when a preview is blank nobody outside the tab can
 * see why. The client factory keeps this on a dev Star's page framed by Studio, which is where it
 * answers Studio's run requests, and hands the entries to the code it runs as `log`.
 *
 * It holds what `@lumenize/debug` outputs on the page, which the `DEBUG` filter decides and which
 * always includes an error, and what the page threw: an Error no handler caught, a rejection
 * nobody handled, and an Error Vue caught, which `@lumenize/ui`'s plugin passes to
 * {@link notePageError}. It does not hold the page's own `console` calls.
 */
import { setDebugListener } from '@lumenize/debug';
import type { DebugLogOutput } from '@lumenize/debug';
import { preprocess } from '@lumenize/structured-clone';

/** One entry of a page's log. `persona` is the slug of the persona whose page wrote it, and is
 *  absent on a person's own page, so entries read from several tabs can be told apart. */
export type PageLogEntry = DebugLogOutput & { persona?: string };

/** The most entries a page keeps. The oldest leave first. */
export const PAGE_LOG_LIMIT = 200;

/** The namespace of an entry for something the page threw. */
export const PAGE_ERROR_NAMESPACE = 'page';

let kept: { entries: PageLogEntry[]; persona?: string } | undefined;

function add(entry: DebugLogOutput): void {
  if (!kept) return;
  kept.entries.push(kept.persona === undefined ? entry : { ...entry, persona: kept.persona });
  if (kept.entries.length > PAGE_LOG_LIMIT) kept.entries.splice(0, kept.entries.length - PAGE_LOG_LIMIT);
}

/**
 * Record something the page threw, as an error-level entry. Does nothing on a page that keeps no
 * log. `message` says where it was caught and stays constant, with the Error as the entry's data.
 */
export function notePageError(message: string, error: unknown): void {
  if (!kept) return;
  add({
    type: 'debug', level: 'error', namespace: PAGE_ERROR_NAMESPACE, message,
    timestamp: new Date().toISOString(), data: error,
    ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
  });
}

/**
 * Start keeping the page's log, tagging each entry with `persona` when the page is a persona's.
 * Returns what stops it and drops the entries. One log a page: a second call replaces the first.
 */
export function keepPageLog(opts: { persona?: string } = {}): () => void {
  const mine = kept = { entries: [], persona: opts.persona };
  setDebugListener(add);
  const onError = (e: ErrorEvent) => notePageError('uncaught error', e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => notePageError('unhandled rejection', e.reason);
  const target = typeof window === 'undefined' ? undefined : window;
  target?.addEventListener('error', onError);
  target?.addEventListener('unhandledrejection', onRejection);
  return () => {
    target?.removeEventListener('error', onError);
    target?.removeEventListener('unhandledrejection', onRejection);
    if (kept !== mine) return;
    setDebugListener(null);
    kept = undefined;
  };
}

/**
 * The entries kept, oldest first, each safe to send to another window. An entry whose `data` the
 * structured-clone codec cannot hold, a symbol say, carries that data as text instead, so one
 * such entry never costs the reader the rest.
 */
export function pageLog(): PageLogEntry[] {
  return (kept?.entries ?? []).map((entry) => {
    if (entry.data === undefined) return entry;
    try {
      preprocess(entry.data);
      return entry;
    } catch {
      return { ...entry, data: String(entry.data) };
    }
  });
}
