import { DurableObject } from 'cloudflare:workers';

// Does one Durable Object's `ctx.abort()`, or the destroy of its container, reset another object of
// the same class that shares its isolate? Found 2026-12-08 on `test-nebula`: a Galaxy mid-build lost
// its instance within a second of another Galaxy's scope deletion, whose teardown destroys its
// container and ends in `ctx.abort()`, and in three of seven cases the deleted Galaxy's own teardown
// failed with "Durable Object reset because its code was updated."
//
// Each probe reports the isolate it runs in (a module-scope id) and its own instance (an id made in
// the constructor). The Worker finds two probes in one isolate, holds a call open on one (B), acts on
// the other (A), and reports what became of B's call and B's instance. A probe in another isolate,
// held the same way, is the control. The modes are what A does:
//   hold / idle — `ctx.abort()` with no container, B held or not
//   destroy     — A starts its container, then awaits `ctx.container.destroy()`
//   teardown    — as `ScopedMeshDO.teardownScope` on a Galaxy: destroy, deleteAll, a macrotask, abort
// `bBox=1` starts a container on B too, before B's call is held.

// Made on first use: a Worker may not generate random values at module scope.
let isolateId: string | undefined;
const isolate = (): string => (isolateId ??= crypto.randomUUID());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Who = { isolate: string; instance: string };

export class Probe extends DurableObject<Env> {
  #instance = crypto.randomUUID();
  #exit: string | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS Log (t TEXT, instance TEXT, kind TEXT)');
    ctx.storage.sql.exec('INSERT INTO Log VALUES (?, ?, ?)', new Date().toISOString(), this.#instance, 'construct');
  }

