/**
 * org-ops — pure functions over a view of the org tree's nodes
 *
 * Shared between server (OrgTree class) and client (pre-validation, permission checks, traversal).
 * No storage, no CallContext dependency: each works on a view built from the `_OrgNode` resources.
 */

import { isValidSlug, MAX_SLUG_LENGTH } from '@lumenize/mesh/client'
import { SlugTakenError } from './errors'

/**
 * Reserved sentinel id for the root orgTree node. A v4-shaped UUID (matching
 * `DEFAULT_CHAT_ID`'s convention in `chat-constants.ts`) so it lives in the
 * same id space as every client-supplied nodeId — distinct from the virtual
 * `__deleted__`/`__orphaned__` tree sentinels (those are underscore-prefixed,
 * a UUID can never equal them). Created server-side by `OrgTree.#ensureRoot`,
 * never via `createNode`.
 */
export const ROOT_NODE_ID = '00000000-0000-4000-8000-000000000000'

export type PermissionTier = 'admin' | 'write' | 'read'

/** Canonical edge key form for `OrgTreeState.edges`. nodeIds are UUIDs (no `:`), so `:` is an unambiguous separator. */
export type EdgeKey = `${string}:${string}`

export function makeEdgeKey(parentNodeId: string, childNodeId: string): EdgeKey {
  return `${parentNodeId}:${childNodeId}` as EdgeKey
}

export interface OrgTreeNodeData {
  slug: string;
  label: string;
  deleted: boolean;
}

export interface OrgTreeState {
  nodes: Map<string, OrgTreeNodeData>;
  edges: Set<EdgeKey>;
  permissions: Map<string, Map<string, PermissionTier>>; // nodeId → { sub → tier }
}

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

/** One node as a reader holds it: its value, and its snapshot's `meta` where the reader has one. */
export interface OrgNodeEntry {
  value: OrgNodeValue;
  meta?: { deleted?: boolean; [key: string]: unknown };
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
 * not hold. O(E) over edges.
 *
 * TEMP → target = the `_OrgNode` record alone. Until a tab holds the tree as a live query, the
 * wire still carries today's `OrgTreeState`, and a client's view is built from it here.
 */
export function buildOrgTreeView(input: OrgNodes | OrgTreeState): OrgTreeView {
  const given: OrgNodes = (input as OrgTreeState).nodes instanceof Map ? orgNodesOfState(input as OrgTreeState) : input as OrgNodes
  const nodes: OrgNodes = {}
  for (const [nodeId, entry] of Object.entries(given)) {
    if (!entry.meta?.deleted) nodes[nodeId] = entry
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

/** TEMP → target = the `_OrgNode` record. Today's wire shape, as nodes: gone when the tree's channel goes. */
function orgNodesOfState(state: OrgTreeState): OrgNodes {
  const nodes: OrgNodes = {}
  for (const [nodeId, node] of state.nodes) {
    nodes[nodeId] = { value: { slug: node.slug, label: node.label, parents: [], grants: {} }, ...(node.deleted ? { meta: { deleted: true } } : {}) }
  }
  for (const edge of state.edges) {
    const colon = edge.indexOf(':')
    const child = nodes[edge.slice(colon + 1)]
    if (child) child.value.parents.push(edge.slice(0, colon))
  }
  for (const [nodeId, grants] of state.permissions) {
    const node = nodes[nodeId]
    if (node) for (const [sub, tier] of grants) node.value.grants[sub] = tier
  }
  return nodes
}

/**
 * TEMP → target = the `_OrgNode` record. The tree's nodes in today's wire shape, which the tree's
 * channel and the wire's `getState()` still answer until a tab holds the tree as a live query.
 */
export function orgTreeStateOf(nodes: OrgNodes): OrgTreeState {
  const state: OrgTreeState = { nodes: new Map(), edges: new Set(), permissions: new Map() }
  for (const [nodeId, { value }] of Object.entries(nodes)) {
    state.nodes.set(nodeId, { slug: value.slug, label: value.label, deleted: false })
    for (const parentId of value.parents) if (Object.hasOwn(nodes, parentId)) state.edges.add(makeEdgeKey(parentId, nodeId))
    const grants = Object.entries(value.grants)
    if (grants.length > 0) state.permissions.set(nodeId, new Map(grants))
  }
  return state
}

/** v4 UUID shape (what `crypto.randomUUID()` produces). */
const NODE_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const TIER_RANK: Record<PermissionTier, number> = { read: 1, write: 2, admin: 3 }

/** Whether `tier` is one of the three a grant can carry. */
export function isPermissionTier(tier: unknown): tier is PermissionTier {
  return typeof tier === 'string' && Object.hasOwn(TIER_RANK, tier)
}

/** A grant written with its node when `createNode` creates it: who holds it, and at which tier. */
export interface NodeGrant { sub: string; tier: PermissionTier }

/**
 * What `createNode` found. `'created'`: the id was absent and the node now exists. `'existing'`:
 * the node is there, under the slug and the parent asked for. `'differs'`: the node is there
 * renamed, moved or deleted, and the call changed nothing.
 */
export interface CreateNodeResult { outcome: 'created' | 'existing' | 'differs' }

// ─── Validation ────────────────────────────────────────────────────

/** Reject a client-supplied nodeId that isn't a v4 UUID — the server must not trust the client to send a well-formed id (guards virtual-sentinel collision). */
export function validateNodeId(nodeId: string): void {
  if (!NODE_ID_REGEX.test(nodeId)) {
    throw new Error(`Invalid nodeId '${nodeId}': must be a v4 UUID (crypto.randomUUID())`)
  }
}

/** An org-tree node's slug follows the scope grammar: it rides a URL segment or query parameter as a
 *  scope's does, and two grammars would drift. */
export function validateSlug(slug: string): void {
  if (!slug) throw new Error('Slug must not be empty')
  if (!isValidSlug(slug)) {
    throw new Error(
      `Slug must be ${MAX_SLUG_LENGTH} characters or fewer, using only lowercase letters, numbers, and ` +
      'single hyphens, with no leading or trailing hyphen',
    )
  }
}

export function checkSlugUniqueness(view: OrgTreeView, parentNodeId: string, slug: string, excludeNodeId?: string): void {
  if (!nodeOf(view, parentNodeId)) throw new Error(`Node ${parentNodeId} not found`)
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
      throw new Error('Adding this edge would create a cycle')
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
