/**
 * The platform's own types: what the Resources plane keeps on every host's data plane, and the
 * shape of the meta every snapshot carries. Each entry names a type, lists the ops a Client's
 * `transaction` may send for it, and holds its declaration as text. The plane writes a type whose
 * list is empty. A host compiles the
 * declarations beside its app's types into one ontology (ADR-024), so the plane's engine reads
 * them from the same field map as an app's types. This module imports nothing, so a Worker, a
 * page, a build container and a script all take it. `apps/nebula/src/platform-types.ts` says
 * where a Workspace keeps the text and why every name here starts with `_`.
 */

/** An op a Client's `transaction` sends. */
export type ClientTransactionOp = 'create' | 'update' | 'move' | 'delete' | 'undelete';

/** One platform type. */
export interface PlatformTypeEntry {
  /** The name the declaration exports, which starts with `_`. */
  readonly name: string;
  /**
   * The ops a Client's `transaction` may send for the type. The client door and the store factory
   * both ask this list, and refuse any other op on the type. The tree's permission at the
   * resource's node decides an op the list holds, as it decides an op on an app's type (ADR-025).
   * Empty for a type only the plane writes.
   */
  readonly clientTransaction: readonly ClientTransactionOp[];
  /** For a type only the plane writes, what a page calls in place of a transaction. Both refusals say it. */
  readonly instead?: string;
  /** The declaration, as every ontology compiles it. */
  readonly dts: string;
}

/** The name of the declaration below that describes a snapshot's meta. */
export const SNAPSHOT_META_TYPE = '_SnapshotMeta';

/** The name of the declaration below that describes a file a resource holds. */
export const FILE_TYPE = '_File';

