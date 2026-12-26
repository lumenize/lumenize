/**
 * The tools an agent works on resources with: `read_resource`, `query_resources` and
 * `write_resources`. Studio's agent has them for the resources of its Galaxy, and an app's agent
 * for its Star's, so a definition names the mesh node its tools work on.
 *
 * Each runs in-process on the Resources plane, inside the block that carries the claims recorded
 * on one post: the one the call names, for an app's agent, and the one its turn took up, for
 * Studio's. So the orgTree refuses a tool whatever it would refuse a call from that person's own
 * page (ADR-025).
 *
 * A model's arguments are JSON, and a resource's value may hold a `Date`, a `Map` or a `Set`. Each
 * is written as an object with one key, in the arguments and in what a tool answers alike:
 * `{ "$date": "2026-12-24T09:00:00.000Z" }`. So a value a model reads and sends back is the value
 * that was stored.
 */
import { InvalidArgumentError } from '@lumenize/mesh/client';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import { PermissionDeniedError } from '@lumenize/resources/errors';
import type { WireOperationDescriptor, QueryDescriptor, QueryPage, Resources, SnapshotMeta, TransactionError, TransactionResult } from '@lumenize/resources';
import { clipValue, valueFrom } from './tool-output';

/** The members of the plane the tools call. */
type ToolPlane = Pick<Resources, 'doRead' | 'doQueryCurrent' | 'doQueryDeleted' | 'doToolTransaction'>;

export interface QueryResourcesArgs extends QueryDescriptor {
  /** Read the deleted resources in place of the current ones. */
  deleted?: boolean;
  /** What an answer another page follows gave, to read that page. */
  cursor?: string;
}

/** What one `query_resources` answers. With each resource's id, type, node, moment and writer
 *  beside its value, a full page's text comes just under what {@link clipValue} keeps. */
const PAGE = { rows: 50, bytes: 8_000 };

/** One resource as a model reads it. `by` is the `sub` whose claims its latest write carried. */
interface ModelResource {
  id: string;
  typeName: string;
  nodeId: string;
  validFrom: string;
  by: string;
  deleted?: true;
  value: unknown;
}

/** What a write that landed answers: its moment, and the id each `new:` name was given. */
export interface WriteAnswer { validFrom: string; ids?: Record<string, string> }

/** What opens the name of a resource that has no id yet: `new:list` in the arguments. */
const NEW_ID = 'new:';

