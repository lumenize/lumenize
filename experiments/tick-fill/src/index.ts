/**
 * What it costs to fill a chart's closed ticks from a host's history. RESULTS.md has the question,
 * the arms and the findings.
 *
 * One object holds one history depth, in a table `S` that is `Snapshots` as
 * packages/resources/src/snapshots.ts creates it, with its two indexes and one `@index` on a
 * Deal's `stage`. A `fill` call computes, for a list of ticks, one cell per tick, node and stage
 * over every Deal as it stood at that tick, by one of a few read strategies. Every strategy feeds
 * the same `add`, so their cells can be compared by checksum.
 *
 * Timing is the runtime's: each call logs `{ probe, seq }` first, and scripts/logs.mjs joins that
 * line to the invocation's cpuTimeMs in Workers Logs.
 */
import { DurableObject } from 'cloudflare:workers';
import { claimsOf, END_OF_TIME, momentOf, nodeId, resourceId, typeOf, uuid, valueOf, writeOf } from './fixture.js';

type Row = Record<string, SqlStorageValue>;
type Cell = { count: number; sum: number; sumSq: number; min: number; max: number; buckets: Map<number, number> };

export type Op =
  | { kind: 'ddl' }
  | { kind: 'info' }
  | { kind: 'seed'; from: number; count: number }
  | { kind: 'fill'; arm: 'sweep-pk' | 'sweep-written' | 'sweep-two-pass' | 'seek' | 'seek-current' | 'asof'; ticks: string[]; explain?: boolean }
  /** `groups` folds the fixture's 400 nodes into that many, so a node holds more Deals. */
  | { kind: 'store'; layout: 'cell' | 'tick'; def: string; ticks: string[]; groups?: number }
  /** Reads a definition's stored cells for some ticks and a set of nodes, and merges them per tick and stage, `reps` times. */
  | { kind: 'rollup'; layout: 'cell' | 'tick'; via?: 'range' | 'in'; def: string; ticks: string[]; nodes: string[]; reps?: number };

const FIELDS = `json_extract(value, '$.stage') AS stage, json_extract(value, '$.amount') AS amount`;
const S_FIELDS = `json_extract(s.value, '$.stage') AS stage, json_extract(s.value, '$.amount') AS amount`;

/** FNV-1a over a string. */
function fnv(s: string, h = 0x811c9dc5): number {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const INV_LN_GAMMA = 1 / Math.log(1.01 / 0.99);

/** Adds one value to the cell for a tick, node and stage: the base aggregations and a 1% DDSketch. */
function add(cells: Map<string, Cell>, tick: number, node: string, stage: string, x: number): void {
  const key = `${tick}|${node}|${stage}`;
  let c = cells.get(key);
  if (!c) { c = { count: 0, sum: 0, sumSq: 0, min: Infinity, max: -Infinity, buckets: new Map() }; cells.set(key, c); }
  c.count++; c.sum += x; c.sumSq += x * x;
  if (x < c.min) c.min = x;
  if (x > c.max) c.max = x;
  const b = Math.ceil(Math.log(x) * INV_LN_GAMMA);
  c.buckets.set(b, (c.buckets.get(b) ?? 0) + 1);
}

/** The first index whose tick is at or after `moment`. */
function firstTickAtOrAfter(ticks: string[], moment: string): number {
  let lo = 0;
  let hi = ticks.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (ticks[mid] < moment) lo = mid + 1; else hi = mid; }
  return lo;
}

/** An order-free checksum of every cell, so two strategies can be shown to agree. */
function checksum(cells: Map<string, Cell>): number {
  let check = 0;
  for (const [key, c] of cells) check = (check + fnv(`${key}|${c.count}|${c.sum}|${c.buckets.size}`)) >>> 0;
  return check;
}

const plainCell = (c: Cell) => ({ c: c.count, s: c.sum, q: c.sumSq, mn: c.min, mx: c.max, b: [...c.buckets] });
type Plain = ReturnType<typeof plainCell>;

/** Merges one stored cell into the rollup's cell for a tick and stage. */
function mergeInto(acc: Map<string, Cell>, key: string, c: Plain): void {
  let a = acc.get(key);
  if (!a) { a = { count: 0, sum: 0, sumSq: 0, min: Infinity, max: -Infinity, buckets: new Map() }; acc.set(key, a); }
  a.count += c.c; a.sum += c.s; a.sumSq += c.q;
  if (c.mn < a.min) a.min = c.mn;
  if (c.mx > a.max) a.max = c.mx;
  for (const [b, n] of c.b) a.buckets.set(b, (a.buckets.get(b) ?? 0) + n);
}

export class FillDO extends DurableObject<Env> {
  get #sql() { return this.ctx.storage.sql; }

