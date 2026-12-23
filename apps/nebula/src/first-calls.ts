/**
 * The calls to other mesh nodes that a turn waits for in memory: the ones it makes before it asks
 * its model anything, and those a tool cannot answer without, such as an edit of the agent's notes.
 * Whoever asked may keep what an answer brings, so a turn has the last one when a node gives none.
 *
 * **A mesh node otherwise never waits in memory.** One that restarts after it takes a call never
 * answers it, so {@link FirstCalls.make} waits a few seconds and no longer. A host that restarts
 * while it waits loses the wait, and its start takes the turn up again: from the beginning before
 * the model was asked, and otherwise with the tool's call marked as cut off.
 */
import { debug } from '@lumenize/debug';

export class FirstCalls {
  /** Each wait under way, by its id: what it does with a call that came back. */
  readonly #waits = new Map<string, (name: string, answer: unknown) => void>();
  readonly #log: string;
  readonly #waitMs: number;

  constructor(log: string, waitMs: number) {
    this.#log = log;
    this.#waitMs = waitMs;
  }

  /** Make every call at once, each under a name of its own, and wait for them all. A call is given
   *  the id of this wait, which its answer brings back, since two turns can wait at once. Answers,
   *  by its name, what each call brought that came back in time and whose answer nobody keeps. */
  async make(calls: Map<string, (wait: string) => void>): Promise<Map<string, unknown>> {
    const answers = new Map<string, unknown>();
    if (calls.size === 0) return answers;
    const id = crypto.randomUUID();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((resolve) => {
      this.#waits.set(id, (name, answer) => { answers.set(name, answer); if (answers.size === calls.size) resolve(); });
      timer = setTimeout(() => {
        debug(this.#log).warn('a call was not answered in time', { calls: [...calls.keys()].filter((name) => !answers.has(name)), waitMs: this.#waitMs });
        resolve();
      }, this.#waitMs);
      for (const call of calls.values()) call(id);
    });
    clearTimeout(timer);
    this.#waits.delete(id);
    return answers;
  }

  /** The call `name` of the wait `id` came back. `keep` is given its answer, a late one too, and an
   *  Error in place of one is logged. Without `keep`, the answer goes to {@link make}. */
  answered<T>(id: string, name: string, answer: T | Error, keep?: (answer: T) => void): void {
    try {
      if (answer instanceof Error) throw answer;
      keep?.(answer);
    } catch (error) {
      debug(this.#log).warn('a call failed', { call: name, error });
    }
    this.#waits.get(id)?.(name, keep ? undefined : answer);
  }
}