const isPlain = (v: object): boolean => {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/**
 * `value` with its rich values in the one-key form. An object met again is the copy already made of
 * it, so a value that holds itself comes out holding itself, and `modelText` names the cycle.
 */
export function toModelForm(value: unknown): unknown {
  const copies = new Map<object, unknown>();
  const copy = (v: unknown): unknown => {
    if (typeof v === 'bigint') return { $bigint: v.toString() };
    if (v === null || typeof v !== 'object') return v;
    if (copies.has(v)) return copies.get(v);
    if (v instanceof Date) return { $date: v.toJSON() };
    /** Record the empty copy before filling it, so a value inside it can name it. */
    const filled = <T extends object>(made: T, fill: (made: T) => void): T => { copies.set(v, made); fill(made); return made; };
    if (v instanceof Map) return filled({ $map: [] as unknown[] }, ({ $map }) => { for (const [k, held] of v) $map.push([copy(k), copy(held)]); });
    if (v instanceof Set) return filled({ $set: [] as unknown[] }, ({ $set }) => { for (const held of v) $set.push(copy(held)); });
    if (Array.isArray(v)) return filled([] as unknown[], (made) => { for (const held of v) made.push(copy(held)); });
    if (!isPlain(v)) return v;
    return filled({} as Record<string, unknown>, (made) => { for (const [k, held] of Object.entries(v)) made[k] = copy(held); });
  };
  return copy(value);
}

/**
 * {@link toModelForm} undone, with each string `ids` holds replaced by the id it stands for.
 * @throws InvalidArgumentError for a one-key form whose content does not fit it.
 */
export function fromModelForm(value: unknown, ids: ReadonlyMap<string, string> = new Map()): unknown {
  if (typeof value === 'string') return ids.get(value) ?? value;
  if (value === null || typeof value !== 'object') return value;
  const each = (v: unknown): unknown => fromModelForm(v, ids);
  if (Array.isArray(value)) return value.map(each);
  const entries = Object.entries(value);
  if (entries.length === 1) {
    const [form, held] = entries[0]!;
    const misfit = (wanted: string) => new InvalidArgumentError(`{ "${form}": … } holds ${wanted}`);
    switch (form) {
      case '$date': {
        const date = new Date(typeof held === 'string' ? held : NaN);
        if (Number.isNaN(date.getTime())) throw misfit('a moment as text, such as "2026-12-24T09:00:00.000Z"');
        return date;
      }
      case '$bigint':
        if (typeof held !== 'string' || !/^-?\d+$/.test(held)) throw misfit('a whole number as text');
        return BigInt(held);
      case '$set':
        if (!Array.isArray(held)) throw misfit('an array of its members');
        return new Set(held.map(each));
      case '$map':
        if (!Array.isArray(held) || !held.every((e) => Array.isArray(e) && e.length === 2)) throw misfit('an array of [key, value] pairs');
        return new Map(held.map(([k, v]) => [each(k), each(v)]));
    }
  }
  return Object.fromEntries(entries.map(([k, v]) => [k, each(v)]));
}

const forModel = (id: string, { value, meta }: { value: unknown; meta: SnapshotMeta }): ModelResource => ({
  id, typeName: meta.typeName, nodeId: meta.nodeId, validFrom: meta.validFrom, by: meta.recordedClaims.sub,
  ...(meta.deleted ? { deleted: true as const } : {}),
  value: toModelForm(value),
});

/** `read_resource`: one resource by its id, a long one in parts ({@link valueFrom}). */
export function readResource(plane: ToolPlane, id: string, offset?: number): unknown {
  const snapshot = plane.doRead(id);
  if (!snapshot) return { found: false };
  return valueFrom(forModel(id, snapshot), offset);
}

/**
 * `query_resources`: one {@link PAGE} of a query. An answer another page follows holds the cursor
 * to read it with, ahead of the resources, where the cut one long resource makes leaves it.
 */
export function queryResources(plane: ToolPlane, { deleted, cursor, filter, ...query }: QueryResourcesArgs): unknown {
  const descriptor: QueryDescriptor = { ...query, ...(filter ? { filter: fromModelForm(filter) as QueryDescriptor['filter'] } : {}) };
  const page: QueryPage = deleted ? plane.doQueryDeleted(descriptor, cursor, PAGE) : plane.doQueryCurrent(descriptor, cursor, PAGE);
  if (page.deniedNodes) throw new PermissionDeniedError('read', query.nodeId);
  return clipValue({
    ...(page.cursor === undefined ? {} : { more: 'More follow. Send the same call with this cursor to read on.', cursor: page.cursor }),
    resources: page.snapshots.map(({ resourceId, ...snapshot }) => forModel(resourceId, snapshot)),
  }, 'Read one with read_resource, which reads a long one in parts.');
}

/** One op's refusal, as the model reads it. */
function refusalLine(id: string, op: WireOperationDescriptor | undefined, error: TransactionError): string {
  switch (error.type) {
    case 'conflict':
      return op?.op === 'create'
        ? `${id}: a resource already has this id, so name a new one "${NEW_ID}…"`
        : `${id}: conflict: it changed after the moment ifUnchangedSince names. Read it again, then send the change with its new validFrom`;
    case 'validation': return `${id}: its value does not fit its type: ${JSON.stringify(error.errors)}`;
    case 'permission': return `${id}: ${error.requiredTier} permission required on node ${error.nodeId}`;
    case 'deleted': return `${id}: it is deleted. Bring it back with undelete, naming its tombstone's validFrom`;
  }
}

/**
 * `write_resources`: `ops` as one transaction. With no `ontologyVersion` it writes the platform's
 * types alone. A create keyed `new:list` gets a random id, since a model cannot write one
 * (ADR-010), and `new:list` anywhere in the call's values stands for that id.
 *
 * It writes no post: one written under Sally's claims would count as a new post of hers, which the
 * agent then answers. No Client may write a round, which the plane's own check holds the tool to.
 *
 * @throws an Error whose message the model reads, for a refused transaction as for a bad argument.
 */
export async function writeResources(
  plane: ToolPlane, ontologyVersion: string | undefined, ops: Record<string, WireOperationDescriptor>,
): Promise<WriteAnswer> {
  const ids = new Map(Object.entries(ops)
    .filter(([key, op]) => op.op === 'create' && key.startsWith(NEW_ID))
    .map(([key]) => [key, crypto.randomUUID()]));
  const sent: Record<string, WireOperationDescriptor> = {};
  for (const [key, op] of Object.entries(ops)) {
    if (op.op === 'create' && op.typeName === '_ChatMessage') {
      throw new InvalidArgumentError('write_resources writes no post. Your reply is your post in the chat, so say it there');
    }
    sent[ids.get(key) ?? key] = fromModelForm(op, ids) as WireOperationDescriptor;
  }
  const result: TransactionResult = await plane.doToolTransaction(ontologyVersion, sent);
  if (!result.ok) {
    const lines = Object.entries(result.errors).map(([id, error]) => refusalLine(id, sent[id], error));
    throw new Error(`Nothing was written.\n${lines.join('\n')}`);
  }
  return { validFrom: result.validFrom, ...(ids.size > 0 ? { ids: Object.fromEntries(ids) } : {}) };
}

/** How a definition describes the one-key forms, once in each tool that takes or answers a value. */
const RICH_VALUES = 'A Date is written { "$date": "2026-12-24T09:00:00.000Z" }, a Set { "$set": [...] }, a Map { "$map": [[key, value], ...] } and a bigint { "$bigint": "12" }.';

/**
 * The three definitions, for a model that works on the resources of one mesh node: `where` says
 * which one, `holds` what a query finds there, and `writes` what a write may change.
 */
export function resourceToolDefinitions({ where, holds, writes }: { where: string; holds: string; writes: string }) {
  return [
    {
      type: 'function',
      function: {
        name: 'read_resource',
        description:
          `Read one resource by its id: its type, its orgTree node, its value, who wrote it last, and validFrom, the moment it was written. ${where} ${RICH_VALUES}`,
        parameters: {
          type: 'object', additionalProperties: false, required: ['id'],
          properties: {
            id: { type: 'string', description: 'The resource\'s id.' },
            offset: { type: 'number', description: 'Where to read on in a long resource: the offset the answer before this one named.' },
          },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'query_resources',
        description:
          'Read the current resources of one type at an orgTree node and every node beneath it, or those of them a filter names. ' +
          `The tree's own nodes are resources of the type _OrgNode: read them all at the root, ${ROOT_NODE_ID}. ${where} ${holds} ` +
          'A filter maps a path to a value or to operators: { "value.name": "Milk" }, { "value.amount": { "$gt": 5 } }, ' +
          '{ "value.stage": { "$in": ["won", "lost"] } }. A filter on a field with no index is refused unless allowScan is true. ' +
          `An answer more results follow holds a cursor to read them with. ${RICH_VALUES}`,
        parameters: {
          type: 'object', additionalProperties: false, required: ['typeName', 'nodeId'],
          properties: {
            typeName: { type: 'string', description: 'The resources\' type, such as "_About".' },
            nodeId: { type: 'string', description: 'The id of the orgTree node to read at.' },
            filter: { type: 'object', description: 'Which of them to read. Left out, all of them.' },
            allowScan: { type: 'boolean', description: 'true lets a filter no index serves read every resource of the type there, so pass it only where they are few.' },
            cursor: { type: 'string', description: 'The cursor an answer to this same call gave, to read what follows it.' },
            deleted: { type: 'boolean', description: 'true reads the deleted resources instead, whose validFrom an undelete names.' },
          },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'write_resources',
        description:
          'Change resources in one transaction: every op lands, or none does. ' +
          'ops maps each resource\'s id to its op, as client.resources.transaction takes them: ' +
          '{ "op": "create", "typeName": "...", "nodeId": "...", "value": {...} }, ' +
          '{ "op": "update", "ifUnchangedSince": "...", "value": {...} }, { "op": "move", "ifUnchangedSince": "...", "nodeId": "..." }, ' +
          '{ "op": "delete", "ifUnchangedSince": "..." } or { "op": "undelete", "ifUnchangedSince": "..." }. ' +
          `Key a create "${NEW_ID}" and a name, such as "${NEW_ID}list": it gets an id of its own, the answer says which, and "${NEW_ID}list" elsewhere in the same call stands for it. ` +
          'An update replaces the whole value, so read the resource first and send all of it, with ifUnchangedSince its validFrom. ' +
          `The answer's validFrom is the moment of every resource it wrote. ${where} ${writes} ${RICH_VALUES}`,
        parameters: {
          type: 'object', additionalProperties: false, required: ['ops'],
          properties: { ops: { type: 'object', description: 'Each op, keyed by the id of the resource it changes.', additionalProperties: { type: 'object' } } },
        },
      },
    },
  ] as const;
}
