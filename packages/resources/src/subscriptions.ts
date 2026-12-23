/**
 * Subscriptions — every subscription a host's plane holds, in one table.
 *
 * Each kind shares one delivery address, `clientAddress`, and one key, `(kind, topic,
 * clientAddress)`. A client's address is one string, its host node plus its id,
 * such as `STAR/acme.crm.tenant1/alice.9f2c41aa`, which `addressOf` builds from `callChain[0]`:
 *
 *   | kind       | who                                   | topic                  |
 *   |------------|---------------------------------------|------------------------|
 *   | `resource` | a subscriber to one Resource          | its `resourceId`       |
 *   | `query`    | a subscriber to a query's data        | the query's `queryHash` |
 *   | `roster`   | a WATCHER of a query's subscriber list | the query's `queryHash` |
 *
 * A chat participant is a query subscriber AND a roster watcher of the same query, so two kinds
 * share a topic, which is why `kind` is part of the key.
 *
 * **No row decides access.** A commit sends each address it touched its moment alone, and the
 * batch that message starts checks every subscription under its own call's claims. A query row
 * keeps the subscriber's `sub`, which its roster lists and a grant's change finds rows by, their
 * `profileId`, which the roster shows and a grant to them names, and the dominion verdict the
 * agent's reply stream reads.
 * It also keeps the stored `query` every commit's re-run reads. A resource row keeps its address
 * alone. The table's `CHECK` constraints make a row that breaks its kind unwritable, a query row
 * without its `typeName` and `nodeId` among them, which no commit and no cap would ever see.
 *
 * **A roster row carries no identity because seeing a roster changes nothing a caller can do.**
 * A query's roster, like the org tree, is visible to anyone with passage into the host, on every
 * host — a tenant reaching its Galaxy included. Every action is checked where it is taken, so
 * seeing who is on the tree or watching a query buys a caller nothing to act on, and what they
 * name leads only to profiles ADR-012 already opens by id. What a stranger learns is who is on an
 * app's team and when they are present, which is low-sensitivity. That is ADR-008's visibility ≠
 * capability carried up the hierarchy (ADR-015's *Deliberately open*), and it is why the kind
 * has no guard of its own: its subscribe needs authentication and passage, nothing else. The tree
 * itself is held as a query of `_OrgNode`, a `query` row, which the plane reads with no grant.
 */

import type { CallContext } from '@lumenize/mesh';
import type { AuthClaims } from '@lumenize/mesh';
import { stringify } from '@lumenize/structured-clone';
import { hasDominionOverHost } from './host-dominion';
import { canonicalQueryHash } from './query-hash';
import type { QueryDescriptor } from './query-hash';

export type SubscriptionKind = 'resource' | 'query' | 'roster';

/**
 * The plane's subscription table, in its final shape, created at every start. A change edits this text in place, with
 * no migration, since every test run builds its hosts fresh until pre-alpha's wipe
 * (`durable-objects.md` § *Initialization*). The column rules are `CHECK` constraints, each its own
 * so one can be read, and removed, without the others, and each written NULL-safe, since a `CHECK`
 * that evaluates to NULL passes.
 */
const SUBSCRIPTIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS Subscriptions (
    kind TEXT NOT NULL,
    topic TEXT NOT NULL,
    clientAddress TEXT NOT NULL,
    sub TEXT,
    profileId TEXT,
    dominionOverHost INTEGER,
    query TEXT,
    typeName TEXT,
    nodeId TEXT,
    PRIMARY KEY (kind, topic, clientAddress),
    CHECK (kind IN ('resource', 'query', 'roster')),
    CHECK ((kind = 'query') = (sub IS NOT NULL)),
    CHECK ((kind = 'query') = (profileId IS NOT NULL)),
    CHECK (CASE WHEN kind = 'query'
                THEN dominionOverHost IS NOT NULL AND dominionOverHost IN (0, 1)
                ELSE dominionOverHost IS NULL END),
    CHECK ((kind = 'query') = (query IS NOT NULL)),
    CHECK ((kind = 'query') = (typeName IS NOT NULL)),
    CHECK ((kind = 'query') = (nodeId IS NOT NULL))
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS idx_Subscriptions_queryNode ON Subscriptions(typeName, nodeId) WHERE kind = 'query';
  CREATE INDEX IF NOT EXISTS idx_Subscriptions_clientAddress ON Subscriptions(clientAddress)`;

/** A subscriber to one Resource: its address alone. */
export type SubscriberRow = {
  resourceId: string;
  /** The subscriber's one-string address, such as `STAR/acme.crm.tenant1/alice.9f2c41aa`. */
  clientAddress: string;
};

/** A subscriber to a query's data. */
export type QuerySubscriberRow = {
  queryHash: string;
  /** The full query object, structured-clone-stringified — parsed by every re-run. */
  query: string;
  clientAddress: string;
  sub: string;
  /** The subscriber's public `profileId` claim — the roster's display handle. */
  profileId: string;
  /**
   * The **confined** scope-admin verdict of the claims the row was written under (0/1),
   * `hasDominionOver(claims, <host instance name>)`, read from the tab's host scope (the host
   * rule), NOT the raw `claims.access.scopeAdmin` bit. The agent's reply stream reads it, since a
   * chunk carries text and holds no token to check. Storing a verdict rather than the claim keeps
   * that check confined. A batch writes the row again where its call's verdict differs.
   */
  dominionOverHost: number;
};

/** The claims a query row an address holds was written under, as {@link Subscriptions.rowsOf} reads it. */
export type HeldQueryRow = { sub: string; dominionOverHost: number };

/** One row an address held, which {@link Subscriptions.removeAddress} removed. */
export type RemovedRow = { kind: SubscriptionKind; topic: string };

/** A roster watcher: the delivery address alone. */
export type AddressRow = {
  clientAddress: string;
};

export class Subscriptions {
  #ctx: DurableObjectState;
  #getCallContext: () => CallContext;
  #getHostName: () => string | undefined;

  /** @param getHostName - The host's instance name as a **thunk** (identity is not stamped at
   *   `onStart()` time, when this is constructed) — the scope the stored verdict is confined to. */
  constructor(
    ctx: DurableObjectState,
    getCallContext: () => CallContext,
    getHostName: () => string | undefined,
  ) {
    this.#ctx = ctx;
    this.#getCallContext = getCallContext;
    this.#getHostName = getHostName;
    this.#ctx.storage.sql.exec(SUBSCRIPTIONS_SCHEMA);
  }

  /**
   * The subscriber identity a query row stores: `sub`, `profileId` and the CONFINED dominion
   * verdict, from `hasDominionOverHost`. The reply stream never re-reads the JWT, so storing the
   * bare claim would leave a descendant-scope admin an unconfined bypass for the life of the row.
   */
  #identity(): { sub: string; profileId: string; dominion: 0 | 1 } {
    const cc = this.#getCallContext();
    const sub = cc.originAuth?.sub;
    // Plain: the Gateway lets no unauthenticated call in, so this is a bug, never a refusal.
    if (!sub) throw new Error('Authentication required');
    const claims = cc.originAuth?.claims as unknown as AuthClaims;
    return {
      sub,
      profileId: claims.profileId,
      dominion: hasDominionOverHost(claims, this.#getHostName()) ? 1 : 0,
    };
  }

  // ─── resource ──────────────────────────────────────────────────────

  /**
   * Write a resource row for the caller: `INSERT OR REPLACE`, one billed write. A batch calls it
   * for a resource it names by id where the tab holds no row. Returns the cursor's `rowsWritten`.
   */
  writeResource(resourceId: string, clientAddress: string): number {
    return this.#ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO Subscriptions (kind, topic, clientAddress) VALUES ('resource', ?, ?)`,
      resourceId, clientAddress,
    ).rowsWritten;
  }

  /** Drop one resource row, which a batch that no longer names it removes. PK-targeted: one
   *  billed write. Returns the cursor's `rowsWritten`, 0 where the client held no row. */
  removeResource(resourceId: string, clientAddress: string): number {
    return this.#ctx.storage.sql.exec(
      `DELETE FROM Subscriptions WHERE kind = 'resource' AND topic = ? AND clientAddress = ?`, resourceId, clientAddress,
    ).rowsWritten;
  }

  /** Every subscriber to one Resource — a commit's audience. PK-prefix scan. */
  forResource(resourceId: string): SubscriberRow[] {
    return this.#ctx.storage.sql.exec<SubscriberRow>(
      `SELECT topic AS resourceId, clientAddress FROM Subscriptions WHERE kind = 'resource' AND topic = ?`,
      resourceId,
    ).toArray();
  }

  // ─── query ─────────────────────────────────────────────────────────

  /**
   * Register a query subscriber. Every caller checks `read` at the query's node first and calls this
   * only for a caller who has it, so a caller who cannot read the node holds no row. `INSERT OR
   * REPLACE` keyed by `(kind, queryHash, clientAddress)`: a batch calls it where the tab holds no
   * row, or one written under other claims, which it replaces.
   *
   * `isNewSub` says whether this `sub` was ABSENT from the query's subscribers before — a
   * distinct-by-`sub` gain. The roster goes to watchers only on one: a row written again after a
   * reaper, or a second tab of the same person, joins no one new. `rowsWritten` is the insert's
   * cursor's.
   */
  registerQuery(
    query: QueryDescriptor,
    clientAddress: string,
  ): { queryHash: string; row: QuerySubscriberRow; isNewSub: boolean; rowsWritten: number } {
    const { sub, profileId, dominion } = this.#identity();
    const queryHash = canonicalQueryHash(query);
    const queryBlob = stringify(query);
    const isNewSub = this.#ctx.storage.sql.exec(
      `SELECT 1 FROM Subscriptions WHERE kind = 'query' AND topic = ? AND sub = ? LIMIT 1`, queryHash, sub,
    ).toArray().length === 0;
    const { rowsWritten } = this.#ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO Subscriptions
         (kind, topic, clientAddress, sub, profileId, dominionOverHost, query, typeName, nodeId)
       VALUES ('query', ?, ?, ?, ?, ?, ?, ?, ?)`,
      queryHash, clientAddress, sub, profileId, dominion, queryBlob, query.typeName, query.nodeId,
    );
    return {
      queryHash,
      row: { queryHash, query: queryBlob, clientAddress, sub, profileId, dominionOverHost: dominion },
      isNewSub,
      rowsWritten,
    };
  }

  /** Drop one query row. Returns `rowsWritten` (0 on a no-op), so the roster goes to watchers
   *  only on an actual removal — the mass-disconnect-storm guard. */
  removeQuery(queryHash: string, clientAddress: string): number {
    return this.#ctx.storage.sql.exec(
      `DELETE FROM Subscriptions WHERE kind = 'query' AND topic = ? AND clientAddress = ?`, queryHash, clientAddress,
    ).rowsWritten;
  }

  /**
   * Drop every row `clientAddress` holds, of every kind, and answer what went: a send to it found
   * its Client gone. The caller then has the Client's connection closed, and the Client restores
   * everything it holds on its next connection, which writes each dropped row again. Reads through
   * `idx_Subscriptions_clientAddress`, so it reads the address's rows and no others.
   */
  removeAddress(clientAddress: string): RemovedRow[] {
    return this.#ctx.storage.sql.exec<RemovedRow>(
      `DELETE FROM Subscriptions WHERE clientAddress = ? RETURNING kind, topic`, clientAddress,
    ).toArray();
  }

  /**
   * Every resource and query row `clientAddress` holds, which a batch's first page compares with
   * the list it names: each query row by its hash, with the claims it was written under, and each
   * resource's id. Reads through `idx_Subscriptions_clientAddress`, so it reads the address's rows
   * and no others; a roster row is not among them, since no batch names one.
   */
  rowsOf(clientAddress: string): { queries: Map<string, HeldQueryRow>; resources: Set<string> } {
    const queries = new Map<string, HeldQueryRow>();
    const resources = new Set<string>();
    for (const row of this.#ctx.storage.sql.exec<{ kind: 'resource' | 'query'; topic: string; sub: string; dominionOverHost: number }>(
      `SELECT kind, topic, sub, dominionOverHost FROM Subscriptions INDEXED BY idx_Subscriptions_clientAddress
        WHERE clientAddress = ? AND kind IN ('resource', 'query')`,
      clientAddress,
    )) {
      if (row.kind === 'query') queries.set(row.topic, { sub: row.sub, dominionOverHost: row.dominionOverHost });
      else resources.add(row.topic);
    }
    return { queries, resources };
  }

  /** Whether a query's `row` was written under the caller's claims: its `sub` and its dominion
   *  verdict. A row that differs is written again, so it carries what the call carries. */
  holdsCaller(row: HeldQueryRow, caller: { sub: string; dominion: 0 | 1 } = this.#identity()): boolean {
    return row.sub === caller.sub && Number(row.dominionOverHost) === caller.dominion;
  }

  /** The caller's `sub` and dominion verdict, for a batch to read once and hand {@link holdsCaller}
   *  for each row. */
  caller(): { sub: string; dominion: 0 | 1 } {
    return this.#identity();
  }

  /** Every subscriber of one query. */
  forQuery(queryHash: string): QuerySubscriberRow[] {
    return this.#ctx.storage.sql.exec<QuerySubscriberRow>(
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHost
       FROM Subscriptions WHERE kind = 'query' AND topic = ?`,
      queryHash,
    ).toArray();
  }

  /** Whether any tab holds a row for the query. */
  hasQuery(queryHash: string): boolean {
    return this.#ctx.storage.sql.exec(
      `SELECT 1 FROM Subscriptions WHERE kind = 'query' AND topic = ? LIMIT 1`, queryHash,
    ).toArray().length > 0;
  }

  /** The query rows of `sub` whose node is one of `nodeIds`: the rows a grant there can change. */
  queryRowsOf(sub: string, nodeIds: readonly string[]): QuerySubscriberRow[] {
    return this.#ctx.storage.sql.exec<QuerySubscriberRow>(
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHost
       FROM Subscriptions WHERE kind = 'query' AND sub = ? AND nodeId IN (SELECT value FROM json_each(?))`,
      sub, JSON.stringify(nodeIds),
    ).toArray();
  }

  /** The Profile of `sub`, from any query row of theirs, or `undefined` when no tab of theirs holds one. */
  profileIdOf(sub: string): string | undefined {
    return this.#ctx.storage.sql.exec<{ profileId: string }>(
      `SELECT profileId FROM Subscriptions WHERE kind = 'query' AND sub = ? LIMIT 1`, sub,
    ).toArray()[0]?.profileId;
  }

  /**
   * The query rows of `typeName` whose node is one of `nodeIds`, through `idx_Subscriptions_queryNode`,
   * so a commit reads the rows of the queries it can touch and no others. `rowsRead` is the
   * statement's own count. `INDEXED BY` is load-bearing: left to choose, SQLite takes the primary
   * key's `kind` prefix and reads every query row on the host, which `query-subscriptions.test.ts`
   * measures as a read count that grows with queries at other nodes.
   */
  queriesAt(typeName: string, nodeIds: readonly string[]): { rows: QuerySubscriberRow[]; rowsRead: number } {
    const cursor = this.#ctx.storage.sql.exec<QuerySubscriberRow>(
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHost
       FROM Subscriptions INDEXED BY idx_Subscriptions_queryNode
       WHERE kind = 'query' AND typeName = ? AND nodeId IN (SELECT value FROM json_each(?))`,
      typeName, JSON.stringify(nodeIds),
    );
    const rows = cursor.toArray();
    return { rows, rowsRead: cursor.rowsRead };
  }

  /** Every query row of `typeName`, at whatever node: the rows a write of a type read with no
   *  subtree can change. Through `idx_Subscriptions_queryNode`, by its first column. */
  queriesOfType(typeName: string): { rows: QuerySubscriberRow[]; rowsRead: number } {
    const cursor = this.#ctx.storage.sql.exec<QuerySubscriberRow>(
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHost
       FROM Subscriptions INDEXED BY idx_Subscriptions_queryNode
       WHERE kind = 'query' AND typeName = ?`,
      typeName,
    );
    const rows = cursor.toArray();
    return { rows, rowsRead: cursor.rowsRead };
  }

  /**
   * The query rows of every type but `exceptType` whose node is one of `nodeIds`: the rows a
   * change to the tree's shape there can change, or a grant to `anyone` there. It reads every query
   * row, since no index leads with the node, which a tree change, rare beside a write, can afford.
   */
  queryRowsAtNodes(nodeIds: readonly string[], exceptType: string): QuerySubscriberRow[] {
    return this.#ctx.storage.sql.exec<QuerySubscriberRow>(
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHost
       FROM Subscriptions WHERE kind = 'query' AND typeName != ? AND nodeId IN (SELECT value FROM json_each(?))`,
      exceptType, JSON.stringify(nodeIds),
    ).toArray();
  }

  /** How many distinct live queries of `typeName` read under `nodeId`: what the cap counts. */
  distinctQueriesAt(typeName: string, nodeId: string): number {
    return this.#ctx.storage.sql.exec<{ n: number }>(
      `SELECT COUNT(DISTINCT topic) AS n FROM Subscriptions WHERE kind = 'query' AND typeName = ? AND nodeId = ?`,
      typeName, nodeId,
    ).one().n;
  }


  // ─── roster ────────────────────────────────────────────────────────

  /** Register a watcher of a query's roster. Idempotent per `(queryHash, clientAddress)`, and
   *  writes nothing where the watcher's row is already held, as on a Client's every reconnect. */
  registerRoster(queryHash: string, clientAddress: string): void {
    if (this.#ctx.storage.sql.exec(
      `SELECT 1 FROM Subscriptions WHERE kind = 'roster' AND topic = ? AND clientAddress = ?`, queryHash, clientAddress,
    ).toArray().length > 0) return;
    this.#ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO Subscriptions (kind, topic, clientAddress)
       VALUES ('roster', ?, ?)`,
      queryHash, clientAddress,
    );
  }

  /** Drop one watcher row — from the roster rows only, so a client that is also a data subscriber
   *  of the query keeps that row. Returns `rowsWritten`. */
  removeRoster(queryHash: string, clientAddress: string): number {
    return this.#ctx.storage.sql.exec(
      `DELETE FROM Subscriptions WHERE kind = 'roster' AND topic = ? AND clientAddress = ?`, queryHash, clientAddress,
    ).rowsWritten;
  }

  /** Every watcher of one query's roster — the roster update's audience. */
  watchersOf(queryHash: string): AddressRow[] {
    return this.#ctx.storage.sql.exec<AddressRow>(
      `SELECT clientAddress FROM Subscriptions WHERE kind = 'roster' AND topic = ?`,
      queryHash,
    ).toArray();
  }

  // ─── clear every row ───────────────────────────────────────────────

  /**
   * Drop every row, and return the distinct addresses dropped, so the caller closes each tab's
   * connection once however many rows it held. An ontology install and a wipe of a `.dev` Star's
   * data each clear every row.
   *
   * A per-row `DELETE`, billed per row. Dropping the table and replaying its DDL would be one
   * billed write, but an install is rare, so the per-row cost is the cheaper mistake.
   */
  clearAll(): string[] {
    const dropped = this.#ctx.storage.sql.exec<AddressRow>(
      'SELECT DISTINCT clientAddress FROM Subscriptions',
    ).toArray().map((row) => row.clientAddress);
    this.#ctx.storage.sql.exec('DELETE FROM Subscriptions');
    return dropped;
  }
}
