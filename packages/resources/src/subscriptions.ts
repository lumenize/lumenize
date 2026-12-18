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
 * **The kinds differ in AUTHORIZATION.** A resource or query row gets a permission evaluation on
 * every update, so it carries the subscriber's `sub`, `profileId` and the stored dominion verdict;
 * only a query row carries the stored `query` every re-run reads. The evaluation keys on the row's
 * `kind`, never on whether a `sub` happens to be present, and the table's `CHECK` constraints make
 * a row that breaks its kind unwritable, a query row without its `typeName` and `nodeId` among
 * them, which no commit and no cap would ever see.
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
import { PermissionDeniedError } from './errors';
import { hasDominionOverHost } from './host-dominion';
import { canonicalQueryHash } from './query-hash';
import type { QueryDescriptor } from './query-hash';
import type { Snapshots, Snapshot } from './snapshots';

export type SubscriptionKind = 'resource' | 'query' | 'roster';

/**
 * The plane's subscription tables, in their final shape, created at every start: `Subscriptions`
 * and `QueryMoments`, each live query's last push moment. A change edits this text in place, with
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
    dominionOverHostAtSubscribe INTEGER,
    query TEXT,
    typeName TEXT,
    nodeId TEXT,
    PRIMARY KEY (kind, topic, clientAddress),
    CHECK (kind IN ('resource', 'query', 'roster')),
    CHECK ((kind IN ('resource', 'query')) = (sub IS NOT NULL)),
    CHECK ((kind IN ('resource', 'query')) = (profileId IS NOT NULL)),
    CHECK (CASE WHEN kind IN ('resource', 'query')
                THEN dominionOverHostAtSubscribe IS NOT NULL AND dominionOverHostAtSubscribe IN (0, 1)
                ELSE dominionOverHostAtSubscribe IS NULL END),
    CHECK ((kind = 'query') = (query IS NOT NULL)),
    CHECK ((kind = 'query') = (typeName IS NOT NULL)),
    CHECK ((kind = 'query') = (nodeId IS NOT NULL))
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS idx_Subscriptions_queryNode ON Subscriptions(typeName, nodeId) WHERE kind = 'query';
  CREATE INDEX IF NOT EXISTS idx_Subscriptions_clientAddress ON Subscriptions(clientAddress);
  CREATE TABLE IF NOT EXISTS QueryMoments (queryHash TEXT PRIMARY KEY, moment TEXT NOT NULL) WITHOUT ROWID`;

/** A subscriber to one Resource. */
export type SubscriberRow = {
  resourceId: string;
  /** The subscriber's one-string address, such as `STAR/acme.crm.tenant1/alice.9f2c41aa`. */
  clientAddress: string;
  sub: string;
  /** The subscriber's public `profileId` claim at subscribe time. */
  profileId: string;
  /**
   * The **confined** scope-admin verdict at subscribe time (0/1) — `hasDominionOver(claims,
   * <host instance name>)`, read from the subscribing tab's host scope (the host rule), NOT the raw
   * `claims.access.scopeAdmin` bit. It replicates the Galaxy/Universe scope-admin bypass for the
   * per-update recheck, since the update path holds no token; a Star DAG `admin` grant resolves
   * through `resolvePermission` normally.
   *
   * Storing a verdict rather than the claim is what closes the push-path back door: the update
   * path never re-reads the JWT, so confining only the live claim would leave this bypass
   * unconfined. The stored value is **monotonically narrowing** — a strict conjunct-subset of the
   * raw bit, and the host instance name is immutable for the DO's lifetime, so drift can only go
   * 1→0 (under-privilege), never 0→1 (ADR-013). **It converges on a changed claim by a batch**:
   * every new connection sends one naming everything the tab holds, the socket a new token opens
   * included, and its first page writes again each row whose verdict differs from its call's.
   */
  dominionOverHostAtSubscribe: number;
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
  /** The confined dominion verdict — see {@link SubscriberRow.dominionOverHostAtSubscribe}. */
  dominionOverHostAtSubscribe: number;
};

/** One row an address held, which {@link Subscriptions.removeAddress} removed. */
export type RemovedRow = { kind: SubscriptionKind; topic: string };

/** A roster watcher: the delivery address alone. */
export type AddressRow = {
  clientAddress: string;
};

