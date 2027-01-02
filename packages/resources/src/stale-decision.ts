import { guardHolds } from './reload-guard';
import type { ReloadGuard } from './reload-guard';

/**
 * What a Client does with a stale answer (ADR-024): one decision for every place one arrives — a
 * transaction's answer, the refusal of a read, a subscribe or a node invite, and a roster's —
 * so they cannot drift apart. Pure, so a table pins every pairing.
 */

/**
 * - `retry` — the host is asking what is current; send the op again shortly.
 * - `reload` — the answer names a version other than this page's, so the page is on an old build.
 * - `resolve` — nothing more to do: the op rejects with `OntologyStaleError`.
 */
export type StaleAction = 'retry' | 'reload' | 'resolve';

export interface StaleInput {
  /** The host is asking what is current, so a retry may land. */
  checking: boolean;
  /** The op still has retries left. */
  retriesLeft: boolean;
  /** The version the answer names as current, or `''` for none. */
  named: string;
  /** The version this page was built against. */
  own: string | undefined;
  /** The reload this tab last asked for, if any: the version it was for and the one the tab ran. */
  guard: ReloadGuard | undefined;
}

/**
 * Anything naming another version reloads the page, once from one version to another, so the guard
 * stops only a loop between that same pair. A refusal naming the page's own version, or none, only
 * settles the op. A spent `checking` refusal is decided the same way: while the host's
 * `onNewOntologyVersion` hook runs for the page's own version it names that version, and the install
 * closes the tab's connection once it records, so the restore on the next one fills what the op asked
 * for. One naming another version is the stale signal a page on an old version gets, since a Star
 * asks its source again on every op that names another version.
 */
export function decideStale(input: StaleInput): StaleAction {
  if (input.checking && input.retriesLeft) return 'retry';
  if (input.named !== '' && input.named !== input.own) {
    return guardHolds(input.guard, input.named, input.own) ? 'resolve' : 'reload';
  }
  return 'resolve';
}
