// experiment-facet-join-cost — see RESULTS.md. One Durable Object, `Store`, holds orders and their
// line items in the resources engine's Snapshots table, each type with a partial index on the field
// a query looks up. It joins each batch of orders to its line items three ways: an include (one
// query for the orders, then one $in query for their items), N+1 awaited (one query per order), and
// N+1 sent together. Each join runs in the object (`direct`), in a facet loaded through the Worker
// Loader (`facet`), or in a plain loaded entrypoint (`entry`). The loaded code reads through an
// RpcTarget the object hands it, as a stored procedure would read through the engine.
import { DurableObject, RpcTarget } from 'cloudflare:workers';

const END_OF_TIME = '9999-01-01T00:00:00.000Z';
// The engine refuses a filter that binds more (packages/resources/src/query/where.ts).
const MAX_BOUND_PARAMS = 100;
export const BATCHES = { b10: 10, b100: 100, b300: 300 };
const ITEMS_PER_ORDER = 5;

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// The stand-in for the query engine: equality or $in on one field of a type's current rows, written
// as the engine writes it, so the field's partial index serves it. A $in longer than the engine
// allows is read in chunks, as an include would have to read it. Values are decoded per row, as the
// engine decodes them, though with JSON.parse where the engine uses structured-clone's parse.
function query(sql, typeName, filter) {
  const [[field, condition]] = Object.entries(filter);
  const lists = condition !== null && typeof condition === 'object' ? chunks(condition.$in, MAX_BOUND_PARAMS) : [[condition]];
  const head = `SELECT resourceId, nodeId, validFrom, value FROM Snapshots WHERE typeName = '${typeName}' AND validTo = '${END_OF_TIME}' AND json_extract(value, '$.${field}')`;
  const rows = [];
  for (const list of lists) {
    const tail = list.length === 1 ? ' = ?' : ` IN (${list.map(() => '?').join(', ')})`;
    for (const row of sql.exec(head + tail, ...list)) {
      rows.push({ id: row.resourceId, value: JSON.parse(row.value), meta: { nodeId: row.nodeId, validFrom: row.validFrom } });
    }
  }
  return rows;
}

// The join, written once. Its source is written into PROC_SOURCE below, so the facet, the
// entrypoint and the direct arm run the very same function, and differ only in what `db` is.
async function join(db, how, batch) {
  const orders = await db.query('Order', { batch });
  if (how === 'include') {
    const items = await db.query('LineItem', { orderId: { $in: orders.map((order) => order.id) } });
    const byOrder = new Map(orders.map((order) => [order.id, []]));
    for (const item of items) byOrder.get(item.value.orderId).push(item);
    return orders.map((order) => ({ ...order, lineItems: byOrder.get(order.id) }));
  }
  if (how === 'n1') {
    const joined = [];
    for (const order of orders) joined.push({ ...order, lineItems: await db.query('LineItem', { orderId: order.id }) });
    return joined;
  }
  if (how === 'n1parallel') {
    const lists = await Promise.all(orders.map((order) => db.query('LineItem', { orderId: order.id })));
    return orders.map((order, i) => ({ ...order, lineItems: lists[i] }));
  }
  throw new Error('unknown join: ' + how);
}

// N calls that do nothing, to price the boundary alone.
async function ping(db, n, together) {
  if (together) {
    await Promise.all(Array.from({ length: n }, () => db.ping()));
    return n;
  }
  for (let i = 0; i < n; i++) await db.ping();
  return n;
}

const PROC_SOURCE = `
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
${join.toString()}
${ping.toString()}
export class ProcFacet extends DurableObject {
  join(db, how, batch) { return join(db, how, batch); }
  ping(db, n, together) { return ping(db, n, together); }
  noop() { return 0; }
}
export class ProcEntry extends WorkerEntrypoint {
  join(db, how, batch) { return join(db, how, batch); }
  ping(db, n, together) { return ping(db, n, together); }
  noop() { return 0; }
}
`;

const BUNDLE = 'facet-join-cost-v1';

