/**
 * The calls a turn makes before it asks its model anything: each goes to another mesh node, and its
 * answer is kept, so a turn has the last one when a node gives none.
 *
 * **It waits in memory, which a mesh node otherwise never does.** A mesh node that restarts after it
 * takes a call never answers it, so {@link FirstCalls.make} waits a few seconds and no longer. A host
 * that restarts while it waits loses the wait, and its start takes the turn up again from the
 * beginning.
 */
import { debug } from '@lumenize/debug';

const keptKey = (name: string): string => `asked:${name}`;

export class FirstCalls {
  /** Each wait under way: the calls it has not heard from, and what ends it. */
  readonly #waits = new Set<{ left: Set<string>; done: () => void }>();
  readonly #kv: DurableObjectStorage['kv'];
  readonly #log: string;
  readonly #waitMs: number;

  constructor(kv: DurableObjectStorage['kv'], log: string, waitMs: number) {
    this.#kv = kv;
    this.#log = log;
    this.#waitMs = waitMs;
  }

  /** Make every call at once, each under a name its answer comes back with, and wait for them all. */
  async make(calls: Map<string, () => void>): Promise<void> {
    if (calls.size === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((resolve) => {
      const wait = { left: new Set(calls.keys()), done: () => { this.#waits.delete(wait); resolve(); } };
      this.#waits.add(wait);
      timer = setTimeout(() => {
        debug(this.#log).warn('a call was not answered in time', { calls: [...wait.left], waitMs: this.#waitMs });
        wait.done();
      }, this.#waitMs);
      for (const call of calls.values()) call();
    });
    clearTimeout(timer);
  }

  /** What the call `name` was last answered with. */
  kept<T>(name: string): T | undefined {
    return this.#kv.get<T>(keptKey(name));
  }

  /** The answer to the call `name`, or the Error that came in place of one. */
  answered(name: string, answer: unknown): void {
    if (answer instanceof Error) debug(this.#log).warn('a call failed', { call: name, error: answer });
    else if (JSON.stringify(answer) !== JSON.stringify(this.kept(name))) this.#kv.put(keptKey(name), answer);
    for (const wait of this.#waits) if (wait.left.delete(name) && wait.left.size === 0) wait.done();
  }
}
