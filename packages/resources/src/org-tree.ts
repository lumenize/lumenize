/**
 * OrgTree — DAG tree with permission-based access control, inside every host's resource plane
 *
 * Encapsulates all DAG tree operations: node CRUD, edge management, permission grants, and
 * permission resolution. Each node is one `_OrgNode` resource in the host's `Snapshots`, whose
 * value holds its parents and its grants, so a change to the tree is that node's next snapshot.
 * Every read answers from an in-memory view built from the current node snapshots.
 */

import type { CallContext } from '@lumenize/mesh';
import type { AuthClaims } from '@lumenize/mesh';
import {
  ROOT_NODE_ID,
  validateNodeId,
  validateSlug,
  checkSlugUniqueness,
  detectCycle,
  resolvePermission,
  ANYONE,
  getEffectivePermission as getEffectivePermissionPure,
  getNodeAncestors as getNodeAncestorsPure,
  getNodeDescendants as getNodeDescendantsPure,
  buildOrgTreeView,
  nodeOf,
  grantIn,
  isPermissionTier,
} from './org-ops';
import type { PermissionTier, OrgTreeView, OrgNodes, OrgNodeEntry, OrgNodeValue, NodeGrant, EnsureNodeResult } from './org-ops';
import { PermissionDeniedError, NodeNotFoundError, SlugTakenError } from './errors';
import { InvalidArgumentError } from '@lumenize/mesh/client';
import { hasDominionOverHost } from './host-dominion';

/** Refuse `grants` that are not an array of `{ sub, permission }`, before anything is written. */
function requireNodeGrants(grants: unknown): asserts grants is NodeGrant[] {
  if (!Array.isArray(grants)) {
    throw new InvalidArgumentError('ensureNode\'s grants are an array of { sub, permission }, and this is no array')
  }
  for (const grant of grants) {
    if (typeof grant?.sub !== 'string' || grant.sub === '') {
      throw new InvalidArgumentError('Each of ensureNode\'s grants names who holds it, as a non-empty `sub`')
    }
    if (!isPermissionTier(grant.permission)) {
      throw new InvalidArgumentError(`A grant's permission is 'read', 'write' or 'admin', and ${JSON.stringify(grant.permission)} is none of them`)
    }
  }
}

/**
 * A change to the tree, as its one node's new snapshot: the node, and the moment it was written
 * at. `grant` names whose grant was set or revoked. `moved` is true when the change can move what
 * sits beneath a node: an edge added or removed, a delete or an undelete.
 */
export interface TreeChange { nodeId: string; moment: string; grant?: string; moved: boolean }

/**
 * Where the tree's nodes are stored: the host's `Snapshots`, handed over as closures so nothing
 * here is a method a caller could reach through the tree.
 */
export interface NodeStore {
  /** Every current node: each `_OrgNode` resource whose latest snapshot is no tombstone. */
  current(): Array<{ nodeId: string; value: OrgNodeValue }>
  /** Every current node as a reader receives it, value and `meta`, keyed by node id, parsed fresh. */
  currentSnapshots(): OrgNodes
  /** One current node as a reader receives it, value and `meta`, parsed fresh, or `null`. */
  snapshotOf(nodeId: string): OrgNodeEntry | null
  /** The latest snapshot of any resource, read by its id, or `null` when the id is unused. */
  latest(resourceId: string): { typeName: string; deleted: boolean; value: unknown } | null
  /**
   * Write a node's next snapshot in one synchronous step, at a moment of its own, recording the
   * claims of the call in context. `deleted` writes a tombstone. Answers the moment.
   */
  write(nodeId: string, value: OrgNodeValue, deleted: boolean): string
}

const NODE_TYPE = '_OrgNode'

export class OrgTree {
  #_view: OrgTreeView | null = null
  #getCallContext: () => CallContext
  #onChanged: (change: TreeChange) => void
  #getHostName: () => string | undefined
  #store: NodeStore
  #profileIdOf: (sub: string, view: OrgTreeView) => string | undefined

