import { DurableObject } from 'cloudflare:workers';

const END = '9999-01-01T00:00:00.000Z';
const ROWS = 2000;

/**
 * Three tables of 2000 rows, each with ONE index, which is partial. A statement that uses the
 * index reads about 20 rows; one that cannot reads all 2000. So `rowsRead` says which happened,
 * and `EXPLAIN QUERY PLAN` says what the planner chose.
 */
export class PlanDO extends DurableObject<Env> {
  #seed(): void {
    const sql = this.ctx.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS ByFlag (id INTEGER PRIMARY KEY, stage TEXT NOT NULL, latest INTEGER NOT NULL)`);
    sql.exec(`CREATE INDEX IF NOT EXISTS idx_ByFlag_stage ON ByFlag(stage) WHERE latest = 1`);
    sql.exec(`CREATE TABLE IF NOT EXISTS ByText (id INTEGER PRIMARY KEY, stage TEXT NOT NULL, validTo TEXT NOT NULL)`);
    sql.exec(`CREATE INDEX IF NOT EXISTS idx_ByText_stage ON ByText(stage) WHERE validTo = '${END}'`);
    sql.exec(`CREATE TABLE IF NOT EXISTS ByNull (id INTEGER PRIMARY KEY, note TEXT)`);
    sql.exec(`CREATE INDEX IF NOT EXISTS idx_ByNull_note ON ByNull(note) WHERE note IS NOT NULL`);
    if (sql.exec(`SELECT COUNT(*) AS n FROM ByFlag`).one().n !== 0) return;
    for (let i = 0; i < ROWS; i++) {
      // One row in ten is "latest", and one row in ten has the stage asked for, so 20 rows are both.
      const latest = i % 10 === 0 ? 1 : 0;
      const stage = Math.floor(i / 10) % 10 === 0 ? 'open' : `s${Math.floor(i / 10) % 10}`;
      sql.exec(`INSERT INTO ByFlag (id, stage, latest) VALUES (?, ?, ?)`, i, stage, latest);
      sql.exec(`INSERT INTO ByText (id, stage, validTo) VALUES (?, ?, ?)`, i, stage, latest ? END : '2026-12-16T00:00:00.000Z');
      sql.exec(`INSERT INTO ByNull (id, note) VALUES (?, ?)`, i, i % 100 === 0 ? 'open' : null);
    }
  }

  #arm(name: string, statement: string, bindings: unknown[]) {
    const sql = this.ctx.storage.sql;
    // An INDEXED BY the planner cannot honor is refused, so an arm records the refusal.
    try { sql.exec(statement, ...bindings).toArray(); } catch (e) {
      return { name, statement, bindings, refused: e instanceof Error ? e.message : String(e) };
    }
    const plan = sql.exec(`EXPLAIN QUERY PLAN ${statement}`, ...bindings).toArray().map((row) => row.detail);
    const runs = [0, 1, 2].map(() => {
      const cursor = sql.exec(statement, ...bindings);
      const rows = cursor.toArray().length;
      return { rows, rowsRead: cursor.rowsRead };
    });
    return { name, statement, bindings, plan, runs };
  }

  run() {
    this.#seed();
    const sql = this.ctx.storage.sql;
    let version = 'refused';
    try { version = String(sql.exec(`SELECT sqlite_version() AS v`).one().v); } catch { /* not on the allowlist */ }
    const flag = (tail: string) => `SELECT id FROM ByFlag WHERE stage = ? AND ${tail}`;
    const text = (tail: string) => `SELECT id FROM ByText WHERE stage = ? AND ${tail}`;
    return {
      version,
      arms: [
        this.#arm('flag, literal', flag('latest = 1'), ['open']),
        this.#arm('flag, bound 1', flag('latest = ?'), ['open', 1]),
        this.#arm('flag, bound 0', flag('latest = ?'), ['open', 0]),
        this.#arm('flag, bound 1 after bound 0', flag('latest = ?'), ['open', 1]),
        this.#arm('flag, bound true', flag('latest = ?'), ['open', true]),
        this.#arm('text, literal', text(`validTo = '${END}'`), ['open']),
        this.#arm('text, bound', text('validTo = ?'), ['open', END]),
        this.#arm('text, bound other', text('validTo = ?'), ['open', '2026-12-16T00:00:00.000Z']),
        this.#arm('not null, bound', `SELECT id FROM ByNull WHERE note = ?`, ['open']),
        this.#arm('no index possible', `SELECT id FROM ByFlag WHERE stage = ?`, ['open']),
        this.#arm('flag, literal, INDEXED BY', `SELECT id FROM ByFlag INDEXED BY idx_ByFlag_stage WHERE stage = ? AND latest = 1`, ['open']),
        this.#arm('flag, bound 1, INDEXED BY', `SELECT id FROM ByFlag INDEXED BY idx_ByFlag_stage WHERE stage = ? AND latest = ?`, ['open', 1]),
      ],
    };
  }
}

export default {
  async fetch(_request: Request, env: Env): Promise<Response> {
    const stub = env.PLAN.get(env.PLAN.idFromName('plan'));
    return Response.json(await stub.run());
  },
} satisfies ExportedHandler<Env>;
