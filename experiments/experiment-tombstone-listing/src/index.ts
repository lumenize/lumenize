/**
 * What it costs to list the resources of a type whose latest snapshot is a tombstone.
 * RESULTS.md has the question, the arms and the findings.
 *
 * One object holds two tables, each a copy of `Snapshots` as the plane will create it once a
 * delete writes a tombstone covering no time: `S_T` carries a partial index over tombstones, and
 * `S_Z` does not. Both hold the same writes, made as a live host makes them with the indexes
 * already on. The object is a statement runner: the driver (scripts/) writes every statement, and
 * each `run` call executes one operation and answers what the sql cursor counted.
 *
 * Timing is the runtime's, not the object's: `run` logs `{ probe, seq }` first, and
 * scripts/logs.mjs joins that line to the invocation's cpuTimeMs in Workers Logs. The object's
 * own clock does not move during synchronous work (experiments/do-read-cache).
 */
import { DurableObject } from 'cloudflare:workers';
import { claimsOf, END_OF_TIME, momentOf, nodeId, resourceId, typeOf, valueOf, writeOf } from './fixture.js';

const LOCATION_HINT = 'enam';

type Param = string | number;
type Row = Record<string, SqlStorageValue>;
type Kind = 'create' | 'update' | 'delete' | 'undelete';

export type Op =
  | { kind: 'noop' }
  | { kind: 'info'; tables: string[] }
  | { kind: 'ddl'; sql: string[] }
  | { kind: 'seed'; table: string; from: number; count: number }
  /** One statement, `reps` times. `rowsOut` answers its rows too, for small bookkeeping reads. */
  | { kind: 'sql'; sql: string; params?: Param[]; reps?: number; explain?: boolean; rowsOut?: boolean }
  | { kind: 'writes'; table: string; n: number };