  /**
   * @param onChanged - Called after every change to the tree that wrote a snapshot.
   * @param getHostName - The host DO's instance name as a **thunk** (never a captured value — the
   *   host builds this in `onStart()`, before its identity is stamped). It is the scope the
   *   `access.scopeAdmin` bypass is confined to in {@link requirePermission}.
   * @param store - The nodes' storage. Held in a `#` field: this object is handed to the wire
   *   behind the host's gate, where every public member is a call a page may make.
   * @param profileIdOf - The Profile a grant to `sub` names, or `undefined` when the host does not
   *   know it. In a `#` field for the same reason, and no public member takes a `profileId`, so a
   *   page cannot put another person's name on a grant.
   */
  constructor(
    getCallContext: () => CallContext,
    onChanged: (change: TreeChange) => void,
    getHostName: () => string | undefined,
    store: NodeStore,
    profileIdOf: (sub: string, view: OrgTreeView) => string | undefined,
  ) {
    this.#getCallContext = getCallContext
    this.#onChanged = onChanged
    this.#getHostName = getHostName
    this.#store = store
    this.#profileIdOf = profileIdOf
  }

  // ─── The view ─────────────────────────────────────────────────────

  /**
   * The tree as every check reads it: the current nodes, indexed by parent and by child. Built
   * from storage on the first read after a change. A deleted node has no current snapshot, so it
   * is not here, and neither is an edge to one.
   */
  get #view(): OrgTreeView {
    if (!this.#_view) {
      const nodes: OrgNodes = {}
      for (const { nodeId, value } of this.#store.current()) nodes[nodeId] = { value }
      this.#_view = buildOrgTreeView(nodes)
    }
    return this.#_view
  }

