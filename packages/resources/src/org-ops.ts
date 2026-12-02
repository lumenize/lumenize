/**
 * org-ops — pure functions over a view of the org tree's nodes
 *
 * Shared between server (OrgTree class) and client (pre-validation, permission checks, traversal).
 * No storage, no CallContext dependency: each works on a view built from the `_OrgNode` resources.
 */

import { hasDominionOver, isValidSlug, MAX_SLUG_LENGTH, InvalidArgumentError } from '@lumenize/mesh/client'
import { NodeNotFoundError, SlugTakenError } from './errors'
import type { SnapshotMeta } from './snapshots'

/**
 * Reserved sentinel id for the root orgTree node. A v4-shaped UUID (matching
 * `DEFAULT_CHAT_ID`'s convention in `chat-constants.ts`) so it lives in the
 * same id space as every client-supplied nodeId — distinct from the virtual
 * `__deleted__`/`__orphaned__` tree sentinels (those are underscore-prefixed,
 * a UUID can never equal them). Created server-side by `Resources.#ensureRoot`,
 * never via `ensureNode`.
 */
export const ROOT_NODE_ID = '00000000-0000-4000-8000-000000000000'

export type PermissionTier = 'admin' | 'write' | 'read'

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
 * grant an entry of its node's `grants`, keyed by `sub`, so a node has each parent once and a
 * person one tier at a node, by construction.
 */
export interface OrgNodeValue {
  slug: string;
  label: string;
  parents: string[];
  grants: Record<string, PermissionTier>;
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

/** v4 UUID shape (what `crypto.randomUUID()` produces). */
const NODE_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const TIER_RANK: Record<PermissionTier, number> = { read: 1, write: 2, admin: 3 }

/** Whether `tier` is one of the three a grant can carry. */
export function isPermissionTier(tier: unknown): tier is PermissionTier {
  return typeof tier === 'string' && Object.hasOwn(TIER_RANK, tier)
}

/** A grant written with its node when `ensureNode` creates it: who holds it, and at which tier. */
export interface NodeGrant { sub: string; tier: PermissionTier }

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
  if (!NODE_ID_REGEX.test(nodeId)) {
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
 * Get the highest effective permission for `sub` on `nodeId` by climbing all ancestor paths.
 * Returns null if no grant found on any ancestor.
 */
export function getEffectivePermission(
  view: OrgTreeView,
  sub: string,
  nodeId: string,
): PermissionTier | null {
  let best: PermissionTier | null = null
  const visited = new Set<string>()
  const queue = [nodeId]

  while (queue.length > 0) {
    const current = queue.pop()!
    if (visited.has(current)) continue
    visited.add(current)

    // Check direct grant on this node
    const grants = nodeOf(view, current)?.grants
    if (grants) {
      const grant = Object.hasOwn(grants, sub) ? grants[sub] : undefined
      if (grant) {
        if (!best || TIER_RANK[grant] > TIER_RANK[best]) {
          best = grant
        }
        // If we already found admin, no need to keep searching
        if (best === 'admin') return best
      }
    }

    // Climb to parents
    const parents = view.parentsByChild.get(current) ?? EMPTY_SET
    for (const pid of parents) {
      if (!visited.has(pid)) queue.push(pid)
    }
  }

  return best
}

/**
 * The tier the person `claims` names holds at `nodeId`, worked out in the tab with no call:
 * `'admin'` everywhere for one who holds dominion over the page's host, which is the token's
 * `aud`, as the host lets such an admin act with no grant; otherwise their best grant at the node
 * or above it. `null` where they hold nothing, where the view does not hold the node, and where
 * there are no claims. The host still checks every call, so this decides what a page offers and
 * never what a call may do.
 */
export function tierAt(
  view: OrgTreeView,
  claims: { sub?: string; aud?: string } | null | undefined,
  nodeId: string,
): PermissionTier | null {
  if (!claims?.sub || !nodeOf(view, nodeId)) return null
  if (typeof claims.aud === 'string' && claims.aud !== '' && hasDominionOver(claims as never, claims.aud)) return 'admin'
  return getEffectivePermission(view, claims.sub, nodeId) ?? null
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
