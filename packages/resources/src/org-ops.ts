/**
 * org-ops — pure functions over a view of the org tree's nodes
 *
 * Shared between server (OrgTree class) and client (pre-validation, permission checks, traversal).
 * No storage, no CallContext dependency: each works on a view built from the `_OrgNode` resources.
 */

import { isValidSlug, MAX_SLUG_LENGTH, InvalidArgumentError } from '@lumenize/mesh/client'
import { NodeNotFoundError, SlugTakenError } from './errors'
import type { SnapshotMeta } from './snapshots'

/**
 * Reserved sentinel id for the root orgTree node. A v4-shaped UUID, so it lives in the
 * same id space as every client-supplied nodeId — distinct from the virtual
 * `__deleted__`/`__orphaned__` tree sentinels (those are underscore-prefixed,
 * a UUID can never equal them). Created server-side by `Resources.#ensureRoot`,
 * never via `ensureNode`.
 */
export const ROOT_NODE_ID = '00000000-0000-4000-8000-000000000000'

/**
 * The id of the node, slugged `about` beneath the root, that holds an account's or app's
 * {@link ABOUT_ID} Resource. A random UUID written into the source (ADR-010), so it cannot meet
 * the root's id or a chat id, which count up from zero.
 */
export const ABOUT_NODE_ID = '286d17f2-d5ce-4f57-abe1-fc1a81575feb'

/**
 * The id of an account's or app's `_About` Resource, its name, picture and description, in every
 * tree. A constant, so a page reads it with no lookup.
 */
export const ABOUT_ID = '6fc25475-e069-42a3-a586-6c64f5d72fb7'

/**
 * The id of the node, slugged `chats` beneath the root of a Star's tree, that every chat of the
 * app's sits beneath. A constant, so a page finds the chats its user is in with no lookup: the
 * nodes beneath this one whose grants name them.
 */
export const APP_CHATS_NODE_ID = '6bdad68b-6cce-47ed-ba1e-c84fc2e5fcf7';

/** The type of the {@link ABOUT_ID} Resource, a platform type. */
export const ABOUT_TYPE = '_About'

/** The name an `_About`'s value holds, trimmed, or `undefined` for a scope that has none yet: one
 *  that is missing, blank or no text. */
export function nameOfAbout(about: unknown): string | undefined {
  const name = (about as { name?: unknown } | null | undefined)?.name;
  return (typeof name === 'string' && name.trim()) || undefined;
}

export type PermissionTier = 'admin' | 'write' | 'read'

/**
 * The grantee that covers every caller with passage into the scope. Written as a key of a node's
 * `grants`, beside the `sub`s there, it gives `read` to anyone at all: a member or not, and once
 * a visitor has passage, with a login or without one. Never a person's `sub`, which is a UUID, nor
 * an agent's or a node's, which name their kind. Only `read` is ever granted to it, since every
 * write has to be made by someone an admin named or under dominion.
 */
export const ANYONE = 'anyone'

/** The type every org tree node's resource has. A platform type, declared for every app. */
export const ORG_NODE_TYPE = '_OrgNode'

/**
 * The tree's query: every current node of a host, wherever it sits, one with no path to the root
 * included, since a read of the tree's nodes applies no subtree. A tab holds the tree as this one
 * live query, and every client names it the same way, so they share one row's hash.
 */
export const ORG_TREE_QUERY = { typeName: ORG_NODE_TYPE, nodeId: ROOT_NODE_ID, filter: {} } as const

/**
 * What a node's `_OrgNode` resource holds. An edge is a member of its child's `parents`, and a
 * grant an entry of its node's `grants`, keyed by a principal's `sub` or by {@link ANYONE}, so a
 * node has each parent once and a grantee one permission at a node, by construction.
 *
 * A grant's `profileId` names the Profile of who holds it, so a page can show their name. The host
 * fills it in. It is absent for {@link ANYONE}, and for a person the host has not met, until a page
 * of theirs is next open. It is for display: no check reads it (ADR-013).
 */
export interface OrgNodeValue {
  slug: string;
  label: string;
  parents: string[];
  grants: Record<string, { permission: PermissionTier; profileId?: string }>;
}

/**
 * One node as a reader holds it: its value and its snapshot's `meta`. A host's `getState()` and a
 * page's store both carry `meta`; only a view built from bare values, to decide with, leaves it out.
 */
export interface OrgNodeEntry {
  value: OrgNodeValue;
  meta?: SnapshotMeta;
}

/** The tree's nodes, keyed by node id: the `_OrgNode` resources, as `store.resources._OrgNode` holds them. */
export type OrgNodes = Record<string, OrgNodeEntry>;

/**
 * Read-only adjacency-indexed view of the tree's nodes.
 *
 * `nodes` is the record the view was built from. `parentsByChild` and `childrenByParent` are O(1)
 * lookup indexes derived from each node's `parents`, built once per view so traversal, permission
 * and cycle queries stay fast. They hold only edges between nodes the view holds: an edge to a
 * deleted parent is left out, so a child whose parents were all deleted has no parent here.
 *
 * Build a fresh view with `buildOrgTreeView(nodes)`; a consumer that changes the nodes builds
 * another.
 */