/** FNV-1a over a string, so two ways of reading the same rows can be shown to agree. */
function fnv(s: string, h = 0x811c9dc5): number {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const TABLE = /^S_[A-Za-z0-9]+$/;

export class ListingDO extends DurableObject<Env> {
  get #sql() {
    return this.ctx.storage.sql;
  }

  #plan(sql: string, params: Param[]): string[] {
    return this.#sql.exec<{ id: number; parent: number; detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params)
      .toArray().map((r) => `${r.parent === 0 ? '' : '  '}${r.detail}`);
  }

  /**
   * One write as the plane will make it. A create or an undelete opens a row. An update reads the
   * current row by key, closes it and opens the next. A delete reads it, closes it at the delete's
   * moment and inserts a tombstone whose `validFrom` and `validTo` are both that moment, holding
   * the value it deleted. An undelete leaves the tombstone as it is. Answers what each statement's
   * cursor counted.
   */
  #write(table: string, r: number, i: number, kind: Kind) {
    const id = resourceId(r);
    const moment = momentOf(i);
    let read = 0, closeWritten = 0;
    let value = valueOf(r, i);
    if (kind === 'update' || kind === 'delete') {
      const cur = this.#sql.exec<{ validFrom: string; validTo: string; value: string }>(
        `SELECT validFrom, validTo, value FROM ${table} WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`, id);
      const current = cur.toArray()[0];
      read += cur.rowsRead;
      if (!current || current.validTo !== END_OF_TIME) throw new Error(`write ${i} (${kind}) of resource ${r} found no current row`);
      const close = this.#sql.exec(`UPDATE ${table} SET validTo = ? WHERE resourceId = ? AND validFrom = ?`, moment, id, current.validFrom);
      close.toArray();
      read += close.rowsRead;
      closeWritten = close.rowsWritten;
      if (kind === 'delete') value = current.value;
    }
    const insert = this.#sql.exec(
      `INSERT INTO ${table} (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, nodeId(r), typeOf(r), 'v1', moment, kind === 'delete' ? moment : END_OF_TIME, claimsOf(r), kind === 'delete' ? 1 : 0, value);
    insert.toArray();
    return { read: read + insert.rowsRead, closeWritten, insertWritten: insert.rowsWritten };
  }

  run(seq: number, op: Op): object {
    console.log({ probe: 'run', seq });
    switch (op.kind) {
      case 'noop': return {};
      case 'info': return {
        databaseSize: this.#sql.databaseSize,
        seeded: Object.fromEntries(op.tables.map((t) => [t, this.ctx.storage.kv.get<number>(`seeded:${t}`) ?? 0])),
        indexes: this.#sql.exec<{ name: string; sql: string }>(`SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name`).toArray(),
      };
      case 'ddl': {
        const out = [];
        for (const sql of op.sql) {
          const c = this.#sql.exec(sql);
          c.toArray();
          out.push({ sql, rowsRead: c.rowsRead, rowsWritten: c.rowsWritten });
        }
        return { ddl: out, databaseSize: this.#sql.databaseSize };
      }
      case 'seed': {
        if (!TABLE.test(op.table)) throw new Error('bad table');
        const key = `seeded:${op.table}`;
        const seeded = this.ctx.storage.kv.get<number>(key) ?? 0;
        if (op.from !== seeded) return { seeded, skipped: true };
        let rowsWritten = 0;
        this.ctx.storage.transactionSync(() => {
          for (let i = op.from; i < op.from + op.count; i++) {
            const w = writeOf(i);
            if (!w) continue;
            const counted = this.#write(op.table, w.r, i, w.kind as Kind);
            rowsWritten += counted.closeWritten + counted.insertWritten;
          }
          this.ctx.storage.kv.put(key, op.from + op.count);
        });
        return { seeded: op.from + op.count, rowsWritten };
      }
      case 'sql': {
        const params = op.params ?? [];
        const plan = op.explain ? this.#plan(op.sql, params) : undefined;
        let out: object = {};
        for (let rep = 0; rep < (op.reps ?? 1); rep++) {
          const cursor = this.#sql.exec<Row>(op.sql, ...params);
          let rows = 0, bytes = 0, check = 0;
          const kept: Row[] = [];
          for (const row of cursor) {
            rows++;
            if (typeof row.value === 'string') bytes += row.value.length;
            if (rep === 0) {
              check = (check + fnv(`${row.resourceId}|${row.validFrom}`)) >>> 0;
              if (op.rowsOut && kept.length < 500) kept.push(row);
            }
          }
          if (rep === 0) out = { rows, bytes, rowsRead: cursor.rowsRead, rowsWritten: cursor.rowsWritten, check, out: op.rowsOut ? kept : undefined };
        }
        return { ...out, plan, reps: op.reps ?? 1 };
      }
      case 'writes': return this.#runWrites(op);
    }
  }

  /**
   * `n` of each kind of write on resources past the seeded ones, with each statement's
   * `rowsWritten`: a create, an update, a delete, an undelete and a second delete, of a Deal and
   * of a Contact. A counter in storage keeps two calls from reusing a resource or a moment, and
   * the call is one transaction, so a retried call never meets half of its first attempt.
   */
  #runWrites(op: Extract<Op, { kind: 'writes' }>) {
    if (!TABLE.test(op.table)) throw new Error('bad table');
    const tally: Record<string, { n: number; closeWritten: number[]; insertWritten: number[]; read: number[] }> = {};
    const note = (key: string, w: { read: number; closeWritten: number; insertWritten: number }) => {
      const t = (tally[key] ??= { n: 0, closeWritten: [], insertWritten: [], read: [] });
      t.n++;
      for (const k of ['closeWritten', 'insertWritten', 'read'] as const) if (!t[k].includes(w[k])) t[k].push(w[k]);
    };
    this.ctx.storage.transactionSync(() => {
      const saltKey = `writesSalt:${op.table}`;
      const salt = (this.ctx.storage.kv.get<number>(saltKey) ?? 0) + 1;
      this.ctx.storage.kv.put(saltKey, salt);
      let i = 10_000_000 + salt * 100_000;
      for (const parity of [0, 1]) {
        for (let k = 0; k < op.n; k++) {
          const r = 10_000_000 + (salt * 1000 + k) * 2 + parity;
          const type = typeOf(r);
          note(`${type} create`, this.#write(op.table, r, i++, 'create'));
          note(`${type} update`, this.#write(op.table, r, i++, 'update'));
          note(`${type} delete`, this.#write(op.table, r, i++, 'delete'));
          note(`${type} undelete`, this.#write(op.table, r, i++, 'undelete'));
          note(`${type} delete again`, this.#write(op.table, r, i++, 'delete'));
        }
      }
    });
    return { tally };
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.BENCH_TOKEN || request.headers.get('x-bench-token') !== env.BENCH_TOKEN) {
      return new Response('Unauthorized', { status: 401 });
    }
    const url = new URL(request.url);
    const [, route, instance] = url.pathname.split('/');
    if (route !== 'run' || !instance || request.method !== 'POST') return new Response('Not Found', { status: 404 });
    const { seq, op } = await request.json<{ seq: number; op: Op }>();
    const stub = env.LISTING.getByName(instance, { locationHint: LOCATION_HINT });
    // The Worker's clock is fine around an RPC: the object's work is the Worker's wait.
    const t0 = Date.now();
    try {
      const out = await stub.run(seq, op);
      return Response.json({ ...out, workerMs: Date.now() - t0, workerColo: (request.cf as { colo?: string } | undefined)?.colo });
    } catch (e) {
      return new Response(e instanceof Error ? `${e.name}: ${e.message}` : String(e), { status: 500 });
    }
  },
};