export const PLATFORM_RESOURCE_TYPES: readonly PlatformTypeEntry[] = [
  {
    // A page changes a node through `client.orgTree`. An `update` through a transaction asks only
    // `write` at the node, so it would let a member holding `write` there grant themselves `admin`.
    name: '_OrgNode',
    clientTransaction: [],
    instead: 'a page changes the org tree through client.orgTree, and brings a deleted node back through client.orgTree.undeleteNode',
    dts: `export interface _OrgNode {
  slug: string;
  label: string;
  parents: _OrgNode[];
  grants: Record<string, { permission: 'admin' | 'write' | 'read'; profileId?: string }>;
}`,
  },
  {
    // Only the invite writes a row. The members panel subscribes to a node's invites, so `node`
    // declares its index. `sub` is whom the address became, once the invite was sent, so a page can
    // tell which grant is theirs before they have given a name.
    name: '_InviteStatus',
    clientTransaction: [],
    instead: 'a page invites through client.resources.invite',
    dts: `export interface _InviteStatus {
  /** @index */
  node: _OrgNode;
  email: string; tier: string; state: string; error?: string; sub?: string }`,
  },
  {
    // An account's or app's name, picture and description, one Resource at a fixed id
    // (`ABOUT_ID` in `org-ops.ts`), which the plane writes when it creates the `about` node. A
    // Client only updates it: a create would make a second `_About` where no page reads, and a delete
    // would leave an id no later op can fill.
    name: '_About',
    clientTransaction: ['update'],
    dts: `export interface _About {
  name?: string;
  picture?: string;
  description?: string;
}`,
  },
  {
    // One post in a chat of the app's, a person's or the agent's. The chat is the orgTree node it
    // sits on. A page creates one and never changes or deletes one: everyone in a chat holds
    // `write` at its node, so an `update` here would let Sam change what Sally posted.
    name: '_ChatMessage',
    clientTransaction: ['create'],
    dts: `export interface _ChatMessage {
  content: string;
  attachments?: _File[];
  answers?: _ChatMessage[];
}`,
  },
  {
    // One step of the agent's turn: what the model said, and each tool call with what came back.
    // Only the agent writes one. `message` is the post the turn will write, whose id is chosen
    // first, so a round names a post that may not be there yet.
    name: '_ChatRound',
    clientTransaction: [],
    dts: `export interface _ChatRound {
  /** @index */
  message: _ChatMessage;
  index: number;
  text: string;
  reasoning?: string;
  calls: Array<{
    raw: unknown;
    messageSnapshot?: { id: string; validFrom: string };
    claims?: { sub: string; profileId?: string; act?: unknown; access?: unknown; aud?: string };
    result?: unknown;
    error?: string;
  }>;
  posts?: Array<{ id: string; validFrom: string }>;
}`,
  },
  {
    // One file of what a user-developer tells the agent in their app, such as `AGENTS.md`. Each is
    // a Resource on the app's Galaxy, so every Star of the app reads the same one. A path names
    // one file by convention alone: two people may each create the same path at once, and a reader
    // takes the newest.
    name: '_AgentsFile',
    clientTransaction: ['create', 'update', 'delete', 'undelete'],
    dts: `export interface _AgentsFile {
  /** @index */
  path: string;
  text: string;
}`,
  },
  {
    // What a Star acts on before it calls the model, which a sentence in `AGENTS.md` cannot carry.
    // One Resource at a fixed id, which the Galaxy writes empty. A Client only updates it, as it
    // does an `_About`.
    name: '_AgentSettings',
    clientTransaction: ['update'],
    dts: `export interface _AgentSettings {
  tags?: string[];
  suggestionChance?: number;
  speaksFirstAfterDays?: number;
  openingLine?: string;
}`,
  },
  {
    // A snapshot's meta, which every resource carries and no app declares. It is no Resource type:
    // no snapshot is ever written under this name. It is declared here so a filter on `meta.…`
    // resolves against the ontology as a filter on `value.…` does, and so a change to meta changes
    // every app's ontology version. `_ActLink` is an alias because an interface named in a field
    // is read as a reference by id, and the `act` chain is nested, not referenced.
    name: SNAPSHOT_META_TYPE,
    clientTransaction: [],
    dts: `export interface _SnapshotMeta {
  nodeId: _OrgNode;
  typeName: string;
  ontologyVersion: string;
  validFrom: string;
  validTo: string;
  deleted: boolean;
  latest?: boolean;
  recordedClaims: {
    sub: string;
    profileId: string;
    aud?: string;
    access?: { authScope: string; scopeAdmin?: boolean };
    act?: _ActLink;
  };
}
export type _ActLink = { sub: string; profileId: string; act?: _ActLink };`,
  },
  {
    // A file a resource holds: its id, the name and mime type it was given, and its size in bytes.
    // Its bytes are in the platform's bucket under `files/{scope}/{id}`. A picture may name a
    // smaller display copy, stored under an id of its own. It is no Resource type: a field that
    // declares `_File` or `_File[]` holds the value whole. It is a `type` alias because a field
    // typed as an interface is read as a reference by id, as `_ActLink` above is not.
    name: FILE_TYPE,
    clientTransaction: [],
    dts: `export type _File = {
  id: string;
  name: string;
  type: string;
  size: number;
  display?: { id: string; type: string; size: number };
};`,
  },
];

/** The platform's declarations as one text, as every ontology compiles them and its readers take them. */
export const PLATFORM_TYPE_DECLARATIONS: string = PLATFORM_RESOURCE_TYPES.map((type) => type.dts).join('\n');

/** The entry for `typeName`, or `undefined` for a name the list does not hold. */
export function platformTypeEntry(typeName: string): PlatformTypeEntry | undefined {
  return PLATFORM_RESOURCE_TYPES.find((type) => type.name === typeName);
}

/** Whether a Client's `transaction` may send `op` for the platform type `typeName`. A name the list
 *  does not hold answers `false`. */
export function clientMayTransact(typeName: string, op: ClientTransactionOp): boolean {
  return platformTypeEntry(typeName)?.clientTransaction.includes(op) ?? false;
}