export interface OrgTreeView {
  readonly nodes: OrgNodes;
  readonly parentsByChild: ReadonlyMap<string, ReadonlySet<string>>;
  readonly childrenByParent: ReadonlyMap<string, ReadonlySet<string>>;
}

const EMPTY_SET: ReadonlySet<string> = new Set<string>()

/** The node `nodeId` in `view`, or `undefined`. By own key, so no id reads an inherited member. */
export function nodeOf(view: OrgTreeView, nodeId: string): OrgNodeValue | undefined {
  return Object.hasOwn(view.nodes, nodeId) ? view.nodes[nodeId]!.value : undefined
}

/** The grant `sub` holds in `grants`, or `undefined`. By own key, as {@link nodeOf} reads a node. */
export function grantIn(grants: OrgNodeValue['grants'], sub: string): OrgNodeValue['grants'][string] | undefined {
  return Object.hasOwn(grants, sub) ? grants[sub] : undefined
}

/**
 * Build an `OrgTreeView` from the tree's nodes. A snapshot marked deleted is skipped, so a
 * tombstone a page read by id stays out of its view, and so is each edge to a node the view does
 * not hold. `undefined`, a page's tree not yet held, builds a view of no node. O(E) over edges.
 */
export function buildOrgTreeView(given: OrgNodes | undefined): OrgTreeView {
  const nodes: OrgNodes = {}
  for (const [nodeId, entry] of Object.entries(given ?? {})) {
    if (entry?.value && !entry.meta?.deleted) nodes[nodeId] = entry
  }
  const parentsByChild = new Map<string, Set<string>>()
  const childrenByParent = new Map<string, Set<string>>()
  for (const [childId, entry] of Object.entries(nodes)) {
    for (const parentId of entry.value.parents) {
      if (!Object.hasOwn(nodes, parentId)) continue
      let kids = childrenByParent.get(parentId)
      if (!kids) { kids = new Set(); childrenByParent.set(parentId, kids) }
      kids.add(childId)
      let pars = parentsByChild.get(childId)
      if (!pars) { pars = new Set(); parentsByChild.set(childId, pars) }
      pars.add(parentId)
    }
  }
  return { nodes, parentsByChild, childrenByParent }
}

/** v4 UUID shape (what `crypto.randomUUID()` produces), which a node's id and a file's id both take. */
const V4_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Whether `id` has the v4 UUID shape `crypto.randomUUID()` makes. */
export function isV4Uuid(id: string): boolean {
  return V4_UUID_REGEX.test(id)
}

const TIER_RANK: Record<PermissionTier, number> = { read: 1, write: 2, admin: 3 }

/** Whether `tier` is one of the three a grant can carry. */
export function isPermissionTier(tier: unknown): tier is PermissionTier {
  return typeof tier === 'string' && Object.hasOwn(TIER_RANK, tier)
}

/** A grant written with its node when `ensureNode` creates it: who holds it, and which permission. */
export interface NodeGrant { sub: string; permission: PermissionTier }

/**
 * What `ensureNode` resolves with: whether this call created the node, and the node as it stands,
 * value and `meta`, the entry `getState()` answers for its id. A node that was already there keeps
 * the slug, label and parent it had, whatever the call asked for, so a caller compares what it
 * asked for with `node.value` to see an admin's rename or move.
 */
export interface EnsureNodeResult { created: boolean; node: OrgNodeEntry }

// ─── Validation ────────────────────────────────────────────────────

/** Reject a client-supplied nodeId that isn't a v4 UUID — the server must not trust the client to send a well-formed id (guards virtual-sentinel collision). */
export function validateNodeId(nodeId: string): void {
  if (!isV4Uuid(nodeId)) {
    throw new InvalidArgumentError(`Invalid nodeId '${nodeId}': must be a v4 UUID (crypto.randomUUID())`)
  }
}

/** An org-tree node's slug follows the scope grammar: it rides a URL segment or query parameter as a
 *  scope's does, and two grammars would drift. */
export function validateSlug(slug: string): void {
  if (!slug) throw new InvalidArgumentError('Slug must not be empty')
  if (!isValidSlug(slug)) {
    throw new InvalidArgumentError(
      `Slug must be ${MAX_SLUG_LENGTH} characters or fewer, using only lowercase letters, numbers, and ` +
      'single hyphens, with no leading or trailing hyphen',
    )
  }
}

export function checkSlugUniqueness(view: OrgTreeView, parentNodeId: string, slug: string, excludeNodeId?: string): void {
  if (!nodeOf(view, parentNodeId)) throw new NodeNotFoundError(parentNodeId)
  const children = view.childrenByParent.get(parentNodeId) ?? EMPTY_SET
  for (const childId of children) {
    if (excludeNodeId !== undefined && childId === excludeNodeId) continue
    if (nodeOf(view, childId)?.slug === slug) {
      throw new SlugTakenError(slug, parentNodeId)
    }
  }
}

