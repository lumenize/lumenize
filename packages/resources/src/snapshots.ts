/**
 * Snapshots — temporal storage engine inside every host's resources plane
 *
 * Encapsulates Snodgrass-style snapshot storage for resources attached to
 * org-tree nodes. Uses the host's SQLite and OrgTree's permission system.
 * Follows the same constructor-injection pattern as OrgTree.
 */

import type { CallContext } from '@lumenize/mesh';
import type { AuthClaims } from '@lumenize/mesh';
// ⚠️ VALUE import from Mesh's `/client` subpath, NEVER its root: this module sits in the Node-safe
// client value graph (`client-index.ts` re-exports `END_OF_TIME`), and Mesh's root exports
// `ScopedMeshDO`, which pulls `cloudflare:workers`. `/client` is pure, and `toRecordedClaims` is
// ADR-016's ONE shared projection; no site assembles its own record.
import { toRecordedClaims, InvalidArgumentError } from '@lumenize/mesh/client';
import type { RecordedClaims } from '@lumenize/mesh/client';
import { debug } from '@lumenize/debug';
import { PermissionDeniedError, StaleMidTransactionError } from './errors';
import { findUnqueryable } from './query/queryable';
import type { FieldsMap } from './query/fields';
import type {
  ParserValidator,
  ParseRequest,
  ValidationError,
} from '@lumenize/ts-runtime-parser-validator/runtime';
import { stringify, parse } from '@lumenize/structured-clone';
import type { OrgTree } from './org-tree';
import type { PermissionTier } from './org-ops';
import { ORG_NODE_TYPE } from './org-ops';

// ─── Constants ─────────────────────────────────────────────────────

export const END_OF_TIME = '9999-01-01T00:00:00.000Z';

/**
 * A moment as the host mints it: ISO 8601 UTC with milliseconds, fixed width (ADR-011). Moments are
 * compared as strings, which orders them in time only at this one width: `…:49Z` sorts after
 * `…:49.550Z`, so a moment written without its milliseconds would pass a check it should fail.
 */
export const MOMENT_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * The KV key holding the Durable Object's latest moment: the `validFrom` of the last transaction
 * that wrote. The next moment is minted past it, so moments are unique in the Durable Object and
 * sort in commit order. A `.dev` wipe keeps it (see `PLANE_KEYS` in `resources.ts`).
 */
export const LATEST_MOMENT_KEY = 'resources:latestMoment';

/**
 * The KV key holding the oldest moment this host's rows reach back to: the `validFrom` of the first
 * transaction that wrote since the host began or was last wiped. A wipe drops it, so a read that
 * began before a wipe names a moment before it, or finds it absent, and is told to read again.
 */
export const OLDEST_MOMENT_KEY = 'resources:oldestMoment';

// ─── Types ─────────────────────────────────────────────────────────

export interface SnapshotMeta {
  nodeId: string;
  typeName: string;
  ontologyVersion: string;
  validFrom: string;
  validTo: string;
  /**
   * The claims the snapshot was written under, as stored: `sub`, the `act` chain, `profileId`,
   * `access` and `aud`. ⚠️ Under impersonation `sub` is the person acted upon, and the actor is
   * `act.sub`. It holds no token and no expiry, so nothing in it lets a reader act.
   */
  recordedClaims: RecordedClaims;
  deleted: boolean;
  /**
   * Whether this is its resource's latest snapshot, a tombstone or not. A page of a read answers
   * it, with `validTo`, as they stood when the read began, so a later write leaves both unchanged.
   */
  latest: boolean;
}

export interface Snapshot {
  value: any;
  meta: SnapshotMeta;
}

/**
 * One op of a transaction. An update, move, delete or undelete names a moment as
 * `ifUnchangedSince`, and applies only if its resource has not changed after that moment: the
 * resource's current `validFrom` is at or before it. The `validFrom` of the snapshot the caller
 * read is the earliest moment that passes. A moment later than the host's latest is refused. A
 * create asserts the resource does not exist.
 *
 * An undelete names a deleted resource's tombstone, and writes the snapshot after it at the
 * tombstone's node. With no `value` that snapshot holds the tombstone's value, and the installed
 * ontology checks it either way.
 */
export type OperationDescriptor =
  | { op: 'create';   nodeId: string; typeName: string; value: any }
  | { op: 'update';   ifUnchangedSince: string; value: any }
  | { op: 'move';     ifUnchangedSince: string; nodeId: string }
  | { op: 'delete';   ifUnchangedSince: string }
  | { op: 'undelete'; ifUnchangedSince: string; value?: any };

/**
 * A `conflict` or `deleted` refusal names the resource alone. The caller's copy of the resource
 * comes from a batch reaching the refusal's `latestMoment`, the way every other copy it holds does, so
 * the refusal discloses nothing a read under the caller's grant would not.
 */
export type TransactionError =
  | { type: 'conflict' }
  | { type: 'validation'; errors: ValidationError[] }
  | { type: 'permission'; requiredTier: PermissionTier; nodeId: string }
  /** The resource is deleted, and no retry can succeed. */
  | { type: 'deleted' };

/**
 * A committed transaction answers its one moment, the `validFrom` of every snapshot it wrote; a
 * repeat of one that committed answers the moment it committed at; an empty one answers the latest
 * moment, or the current time in a Durable Object that has none.
 */
export type TransactionResult =
  | { ok: true;  validFrom: string }
  /**
   * `latestMoment` is the host's latest moment, set only when the conflict check refused: every
   * resource that changed after the moment its op named is in `errors`, so a resource it does not
   * name is unchanged up to `latestMoment`. A refusal for validation or permission is made before
   * any op is checked for a conflict, and carries none.
   */
  | { ok: false; errors: Record<string, TransactionError>; latestMoment?: string };

/**
 * Options for {@link Snapshots.transaction}. None of them says who is writing or skips a check:
 * a write records the claims its call carries, and every op passes the tree's permission check
 * under them (ADR-025). Host code that writes as someone other than its caller runs the write
 * under those claims, with `lmz.asAgentPrincipal` or `lmz.actFor`.
 */
export interface TransactionOpts {
  /** Post-commit hook, invoked with the written snapshots (fanout + query reruns). */
  onMutations?: (mutations: Map<string, Snapshot>) => void;
  /** False once the plane that started this transaction has been wiped or has installed a new
   *  ontology version. Checked after validation's `await`, the one place a commit can pause, so a
   *  commit that paused across either writes nothing and throws {@link StaleMidTransactionError}. */
  stillCurrent?: () => boolean;
  /**
   * The installed ontology's fields. With them, a value a query would read wrongly is refused as a
   * validation failure: `Infinity` in a number field, an invalid `Date`, one object stored at two
   * places (`src/query/queryable.ts`). A row compiled before queries took a filter has none, and
   * its writes are not checked.
   */
  fields?: FieldsMap;
}