  /** Forget the view. Call after any write of a node. */
  #invalidate(): void {
    this.#_view = null
  }

  /**
   * The tree as it would stand with the deleted node `nodeId` back, holding `value`: a view built
   * from copies, which no check on the live tree ever reads.
   */
  #viewWith(nodeId: string, value: OrgNodeValue): OrgTreeView {
    return buildOrgTreeView({ ...this.#view.nodes, [nodeId]: { value } })
  }

  /** The deleted node `nodeId`'s value, from its tombstone, or `undefined` when it is no deleted node. */
  #deletedNode(nodeId: string): OrgNodeValue | undefined {
    if (typeof nodeId !== 'string' || nodeId === '') return undefined
    const latest = this.#store.latest(nodeId)
    return latest && latest.typeName === NODE_TYPE && latest.deleted ? latest.value as OrgNodeValue : undefined
  }

  /** Write `nodeId`'s next snapshot, forget the view, and tell the plane. */
  #commit(nodeId: string, value: OrgNodeValue, change: { grant?: string; moved?: boolean; deleted?: boolean } = {}): void {
    const moment = this.#store.write(nodeId, value, change.deleted === true)
    this.#invalidate()
    this.#onChanged({ nodeId, moment, moved: change.moved === true, ...(change.grant !== undefined ? { grant: change.grant } : {}) })
  }

  // ─── Auth Helpers ─────────────────────────────────────────────────

  #requireAuth(): string {
    const cc = this.#getCallContext()
    const sub = cc.originAuth?.sub
    // Plain: the Gateway lets no unauthenticated call in, so this is a bug, never a refusal.
    if (!sub) throw new Error('Authentication required')
    return sub
  }

  requirePermission(nodeId: string, tier: PermissionTier): string {
    return this.#requireIn(this.#view, nodeId, tier)
  }

  /**
   * {@link requirePermission} read through `view`: the live tree, or the tree as it would stand
   * with a deleted node back. A node the view does not hold is refused before dominion is read,
   * so a deleted node is no node for an admin either.
   */
  #requireIn(view: OrgTreeView, nodeId: string, tier: PermissionTier): string {
    this.#requireNodeIn(view, nodeId)
    const cc = this.#getCallContext()
    const sub = cc.originAuth?.sub
    // Plain: the Gateway lets no unauthenticated call in, so this is a bug, never a refusal.
    if (!sub) throw new Error('Authentication required')
    const claims = cc.originAuth?.claims as AuthClaims | undefined
    // Scope-admin bypass — being a scope admin confers no DAG grant, a Star's own admin included, so
    // without this they could not act on the tree they govern.
    //
    // ⚠️ Confined to THIS host (`hasDominionOverHost`), never the bare `access.scopeAdmin` bit. The bit
    // alone is not dominion: `requirePassage` deliberately admits a caller whose own scope sits
    // BELOW this node (its upward arm), so a bare check let an admin of a child scope act as admin
    // on its ancestors. The prior comment here justified the bare bit with "`access.scopeAdmin` is only
    // minted with an `aud` at or below the admin's `authScope`" — true, but it establishes that about
    // `aud`, NOT about THIS HOST, which is the question actually being asked.
    // (It held only because every OrgTree host WAS a star-tier leaf — an incidental property the
    // Galaxy collapse deleted: the collapsed Galaxy hosts a DAG at `{u}.{g}`, so a `{u}.{g}.dev`
    // admin now reaches a host their scope does not cover. That denial is the live case, and
    // `confine-org-plane.test.ts` drives it against the real chat plane.)
    // An absent host name grants no bypass, so the caller falls through to the ordinary DAG
    // lookup and needs a real grant. Never coerce it to a sentinel: it would flow into
    // `isAtOrAbove`, where a superuser's root scope covers any string.
    if (hasDominionOverHost(claims, this.#getHostName())) return sub
    if (!resolvePermission(view, sub, nodeId, tier)) {
      throw new PermissionDeniedError(tier, nodeId)
    }
    return sub
  }

  #requireNodeExists(nodeId: string): void {
    this.#requireNodeIn(this.#view, nodeId)
  }

  #requireNodeIn(view: OrgTreeView, nodeId: string): void {
    // A caller that read an id off something missing passes `undefined`, which is no node's id.
    if (typeof nodeId !== 'string' || nodeId === '') {
      throw new InvalidArgumentError('A node id is required, and none was given')
    }
    if (!nodeOf(view, nodeId)) {
      throw new NodeNotFoundError(nodeId)
    }
  }

  // ─── Tree Structure Mutations ─────────────────────────────────────

  /**
   * Make sure a node exists under the id `nodeId`, creating it under `parentNodeId` with the slug,
   * label and grants given only where the id is unused, and answer the node as it stands
   * ({@link EnsureNodeResult}). The caller mints the id, a constant in source for a node its code
   * names, so the same call can run at every start: a node that exists is left as it stands,
   * whatever an admin has since renamed, moved or revoked, and a repeat is told it is there
   * (ADR-026).
   *
   * A node's id is its resource's id, so the id is read by key. `node` is read from storage and
   * parsed for this call, never taken from the view: the tree is reachable from the wire, and what
   * it answers must not be what every permission check reads.
   *
   * `grants` are written with the node, in its one snapshot, and never for a node that exists.
   * Granting takes more than creating does, so a caller that passes any is checked as
   * `setPermission` checks, at the parent, whether or not the node exists.
   *
   * @throws PermissionDeniedError without `write` at the parent, or without `admin` there when
   *   `grants` is non-empty; SlugTakenError when another node under the parent holds the slug;
   *   NodeNotFoundError for an id a deleted node holds, which only an undelete brings back;
   *   InvalidArgumentError for an id another type's resource holds. Neither writes anything.
   */
  ensureNode(nodeId: string, parentNodeId: string, slug: string, label: string, grants: NodeGrant[] = []): EnsureNodeResult {
    // Every check runs before the id is looked up, so a caller who may not create here learns
    // nothing from the answer, and a repeat by a caller who has since lost `write` is refused.
    this.#requireNodeExists(parentNodeId)
    this.requirePermission(parentNodeId, 'write')
    validateNodeId(nodeId)
    if (typeof label !== 'string' || label === '') {
      throw new InvalidArgumentError(`A node needs a label, the name people see, and '${slug}' has none`)
    }
    requireNodeGrants(grants)
    if (grants.length > 0) this.#requireMayGrant(parentNodeId, grants)

    if (nodeOf(this.#view, nodeId)) return { created: false, node: this.#entryOf(nodeId) }
    // Read by key, in the synchronous step that writes: a deleted node, or any other resource.
    const taken = this.#store.latest(nodeId)
    if (taken) {
      if (taken.typeName === NODE_TYPE) throw new NodeNotFoundError(nodeId)
      throw new InvalidArgumentError(`The id ${nodeId} is held by a ${taken.typeName} resource, so no node can be there`)
    }

    validateSlug(slug)
    checkSlugUniqueness(this.#view, parentNodeId, slug)

    const granted: OrgNodeValue['grants'] = {}
    for (const { sub, permission } of grants) {
      // A `sub` named twice would otherwise keep whichever permission came last.
      if (Object.hasOwn(granted, sub)) throw new InvalidArgumentError(`ensureNode's grants name "${sub}" twice`)
      granted[sub] = this.#grantOf(sub, permission)
    }
    this.#commit(nodeId, { slug, label, parents: [parentNodeId], grants: granted }, { moved: true })
    return { created: true, node: this.#entryOf(nodeId) }
  }

  /** The node as `getState()` answers it for its id, read from storage for this call. */
  #entryOf(nodeId: string): OrgNodeEntry {
    const entry = this.#store.snapshotOf(nodeId)
    // Plain: a node the view holds with no current row is drift inside this host, a bug.
    if (!entry) throw new Error(`Node ${nodeId} is in the tree but has no current snapshot`)
    return entry
  }

  /** The grant a node stores for `sub`: the permission, and the Profile of who holds it where known. */
  #grantOf(sub: string, permission: PermissionTier): OrgNodeValue['grants'][string] {
    const profileId = this.#profileIdOf(sub, this.#view)
    return { permission, ...(profileId !== undefined ? { profileId } : {}) }
  }

  /**
   * What a caller must hold to write `grants` at `nodeId`, and which grants may be written: one
   * check, for `setPermission` and for a create that names starting grants, so a rule added here
   * binds both. A grant to `anyone` is `read` alone (see {@link ANYONE}).
   */
  #requireMayGrant(nodeId: string, grants: readonly NodeGrant[]): void {
    this.requirePermission(nodeId, 'admin')
    for (const { sub, permission } of grants) {
      if (sub === ANYONE && permission !== 'read') {
        throw new InvalidArgumentError(`A grant to ${ANYONE} is 'read' alone, so ${JSON.stringify(permission)} cannot be granted to it: `
          + `${ANYONE} covers callers no admin named, and every write is made by someone an admin named or under dominion`)
      }
    }
  }

  addEdge(parentNodeId: string, childNodeId: string): void {
    this.#requireNodeExists(parentNodeId)
    this.#requireNodeExists(childNodeId)
    const child = nodeOf(this.#view, childNodeId)!

    // Idempotent: if edge already exists, no-op (skip permission check).
    // NOTE: short-circuiting BEFORE requirePermission is non-disclosing ONLY
    // because the org tree is universally visible (M7; ADR-008) — edge/grant
    // existence is already public. If tree visibility ever becomes per-branch,
    // every such short-circuit (here + removeEdge, reparentNode, deleteNode,
    // undeleteNode, revokePermission) must move AFTER requirePermission, or it leaks existence
    // to unauthorized callers.
    if (child.parents.includes(parentNodeId)) return

    this.requirePermission(parentNodeId, 'write')
    // Adding a parent edge is an access grant in structural clothing: everyone
    // holding grants on/above the new parent gains cascaded access to the
    // child's subtree. So it demands the permission setPermission demands, held on the child —
    // 'write' here would let any collaborator holding `write` self-promote to admin
    // by grafting the node under a subtree they control.
    this.requirePermission(childNodeId, 'admin')
    detectCycle(this.#view, parentNodeId, childNodeId)
    checkSlugUniqueness(this.#view, parentNodeId, child.slug)

    this.#commit(childNodeId, { ...child, parents: [...child.parents, parentNodeId] }, { moved: true })
  }

  /**
   * Cut the edge from `parentNodeId` to `childNodeId`, writing only the child. A deleted parent is
   * accepted, so an orphan can be cut loose from it for good: the check then reads the tree as it
   * would stand with that parent back.
   */
  removeEdge(parentNodeId: string, childNodeId: string): void {
    const view = this.#viewWithParent(parentNodeId)
    this.#requireNodeExists(childNodeId)
    const child = nodeOf(this.#view, childNodeId)!

    // Idempotent: if edge doesn't exist, no-op (skip permission check)
    if (!child.parents.includes(parentNodeId)) return

    this.#requireIn(view, parentNodeId, 'write')

    this.#commit(childNodeId, { ...child, parents: child.parents.filter((id) => id !== parentNodeId) }, { moved: true })
  }

  /**
   * The view a call reads an OLD parent through: the live tree when it holds `parentNodeId`, and
   * otherwise the tree with that deleted node back. A node the tree never held is refused.
   */
  #viewWithParent(parentNodeId: string): OrgTreeView {
    if (nodeOf(this.#view, parentNodeId)) return this.#view
    const deleted = this.#deletedNode(parentNodeId)
    if (!deleted) {
      this.#requireNodeExists(parentNodeId)
      throw new NodeNotFoundError(parentNodeId)
    }
    return this.#viewWith(parentNodeId, deleted)
  }

  /**
   * Move `childNodeId` from `oldParentId` to `newParentId`, writing only the child. A deleted old
   * parent is accepted, so a page moves an orphan with the call that moves any node: every check
   * of who may then reads the tree as it would stand with that parent back. A child already under
   * `newParentId` and not under `oldParentId` is left as it stands, so a repeat resolves.
   */
  reparentNode(childNodeId: string, oldParentId: string, newParentId: string): void {
    this.#requireNodeExists(childNodeId)
    const view = this.#viewWithParent(oldParentId)
    this.#requireNodeExists(newParentId)
    const child = nodeOf(this.#view, childNodeId)!

    if (!child.parents.includes(oldParentId)) {
      // The move already stands, as after a repeat of one that landed: write nothing and resolve
      // (ADR-026). Like addEdge's no-op, it skips the permission checks, for addEdge's reason.
      if (child.parents.includes(newParentId)) return
      throw new InvalidArgumentError(`Edge from ${oldParentId} to ${childNodeId} does not exist`)
    }

    this.#requireIn(view, oldParentId, 'write')
    this.#requireIn(view, newParentId, 'write')
    // Re-parenting adds a parent edge (newParent→child), so it carries addEdge's
    // access-widening property: everyone holding grants on/above newParent gains
    // cascaded access to the child's subtree. Like addEdge, it therefore demands
    // the permission setPermission demands, held on the child — write@newParent alone would let a
    // collaborator holding `write` graft the node under a subtree they control and
    // self-promote to admin. Removing the old edge is net-neutral for the actor
    // but doesn't undo the grant handed to newParent's other grantees.
    this.#requireIn(view, childNodeId, 'admin')

    // Cycle detection: would newParent→child create a cycle?
    detectCycle(this.#view, newParentId, childNodeId)

    // Slug uniqueness under new parent
    checkSlugUniqueness(this.#view, newParentId, child.slug, childNodeId)

    // A move to the parent it already has leaves the node as it stands, and writes nothing.
    if (oldParentId === newParentId) return
    const parents = child.parents.filter((id) => id !== oldParentId && id !== newParentId)
    this.#commit(childNodeId, { ...child, parents: [...parents, newParentId] }, { moved: true })
  }

  /**
   * Delete the node: its tombstone is written, and it leaves the tree until {@link undeleteNode}.
   * Its grants stop applying, a resource at it can be neither read nor written, and each child
   * keeps naming it as a parent, so a child whose parents are all deleted is cut off from the
   * root. Nothing beneath it is deleted. A node already deleted is left as it stands.
   */
  deleteNode(nodeId: string): void {
    if (nodeId === ROOT_NODE_ID) throw new InvalidArgumentError('Cannot delete root node')
    const node = nodeOf(this.#view, nodeId)
    if (!node) {
      // Idempotent: if already deleted, no-op (skip permission check)
      if (this.#deletedNode(nodeId)) return
      this.#requireNodeExists(nodeId)
      return
    }

    this.requirePermission(nodeId, 'write')

    this.#commit(nodeId, node, { moved: true, deleted: true })
  }

  /**
   * Bring a deleted node back, with the grants its tombstone holds, under the parents it named.
   * It writes the node's one snapshot and nothing else: the resources at it were never touched and
   * each child still names it. Whoever could delete it can bring it back, so it asks `write`
   * through the tree as it would stand with the node back.
   *
   * It refuses, writing nothing, when that tree would hold a loop through the node, or a slug
   * shared by two children of one of its parents or by two of its own children: a clash that came
   * in while the node was deleted, where no check could see it. Rename or move what stands in the
   * way, and undelete again. A node that is not deleted is left as it stands.
   *
   * @throws SlugTakenError for a shared slug, and `addEdge`'s cycle error for a loop.
   */
  undeleteNode(nodeId: string): void {
    if (nodeId === ROOT_NODE_ID) throw new InvalidArgumentError('Cannot undelete root node')
    // Idempotent: if not deleted, no-op (skip permission check)
    if (nodeOf(this.#view, nodeId)) return
    const node = this.#deletedNode(nodeId)
    if (!node) {
      this.#requireNodeExists(nodeId)
      return
    }
    const view = this.#viewWith(nodeId, node)

    this.#requireIn(view, nodeId, 'write')
    for (const parentId of view.parentsByChild.get(nodeId) ?? []) {
      detectCycle(view, parentId, nodeId)
      checkSlugUniqueness(view, parentId, node.slug, nodeId)
    }
    const slugs = new Set<string>()
    for (const childId of view.childrenByParent.get(nodeId) ?? []) {
      const slug = nodeOf(view, childId)!.slug
      if (slugs.has(slug)) throw new SlugTakenError(slug, nodeId)
      slugs.add(slug)
    }

    this.#commit(nodeId, node, { moved: true })
  }

  renameNode(nodeId: string, newSlug: string): void {
    this.#requireNodeExists(nodeId)
    if (nodeId === ROOT_NODE_ID) throw new InvalidArgumentError('Cannot rename root node')
    this.requirePermission(nodeId, 'write')
    validateSlug(newSlug)
    const node = nodeOf(this.#view, nodeId)!

    // Check uniqueness under every parent of this node
    const parents = this.#view.parentsByChild.get(nodeId) ?? new Set<string>()
    for (const parentId of parents) {
      checkSlugUniqueness(this.#view, parentId, newSlug, nodeId)
    }

    // A call that would leave the node as it stands writes nothing and tells no tab.
    if (node.slug === newSlug) return
    this.#commit(nodeId, { ...node, slug: newSlug })
  }

  relabelNode(nodeId: string, newLabel: string): void {
    this.#requireNodeExists(nodeId)
    this.requirePermission(nodeId, 'write')
    if (!newLabel) throw new InvalidArgumentError('Label must not be empty')
    if (newLabel.length > 500) throw new InvalidArgumentError('Label must be 500 characters or fewer')
    const node = nodeOf(this.#view, nodeId)!

    if (node.label === newLabel) return
    this.#commit(nodeId, { ...node, label: newLabel })
  }

  // ─── Permission Management ────────────────────────────────────────

  setPermission(nodeId: string, targetSub: string, level: PermissionTier): void {
    this.#requireNodeExists(nodeId)
    this.#requireMayGrant(nodeId, [{ sub: targetSub, permission: level }])
    if (typeof targetSub !== 'string' || targetSub === '') {
      throw new InvalidArgumentError('A grant names who holds it, as a non-empty `sub`')
    }
    if (!isPermissionTier(level)) {
      throw new InvalidArgumentError(`A grant's permission is 'read', 'write' or 'admin', and ${JSON.stringify(level)} is none of them`)
    }
    const node = nodeOf(this.#view, nodeId)!
    const held = grantIn(node.grants, targetSub)
    const grant = this.#grantOf(targetSub, level)

    // The grant the person already holds here: nothing to write, and no tab to tell.
    if (held?.permission === grant.permission && held.profileId === grant.profileId) return
    this.#commit(nodeId, { ...node, grants: { ...node.grants, [targetSub]: grant } }, { grant: targetSub })
  }

  revokePermission(nodeId: string, targetSub: string): void {
    this.#requireNodeExists(nodeId)
    const node = nodeOf(this.#view, nodeId)!

    // Idempotent: if no grant exists, no-op (skip permission check)
    if (!Object.hasOwn(node.grants, targetSub)) return

    this.requirePermission(nodeId, 'admin')

    const { [targetSub]: _revoked, ...grants } = node.grants
    this.#commit(nodeId, { ...node, grants }, { grant: targetSub })
  }

  // ─── Permission Queries ───────────────────────────────────────────

  checkPermission(nodeId: string, requiredTier: PermissionTier, targetSub?: string): boolean {
    this.#requireNodeExists(nodeId)
    const sub = targetSub ?? this.#requireAuth()
    return resolvePermission(this.#view, sub, nodeId, requiredTier)
  }

  /**
   * Batch permission evaluation for an EXPLICIT `sub` (NOT the live caller): the plane's read
   * check of a query's node, and the agent's reply stream's check of each subscriber, use this.
   * Distinct from {@link requirePermission} on three axes:
   *   1. **Non-throwing** — returns `{ allowed, denied }` Sets, never throws (the caller
   *      answers a refused read with the node).
   *   2. **No short-circuit** — every `nodeId` is evaluated so the `denied` set is
   *      COMPLETE (it drives request-access; a query caller already named these
   *      nodes — ADR-008). Do NOT early-return on the first denial.
   *   3. **Explicit `sub` + a `holdsDominion` VERDICT** — the reply stream holds no subscriber's
   *      live JWT, so `requirePermission`'s scope-admin bypass (any admin whose dominion reaches
   *      this host, a Star's own admin included, none of whom is granted anything in the DAG by
   *      being an admin) is replicated here from the verdict stored on a query's row, or from the
   *      one a read or a batch computes live. `holdsDominion: true` ⇒ ALL allowed. Otherwise
   *      `resolvePermission` per node, which honors the DAG grants in the tree.
   *
   * ⚠️ **This method takes no scope and no host name, so it is NOT a confinement point** — do not
   * add one, and do not claim it "inherits confinement from the store." Its operand comes from
   * three places, and only the first two are confined:
   *   - **The reply stream** (`resources.ts` `#targetsForQuery`) passes a query row's stored
   *     verdict, which IS confined at write time. That is the path that matters, and the one
   *     tasks/archive/nebula-confine-admin-bypass.md closed.
   *   - **A read or a batch** (`Resources.#readsNode`) computes the verdict live, through
   *     `hasDominionOverHost`, from the caller's own claims.
   *   - **Wire path** — every host's `resources` door is a bare `@mesh()` handing back
   *     `resources.orgTree()`, and mesh's "gate once, then chain" checks for `@mesh()` only on a chain's
   *     ENTRY op, so a caller can
   *     reach this method directly with an attacker-chosen `holdsDominion`. **That is harmless for a
   *     separate reason**: this method is read-only, non-throwing, and echoes back only the
   *     caller's OWN `nodeIds` — disclosing nothing the tree itself does not already show anyone
   *     with passage into the host, on a Star or a Galaxy alike (ADR-008's visibility ≠ capability,
   *     carried up the hierarchy for the tree kind in `subscriptions.ts`).
   *     A forged `holdsDominion: true` therefore grants no capability, it only relabels a set the
   *     caller already named. Keep the confined paths' justification and this one distinct; conflating them would assert
   *     an invariant nothing enforces.
   *
   * Unknown / missing nodeIds resolve to `denied` (no grant climbs to them) — no
   * throw, matching the non-throwing contract.
   */
  evaluatePermissions(
    nodeIds: string[],
    tier: PermissionTier,
    sub: string,
    holdsDominion: boolean,
  ): { allowed: Set<string>; denied: Set<string> } {
    const allowed = new Set<string>()
    const denied = new Set<string>()
    for (const nodeId of nodeIds) {
      // A node the tree does not hold is denied whatever the verdict: a deleted node is no node
      // for a dominion holder either.
      if (nodeOf(this.#view, nodeId) && (holdsDominion || resolvePermission(this.#view, sub, nodeId, tier))) {
        allowed.add(nodeId)
      } else {
        denied.add(nodeId)
      }
    }
    return { allowed, denied }
  }

  getEffectivePermission(nodeId: string, targetSub?: string): PermissionTier | null {
    this.#requireNodeExists(nodeId)
    const sub = targetSub ?? this.#requireAuth()
    return getEffectivePermissionPure(this.#view, sub, nodeId)
  }

  // ─── State & Traversal Queries ────────────────────────────────────

  /**
   * The whole tree: the `_OrgNode` resources keyed by node id, each with its value and its
   * snapshot's `meta`, the shape a page's `store.resources._OrgNode` holds. It is read from
   * storage and parsed at each call, never handed out of the view. The view is what every
   * permission decision reads, and this method is reachable from the wire past the `resources`
   * door, where the walk runs any method the returned value carries, `Array.prototype.splice`
   * included, so nothing reachable from a gate may hand back state the node decides with.
   */
  getState(): OrgNodes {
    this.#requireAuth()
    return this.#store.currentSnapshots()
  }

  getNodeAncestors(nodeId: string): Set<string> {
    this.#requireAuth()
    this.#requireNodeExists(nodeId)
    return getNodeAncestorsPure(this.#view, nodeId)
  }

  getNodeDescendants(nodeId: string): Set<string> {
    this.#requireAuth()
    this.#requireNodeExists(nodeId)
    return getNodeDescendantsPure(this.#view, nodeId)
  }

  /**
   * `nodeId` and every node beneath it along every path, or null when the tree does not hold
   * `nodeId`. A deleted node is not in the tree, so it is in no subtree, and what sits beneath it
   * only through it is not either. It asks for no caller, as {@link evaluatePermissions} does:
   * every member sees the whole tree (ADR-008), so a subtree reveals nothing, and the plane asks
   * it on paths that may run with no claims. A fresh array, so nothing the tree decides with
   * leaves it.
   */
  nodesAtOrBelow(nodeId: string): string[] | null {
    if (!nodeOf(this.#view, nodeId)) return null
    return [nodeId, ...getNodeDescendantsPure(this.#view, nodeId)]
  }

  /**
   * `nodeId` and every node above it along every path, or null when the tree does not hold
   * `nodeId`: the nodes a query must name to hold a resource there. It asks for no caller, for the
   * reason {@link nodesAtOrBelow} gives.
   */
  nodesAtOrAbove(nodeId: string): string[] | null {
    if (!nodeOf(this.#view, nodeId)) return null
    return [nodeId, ...getNodeAncestorsPure(this.#view, nodeId)]
  }

  /**
   * Every grant `sub` holds, each with the node it sits on. It asks for no caller, for the reason
   * {@link nodesAtOrBelow} gives, and each entry is a copy.
   */
  grantsOf(sub: string): Array<{ nodeId: string } & OrgNodeValue['grants'][string]> {
    return Object.entries(this.#view.nodes).flatMap(([nodeId, { value }]) => {
      const grant = grantIn(value.grants, sub)
      return grant ? [{ nodeId, ...grant }] : []
    })
  }
}