export function detectCycle(view: OrgTreeView, parentNodeId: string, childNodeId: string): void {
  // If adding parent→child would create a cycle, parent must be a descendant of child.
  // Walk up from parent via parentsByChild; if we find child, it's a cycle.
  const visited = new Set<string>()
  const queue = [parentNodeId]
  while (queue.length > 0) {
    const current = queue.pop()!
    if (current === childNodeId) {
      throw new InvalidArgumentError('Adding this edge would create a cycle')
    }
    if (visited.has(current)) continue
    visited.add(current)
    const parents = view.parentsByChild.get(current) ?? EMPTY_SET
    for (const pid of parents) {
      if (!visited.has(pid)) queue.push(pid)
    }
  }
}

// ─── Permission Resolution ─────────────────────────────────────────

/**
 * Check if `sub` has at least `requiredTier` on `nodeId` via ancestor rolldown.
 * Climbs all ancestor paths; returns true if any path grants sufficient permission.
 * A deleted node is not in the view, so no path climbs through one and its grants do not apply.
 */
export function resolvePermission(
  view: OrgTreeView,
  sub: string,
  nodeId: string,
  requiredTier: PermissionTier,
): boolean {
  const effective = getEffectivePermission(view, sub, nodeId)
  if (!effective) return false
  return TIER_RANK[effective] >= TIER_RANK[requiredTier]
}

/**
 * Get the highest effective permission for `sub` on `nodeId` by climbing all ancestor paths,
 * counting a grant to {@link ANYONE} beside `sub`'s own. Returns null if no grant found on any
 * ancestor.
 */
export function getEffectivePermission(
  view: OrgTreeView,
  sub: string,
  nodeId: string,
): PermissionTier | null {
  return highestGrant(view, [sub, ANYONE], nodeId)
}

/**
 * {@link getEffectivePermission} from `sub`'s own grants alone, with no grant to {@link ANYONE}
 * counted: what an admin gave this person, which a revoke of `anyone` leaves standing.
 */
export function getOwnPermission(
  view: OrgTreeView,
  sub: string,
  nodeId: string,
): PermissionTier | null {
  return highestGrant(view, [sub], nodeId)
}

/** {@link resolvePermission} from `sub`'s own grants alone, with no grant to {@link ANYONE} counted. */
export function resolveOwnPermission(
  view: OrgTreeView,
  sub: string,
  nodeId: string,
  requiredTier: PermissionTier,
): boolean {
  const own = getOwnPermission(view, sub, nodeId)
  return own !== null && TIER_RANK[own] >= TIER_RANK[requiredTier]
}

/** The highest permission any of `grantees` holds on `nodeId` or an ancestor of it. */
function highestGrant(
  view: OrgTreeView,
  grantees: readonly string[],
  nodeId: string,
): PermissionTier | null {
  let best: PermissionTier | null = null
  const visited = new Set<string>()
  const queue = [nodeId]

  while (queue.length > 0) {
    const current = queue.pop()!
    if (visited.has(current)) continue
    visited.add(current)

    // Check each grantee's direct grant on this node
    const grants = nodeOf(view, current)?.grants
    if (grants) {
      for (const grantee of grantees) {
        const grant = grantIn(grants, grantee)?.permission
        if (grant && (!best || TIER_RANK[grant] > TIER_RANK[best])) best = grant
      }
      // If we already found admin, no need to keep searching
      if (best === 'admin') return best
    }

    // Climb to parents
    const parents = view.parentsByChild.get(current) ?? EMPTY_SET
    for (const pid of parents) {
      if (!visited.has(pid)) queue.push(pid)
    }
  }

  return best
}

/** The `profileId` beside any grant `sub` holds in `view`, or `undefined` when none carries one. */
export function profileIdInTree(view: OrgTreeView, sub: string): string | undefined {
  for (const { value: { grants } } of Object.values(view.nodes)) {
    const profileId = grantIn(grants, sub)?.profileId
    if (profileId !== undefined) return profileId
  }
  return undefined
}

// ─── Traversal ──────────────────────────────────────────────────────

/** Get all ancestor nodeIds (excludes the starting node). */
export function getNodeAncestors(view: OrgTreeView, nodeId: string): Set<string> {
  const ancestors = new Set<string>()
  const queue: string[] = []
  for (const pid of view.parentsByChild.get(nodeId) ?? EMPTY_SET) queue.push(pid)
  while (queue.length > 0) {
    const current = queue.pop()!
    if (ancestors.has(current)) continue
    ancestors.add(current)
    for (const pid of view.parentsByChild.get(current) ?? EMPTY_SET) {
      if (!ancestors.has(pid)) queue.push(pid)
    }
  }
  return ancestors
}

/** Get all descendant nodeIds (excludes the starting node). */
export function getNodeDescendants(view: OrgTreeView, nodeId: string): Set<string> {
  const descendants = new Set<string>()
  const queue: string[] = []
  for (const cid of view.childrenByParent.get(nodeId) ?? EMPTY_SET) queue.push(cid)
  while (queue.length > 0) {
    const current = queue.pop()!
    if (descendants.has(current)) continue
    descendants.add(current)
    for (const cid of view.childrenByParent.get(current) ?? EMPTY_SET) {
      if (!descendants.has(cid)) queue.push(cid)
    }
  }
  return descendants
}