/** A resource subscribe's answer: the snapshot a reader gets, `null` for an id nothing holds yet,
 *  the node a denied subscriber is told it cannot read, or why the subscribe was refused, which the
 *  caller is told as an Error. */
export type ResourceSubscribeOutcome = { snapshot: Snapshot | null } | { deniedNodes: [string] } | { refused: string };

export class Subscriptions {
  #ctx: DurableObjectState;
  #getCallContext: () => CallContext;
  #snapshots: Snapshots;
  #getHostName: () => string | undefined;

  /** @param getHostName - The host's instance name as a **thunk** (identity is not stamped at
   *   `onStart()` time, when this is constructed) — the scope the stored verdict is confined to. */
  constructor(
    ctx: DurableObjectState,
    getCallContext: () => CallContext,
    snapshots: Snapshots,
    getHostName: () => string | undefined,
  ) {
    this.#ctx = ctx;
    this.#getCallContext = getCallContext;
    this.#snapshots = snapshots;
    this.#getHostName = getHostName;
    this.#ctx.storage.sql.exec(SUBSCRIPTIONS_SCHEMA);
  }

  /**
   * The subscriber identity a resource or query row stores: `sub`, `profileId` and the CONFINED
   * dominion verdict, from `hasDominionOverHost` — confinement point 2. The update path never
   * re-reads the JWT, so storing the bare claim would leave a descendant-scope admin an unconfined
   * bypass for the life of the subscription. Store time is the only option: at update time we hold
   * neither the live claim nor the caller's scope.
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
   * Subscribe a client to a Resource, and say what it may see. A reader gets a row, and so does a
   * subscriber to an id nothing holds yet.
   *
   * An id with no snapshot answers `{ snapshot: null }` and keeps the row, so the create that makes
   * it is pushed here, as `read` answers `null` for the same id (ADR-026). The push checks `read` at
   * the new resource's node, as every push does, and the type the caller named is not checked: a
   * create of another type is pushed under its own type. A deleted resource has a tombstone, so it
   * is not such an id.
   *
   * For a resource that exists, the caller's read permission decides, then the type the caller named
   * must match. A reader gets the current snapshot. A caller who cannot read gets
   * `{ deniedNodes: [nodeId] }` and holds no row, since its Client ends the subscription there. A row
   * it held from before goes too, as a catch-up's denial removes one, since that row may carry an
   * admin bit the caller no longer holds.
   *
   * A caller who named the wrong type is refused with a message naming only the type it asked for,
   * since the resource's real type is not its to read. The refusal comes back as `{ refused }` rather
   * than a throw: it is the caller's to hear about, not an error in this node. An unauthenticated
   * caller is refused with a throw. A refusal writes no row.
   */
  subscribeResource(
    resourceType: string,
    resourceId: string,
    clientAddress: string,
  ): ResourceSubscribeOutcome {
    let snapshot: Snapshot | null;
    try {
      snapshot = this.#snapshots.read(resourceId);
    } catch (e) {
      if (!(e instanceof PermissionDeniedError)) throw e;
      if (this.#snapshots.currentTypeName(resourceId) !== resourceType) {
        return { refused: `Resource '${resourceId}' is not a '${resourceType}'` };
      }
      this.removeResource(resourceId, clientAddress);
      return { deniedNodes: [e.nodeId] };
    }
    if (snapshot === null) {
      this.writeResource(resourceId, clientAddress);
      return { snapshot: null };
    }
    if (snapshot.meta.typeName !== resourceType) {
      return {
        refused: `Resource type mismatch: '${resourceId}' is type '${snapshot.meta.typeName}', requested '${resourceType}'`,
      };
    }
    this.writeResource(resourceId, clientAddress);
    return { snapshot };
  }