  #plan(sql: string, params: string[]): string[] {
    return this.#sql.exec<{ id: number; parent: number; detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params)
      .toArray().map((r) => `${r.parent === 0 ? '' : '  '}${r.detail}`);
  }

  /** One write as `Snapshots.#write` makes it: read the current row by key, close it, open the new one. */
  #write(r: number, i: number, create: boolean): number {
    const id = resourceId(r);
    const validFrom = momentOf(i);
    let written = 0;
    if (!create) {
      const current = this.#sql.exec<{ validFrom: string }>(
        `SELECT validFrom FROM S WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`, id).toArray()[0];
      if (!current) throw new Error(`write ${i} updates resource ${r}, which has no row`);
      const close = this.#sql.exec(`UPDATE S SET validTo = ? WHERE resourceId = ? AND validFrom = ?`, validFrom, id, current.validFrom);
      close.toArray();
      written += close.rowsWritten;
    }
    const insert = this.#sql.exec(
      `INSERT INTO S (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, nodeId(r), typeOf(r), 'v1', validFrom, END_OF_TIME, claimsOf(r), 0, valueOf(r, i));
    insert.toArray();
    return written + insert.rowsWritten;
  }

  /** Every strategy, feeding `add`. Answers the cells and what the cursors counted. */
  #fill(arm: Extract<Op, { kind: 'fill' }>['arm'], ticks: string[], explain = false, groups?: number) {
    const groupOf = new Map<string, string>();
    if (groups) for (let k = 0; k < 400; k++) groupOf.set(uuid(1, k), `g${k % groups}`);
    const cells0 = new Map<string, Cell>();
    // Every strategy adds through this, so a fold of nodes into groups applies to all of them.
    const cells = { set: (k: string, c: Cell) => cells0.set(k, c), get: (k: string) => cells0.get(k) } as unknown as Map<string, Cell>;
    const add0 = add;
    const add_ = (m: Map<string, Cell>, t: number, node: string, stage: string, x: number) => add0(m, t, groupOf.get(node) ?? node, stage, x);
    const first = ticks[0];
    const last = ticks[ticks.length - 1];
    let rows = 0, rowsRead = 0, adds = 0, statements = 0;
    let plan: string[] | undefined;

    // A snapshot counts at every tick t with validFrom <= t < validTo.
    const spread = (node: string, from: string, to: string, stage: string, amount: number) => {
      for (let t = firstTickAtOrAfter(ticks, from); t < ticks.length && ticks[t] < to; t++) { add_(cells, t, node, stage, amount); adds++; }
    };

    if (arm === 'sweep-pk' || arm === 'sweep-written') {
      // One pass over every version of a Deal that overlaps the tick range. `+typeName` keeps the
      // planner off idx_S_written, so the pass walks the table in primary-key order.
      const sql = arm === 'sweep-pk'
        ? `SELECT nodeId, validFrom, validTo, ${FIELDS} FROM S WHERE +typeName = 'Deal' AND deleted = 0 AND validTo > ? AND validFrom <= ?`
        : `SELECT nodeId, validFrom, validTo, ${FIELDS} FROM S INDEXED BY idx_S_written WHERE typeName = 'Deal' AND validFrom <= ? AND validTo > ? AND deleted = 0`;
      const params = arm === 'sweep-pk' ? [first, last] : [last, first];
      if (explain) plan = this.#plan(sql, params);
      const cursor = this.#sql.exec<Row>(sql, ...params);
      for (const row of cursor) { rows++; spread(row.nodeId as string, row.validFrom as string, row.validTo as string, row.stage as string, row.amount as number); }
      rowsRead += cursor.rowsRead; statements++;
    } else if (arm === 'sweep-two-pass') {
      // Pass one reads no JSON. Pass two reads the fields of only the versions that span a tick.
      const scan = `SELECT resourceId, validFrom, validTo FROM S WHERE +typeName = 'Deal' AND deleted = 0 AND validTo > ? AND validFrom <= ?`;
      const fetch = `SELECT nodeId, ${FIELDS} FROM S WHERE resourceId = ? AND validFrom = ?`;
      if (explain) plan = [...this.#plan(scan, [first, last]), ...this.#plan(fetch, ['x', first])];
      const cursor = this.#sql.exec<Row>(scan, first, last);
      const spanning: [string, string, string][] = [];
      for (const row of cursor) {
        rows++;
        const t = firstTickAtOrAfter(ticks, row.validFrom as string);
        if (t < ticks.length && ticks[t] < (row.validTo as string)) spanning.push([row.resourceId as string, row.validFrom as string, row.validTo as string]);
      }
      rowsRead += cursor.rowsRead; statements++;
      for (const [id, from, to] of spanning) {
        const one = this.#sql.exec<Row>(fetch, id, from);
        for (const row of one) spread(row.nodeId as string, from, to, row.stage as string, row.amount as number);
        rowsRead += one.rowsRead; statements++;
      }
    } else if (arm === 'seek' || arm === 'seek-current') {
      // Per tick: for each Deal that is current now, seek its version at the tick by primary key.
      // Left to itself (`seek`) the planner finds the current Deals through idx_S_written, which
      // holds every version. `seek-current` names the index that holds only current Deals.
      const from = arm === 'seek' ? 'S c' : 'S c INDEXED BY "idx_S_q_Deal:stage"';
      const sql = `SELECT s.nodeId, ${S_FIELDS}
        FROM ${from} JOIN S s ON s.resourceId = c.resourceId
          AND s.validFrom = (SELECT max(validFrom) FROM S WHERE resourceId = c.resourceId AND validFrom <= ?)
        WHERE c.typeName = 'Deal' AND c.validTo = '${END_OF_TIME}' AND c.deleted = 0 AND s.validTo > ? AND s.deleted = 0`;
      if (explain) plan = this.#plan(sql, [first, first]);
      for (let t = 0; t < ticks.length; t++) {
        const cursor = this.#sql.exec<Row>(sql, ticks[t], ticks[t]);
        for (const row of cursor) { rows++; add_(cells, t, row.nodeId as string, row.stage as string, row.amount as number); adds++; }
        rowsRead += cursor.rowsRead; statements++;
      }
    } else {
      // Per tick: scan the table for what stood at the tick.
      const sql = `SELECT nodeId, ${FIELDS} FROM S WHERE +typeName = 'Deal' AND deleted = 0 AND validFrom <= ? AND validTo > ?`;
      if (explain) plan = this.#plan(sql, [first, first]);
      for (let t = 0; t < ticks.length; t++) {
        const cursor = this.#sql.exec<Row>(sql, ticks[t], ticks[t]);
        for (const row of cursor) { rows++; add_(cells, t, row.nodeId as string, row.stage as string, row.amount as number); adds++; }
        rowsRead += cursor.rowsRead; statements++;
      }
    }
    return { cells: cells0, rows, rowsRead, adds, statements, plan };
  }

  run(seq: number, op: Op): object {
    console.log({ probe: 'fill', seq });
    switch (op.kind) {
      case 'ddl': {
        this.#sql.exec(`
          CREATE TABLE IF NOT EXISTS S (
            resourceId TEXT NOT NULL, nodeId TEXT NOT NULL, typeName TEXT NOT NULL, ontologyVersion TEXT NOT NULL,
            validFrom TEXT NOT NULL, validTo TEXT NOT NULL DEFAULT '${END_OF_TIME}', recordedClaims TEXT NOT NULL,
            deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)), value TEXT NOT NULL,
            PRIMARY KEY (resourceId, validFrom)
          ) WITHOUT ROWID;
          CREATE INDEX IF NOT EXISTS idx_S_node ON S(nodeId, typeName) WHERE validTo = '${END_OF_TIME}';
          CREATE INDEX IF NOT EXISTS idx_S_written ON S(typeName, validFrom);
          CREATE INDEX IF NOT EXISTS "idx_S_q_Deal:stage" ON S(json_extract(value, '$.stage'))
            WHERE typeName = 'Deal' AND validTo = '${END_OF_TIME}' AND deleted = 0;
          CREATE TABLE IF NOT EXISTS CellsByCell (
            def TEXT NOT NULL, tick TEXT NOT NULL, nodeId TEXT NOT NULL, dims TEXT NOT NULL, cell TEXT NOT NULL,
            PRIMARY KEY (def, tick, nodeId, dims)
          ) WITHOUT ROWID;
          CREATE TABLE IF NOT EXISTS CellsByTick (
            def TEXT NOT NULL, tick TEXT NOT NULL, chunk INTEGER NOT NULL, body TEXT NOT NULL,
            PRIMARY KEY (def, tick, chunk)
          ) WITHOUT ROWID;`);
        return {};
      }
      case 'info': return {
        databaseSize: this.#sql.databaseSize,
        seeded: this.ctx.storage.kv.get<number>('seeded') ?? 0,
        rows: this.#sql.exec<{ n: number }>(`SELECT count(*) AS n FROM S`).one().n,
      };
      case 'seed': {
        const seeded = this.ctx.storage.kv.get<number>('seeded') ?? 0;
        if (op.from !== seeded) return { seeded, skipped: true };
        let rowsWritten = 0;
        this.ctx.storage.transactionSync(() => {
          for (let i = op.from; i < op.from + op.count; i++) {
            const { r, create } = writeOf(i);
            rowsWritten += this.#write(r, i, create);
          }
          this.ctx.storage.kv.put('seeded', op.from + op.count);
        });
        return { seeded: op.from + op.count, rowsWritten };
      }
      case 'fill': {
        const f = this.#fill(op.arm, op.ticks, op.explain);
        return { cells: f.cells.size, rows: f.rows, rowsRead: f.rowsRead, adds: f.adds, statements: f.statements, check: checksum(f.cells), plan: f.plan };
      }
      case 'store': {
        const { cells } = this.#fill('sweep-pk', op.ticks, false, op.groups);
        const before = this.#sql.databaseSize;
        let rowsWritten = 0, bytes = 0;
        this.ctx.storage.transactionSync(() => {
          if (op.layout === 'cell') {
            // One row per cell.
            for (const [key, c] of cells) {
              const [t, node, stage] = key.split('|');
              const body = JSON.stringify(plainCell(c));
              bytes += body.length;
              const w = this.#sql.exec(`INSERT INTO CellsByCell (def, tick, nodeId, dims, cell) VALUES (?, ?, ?, ?, ?)`, op.def, op.ticks[Number(t)], node, stage, body);
              w.toArray();
              rowsWritten += w.rowsWritten;
            }
          } else {
            // One row per tick holding every node's cells, split so no row passes 1 MB.
            const byTick = new Map<string, [string, string, object][]>();
            for (const [key, c] of cells) {
              const [t, node, stage] = key.split('|');
              let list = byTick.get(t);
              if (!list) { list = []; byTick.set(t, list); }
              list.push([node, stage, plainCell(c)]);
            }
            for (const [t, list] of byTick) {
              const body = JSON.stringify(list);
              bytes += body.length;
              for (let chunk = 0, at = 0; at < body.length; chunk++, at += 1_000_000) {
                const w = this.#sql.exec(`INSERT INTO CellsByTick (def, tick, chunk, body) VALUES (?, ?, ?, ?)`, op.def, op.ticks[Number(t)], chunk, body.slice(at, at + 1_000_000));
                w.toArray();
                rowsWritten += w.rowsWritten;
              }
            }
          }
        });
        return { cells: cells.size, rowsWritten, bytes, grew: this.#sql.databaseSize - before };
      }
      case 'rollup': {
        const want = new Set(op.nodes);
        let out: object = {};
        for (let rep = 0; rep < (op.reps ?? 1); rep++) {
          const acc = new Map<string, Cell>();
          let rowsRead = 0, merged = 0, bytes = 0;
          for (const tick of op.ticks) {
            if (op.layout === 'cell' && op.via === 'in') {
              // One seek per node of the set.
              const c = this.#sql.exec<Row>(`SELECT dims, cell FROM CellsByCell WHERE def = ? AND tick = ? AND nodeId IN (SELECT value FROM json_each(?))`, op.def, tick, JSON.stringify(op.nodes));
              for (const row of c) { bytes += (row.cell as string).length; mergeInto(acc, `${tick}|${row.dims}`, JSON.parse(row.cell as string)); merged++; }
              rowsRead += c.rowsRead;
            } else if (op.layout === 'cell') {
              // Every cell of the tick, kept or dropped in code.
              const c = this.#sql.exec<Row>(`SELECT nodeId, dims, cell FROM CellsByCell WHERE def = ? AND tick = ?`, op.def, tick);
              for (const row of c) {
                if (!want.has(row.nodeId as string)) continue;
                bytes += (row.cell as string).length; mergeInto(acc, `${tick}|${row.dims}`, JSON.parse(row.cell as string)); merged++;
              }
              rowsRead += c.rowsRead;
            } else {
              const c = this.#sql.exec<Row>(`SELECT body FROM CellsByTick WHERE def = ? AND tick = ? ORDER BY chunk`, op.def, tick);
              let body = '';
              for (const row of c) body += row.body as string;
              rowsRead += c.rowsRead;
              bytes += body.length;
              if (!body) continue;
              for (const [node, stage, cell] of JSON.parse(body) as [string, string, Plain][]) {
                if (!want.has(node)) continue;
                mergeInto(acc, `${tick}|${stage}`, cell); merged++;
              }
            }
          }
          if (rep === 0) out = { rollupCells: acc.size, merged, rowsRead, bytes, check: checksum(acc) };
        }
        return { ...out, reps: op.reps ?? 1 };
      }
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const key = (env as Env & { KEY?: string }).KEY;
    if (!key || request.headers.get('x-key') !== key) return new Response('no', { status: 403 });
    const [, route, instance] = new URL(request.url).pathname.split('/');
    if (route !== 'run' || !instance || request.method !== 'POST') return new Response('Not Found', { status: 404 });
    const { seq, op } = await request.json<{ seq: number; op: Op }>();
    try {
      return Response.json(await env.FILL.getByName(instance, { locationHint: 'enam' }).run(seq, op));
    } catch (e) {
      return new Response(e instanceof Error ? `${e.name}: ${e.message}` : String(e), { status: 500 });
    }
  },
};