/** The columns a snapshot is built from, in a row read from `Snapshots`. */
export const SNAPSHOT_COLUMNS = 'resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value';

/**
 * {@link SNAPSHOT_COLUMNS} as a row read as the latest snapshot at some moment had it, each under
 * its stored name: `latest` 1, and `validTo` at the end of time unless it is a tombstone, which
 * covers no time.
 */
export const AS_LATEST_COLUMNS = SNAPSHOT_COLUMNS.split(', ').map((column) =>
  column === 'validTo' ? `CASE WHEN deleted = 1 THEN validFrom ELSE '${END_OF_TIME}' END AS validTo`
  : column === 'latest' ? '1 AS latest'
  : column).join(', ');

/**
 * A stored row of {@link SNAPSHOT_COLUMNS} as the snapshot every reader receives: `read()`, a
 * batch's answer, the post-write fanout capture, a query's page. Every reader
 * receives the recorded claims whole, as the column stores them.
 */
export function snapshotOfRow(row: Record<string, SqlStorageValue>): Snapshot {
  return { value: parse(row.value as string), meta: metaOfRow(row) };
}

/** A stored row's `meta` as every reader receives it, by the projection {@link snapshotOfRow} uses. */
export function metaOfRow(row: Record<string, SqlStorageValue>): Snapshot['meta'] {
  return {
    nodeId: row.nodeId as string,
    typeName: row.typeName as string,
    ontologyVersion: row.ontologyVersion as string,
    validFrom: row.validFrom as string,
    validTo: row.validTo as string,
    recordedClaims: JSON.parse(row.recordedClaims as string) as RecordedClaims,
    deleted: Boolean(row.deleted),
    latest: Boolean(row.latest),
  };
}

/** Structural walk shape for {@link identityKey}. */
type ActChainLike = { sub: string; act?: ActChainLike };

/**
 * Who wrote a snapshot, for recognizing a repeat — IDENTITY ONLY: the subject's `sub` plus the `act`
 * chain's `sub`s, in chain order. A repeat is the same write only when its writer is the same, and a
 * resend can arrive under a re-minted token whose other claims differ: `access` flips on a
 * promotion, and a `profileId` (the subject's or an actor's) re-points on a future
 * `sub`-unification. So the stored record must NOT be the key. The chain stays in it: a write made
 * under impersonation and resent from the member's own session is a different writer's.
 */
function identityKey(t: { sub: string; act?: ActChainLike }): string {
  const subs: string[] = [t.sub];
  for (let a = t.act; a; a = a.act) subs.push(a.sub);
  return JSON.stringify(subs);
}

/** A snapshot row as recognition compares it: the value in stored form, the writer as its identity. */
interface StoredRow {
  validFrom: string;
  nodeId: string;
  typeName: string;
  deleted: boolean;
  value: string;
  writer: string;
}

function storedRow(row: Record<string, SqlStorageValue>): StoredRow {
  return {
    validFrom: row.validFrom as string,
    nodeId: row.nodeId as string,
    typeName: row.typeName as string,
    deleted: Boolean(row.deleted),
    value: row.value as string,
    writer: identityKey(JSON.parse(row.recordedClaims as string) as RecordedClaims),
  };
}

// ─── Snapshots Class ───────────────────────────────────────────────

/**
 * Refuses an op that lacks a field its kind requires, naming the field. The ontology validates a
 * resource's `value`; these are the op's own fields, which no type check reaches once a call has
 * crossed the wire. A missing `value` is refused inside the transaction, with the other checks
 * that read the stored resource.
 */
function assertOpFields(resourceId: string, op: OperationDescriptor): void {
  const given = (op ?? {}) as { op?: unknown; typeName?: unknown; nodeId?: unknown; ifUnchangedSince?: unknown };
  const missing = (field: string, what: string): never => {
    const name = String(given.op);
    throw new InvalidArgumentError(`${/^[aeiou]/.test(name) ? 'An' : 'A'} ${name} needs \`${field}\`, ${what}, and '${resourceId}' has none`);
  };
  const has = (v: unknown) => typeof v === 'string' && v !== '';
  if (has(given.ifUnchangedSince) && !MOMENT_SHAPE.test(given.ifUnchangedSince as string)) {
    throw new InvalidArgumentError(`\`ifUnchangedSince\` on '${resourceId}' must be a moment as the host gives one, such as '2026-12-07T15:04:49.000Z', and ${JSON.stringify(given.ifUnchangedSince)} is not`);
  }
  switch (given.op) {
    case 'create':
      if (!has(given.typeName)) missing('typeName', "the ontology type of the resource's value");
      if (!has(given.nodeId)) missing('nodeId', 'the org-tree node the resource attaches to');
      return;
    case 'move':
      if (!has(given.nodeId)) missing('nodeId', 'the org-tree node the resource moves to');
      if (!has(given.ifUnchangedSince)) missing('ifUnchangedSince', 'the moment the caller last saw it at');
      return;
    case 'update':
    case 'delete':
    case 'undelete':
      if (!has(given.ifUnchangedSince)) missing('ifUnchangedSince', 'the moment the caller last saw it at');
      return;
    default:
      throw new InvalidArgumentError(`Unknown op '${String(given.op)}' on '${resourceId}': an op is create, update, move, delete or undelete`);
  }
}

export { ORG_NODE_TYPE };

/**
 * What makes a row its resource's latest snapshot, a tombstone included. Every partial index of
 * latest rows says it in its WHERE, and a query says it in the same text, since SQLite matches the
 * two by their text. A statement that names such an index with `INDEXED BY` writes it as this
 * literal, since SQLite plans the statement before any value is bound (`durable-objects.md`
 * § *A partial index and a bound parameter*).
 */
export const LATEST_ROW_SQL = 'latest = 1';

/** What makes a row current: its resource's latest snapshot, and no tombstone. */
export const CURRENT_ROW_SQL = `${LATEST_ROW_SQL} AND deleted = 0`;

/**
 * The statement a tree's rebuild reads every current node by. It names the index that holds
 * exactly those rows, since `idx_Snapshots_written` also fits and holds every version.
 */
