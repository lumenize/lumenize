/**
 * Shared by the driver scripts: the deployed URL, the token, each table's DDL, and `call`.
 * Deployed only: Workers Logs, which times the object's work, exists nowhere else.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { END_OF_TIME } from '../src/fixture.js';

export const DIR = fileURLToPath(new URL('..', import.meta.url));
export const RESULTS = join(DIR, 'results');
export const BASE = process.env.BASE?.replace(/\/$/, '');
if (!BASE || /localhost|127\.0\.0\.1/.test(BASE)) throw new Error('set BASE to the deployed URL: this experiment runs deployed only');
const TOKEN = /^BENCH_TOKEN=(.+)$/m.exec(readFileSync(join(DIR, '.dev.vars'), 'utf8'))?.[1].trim();
if (!TOKEN) throw new Error('BENCH_TOKEN is missing from experiments/experiment-tombstone-listing/.dev.vars');

/** The one object, and its two tables: `S_T` with the partial index over tombstones, `S_Z` without. */
export const OBJECT = 'h1';
export const TABLES = ['S_Z', 'S_T'];
export const written = (t) => `idx_${t}_written`;
export const tombstones = (t) => `idx_${t}_tombstones`;

/**
 * `Snapshots` as packages/resources/src/snapshots.ts creates it, under the table's name, less the
 * foreign key to `Nodes`, which the org-tree build removes. `idx_…_node` and `idx_…_written` are
 * the plane's own two indexes.
 */
export const tableDdl = (t) => [
  `CREATE TABLE IF NOT EXISTS ${t} (
    resourceId TEXT NOT NULL,
    nodeId TEXT NOT NULL,
    typeName TEXT NOT NULL,
    ontologyVersion TEXT NOT NULL,
    validFrom TEXT NOT NULL,
    validTo TEXT NOT NULL DEFAULT '${END_OF_TIME}',
    recordedClaims TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    value TEXT NOT NULL,
    PRIMARY KEY (resourceId, validFrom)
  ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS idx_${t}_node ON ${t}(nodeId, typeName) WHERE validTo = '${END_OF_TIME}'`,
  `CREATE INDEX IF NOT EXISTS ${written(t)} ON ${t}(typeName, validFrom)`,
];
/** The candidate: every tombstone of a type, in resource-id order, which is the order a query pages in. */
export const tombstoneDdl = (t) => `CREATE INDEX IF NOT EXISTS ${tombstones(t)} ON ${t}(typeName, resourceId) WHERE deleted = 1`;
export const ddlOf = (t) => [...tableDdl(t), ...(t === 'S_T' ? [tombstoneDdl(t)] : [])];

// Every call carries a seq, so each object invocation is numbered in the order the driver made it.
let seq = Date.now() * 1000;
export async function call(op, tries = 5) {
  const s = ++seq;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${BASE}/run/${OBJECT}`, {
        method: 'POST', headers: { 'x-bench-token': TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ seq: s, op }),
      });
      const body = await res.text();
      if (!res.ok) throw new Error(`${res.status} ${body.slice(0, 300)}`);
      return { seq: s, ...JSON.parse(body) };
    } catch (e) {
      // workers.dev resets a connection from this machine a few times an hour.
      if (attempt >= tries || /^4\d\d /.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}
