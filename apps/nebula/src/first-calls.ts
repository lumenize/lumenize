/**
 * The calls to other mesh nodes that a turn waits for in memory: the ones it makes ahead of what it
 * sends its model, and those a tool cannot answer without, such as an edit of the agent's notes.
 * The daily run that looks for quiet chats waits for the settings here too, before any turn.
 * Whoever asked may keep what an answer brings, so a turn has the last one when a node gives none.
 *
 * **Each answer comes from the other node's own storage, so it is quick.** A node that restarts
 * after it takes a call never answers it, so {@link FirstCalls.make} waits a few seconds and no
 * longer. A host that restarts while it waits loses the wait, and its start takes the turn up
 * again: from the beginning before the model was asked, with the tool's call marked as cut off where
 * a tool was waiting, and otherwise from the last round. A daily run that is lost this way comes again the next day.
 */
import { debug } from '@lumenize/debug';

/** How long a turn waits for the answers to its first calls. */
export const FIRST_CALLS_MS = 5_000;

export class FirstCalls {
  /** Each wait under way, by its id: what it does with a call that came back. */
  readonly #waits = new Map<string, (name: string, answer: unknown) => void>();
  /** The wait whose answer was kept last, for each call by its name. */
  readonly #keptFrom = new Map<string, number>();
  /** What an id of this object's waits ends in. A host that restarted never made the others. */
  readonly #born = crypto.randomUUID();
  #made = 0;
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
    const id = `${++this.#made}.${this.#born}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve) => {
        this.#waits.set(id, (name, answer) => { answers.set(name, answer); if (answers.size === calls.size) resolve(); });
        timer = setTimeout(() => {
          debug(this.#log).warn('a call was not answered in time', { calls: [...calls.keys()].filter((name) => !answers.has(name)), waitMs: this.#waitMs });
          resolve();
        }, this.#waitMs);
        for (const call of calls.values()) call(id);
      });
    } finally {
      clearTimeout(timer);
      this.#waits.delete(id);
    }
    return answers;
  }

  /** Where a wait stands among this object's own, or 0 for one made before the host restarted. */
  #placeOf(id: string): number {
    const [made, born] = id.split('.');
    return born === this.#born ? Number(made) : 0;
  }

  /** The call `name` of the wait `id` came back. `keep` is given its answer, a late one too unless a
   *  later call's is kept already, and an Error in place of one is logged. Without `keep`, the answer
   *  goes to {@link make}. */
  answered<T>(id: string, name: string, answer: T | Error, keep?: (answer: T) => void): void {
    try {
      if (answer instanceof Error) throw answer;
      const place = this.#placeOf(id);
      if (keep && place >= (this.#keptFrom.get(name) ?? 0)) {
        keep(answer);
        this.#keptFrom.set(name, place);
      }
    } catch (error) {
      debug(this.#log).warn('a call failed', { call: name, error });
    }
    this.#waits.get(id)?.(name, keep ? undefined : answer);
  }
}
