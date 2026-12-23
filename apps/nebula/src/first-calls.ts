/**
 * The calls a turn makes before it asks its model anything. Each goes to another mesh node, and
 * what an answer brings is kept by whoever asked, so a turn has the last one when a node gives none.
 *
 * **It waits in memory, which a mesh node otherwise never does.** A mesh node that restarts after it
 * takes a call never answers it, so {@link FirstCalls.make} waits a few seconds and no longer. A host
 * that restarts while it waits loses the wait, and its start takes the turn up again from the
 * beginning.
 */
import { debug } from '@lumenize/debug';

export class FirstCalls {
  /** Each wait under way, by its id: the calls it has not heard from, and what ends it. */
  readonly #waits = new Map<string, { left: Set<string>; done: () => void }>();
  readonly #log: string;
  readonly #waitMs: number;

  constructor(log: string, waitMs: number) {
    this.#log = log;
    this.#waitMs = waitMs;
  }

  /** Make every call at once, each under a name of its own, and wait for them all. A call is given
   *  the id of this wait, which its answer brings back, since two turns can wait at once. */
  async make(calls: Map<string, (wait: string) => void>): Promise<void> {
    if (calls.size === 0) return;
    const id = crypto.randomUUID();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((resolve) => {
      const left = new Set(calls.keys());
      const done = () => { this.#waits.delete(id); resolve(); };
      this.#waits.set(id, { left, done });
      timer = setTimeout(() => {
        debug(this.#log).warn('a call was not answered in time', { calls: [...left], waitMs: this.#waitMs });
        done();
      }, this.#waitMs);
      for (const call of calls.values()) call(id);
    });
    clearTimeout(timer);
  }

  /** The call `name` of the wait `id` came back. `keep` is given its answer, a late one too, and an
   *  Error in place of one is logged. */
  answered<T>(id: string, name: string, answer: T | Error, keep: (answer: T) => void): void {
    try {
      if (answer instanceof Error) throw answer;
      keep(answer);
    } catch (error) {
      debug(this.#log).warn('a call failed', { call: name, error });
    }
    const wait = this.#waits.get(id);
    if (wait?.left.delete(name) && wait.left.size === 0) wait.done();
  }
}
