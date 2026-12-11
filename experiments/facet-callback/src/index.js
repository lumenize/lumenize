// experiment-facet-callback — see RESULTS.md. One Durable Object, `Probe`, stands in for a Star.
// It loads HOOK_SOURCE through the Worker Loader, as a facet (`kind=facet`) or as a plain
// entrypoint (`kind=entry`), hands it an RpcTarget, and the loaded code calls back on it. With
// `kind=direct` it calls the same `run` in-process, on the same RpcTarget, with no loader at all.
// With `mode=spin` it loads a facet that never returns, as a Star loads an app's hook (scripts/spin.mjs).
import { DurableObject, RpcTarget } from 'cloudflare:workers';

// The stand-in for an app's install code. `run` calls back `n` times, waiting `gapMs` between
// calls when asked, and throws after `throwAfter` calls when asked. Its source is written into
// HOOK_SOURCE below, so the loaded code and the direct arm run the very same function.
async function run(api, n, gapMs, throwAfter) {
  if (gapMs < 0) {
    // All at once: every call is sent before any answer is awaited.
    const all = await Promise.all(Array.from({ length: n }, (_, i) => api.createNode('node-' + i)));
    return { calls: n, first: all[0] ?? null, last: all[n - 1] ?? null };
  }
  const answers = [];
  for (let i = 0; i < n; i++) {
    if (throwAfter !== null && i === throwAfter) throw new TypeError('install code threw after ' + i);
    answers.push(await api.createNode('node-' + i));
    if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
  }
  return { calls: n, first: answers[0] ?? null, last: answers[n - 1] ?? null };
}

const HOOK_SOURCE = `
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
${run.toString()}
async function tryFetch() {
  try { const r = await fetch('https://example.com/'); return 'reached: ' + r.status; }
  catch (e) { return 'refused: ' + e.message; }
}
export class HookFacet extends DurableObject {
  run(api, n, gapMs, throwAfter) { return run(api, n, gapMs, throwAfter); }
  tryFetch() { return tryFetch(); }
}
export class HookEntry extends WorkerEntrypoint {
  run(api, n, gapMs, throwAfter) { return run(api, n, gapMs, throwAfter); }
  tryFetch() { return tryFetch(); }
}
`;

const BUNDLE = 'facet-callback-v2';

// The spin arm (2026-12-03): a facet whose method never returns, loaded with or without
// `limits.cpuMs`, as a Star loads an app's onNewOntologyVersion hook. Each run gets a bundle id of
// its own, so no loader cache entry carries over between arms.
const SPIN_SOURCE = `
import { DurableObject } from 'cloudflare:workers';
export class SpinFacet extends DurableObject {
  spin() { for (;;) {} }
}
`;
const SPIN_BOUND_MS = 10_000;

const CTOR_KEY = 'ctor:armed';
const RACE_MS = 8_000;