export const CURRENT_NODES_SQL = `SELECT resourceId, value FROM Snapshots INDEXED BY idx_Snapshots_orgNodes
       WHERE typeName = '${ORG_NODE_TYPE}' AND ${CURRENT_ROW_SQL}`;

export class Snapshots {
  #ctx: DurableObjectState;
  #getCallContext: () => CallContext;
  #orgTree: () => OrgTree;
  #installedVersion: () => string;

  /**
   * @param orgTree - The tree, as a thunk: the tree's nodes are stored here, so the plane builds
   *   this first and the tree after it.
   * @param installedVersion - The ontology version the host runs now, `''` before any install,
   *   which a node's snapshot is stamped with.
   */
  constructor(
    ctx: DurableObjectState,
    getCallContext: () => CallContext,
    orgTree: () => OrgTree,
    installedVersion: () => string,
  ) {
    this.#ctx = ctx;
    this.#getCallContext = getCallContext;
    this.#orgTree = orgTree;
    this.#installedVersion = installedVersion;
    this.#createSchema();
  }

  // ─── Schema ───────────────────────────────────────────────────────

  /**
   * Every column is written by {@link #writeRow}, and none has a default: a writer that left one
   * out would then mark a closed row open or latest, and no check would see it.
   * `idx_Snapshots_node` holds each resource's latest row, a tombstone included, by node and type,
   * so a query that no filter index serves reads only what sits under its node. `deleted` ends its
   * key, so a read of current rows seeks past the tombstones. It is partial, so a row leaves it when
   * it is closed, and a current row's read by key goes through the primary key
   * ({@link #getCurrentSnapshot}).
   * `idx_Snapshots_written` holds every row by type and the moment it was written, so a batch
   * finds what was written since a moment; closing a row changes neither column, so it costs one
   * write per row written and none per row closed. ⚠️ SQLite takes it for any statement that holds
   * `typeName` to a value and names no index, and it holds every version, so a read by type names
   * the index it reads through, as the page read and the batch do.
   * `idx_Snapshots_orgNodes` holds the latest snapshot of every org tree node, a tombstone
   * included, by node id and then `deleted`, so the tree's view is rebuilt without reading a node's
   * past versions or knowing any node's id. It is partial too, and costs a tree write one more row.
   *
   * `nodeId` names an org tree node, and no foreign key says so: a node is a resource in this
   * table, and every write already passes the tree's own check that the node exists.
   */
  #createSchema() {
    this.#ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS Snapshots (
        resourceId TEXT NOT NULL,
        nodeId TEXT NOT NULL,
        typeName TEXT NOT NULL,
        ontologyVersion TEXT NOT NULL,
        validFrom TEXT NOT NULL,
        validTo TEXT NOT NULL,
        recordedClaims TEXT NOT NULL,
        deleted INTEGER NOT NULL CHECK (deleted IN (0, 1)),
        latest INTEGER NOT NULL CHECK (latest IN (0, 1)),
        value TEXT NOT NULL,
        PRIMARY KEY (resourceId, validFrom)
      ) WITHOUT ROWID;

      CREATE INDEX IF NOT EXISTS idx_Snapshots_node
        ON Snapshots(nodeId, typeName, deleted)
        WHERE ${LATEST_ROW_SQL};

      CREATE INDEX IF NOT EXISTS idx_Snapshots_written
        ON Snapshots(typeName, validFrom);

      CREATE INDEX IF NOT EXISTS idx_Snapshots_orgNodes
        ON Snapshots(resourceId, deleted)
        WHERE typeName = '${ORG_NODE_TYPE}' AND ${LATEST_ROW_SQL};
    `);
  }

  // ─── Private Helpers ──────────────────────────────────────────────

  /**
   * The resource's latest snapshot, which is its current one, or its tombstone when it is deleted.
   * Read by primary key, latest moment first: every write opens a row at a later moment than the
   * one before it, so the last row is the latest, and the read stops at it. A `latest = 1` test in
   * its place would walk every past snapshot of the resource, since only the tree's own index holds
   * a latest row by its id.
   */
  #getCurrentSnapshot(resourceId: string): Snapshot | null {
    const rows = this.#ctx.storage.sql.exec(
      `SELECT ${SNAPSHOT_COLUMNS}
       FROM Snapshots
       WHERE resourceId = ?
       ORDER BY validFrom DESC
       LIMIT 1`,
      resourceId,
    ).toArray();

    return rows.length === 0 ? null : snapshotOfRow(rows[0]!);
  }

  /** The moment of the last transaction that wrote, or `undefined` on a host nothing has written. */
  latestMoment(): string | undefined {
    return this.#ctx.storage.kv.get<string>(LATEST_MOMENT_KEY);
  }

  /** The moment of the first transaction that wrote since the host began or was last wiped. */
  oldestMoment(): string | undefined {
    return this.#ctx.storage.kv.get<string>(OLDEST_MOMENT_KEY);
  }

  /**
   * The moment a committing transaction writes at: the later of now and one millisecond past the
   * latest moment, compared as ISO strings, which sort as they compare because every moment has
   * `toISOString()`'s fixed width (ADR-011). Called inside the `transactionSync` that writes, so
   * no other transaction can take a moment between the read and the write. Above about 1,000
   * commits a second each commit pushes the moment a millisecond ahead, and `validFrom` runs ahead
   * of the clock until the rate drops.
   */
  #nextMoment(): string {
    const latestMoment = this.#ctx.storage.kv.get<string>(LATEST_MOMENT_KEY);
    const now = new Date().toISOString();
    const next = latestMoment ? new Date(Date.parse(latestMoment) + 1).toISOString() : now;
    return next > now ? next : now;
  }

  /** Project the claims the write's call carries into the ADR-016 record, whole: its subject and
   *  the complete `act` chain beneath. Nothing is added here. */
  #buildRecordedClaims(): RecordedClaims {
    const cc = this.#getCallContext();
    const payload = cc.originAuth?.claims as unknown as AuthClaims;
    return toRecordedClaims(payload);
  }

  #writeSnapshot(
    resourceId: string,
    current: Snapshot | null,
    op: OperationDescriptor,
    validFrom: string,
    recordedClaims: RecordedClaims,
    typeName: string,
    ontologyVersion: string,
  ): void {
    // Determine new values based on op type
    let nodeId: string;
    let value: string;
    let deleted: boolean;

    switch (op.op) {
      case 'create':
        nodeId = op.nodeId;
        value = stringify(op.value);
        deleted = false;
        break;
      case 'update':
      case 'undelete':
        // Step 5 filled a value-less undelete's value with its tombstone's, as the validator read it.
        nodeId = current!.meta.nodeId;
        value = stringify(op.value);
        deleted = false;
        break;
      case 'move':
        nodeId = op.nodeId;
        value = stringify(current!.value);
        deleted = false;
        break;
      case 'delete':
        nodeId = current!.meta.nodeId;
        value = stringify(current!.value);
        deleted = true;
        break;
    }

    // The FULL record goes into the column (ADR-016: `sub` + complete `act` chain + `profileId` +
    // asserted `access` and `aud`), and every reader receives it as stored.
    this.#writeRow(
      { resourceId, nodeId, typeName, ontologyVersion, moment: validFrom, recordedClaims: JSON.stringify(recordedClaims), deleted, value },
      current?.meta.validFrom,
    );
  }

  /**
   * The one write of a snapshot row, for every writer: a transaction's op, a tree node, and a
   * platform resource the plane makes. It opens the new row at `row.moment` as its resource's
   * latest, and closes the resource's latest row before it, whose `validFrom` is `before`.
   *
   * - **A row it closes** stops being latest, and its `validTo` never moves later: a version, open
   *   until then, takes the moment, and a tombstone keeps its own `validFrom` as its `validTo`.
   *   The gap between a tombstone and the row after it is the time the resource was deleted.
   * - **A delete's row is a tombstone:** it opens and closes at the moment, so it covers no time,
   *   and no read as of a moment finds it by the span that covers the moment.
   */
  #writeRow(
    row: {
      resourceId: string; nodeId: string; typeName: string; ontologyVersion: string; moment: string;
      recordedClaims: string; deleted: boolean; value: string;
    },
    before: string | undefined,
  ): void {
    if (before !== undefined) {
      this.#ctx.storage.sql.exec(
        `UPDATE Snapshots SET validTo = MIN(validTo, ?), latest = 0 WHERE resourceId = ? AND validFrom = ?`,
        row.moment, row.resourceId, before,
      );
    }
    this.#ctx.storage.sql.exec(
      `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      row.resourceId, row.nodeId, row.typeName, row.ontologyVersion, row.moment, row.deleted ? row.moment : END_OF_TIME,
      row.recordedClaims, row.deleted ? 1 : 0, row.value,
    );
  }

  /**
   * The snapshot current at `moment`, which is the latest whose `validFrom` is at or before it, and
   * the snapshot that followed it, or `null` when the resource had no snapshot by `moment` or
   * nothing was written after that one. A write that named `moment` and committed wrote that
   * successor, which is what recognition compares. The successor is the row with the next
   * `validFrom`, never the row that opens where this one closed: a tombstone closes at its own
   * moment, and the snapshot that undeletes a resource opens after a gap, so a repeated undelete is
   * recognized across it.
   */
  #successorOf(resourceId: string, moment: string): { before: StoredRow; after: StoredRow } | null {
    const row = this.#ctx.storage.sql.exec(
      `SELECT b.validFrom AS bValidFrom, b.nodeId AS bNode, b.deleted AS bDeleted, b.value AS bValue,
              a.validFrom, a.nodeId, a.typeName, a.deleted, a.value, a.recordedClaims
       FROM Snapshots b JOIN Snapshots a ON a.resourceId = b.resourceId AND a.validFrom =
         (SELECT MIN(n.validFrom) FROM Snapshots n WHERE n.resourceId = b.resourceId AND n.validFrom > b.validFrom)
       WHERE b.resourceId = ? AND b.validFrom =
         (SELECT MAX(m.validFrom) FROM Snapshots m WHERE m.resourceId = ? AND m.validFrom <= ?)`,
      resourceId, resourceId, moment,
    ).toArray()[0];
    if (!row) return null;
    return {
      before: { validFrom: row.bValidFrom as string, nodeId: row.bNode as string, typeName: row.typeName as string,
        deleted: Boolean(row.bDeleted), value: row.bValue as string, writer: '' },
      after: storedRow(row),
    };
  }

  /**
   * Whether the snapshot current at `moment` is a tombstone, and its value: the resource's latest
   * whose `validFrom` is at or before it, read by its key, or `null` when it had none by then. A
   * tombstone is current at its own moment and after it, until the next snapshot, though its span
   * covers no time.
   */
  #snapshotAt(resourceId: string, moment: string): { deleted: boolean; value: unknown } | null {
    const row = this.#ctx.storage.sql.exec(
      'SELECT deleted, value FROM Snapshots WHERE resourceId = ? AND validFrom <= ? ORDER BY validFrom DESC LIMIT 1',
      resourceId, moment,
    ).toArray()[0];
    return row ? { deleted: Boolean(row.deleted), value: parse(row.value as string) } : null;
  }

  /** The resource's first snapshot, the one its create wrote, or `null` when it has none. */
  #firstSnapshotOf(resourceId: string): StoredRow | null {
    const row = this.#firstRow(resourceId);
    return row ? storedRow(row) : null;
  }

  /**
   * The claims the resource's first snapshot recorded, which name who created it, or `null` when
   * it has none. Every later snapshot records who changed it last.
   */
  firstRecordedClaims(resourceId: string): RecordedClaims | null {
    const row = this.#firstRow(resourceId);
    return row ? JSON.parse(row.recordedClaims as string) as RecordedClaims : null;
  }

  #firstRow(resourceId: string): Record<string, SqlStorageValue> | undefined {
    return this.#ctx.storage.sql.exec(
      `SELECT validFrom, nodeId, typeName, deleted, value, recordedClaims
       FROM Snapshots WHERE resourceId = ? ORDER BY validFrom ASC LIMIT 1`,
      resourceId,
    ).toArray()[0];
  }

  /**
   * The moment a repeat of a committed transaction committed at, or `null` when `entries` is not
   * one. It is a repeat when, for every op, the snapshot that op would have written exists — the
   * one that followed the snapshot current at the moment an update, move, delete or undelete
   * names, or a create's first snapshot — and all of them share one moment, were written by
   * `writer`, and hold what the op writes, compared in stored form after the validator filled any
   * `@default`. An undelete's must follow a tombstone, across the gap after it. Returns only a
   * moment, and judges the writer by identity alone, never by the stored `access` or `aud`.
   *
   * `current` is each resource's latest snapshot, deleted or not, as the transaction read it. It
   * rules out most writes with no read of its own: a create of a resource that has no snapshot,
   * and any other op whose resource is unchanged since the moment it names, wrote nothing a repeat
   * could match. A write that committed moved its resource past the moment it named.
   */
  #recognize(entries: Array<[string, OperationDescriptor]>, writer: string,
    current: Map<string, Snapshot | null>): string | null {
    let moment: string | undefined;
    for (const [resourceId, op] of entries) {
      const latest = current.get(resourceId) ?? null;
      if (op.op === 'create' ? latest === null
        : latest === null || latest.meta.validFrom <= op.ifUnchangedSince) return null;
      let written: StoredRow | null;
      let same: boolean;
      if (op.op === 'create') {
        written = this.#firstSnapshotOf(resourceId);
        same = written !== null && written.nodeId === op.nodeId && written.typeName === op.typeName
          && !written.deleted && written.value === stringify(op.value);
      } else {
        const pair = this.#successorOf(resourceId, op.ifUnchangedSince);
        written = pair?.after ?? null;
        const before = pair?.before;
        same = written !== null && before !== undefined && (
          op.op === 'update' || op.op === 'undelete' ? before.deleted === (op.op === 'undelete')
            && written.nodeId === before.nodeId && !written.deleted && written.value === stringify(op.value)
          : op.op === 'move' ? written.nodeId === op.nodeId && !written.deleted
            && written.value === before.value
          : written.nodeId === before.nodeId && written.deleted && written.value === before.value);
      }
      if (!written || !same || written.writer !== writer) return null;
      if (moment !== undefined && written.validFrom !== moment) return null;
      moment = written.validFrom;
    }
    return moment ?? null;
  }

  // ─── The org tree's nodes ─────────────────────────────────────────
  //
  // Each node of the host's org tree is one resource here, of type `_OrgNode`, at itself. The tree
  // writes them, never a transaction: a tree call checks against its view and writes in one
  // synchronous step, where a transaction awaits the app's validator between its checks and its
  // commit, and two admins' moves could each pass the cycle check and both commit a loop.

  /**
   * Every current node: the value of each `_OrgNode` resource whose latest snapshot is no
   * tombstone, read through the index that holds exactly those rows.
   */
  currentNodes(): Array<{ nodeId: string; value: unknown }> {
    return this.#ctx.storage.sql.exec(CURRENT_NODES_SQL).toArray().map((row) => ({ nodeId: row.resourceId as string, value: parse(row.value as string) }));
  }

  /**
   * Every current node as the snapshot a reader of it receives, value and `meta`, keyed by node
   * id: what the tree's `getState()` answers. Each call parses its own, so nothing answered is
   * shared with what the tree decides with.
   */
  currentNodeSnapshots(): Record<string, Snapshot> {
    const nodes: Record<string, Snapshot> = {};
    const rows = this.#ctx.storage.sql.exec(
      `SELECT ${SNAPSHOT_COLUMNS} FROM Snapshots INDEXED BY idx_Snapshots_orgNodes
       WHERE typeName = '${ORG_NODE_TYPE}' AND ${CURRENT_ROW_SQL}`,
    );
    for (const row of rows) nodes[row.resourceId as string] = snapshotOfRow(row);
    return nodes;
  }

  /**
   * One current node as the snapshot a reader of it receives, value and `meta`, parsed for this
   * call, or `null` when no current node holds the id. What the tree's `getState()` answers for it.
   */
  currentNodeSnapshot(nodeId: string): Snapshot | null {
    const row = this.#ctx.storage.sql.exec(
      `SELECT ${SNAPSHOT_COLUMNS} FROM Snapshots INDEXED BY idx_Snapshots_orgNodes
       WHERE typeName = '${ORG_NODE_TYPE}' AND ${CURRENT_ROW_SQL} AND resourceId = ?`,
      nodeId,
    ).toArray()[0];
    return row ? snapshotOfRow(row) : null;
  }

  /**
   * The ids of `typeName`'s resources written after `moment`, or at or after it when `fromMoment`
   * is set, each once. One read of `idx_Snapshots_written`.
   */
  resourcesWrittenSince(typeName: string, moment: string, fromMoment = false): string[] {
    return this.#ctx.storage.sql.exec<{ resourceId: string }>(
      `SELECT DISTINCT resourceId FROM Snapshots INDEXED BY idx_Snapshots_written
       WHERE typeName = ? AND validFrom ${fromMoment ? '>=' : '>'} ?`,
      typeName, moment,
    ).toArray().map((row) => row.resourceId);
  }

  /**
   * An org tree node's value as it stood at `moment`, or, with `justBefore`, ahead of a write made
   * at `moment`. `undefined` when the tree did not then hold the node: before it was created, or
   * while it was deleted, since a tombstone covers no time. A fresh copy, read by key.
   */
  nodeValueAt(nodeId: string, moment: string, justBefore = false): unknown {
    const row = this.#ctx.storage.sql.exec<{ value: string }>(
      `SELECT value FROM Snapshots WHERE resourceId = ? AND typeName = '${ORG_NODE_TYPE}'
         AND ${justBefore ? 'validFrom < ? AND validTo >= ?' : 'validFrom <= ? AND validTo > ?'}`,
      nodeId, moment, moment,
    ).toArray()[0];
    return row ? parse(row.value) : undefined;
  }

  /** The latest snapshot of any resource, by its id, a tombstone included: its type, whether it is
   *  deleted, and its value. `null` when no resource has the id. No permission check. */
  latestRow(resourceId: string): { typeName: string; deleted: boolean; value: unknown } | null {
    const row = this.#ctx.storage.sql.exec(
      `SELECT typeName, deleted, value FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`,
      resourceId,
    ).toArray()[0];
    return row ? { typeName: row.typeName as string, deleted: Boolean(row.deleted), value: parse(row.value as string) } : null;
  }

  /** A resource's latest snapshot, a tombstone included, with NO permission check. For the plane's
   *  own post-commit steps, which hand a written node to the host; nothing reaches it from the wire. */
  latestSnapshot(resourceId: string): Snapshot | null {
    return this.#getCurrentSnapshot(resourceId);
  }

  /**
   * Write an org tree node's next snapshot, in one synchronous step: mint the moment every write
   * takes, close the node's current snapshot, and open the next at itself, stamped with the
   * version the host runs and the full claims of the call in context (ADR-016). `deleted` writes a
   * tombstone, closed at its own moment. A snapshot that follows a tombstone leaves the tombstone's
   * moments as they are, so the gap between them is the time the node was deleted. Answers the moment.
   *
   * It runs no validator and no permission check: the tree has made its own checks, and its only
   * caller is the tree.
   */
  writeNode(nodeId: string, value: unknown, deleted: boolean): string {
    return this.#writeAsPlane(nodeId, nodeId, ORG_NODE_TYPE, value, deleted);
  }

  /**
   * Create a resource of a platform type that the plane writes for itself, such as the empty
   * `_About` it puts on the `about` node, as {@link writeNode} writes a node: one synchronous
   * step, stamped with the version the host runs and the claims of the call in context. It runs
   * no validator, since the plane writes it before any ontology may be installed, and no
   * permission check, since no person asked for it (ADR-025). Answers the moment.
   */
  createPlatformResource(resourceId: string, nodeId: string, typeName: string, value: unknown): string {
    return this.#writeAsPlane(resourceId, nodeId, typeName, value, false);
  }

  /** The write behind {@link writeNode} and {@link createPlatformResource}. */
  #writeAsPlane(resourceId: string, nodeId: string, typeName: string, value: unknown, deleted: boolean): string {
    const recordedClaims = JSON.stringify(this.#buildRecordedClaims());
    const stored = stringify(value);
    let moment = '';
    this.#ctx.storage.transactionSync(() => {
      moment = this.#nextMoment();
      const latest = this.#ctx.storage.sql.exec<{ validFrom: string }>(
        `SELECT validFrom FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`, resourceId,
      ).toArray()[0];
      this.#writeRow(
        { resourceId, nodeId, typeName, ontologyVersion: this.#installedVersion(), moment, recordedClaims, deleted, value: stored },
        latest?.validFrom,
      );
      this.#ctx.storage.kv.put(LATEST_MOMENT_KEY, moment);
      if (this.#ctx.storage.kv.get<string>(OLDEST_MOMENT_KEY) === undefined) {
        this.#ctx.storage.kv.put(OLDEST_MOMENT_KEY, moment);
      }
    });
    return moment;
  }

  // ─── Public API ───────────────────────────────────────────────────

  /**
   * The record of a resource's latest snapshot, with the moment it was written at and whether it
   * is a tombstone. No permission check, so nothing hands its answer to a Client: a Client reads
   * the same record through {@link read}, which checks. Its one caller is
   * `Resources.actUnderClaimsOf`, which runs a block under the record, so the claims then ride
   * that block's calls as any caller's do.
   */
  currentRecord(resourceId: string): { validFrom: string; deleted: boolean; recordedClaims: RecordedClaims } | null {
    const row = this.#ctx.storage.sql.exec(
      `SELECT validFrom, deleted, recordedClaims FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`,
      resourceId,
    ).toArray()[0];
    if (!row) return null;
    return {
      validFrom: row.validFrom as string,
      deleted: Boolean(row.deleted),
      recordedClaims: JSON.parse(row.recordedClaims as string) as RecordedClaims,
    };
  }

  /**
   * The ids of the files the snapshot of `resourceId` at `validFrom` holds in one of `fileFields`,
   * each a field declared `_File` or `_File[]`: each value's `id` and its `display.id`. `null` when
   * no snapshot is there, or it is a tombstone. One row, read by the primary key. No permission
   * check: a caller asks `read` through {@link read} first.
   */
  fileIdsAt(resourceId: string, validFrom: string, fileFields: string[]): Set<string> | null {
    const row = this.#ctx.storage.sql.exec(
      `SELECT value FROM Snapshots WHERE resourceId = ? AND validFrom = ? AND deleted = 0`, resourceId, validFrom,
    ).toArray()[0];
    if (!row) return null;
    const ids = new Set<string>();
    const value = parse(row.value as string) as Record<string, unknown> | null;
    if (typeof value !== 'object' || value === null) return ids;
    const add = (file: unknown): void => {
      if (typeof file !== 'object' || file === null) return;
      const f = file as { id?: unknown; display?: { id?: unknown } };
      if (typeof f.id === 'string') ids.add(f.id);
      if (typeof f.display?.id === 'string') ids.add(f.display.id);
    };
    for (const field of fileFields) {
      const held = value[field];
      if (Array.isArray(held)) held.forEach(add); else add(held);
    }
    return ids;
  }

  read(resourceId: string): Snapshot | null {
    const snapshot = this.#getCurrentSnapshot(resourceId);
    if (!snapshot) return null;

    // A tree node is read by anyone the host admits (ADR-008), a deleted one included, whose
    // node the tree no longer holds. Every other type asks `read` at its node, and throws.
    if (snapshot.meta.typeName !== ORG_NODE_TYPE) this.#orgTree().requirePermission(snapshot.meta.nodeId, 'read');
    return snapshot;
  }

  /**
   * Up to `limit` live resources, each with its type and value, with NO permission check — what a
   * version change checks against the new validator on the `.dev` Star. Nothing reaches it from
   * the wire.
   */
  liveValues(limit: number): Array<{ resourceId: string; typeName: string; value: unknown }> {
    return this.#ctx.storage.sql.exec(
      `SELECT resourceId, typeName, value FROM Snapshots WHERE ${CURRENT_ROW_SQL} LIMIT ?`,
      limit,
    ).toArray().map((row) => ({
      resourceId: row.resourceId as string, typeName: row.typeName as string, value: parse(row.value as string),
    }));
  }

  /**
   * The type name of a resource's latest snapshot, a tombstone's included, or `undefined` if it has
   * none — with NO permission check and nothing else from the snapshot. A resource subscribe denied on the node
   * uses it to refuse a subscriber who named the wrong type without saying what the right one
   * is, and the version gate uses it to judge a call that carries no version by the type stored
   * under each id it names. Neither answers the name to its caller.
   */
  currentTypeName(resourceId: string): string | undefined {
    const row = this.#ctx.storage.sql.exec(
      `SELECT typeName FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`,
      resourceId,
    ).toArray()[0];
    return row ? (row.typeName as string) : undefined;
  }

  async transaction(
    ops: Record<string, OperationDescriptor>,
    ontologyVersion: string,
    facet: ParserValidator,
    opts: TransactionOpts = {},
  ): Promise<TransactionResult> {
    const { onMutations, stillCurrent } = opts;
    const entries = Object.entries(ops);
    // An empty transaction writes nothing and answers the latest moment.
    if (entries.length === 0) {
      return { ok: true, validFrom: this.#ctx.storage.kv.get<string>(LATEST_MOMENT_KEY) ?? new Date().toISOString() };
    }

    // Validate resourceIds
    for (const [resourceId, op] of entries) {
      if (!resourceId) throw new InvalidArgumentError('resourceId must not be empty');
      assertOpFields(resourceId, op);
    }

    // Step 1: Read current snapshots outside transaction (for the Step 4.5 pre-check), and the
    // latest moment as they stood, with no await between the two reads. Step 7 refuses a moment
    // later than this one.
    const currentSnapshots = new Map<string, Snapshot | null>();
    for (const [resourceId] of entries) {
      currentSnapshots.set(resourceId, this.#getCurrentSnapshot(resourceId));
    }
    const latestAtStep1 = this.#ctx.storage.kv.get<string>(LATEST_MOMENT_KEY);

    // Step 4: Build the recorded claims from callContext
    const recordedClaims = this.#buildRecordedClaims();
    const writer = identityKey(recordedClaims);

    // Step 4.5: Monotonic pre-check (before the validator). It may ONLY act on a conclusion a
    // concurrent commit can't reverse between the Step-1 read and the txn: a resource whose current
    // `validFrom` is later than the moment the op names has changed since, and versions only move
    // forward, so the op WILL conflict at Step 9 — unless it is a repeat of a write that committed,
    // which recognition answers. So a suspect skips its validator work only when the snapshot that
    // followed the one current at that moment was written by someone else; that snapshot never
    // changes once written, so the check stays monotonic, and a possible repeat still reaches the
    // validator, whose filled value recognition compares. A hint, never a verdict: it returns NOTHING to the caller, because
    // disclosing a snapshot must wait for the Step-8 permission gate. Skipping validation here is
    // also what makes conflict win over an invalid value when both co-occur on one resource. Absent
    // `current` (not-found) is deferred to the authoritative Step 7; it isn't monotonic.
    const conflictSuspects = new Set<string>();
    for (const [resourceId, op] of entries) {
      if (op.op === 'create') continue;
      const current = currentSnapshots.get(resourceId);
      if (current && current.meta.validFrom > op.ifUnchangedSince
          && this.#successorOf(resourceId, op.ifUnchangedSince)?.after.writer !== writer) {
        conflictSuspects.add(resourceId);
      }
    }

    // Step 5: Parse + validate via facet (one batch call). `parse()` fills
    // `@default` values into a fresh object per item; on success we write
    // `result.data` back so downstream Step 6.5+ sees the filled value.
    // Skip ops where validation can't or shouldn't run — Step 7 catches them.
    const requests = new Map<string, ParseRequest>();
    for (const [resourceId, op] of entries) {
      if (conflictSuspects.has(resourceId)) continue; // doomed to conflict at Step 9 — don't validate
      if (op.op === 'create') {
        if (op.value == null) continue;
        requests.set(resourceId, { value: op.value, typeName: op.typeName });
      } else if (op.op === 'update' || op.op === 'undelete') {
        const current = currentSnapshots.get(resourceId);
        if (!current) continue;
        if (op.op === 'undelete' && op.value == null) {
          // A value-less undelete writes the value of the tombstone it names, which the installed
          // ontology may no longer accept. It is read at the op's moment, so a repeat, which finds
          // the resource undeleted, validates the value its first attempt did. On a first attempt
          // the tombstone is the current snapshot. One that names no tombstone stays empty, and
          // Step 9 refuses it.
          const named = current.meta.validFrom <= op.ifUnchangedSince
            ? { deleted: current.meta.deleted, value: current.value }
            : this.#snapshotAt(resourceId, op.ifUnchangedSince);
          if (named?.deleted) op.value = named.value;
        }
        if (op.value == null) continue;
        requests.set(resourceId, { value: op.value, typeName: current.meta.typeName });
      }
      // delete and move — no validation needed
    }

    const validationErrors: Record<string, TransactionError> = {};
    if (requests.size > 0) {
      const log = debug('nebula.Snapshots.transaction');
      let results;
      try {
        results = await facet.parseBatch(requests);
      } catch (err) {
        // Facet load failure (Worker Loader compile error), RPC transport
        // failure, or unexpected internal error. Validation failures don't
        // throw — they come back as `{ valid: false, errors }` in the result.
        log.error('facet.parseBatch threw', {
          ontologyVersion,
          requestCount: requests.size,
          typeNames: [...new Set([...requests.values()].map(r => r.typeName))],
          error: err,
        });
        throw err;
      }
      for (const [resourceId, result] of results) {
        if (result.valid) {
          const op = ops[resourceId];
          if (op.op === 'create' || op.op === 'update' || op.op === 'undelete') {
            op.value = result.data;
            // Checked on the value as it will be stored, defaults filled, since that is what a
            // query reads.
            const typeName = requests.get(resourceId)!.typeName;
            const unqueryable = opts.fields && Object.hasOwn(opts.fields, typeName)
              ? findUnqueryable(opts.fields, typeName, stringify(op.value)) : [];
            if (unqueryable.length > 0) {
              validationErrors[resourceId] = {
                type: 'validation',
                errors: unqueryable.map((issue) => ({ path: `$input.${issue.path}`, expected: issue.message, value: undefined })),
              };
            }
          }
        } else {
          validationErrors[resourceId] = { type: 'validation', errors: result.errors };
        }
      }
      const failureCount = Object.keys(validationErrors).length;
      if (failureCount > 0) {
        log.warn('validation failures', {
          ontologyVersion,
          count: failureCount,
          requestCount: requests.size,
          sampleErrors: Object.entries(validationErrors).slice(0, 3).map(
            ([id, e]) => ({ resourceId: id, errors: (e as { type: 'validation'; errors: ValidationError[] }).errors }),
          ),
        });
      }
    }
    if (Object.keys(validationErrors).length > 0) {
      return { ok: false, errors: validationErrors };
    }
    if (stillCurrent && !stillCurrent()) throw new StaleMidTransactionError();

    // Steps 6–10: Atomic transaction
    let result: TransactionResult = { ok: false, errors: {} };
    const writtenSnapshots = new Map<string, Snapshot>();

    this.#ctx.storage.transactionSync(() => {
      // Step 6: Re-read inside transaction (authoritative for the precondition)
      const authoritative = new Map<string, Snapshot | null>();
      for (const [resourceId] of entries) {
        authoritative.set(resourceId, this.#getCurrentSnapshot(resourceId));
      }

      // Step 6.5: A repeat of a transaction that committed is answered with the moment it committed
      // at, from the snapshots it wrote, and writes nothing. Before op validation, the permission
      // check and the conflict check, so none of them refuses a write that landed — a repeated
      // create would otherwise fail "already exists", and a repeated update conflict with its own
      // write. Only the door's version rule comes first: a repeat pinned to an older ontology is
      // answered stale. A write whose Step-6 read already rules a repeat out costs no read here.
      const repeatOf = this.#recognize(entries, writer, authoritative);
      if (repeatOf !== null) {
        result = { ok: true, validFrom: repeatOf };
        return;
      }

      // Step 7: Validate operations. A moment later than the host's latest at Step 1 is refused.
      // Every write that commits while the validator runs takes a later moment than that, so Step 9
      // answers it as a conflict, and Step 10 never writes over a change Step 5 did not see: an
      // update of a resource created during the wait, or a value-less undelete of one deleted
      // during it, which Step 5 had no tombstone to validate. A repeat named a moment its first
      // attempt named, at or before the latest then, and recognition has already answered it.
      const latestMoment = this.#ctx.storage.kv.get<string>(LATEST_MOMENT_KEY);
      for (const [resourceId, op] of entries) {
        const current = authoritative.get(resourceId)!;

        if (op.op === 'create') {
          if (current) {
            throw new InvalidArgumentError(`Resource '${resourceId}' already exists — use update instead`);
          }
          if (op.value == null) {
            throw new InvalidArgumentError(`Value must not be null or undefined for create on '${resourceId}'`);
          }
        } else {
          // update, move, delete, undelete — resource must exist. An undelete's value is optional.
          if (!current) {
            throw new InvalidArgumentError(`Resource '${resourceId}' not found`);
          }
          if (op.op === 'update' && op.value == null) {
            throw new InvalidArgumentError(`Value must not be null or undefined for update on '${resourceId}'`);
          }
          if (latestAtStep1 === undefined || op.ifUnchangedSince > latestAtStep1) {
            throw new InvalidArgumentError(
              `'${resourceId}' names ${op.ifUnchangedSince} as ifUnchangedSince, later than this host's latest moment`,
            );
          }
        }
      }

      // Step 8: Permission checks. Collect all failures into a typed
      // `TransactionError` rather than throwing on the first denial — the
      // client wants to know about every affected resource, not just the
      // first one it happened to ask about.
      const permErrors: Record<string, TransactionError> = {};
      for (const [resourceId, op] of entries) {
        const current = authoritative.get(resourceId) ?? null;
        try {
          switch (op.op) {
            case 'create':
              this.#orgTree().requirePermission(op.nodeId, 'write');
              break;
            case 'update':
            case 'delete':
            case 'undelete':
              // An undelete's resource sits at its tombstone's node, and a deleted node there
              // throws `NodeNotFoundError`, as a create at one does.
              this.#orgTree().requirePermission(current!.meta.nodeId, 'write');
              break;
            case 'move':
              this.#orgTree().requirePermission(current!.meta.nodeId, 'write');
              this.#orgTree().requirePermission(op.nodeId, 'write');
              break;
            default: {
              const unchecked: never = op;
              throw new Error(`no permission check for op '${(unchecked as { op: string }).op}'`); // unreachable: assertOpFields refused it
            }
          }
        } catch (e) {
          // Permission denial is collected into a typed `TransactionError` so
          // the client learns about every affected resource, not just the
          // first one it asked about. Anything else (`NodeNotFoundError`,
          // "Authentication required", system errors) signals client misuse
          // or system failure and propagates up to the Star @mesh handler.
          if (!(e instanceof PermissionDeniedError)) {
            throw e;
          }
          // For 'move' both the source and destination are checked — record
          // the first failing nodeId (source checked first); good enough
          // for demo, refine if mover-targets need disambiguation.
          permErrors[resourceId] = { type: 'permission', requiredTier: e.tier, nodeId: e.nodeId };
        }
      }

      if (Object.keys(permErrors).length > 0) {
        result = { ok: false, errors: permErrors };
        return;
      }

      // Step 9: Check each op's resource for a change after the moment it names — conflicts produce
      // { ok: false }, with the host's latest moment. This is the ONLY place a conflict is
      // decided, deliberately AFTER the Step-8 permission gate (the Step-4.5 scan only skips
      // doomed validator work; it returns nothing to the caller). Runs against the in-txn
      // snapshot, so it also catches conflicts that appeared during the validator's await. The
      // refusal names each resource alone: the caller's batch to `latestMoment` brings its copy.
      const errors: Record<string, TransactionError> = {};
      for (const [resourceId, op] of entries) {
        if (op.op === 'create') continue;
        const current = authoritative.get(resourceId)!;
        const undelete = op.op === 'undelete';
        if (current.meta.deleted && !undelete) {
          // Whatever moment the op names, the resource is deleted, and no update, move or delete
          // follows a tombstone, so a retry cannot succeed. An undelete brings it back first.
          errors[resourceId] = { type: 'deleted' };
        } else if (current.meta.validFrom > op.ifUnchangedSince) {
          // An undelete follows only the tombstone it names, so a resource undeleted or deleted
          // again since conflicts, as a resource changed since does for any op.
          errors[resourceId] = { type: 'conflict' };
        } else if (undelete && !current.meta.deleted) {
          throw new InvalidArgumentError(
            `'${resourceId}' is not deleted, so there is nothing to undelete: an update writes a resource that is not deleted`);
        }
      }

      if (Object.keys(errors).length > 0) {
        result = { ok: false, errors, latestMoment: latestMoment! };
        return; // nothing has been written, and the latest moment is untouched
      }

      // Step 10: Write all changes at one moment, taken here, after the validator's `await`, so
      // moments sort in commit order. Every op writes a snapshot, a move to the node a resource is
      // already on included.
      const validFrom = this.#nextMoment();
      for (const [resourceId, op] of entries) {
        const current = authoritative.get(resourceId) ?? null;
        const typeName = op.op === 'create'
          ? op.typeName
          : authoritative.get(resourceId)!.meta.typeName;
        this.#writeSnapshot(resourceId, current, op, validFrom, recordedClaims, typeName, ontologyVersion);

        // Capture the post-write snapshot for fanout. Re-read inside the
        // transactionSync so the captured value matches what was actually
        // committed. A delete's is its tombstone, with `meta.deleted: true` — we pass the
        // real Snapshot, never null, per the user-facing decision in 5.3.1.
        const written = this.#getCurrentSnapshot(resourceId);
        if (written) writtenSnapshots.set(resourceId, written);
      }

      this.#ctx.storage.kv.put(LATEST_MOMENT_KEY, validFrom);
      if (this.#ctx.storage.kv.get<string>(OLDEST_MOMENT_KEY) === undefined) {
        this.#ctx.storage.kv.put(OLDEST_MOMENT_KEY, validFrom);
      }
      result = { ok: true, validFrom };
    });

    if (result.ok && writtenSnapshots.size > 0 && onMutations) {
      onMutations(writtenSnapshots);
    }

    return result;
  }
}
