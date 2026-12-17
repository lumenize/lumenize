/**
 * EXPERIMENT CODE — `experiments/freehand-studio/README.md`, arm B. The handle a `run` script
 * receives as `h`: an `RpcTarget` the Galaxy hands its script facet, whose every method runs back
 * in the Galaxy under the claims of the post the turn took up. The script names no identity: the
 * operations here are closures the Galaxy built around its own `actUnder`.
 */
import { RpcTarget } from 'cloudflare:workers';
import type { HandleCall } from './freehand';

/** The Galaxy's side of the handle, each already wrapped in the post's claims. */
export interface FreehandOps {
  readSource(path: string): Promise<string>;
  writeSource(path: string, content: string): Promise<{ path: string; oid: string }>;
  buildForTurn(opts: { preview?: boolean }): Promise<unknown>;
  invite(email: string, scopeAdmin?: boolean): Promise<unknown>;
  runInTab(tab: string, code: string): Promise<unknown>;
  grep(glob: string, pattern: string, ignoreCase: boolean): Promise<unknown>;
}

/** How much of a tab's answer the `run` call's record keeps. */
const TAB_RECORD_CHARS = 2_000;

export class FreehandHandle extends RpcTarget {
  #ops: FreehandOps;
  #log: HandleCall[];

  constructor(ops: FreehandOps, log: HandleCall[]) {
    super();
    this.#ops = ops;
    this.#log = log;
  }

  async #call<T>(fn: HandleCall['fn'], args: Record<string, unknown>, run: () => Promise<T>, keep: (v: T) => unknown): Promise<T> {
    const started = performance.now();
    const entry: HandleCall = { fn, args, ms: 0 };
    this.#log.push(entry);
    try {
      const value = await run();
      entry.result = keep(value);
      return value;
    } catch (e) {
      entry.error = e instanceof Error ? e.message : String(e);
      throw e instanceof Error ? new Error(e.message) : new Error(String(e));
    } finally {
      entry.ms = Math.round(performance.now() - started);
    }
  }

  readSource(path: string): Promise<string> {
    return this.#call('readSource', { path: String(path) }, () => this.#ops.readSource(String(path)),
      (v) => ({ bytes: new TextEncoder().encode(v).length }));
  }

  writeSource(path: string, content: string): Promise<{ path: string; oid: string }> {
    return this.#call('writeSource', { path: String(path), bytes: new TextEncoder().encode(String(content)).length },
      () => this.#ops.writeSource(String(path), String(content)), (v) => v);
  }

  buildForTurn(opts?: { preview?: boolean }): Promise<unknown> {
    const preview = typeof opts?.preview === 'boolean' ? opts.preview : undefined;
    return this.#call('buildForTurn', preview === undefined ? {} : { preview }, () => this.#ops.buildForTurn({ ...(preview === undefined ? {} : { preview }) }), (v) => v);
  }

  invite(email: string, scopeAdmin?: boolean): Promise<unknown> {
    return this.#call('invite', { email: String(email), ...(scopeAdmin ? { scopeAdmin: true } : {}) },
      () => this.#ops.invite(String(email), scopeAdmin === true), (v) => v);
  }

  runInTab(tab: string, code: string): Promise<unknown> {
    return this.#call('runInTab', { tab: String(tab), code: String(code) }, () => this.#ops.runInTab(String(tab), String(code)),
      (v) => {
        let text: string;
        try { text = JSON.stringify(v) ?? 'undefined'; } catch { text = String(v); }
        return text.length <= TAB_RECORD_CHARS ? v : { ok: (v as { ok?: unknown } | null)?.ok, clipped: text.slice(0, TAB_RECORD_CHARS) };
      });
  }

  grep(glob: string, pattern: string, opts?: { ignoreCase?: boolean }): Promise<unknown> {
    return this.#call('grep', { glob: String(glob), pattern: String(pattern), ...(opts?.ignoreCase ? { ignoreCase: true } : {}) },
      () => this.#ops.grep(String(glob), String(pattern), opts?.ignoreCase === true),
      (v) => ({ matches: (v as { matches?: unknown[] }).matches?.length ?? 0, truncated: (v as { truncated?: boolean }).truncated }));
  }
}