/** What the Star hands the loaded code: each call is one synchronous write. */
class Api extends RpcTarget {
  #ctx;
  constructor(ctx) { super(); this.#ctx = ctx; }
  createNode(id) {
    const had = this.#ctx.storage.sql.exec('SELECT 1 FROM Nodes WHERE id = ?', id).toArray().length > 0;
    if (!had) this.#ctx.storage.sql.exec('INSERT INTO Nodes (id) VALUES (?)', id);
    return had ? 'exists' : 'created';
  }
}

/** Resolve to `{ timedOut: true }` if `p` has not settled in RACE_MS, so a block always ends. */
function raced(p) {
  return Promise.race([
    p.then((value) => ({ value }), (error) => ({ error: { name: error.name, message: error.message, remote: error.remote ?? null } })),
    new Promise((r) => setTimeout(() => r({ timedOut: true }), RACE_MS)),
  ]);
}

export class Probe extends DurableObject {
  // Set once per constructor run, so a ping that names a new one shows the object was reset.
  #life = crypto.randomUUID();

  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS Nodes (id TEXT PRIMARY KEY) WITHOUT ROWID');
    const armed = ctx.storage.kv.get(CTOR_KEY);
    if (armed) {
      // The `onStart` case: the constructor's own block, before any request is delivered.
      ctx.blockConcurrencyWhile(async () => {
        const outcome = await raced(this.#hook(armed.kind).run(new Api(ctx), armed.n, 0, null));
        ctx.storage.kv.put('ctor:result', { ...outcome, count: this.#count() });
        ctx.storage.kv.delete(CTOR_KEY);
      });
    }
  }

  #count() { return this.ctx.storage.sql.exec('SELECT COUNT(*) AS c FROM Nodes').one().c; }

  #worker() {
    return this.env.LOADER.get(BUNDLE, async () => ({
      compatibilityDate: '2026-10-01',
      mainModule: 'hook.js',
      modules: { 'hook.js': HOOK_SOURCE },
      globalOutbound: null,
    }));
  }

  #hook(kind) {
    if (kind === 'direct') return { run };
    if (kind === 'entry') return this.#worker().getEntrypoint('HookEntry');
    return this.ctx.facets.get(BUNDLE, async () => ({ class: this.#worker().getDurableObjectClass('HookFacet') }));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const q = (k, d) => url.searchParams.get(k) ?? d;
    const kind = q('kind', 'facet');
    const n = Number(q('n', '3'));
    const gapMs = Number(q('gap', '0'));
    const throwAfter = url.searchParams.has('throwAfter') ? Number(q('throwAfter')) : null;
    const mode = url.pathname.split('/').pop();
    const api = () => new Api(this.ctx);
    let body;
    if (mode === 'plain') {
      body = await raced(this.#hook(kind).run(api(), n, gapMs, throwAfter));
    } else if (mode === 'bcw') {
      body = await this.ctx.blockConcurrencyWhile(() => raced(this.#hook(kind).run(api(), n, gapMs, throwAfter)));
    } else if (mode === 'detached') {
      this.ctx.storage.kv.delete('detached:result');
      this.ctx.waitUntil(raced(this.#hook(kind).run(api(), n, gapMs, throwAfter)).then((o) => this.ctx.storage.kv.put('detached:result', o)));
      body = { started: true };
    } else if (mode === 'spin') {
      // Hand the spin to ctx.waitUntil, as the Star hands a hook's run, race it against a wall
      // bound as the Star does, then delete the facet as the Star does when a run settles.
      const cpuMs = url.searchParams.has('cpuMs') ? Number(q('cpuMs')) : null;
      const id = `spin-${cpuMs ?? 'none'}-${crypto.randomUUID()}`;
      this.ctx.storage.kv.delete('spin:result');
      const startedAt = Date.now();
      this.ctx.facets.delete('spin');
      const facet = this.ctx.facets.get('spin', () => ({
        class: this.env.LOADER.get(id, () => ({
          compatibilityDate: '2026-10-01',
          mainModule: 'spin.js',
          modules: { 'spin.js': SPIN_SOURCE },
          globalOutbound: null,
          ...(cpuMs === null ? {} : { limits: { cpuMs } }),
        })).getDurableObjectClass('SpinFacet'),
      }));
      let timer;
      const bound = new Promise((r) => { timer = setTimeout(() => r({ timedOut: true }), SPIN_BOUND_MS); });
      const run = Promise.race([
        facet.spin().then((value) => ({ value }), (error) => ({ error: { name: error.name, message: error.message, remote: error.remote ?? null } })),
        bound,
      ]).then((outcome) => {
        clearTimeout(timer);
        this.ctx.facets.delete('spin');
        this.ctx.storage.kv.put('spin:result', { ...outcome, cpuMs, life: this.#life, settledAfterMs: Date.now() - startedAt });
      });
      this.ctx.waitUntil(run);
      body = { started: true, cpuMs, life: this.#life };
    } else if (mode === 'ping') {
      body = { life: this.#life, at: Date.now(), spin: this.ctx.storage.kv.get('spin:result') ?? null };
    } else if (mode === 'count') {
      body = { detached: this.ctx.storage.kv.get('detached:result') ?? null };
    } else if (mode === 'fetch') {
      body = await raced(this.#hook(kind).tryFetch());
    } else if (mode === 'arm-ctor') {
      this.ctx.storage.kv.put(CTOR_KEY, { kind, n });
      await new Promise((r) => setTimeout(r, 0)); // a macrotask, so the write outlives the abort
      this.ctx.abort('arm-ctor');
    } else if (mode === 'ctor-result') {
      body = { result: this.ctx.storage.kv.get('ctor:result') ?? null, stillArmed: !!this.ctx.storage.kv.get(CTOR_KEY) };
    } else {
      return new Response('unknown mode', { status: 404 });
    }
    return Response.json({ mode, kind, n, count: this.#count(), ...body });
  }
}

export default {
  async fetch(request, env) {
    const [, name] = new URL(request.url).pathname.split('/');
    if (!name) return new Response('usage: /<object-name>/<mode>?kind=facet|entry&n=3', { status: 400 });
    return env.PROBE.getByName(name).fetch(request);
  },
};