  /** Holds the call open for `ms`, writing a heartbeat every 2 s, so a reset shows as the old
   *  instance's beats stopping and a new instance's `construct` row. */
  async longHold(ms: number): Promise<Who> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      this.ctx.storage.sql.exec('INSERT INTO Log VALUES (?, ?, ?)', new Date().toISOString(), this.#instance, 'beat');
      await sleep(2000);
    }
    return this.who();
  }

  /** Starts the same heartbeat loop detached, held only by `ctx.waitUntil`, and returns at once:
   *  the shape of a mesh call's work after its early ack, a build's included. */
  detach(ms: number): void {
    this.ctx.waitUntil(this.longHold(ms).catch(() => {}));
  }

  log(): { t: string; instance: string; kind: string }[] {
    return this.ctx.storage.sql.exec<{ t: string; instance: string; kind: string }>('SELECT * FROM Log ORDER BY t').toArray();
  }

  who(): Who & { running?: boolean; exit?: string } {
    return { isolate: isolate(), instance: this.#instance, running: this.ctx.container?.running, exit: this.#exit };
  }

  /** Holds the call open for `ms`, as a build holds its caller's call. */
  async hold(ms: number): Promise<Who> {
    await sleep(ms);
    return this.who();
  }

  /** Starts the container with a monitor, as `@cloudflare/computer`'s backend does, and waits
   *  until it answers on 8080. Returns the milliseconds that took. */
  async startBox(): Promise<number> {
    const c = this.ctx.container;
    if (!c) throw new Error('no ctx.container');
    const t0 = performance.now();
    if (!c.running) {
      const images = (c as unknown as { images?: Record<string, unknown> }).images ?? {};
      c.start({ image: images.box, instance: 'lite', enableInternet: false } as Parameters<typeof c.start>[0]);
      c.monitor().then(() => { this.#exit = 'exited'; }, (e) => { this.#exit = `exit: ${msg(e)}`; });
    }
    for (let i = 0; i < 240; i++) {
      try {
        const r = await c.getTcpPort(8080).fetch('http://box/');
        if (r.status < 500) return Math.round(performance.now() - t0);
      } catch { /* not up yet */ }
      await sleep(250);
    }
    throw new Error('container never answered on 8080');
  }

  async destroyBox(): Promise<void> {
    await this.ctx.container?.destroy();
  }

  /** As `ScopedMeshDO`'s teardown ends: a macrotask, then the abort. */
  async kill(): Promise<void> {
    await sleep(0);
    this.ctx.abort('neighbor-test');
  }

  /** As a Galaxy's scope deletion: destroy the container, wipe, yield a macrotask, abort. */
  async teardown(): Promise<void> {
    try { await this.ctx.container?.destroy(); } catch { /* as beforeScopeTeardown */ }
    await this.ctx.storage.deleteAll();
    await sleep(0);
    this.ctx.abort('neighbor-test');
  }
}

export default {
  async fetch(request, env) {
    try { return await run(request, env); } catch (e) { return new Response(`threw: ${msg(e)}\n${(e as Error)?.stack ?? ''}`, { status: 500 }); }
  },
} satisfies ExportedHandler<Env>;

async function run(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/hold') {
    const stub = env.PROBE.getByName(url.searchParams.get('name') ?? 'hold');
    const ms = Number(url.searchParams.get('ms') ?? 60000);
    const t0 = new Date().toISOString();
    const out = await stub.longHold(ms).then((w) => ({ ok: w }), (e) => ({ error: msg(e) }));
    return Response.json({ t0, t1: new Date().toISOString(), ...out });
  }
  if (url.pathname === '/detach') {
    await env.PROBE.getByName(url.searchParams.get('name') ?? 'detach').detach(Number(url.searchParams.get('ms') ?? 60000));
    return Response.json({ t0: new Date().toISOString(), detached: true });
  }
  if (url.pathname === '/box') {
    // A build cycle's container work: destroy the last container, then start a fresh one.
    const stub = env.PROBE.getByName(url.searchParams.get('name') ?? 'box');
    const t0 = new Date().toISOString();
    const before = await stub.who().catch((e) => ({ error: msg(e) }));
    const out = await (async () => { await stub.destroyBox(); return stub.startBox(); })().then((ms) => ({ ok: ms }), (e) => ({ error: msg(e) }));
    const after = await stub.who().catch((e) => ({ error: msg(e) }));
    return Response.json({ t0, before, ...out, after });
  }
  if (url.pathname === '/who') {
    return Response.json(await env.PROBE.getByName(url.searchParams.get('name') ?? 'who').who());
  }
  if (url.pathname === '/log') {
    return Response.json(await env.PROBE.getByName(url.searchParams.get('name') ?? 'hold').log());
  }
  if (url.pathname === '/spawn') {
    // Makes `n` probes named `<prefix>-<i>` and reports the isolate each one runs in.
    const prefix = url.searchParams.get('prefix') ?? crypto.randomUUID().slice(0, 8);
    const n = Number(url.searchParams.get('n') ?? 24);
    const names = Array.from({ length: n }, (_, i) => `${prefix}-${i}`);
    const seen = await Promise.all(names.map((name) => env.PROBE.getByName(name).who()));
    return Response.json(names.map((name, i) => ({ name, ...seen[i] })));
  }
  if (url.pathname === '/kill') {
    // One probe's `ctx.abort()`, as a scope deletion's teardown ends.
    const t0 = new Date().toISOString();
    const out = await env.PROBE.getByName(url.searchParams.get('name') ?? 'kill').kill().then(() => 'returned', (e) => `threw: ${msg(e)}`);
    return Response.json({ t0, out });
  }
  if (url.pathname === '/teardown') {
    // One probe's Galaxy-shaped teardown: destroy its container, wipe, a macrotask, abort.
    const t0 = new Date().toISOString();
    const out = await env.PROBE.getByName(url.searchParams.get('name') ?? 'teardown').teardown().then(() => 'returned', (e) => `threw: ${msg(e)}`);
    return Response.json({ t0, t1: new Date().toISOString(), out });
  }
  if (url.pathname !== '/run') return new Response('route: /run?n=&holdMs=&mode=hold|idle|destroy|teardown&bBox=1\n', { status: 404 });
  const n = Number(url.searchParams.get('n') ?? 24);
  const holdMs = Number(url.searchParams.get('holdMs') ?? 6000);
  const mode = url.searchParams.get('mode') ?? 'hold';
  const bBox = url.searchParams.get('bBox') === '1';
  const run = crypto.randomUUID().slice(0, 8);
  const stubs = Array.from({ length: n }, (_, i) => env.PROBE.getByName(`${run}-${i}`));
  const seen = await Promise.all(stubs.map((s) => s.who()));
  const byIsolate = new Map<string, number[]>();
  seen.forEach((w, i) => byIsolate.set(w.isolate, [...(byIsolate.get(w.isolate) ?? []), i]));
  const shared = [...byIsolate.values()].find((ix) => ix.length >= 2);
  const isolates = [...byIsolate.values()].map((ix) => ix.length);
  if (!shared) return Response.json({ run, isolates, result: 'no two probes shared an isolate' });
  const [a, b] = shared;
  const control = seen.findIndex((w) => w.isolate !== seen[a].isolate);
  const withBox = mode === 'destroy' || mode === 'teardown';
  const boxA = withBox ? await stubs[a].startBox().then((ms) => ms, (e) => `threw: ${msg(e)}`) : undefined;
  const boxB = bBox ? await stubs[b].startBox().then((ms) => ms, (e) => `threw: ${msg(e)}`) : undefined;
  const before = { a: await stubs[a].who(), b: await stubs[b].who(), control: control >= 0 ? await stubs[control].who() : undefined };
  const held = mode !== 'idle';
  const holdB = held ? stubs[b].hold(holdMs).then((w) => ({ ok: w }), (e) => ({ error: msg(e) })) : undefined;
  const holdC = held && control >= 0 ? stubs[control].hold(holdMs).then((w) => ({ ok: w }), (e) => ({ error: msg(e) })) : undefined;
  await sleep(1000);
  const act = mode === 'destroy' ? stubs[a].destroyBox() : mode === 'teardown' ? stubs[a].teardown() : stubs[a].kill();
  const actA = await act.then(() => 'returned', (e) => `threw: ${msg(e)}`);
  const heldB = holdB ? await holdB : undefined;
  const heldC = holdC ? await holdC : undefined;
  await sleep(500);
  const afterA = await stubs[a].who().catch((e) => ({ error: msg(e) }));
  const afterB = await stubs[b].who().catch((e) => ({ error: msg(e) }));
  const afterC = control >= 0 ? await stubs[control].who().catch((e) => ({ error: msg(e) })) : undefined;
  if (bBox) await stubs[b].destroyBox().catch(() => {});
  if (mode === 'destroy') await stubs[a].destroyBox().catch(() => {});
  return Response.json({
    run, isolates, mode, holdMs, bBox, boxA, boxB, actA,
    a: { before: before.a, after: afterA },
    b: { before: before.b, held: heldB, after: afterB },
    control: control >= 0 ? { before: before.control, held: heldC, after: afterC } : 'none',
  });
}