  /**
   * Write a resource row for the caller, whatever the client held before: `INSERT OR REPLACE`,
   * one billed write. A batch calls it for a resource it names by id, once it has found the row
   * absent or held under other claims ({@link holdsCaller}). Returns the cursor's `rowsWritten`.
   */
  writeResource(resourceId: string, clientAddress: string): number {
    const { sub, profileId, dominion } = this.#identity();
    return this.#ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO Subscriptions
         (kind, topic, clientAddress, sub, profileId, dominionOverHostAtSubscribe)
       VALUES ('resource', ?, ?, ?, ?, ?)`,
      resourceId, clientAddress, sub, profileId, dominion,
    ).rowsWritten;
  }

  /**
   * Write a resource row for a caller who reads the resource, as a catch-up does for each member
   * it names by id: where the client holds no row, or one whose `sub` or dominion verdict differs
   * from the caller's, so a row reaped while the tab was away comes back. Writes nothing otherwise.
   */
  registerResource(resourceId: string, clientAddress: string): void {
    const row = this.#ctx.storage.sql.exec<{ sub: string; dominionOverHostAtSubscribe: number }>(
      `SELECT sub, dominionOverHostAtSubscribe FROM Subscriptions WHERE kind = 'resource' AND topic = ? AND clientAddress = ?`,
      resourceId, clientAddress,
    ).toArray()[0];
    if (row && this.holdsCaller(row)) return;
    this.writeResource(resourceId, clientAddress);
  }

  /** Drop one resource row, on an unsubscribe. PK-targeted: one billed write. Returns the
   *  cursor's `rowsWritten`, 0 where the client held no row. */
  removeResource(resourceId: string, clientAddress: string): number {
    return this.#ctx.storage.sql.exec(
      `DELETE FROM Subscriptions WHERE kind = 'resource' AND topic = ? AND clientAddress = ?`, resourceId, clientAddress,
    ).rowsWritten;
  }

  /** Every subscriber to one Resource — the update's audience. PK-prefix scan. */
  forResource(resourceId: string): SubscriberRow[] {
    return this.#ctx.storage.sql.exec<SubscriberRow>(
      `SELECT topic AS resourceId, clientAddress, sub, profileId, dominionOverHostAtSubscribe
       FROM Subscriptions WHERE kind = 'resource' AND topic = ?`,
      resourceId,
    ).toArray();
  }

  // ─── query ─────────────────────────────────────────────────────────

  /**
   * Register a query subscriber. Every caller checks `read` at the query's node first and calls this
   * only for a caller who has it, so a caller who cannot read the node holds no row. `INSERT OR
   * REPLACE` keyed by `(kind, queryHash, clientAddress)`: a re-subscribe reuses the row.
   *
   * `isNewSub` says whether this `sub` was ABSENT from the query's subscribers before — a
   * distinct-by-`sub` gain. The roster goes to watchers only on one: a subscribe call is
   * idempotent, so the insert cannot tell a genuine join from a reconnect or a second tab.
   * `rowsWritten` is the insert's cursor's.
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
         (kind, topic, clientAddress, sub, profileId, dominionOverHostAtSubscribe, query, typeName, nodeId)
       VALUES ('query', ?, ?, ?, ?, ?, ?, ?, ?)`,
      queryHash, clientAddress, sub, profileId, dominion, queryBlob, query.typeName, query.nodeId,
    );
    return {
      queryHash,
      row: { queryHash, query: queryBlob, clientAddress, sub, profileId, dominionOverHostAtSubscribe: dominion },
      isNewSub,
      rowsWritten,
    };
  }

  /** Drop one query row, and the query's last push moment with its last row. Returns
   *  `rowsWritten` for the row (0 on a no-op), so the roster goes to watchers only on an actual
   *  removal — the mass-disconnect-storm guard. */
  removeQuery(queryHash: string, clientAddress: string): number {
    const removed = this.#ctx.storage.sql.exec(
      `DELETE FROM Subscriptions WHERE kind = 'query' AND topic = ? AND clientAddress = ?`, queryHash, clientAddress,
    ).rowsWritten;
    if (removed > 0) this.#dropMomentIfUnused(queryHash);
    return removed;
  }

  /**
   * Drop every row `clientAddress` holds, of every kind, and answer what went: a send to it found
   * its Client gone. The caller then has the Client's connection closed, and the Client restores
   * everything it holds on its next connection, which writes each dropped row again. Reads through
   * `idx_Subscriptions_clientAddress`, so it reads the address's rows and no others. A query left
   * with no row loses its last push moment.
   */
  removeAddress(clientAddress: string): RemovedRow[] {
    const removed = this.#ctx.storage.sql.exec<RemovedRow>(
      `DELETE FROM Subscriptions WHERE clientAddress = ? RETURNING kind, topic`, clientAddress,
    ).toArray();
    for (const { kind, topic } of removed) if (kind === 'query') this.#dropMomentIfUnused(topic);
    return removed;
  }

  /**
   * Every resource and query row `clientAddress` holds, which a batch's first page compares with
   * the list it names. Reads through `idx_Subscriptions_clientAddress`, so it reads the address's
   * rows and no others; a roster row is not among them, since no batch names one.
   */
  rowsOf(clientAddress: string): Array<{ kind: 'resource' | 'query'; topic: string; sub: string; dominionOverHostAtSubscribe: number }> {
    return this.#ctx.storage.sql.exec<{ kind: 'resource' | 'query'; topic: string; sub: string; dominionOverHostAtSubscribe: number }>(
      `SELECT kind, topic, sub, dominionOverHostAtSubscribe FROM Subscriptions INDEXED BY idx_Subscriptions_clientAddress
        WHERE clientAddress = ? AND kind IN ('resource', 'query')`,
      clientAddress,
    ).toArray();
  }

  /** Whether `row` was written under the caller's claims: its `sub` and its dominion verdict. A
   *  row that differs is written again, so it carries what the call carries. */
  holdsCaller(row: { sub: string; dominionOverHostAtSubscribe: number }): boolean {
    const { sub, dominion } = this.#identity();
    return row.sub === sub && Number(row.dominionOverHostAtSubscribe) === dominion;
  }

  /** Every subscriber of one query. */
  forQuery(queryHash: string): QuerySubscriberRow[] {
    return this.#ctx.storage.sql.exec<QuerySubscriberRow>(
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHostAtSubscribe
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
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHostAtSubscribe
       FROM Subscriptions WHERE kind = 'query' AND sub = ? AND nodeId IN (SELECT value FROM json_each(?))`,
      sub, JSON.stringify(nodeIds),
    ).toArray();
  }

  /** The moment of a live query's last push, or `undefined` before its first. */
  lastPushMoment(queryHash: string): string | undefined {
    return this.#ctx.storage.sql.exec<{ moment: string }>(
      `SELECT moment FROM QueryMoments WHERE queryHash = ?`, queryHash,
    ).toArray()[0]?.moment;
  }

  /** Record a live query's push at `moment`: one row written, the moment kept in storage so it
   *  outlives the Durable Object's memory. */
  setLastPushMoment(queryHash: string, moment: string): void {
    this.#ctx.storage.sql.exec(
      `INSERT INTO QueryMoments (queryHash, moment) VALUES (?, ?) ON CONFLICT(queryHash) DO UPDATE SET moment = excluded.moment`,
      queryHash, moment,
    );
  }

  #dropMomentIfUnused(queryHash: string): void {
    const left = this.#ctx.storage.sql.exec(
      `SELECT 1 FROM Subscriptions WHERE kind = 'query' AND topic = ? LIMIT 1`, queryHash,
    ).toArray().length;
    if (left === 0) this.#ctx.storage.sql.exec(`DELETE FROM QueryMoments WHERE queryHash = ?`, queryHash);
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
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHostAtSubscribe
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
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHostAtSubscribe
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
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHostAtSubscribe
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

  // ─── clear by kind ─────────────────────────────────────────────────

  /**
   * Drop every row of the given kinds, and return the distinct addresses dropped, so the caller
   * closes each tab's connection once however many rows it held. An ordinary ontology install clears
   * `resource`, `query` and `roster` and leaves `tree` alone: the tree does not depend on the
   * ontology.
   *
   * A per-row `DELETE`, billed per row. Each old registry dropped its own table and replayed its
   * DDL, one billed write; one table cannot be dropped to clear some of its kinds without saving
   * and restoring the rest, and an install is rare, so the per-row cost is the cheaper mistake.
   */
  clear(kinds: SubscriptionKind[]): string[] {
    if (kinds.length === 0) return [];
    const marks = kinds.map(() => '?').join(', ');
    const dropped = this.#ctx.storage.sql.exec<AddressRow>(
      `SELECT DISTINCT clientAddress FROM Subscriptions WHERE kind IN (${marks})`,
      ...kinds,
    ).toArray().map((row) => row.clientAddress);
    this.#ctx.storage.sql.exec(`DELETE FROM Subscriptions WHERE kind IN (${marks})`, ...kinds);
    if (kinds.includes('query')) this.#ctx.storage.sql.exec(`DELETE FROM QueryMoments`);
    return dropped;
  }
}