/** What the object hands the loaded code: the engine's read, and a call that does nothing. */
class Db extends RpcTarget {
  #sql;
  constructor(sql) { super(); this.#sql = sql; }
  query(typeName, filter) { return query(this.#sql, typeName, filter); }
  ping() { return 1; }
}

// What a join produced, small enough to send back on every run, and the same for every arm.
function checksum(joined) {
  let items = 0;
  let cents = 0;
  for (const order of joined) {
    for (const item of order.lineItems) {
      items += 1;
      cents += item.value.qty * item.value.priceCents;
    }
  }
  return { orders: joined.length, items, cents };
}

const filler = (n) => 'x'.repeat(n);

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // The engine's table, with one partial index for each lookup, written as its indexes are.
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS Snapshots (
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
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS "idx_Order_batch" ON Snapshots(json_extract(value, '$.batch'))
        WHERE typeName = 'Order' AND validTo = '${END_OF_TIME}';
      CREATE INDEX IF NOT EXISTS "idx_LineItem_orderId" ON Snapshots(json_extract(value, '$.orderId'))
        WHERE typeName = 'LineItem' AND validTo = '${END_OF_TIME}';
    `);
  }

  #worker() {
    return this.env.LOADER.get(BUNDLE, async () => ({
      compatibilityDate: '2026-10-01',
      mainModule: 'proc.js',
      modules: { 'proc.js': PROC_SOURCE },
      globalOutbound: null,
    }));
  }

  #target(kind) {
    if (kind === 'direct') return { join, ping, noop: () => 0 };
    if (kind === 'entry') return this.#worker().getEntrypoint('ProcEntry');
    if (kind === 'facet') return this.ctx.facets.get(BUNDLE, async () => ({ class: this.#worker().getDurableObjectClass('ProcFacet') }));
    throw new Error('unknown kind: ' + kind);
  }

  seed() {
    const sql = this.ctx.storage.sql;
    const had = sql.exec('SELECT COUNT(*) AS c FROM Snapshots').one().c;
    if (had > 0) return { seeded: false, rows: had };
    const insert = (id, typeName, value) => sql.exec(
      `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, recordedClaims, value) VALUES (?, 'sales', ?, 'v1', '2026-12-16T00:00:00.000Z', '{"sub":"alice"}', ?)`,
      id, typeName, JSON.stringify(value),
    );
    this.ctx.storage.transactionSync(() => {
      for (const [batch, count] of Object.entries(BATCHES)) {
        for (let o = 0; o < count; o++) {
          const orderId = `${batch}-o${o}`;
          insert(orderId, 'Order', { batch, customer: `customer-${o % 37}`, status: 'open', placedAt: '2026-12-16T00:00:00.000Z', notes: filler(160) });
          for (let l = 0; l < ITEMS_PER_ORDER; l++) {
            insert(`${orderId}-l${l}`, 'LineItem', { orderId, sku: `sku-${(o * 7 + l) % 113}`, qty: 1 + ((o + l) % 4), priceCents: 199 + 100 * l, description: filler(160) });
          }
        }
      }
    });
    return { seeded: true, rows: sql.exec('SELECT COUNT(*) AS c FROM Snapshots').one().c };
  }

  // The plan SQLite chose for each query the joins make, to show the indexes serve them.
  plan() {
    const head = `EXPLAIN QUERY PLAN SELECT resourceId, nodeId, validFrom, value FROM Snapshots WHERE`;
    const ask = (text, ...params) => this.ctx.storage.sql.exec(`${head} ${text}`, ...params).toArray().map((row) => row.detail);
    return {
      orders: ask(`typeName = 'Order' AND validTo = '${END_OF_TIME}' AND json_extract(value, '$.batch') = ?`, 'b100'),
      itemsOfOne: ask(`typeName = 'LineItem' AND validTo = '${END_OF_TIME}' AND json_extract(value, '$.orderId') = ?`, 'b100-o1'),
      itemsOfMany: ask(`typeName = 'LineItem' AND validTo = '${END_OF_TIME}' AND json_extract(value, '$.orderId') IN (?, ?, ?)`, 'b100-o1', 'b100-o2', 'b100-o3'),
    };
  }

  // One request: the arm, `loops` times over. The driver times the request from outside.
  async run(arm, batch, loops) {
    const [kind, how] = arm.split(':');
    let result = null;
    for (let i = 0; i < loops; i++) {
      if (kind === 'noop') continue;
      const target = this.#target(kind);
      const db = new Db(this.ctx.storage.sql);
      if (how === 'noop') result = await target.noop();
      else if (how === 'ping' || how === 'pingtogether') result = await target.ping(db, BATCHES[batch], how === 'pingtogether');
      else result = checksum(await target.join(db, how, batch));
    }
    return result;
  }
}

// The driver. It times each request to the object here, inside Cloudflare, so the internet between
// the caller and this Worker is not in any figure. A Worker's clock moves only when I/O completes,
// and the answer from the object is I/O, so each figure is the object's wall time plus one hop.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const q = (k, d) => url.searchParams.get(k) ?? d;
    const name = q('name', null);
    if (!name) return new Response('usage: /seed|/plan|/measure?name=<object>&arm=&batch=&loops=&reps=', { status: 400 });
    const store = env.STORE.getByName(name);
    const mode = url.pathname.slice(1);
    if (mode === 'seed') return Response.json(await store.seed());
    if (mode === 'plan') return Response.json(await store.plan());
    if (mode === 'measure') {
      const arm = q('arm', 'noop');
      const batch = q('batch', 'b10');
      const loops = Number(q('loops', '1'));
      const reps = Number(q('reps', '1'));
      const times = [];
      let result = null;
      for (let i = 0; i < reps; i++) {
        const started = Date.now();
        result = await store.run(arm, batch, loops);
        times.push(Date.now() - started);
      }
      return Response.json({ arm, batch, loops, times, result });
    }
    return new Response('unknown mode', { status: 404 });
  },
};
