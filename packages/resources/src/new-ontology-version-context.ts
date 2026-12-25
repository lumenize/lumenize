/**
 * What an app's `onNewOntologyVersion` hook is handed: a page's tree calls, its `read`,
 * `queryCurrent` and `transaction`, its `at`, and the root's id, each call run as the host's own system principal. The
 * hook reaches it across a facet, so it is an `RpcTarget` whose members are getters and methods,
 * the only members Workers RPC reaches. A Galaxy calls the same object in-process to build its own
 * tree, so an app's nodes and the platform's come from one set of calls.
 */
import { RpcTarget } from 'cloudflare:workers';
import { debug } from '@lumenize/debug';
import { InvalidArgumentError } from '@lumenize/mesh/client';
import type { RecordedClaims } from '@lumenize/mesh/client';
import type { NewOntologyVersionContext } from './nebula-client';
import type { MeshNodeTarget } from './resource-key';
import type { OrgTree } from './org-tree';
import type { EnsureNodeResult, NodeGrant, OrgNodes, PermissionTier } from './org-ops';
import { ROOT_NODE_ID } from './org-ops';
import type { OntologyStaleError } from './errors';

/** What the plane lends the object: its tree, its version gate, a node's first claims, and the
 *  host's system principal. */
export interface NewOntologyVersionPlane {
  tree(): OrgTree;
  /** `null` when the plane admits a call pinned to `version`, or the error it answers. */
  gate(version: string): OntologyStaleError | null;
  firstRecordedClaims(resourceId: string): RecordedClaims | null;
  asSystemPrincipal<T>(fn: () => T): T;
  hostName(): string;
  /** The binding the host is reached by, or `''` until a call has stamped it. */
  bindingName(): string;
}

type TreeApi = NewOntologyVersionContext['orgTree'];
type ResourcesApi = NewOntologyVersionContext['resources'];

/** The tier a scope's name spells, by its number of segments. */
const TIERS = ['universe', 'galaxy', 'star'] as const;

/** What one object's calls came to, for the answer an install sends back. */
export interface NewOntologyVersionOutcome {
  /** Each node `ensureNode` resolved unlike what was asked for: another slug, label or parent. */
  differs: string[];
  refused: Array<{ call: string; error: unknown }>;
}

/** Each subject a record names, the subject first and then each actor outward to inward. */
function creatorsOf(claims: RecordedClaims | null): string[] {
  const subs: string[] = [];
  if (!claims) return subs;
  subs.push(claims.sub);
  for (let actor = claims.act; actor; actor = actor.act) subs.push(actor.sub);
  return subs;
}

/** The names of the runtime's own Error classes. The tree refuses with a class of its own, so an
 *  Error carrying one of these names signals a bug in our code rather than a refusal. */
const BUILT_IN_ERRORS = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'EvalError', 'URIError', 'AggregateError']);

/**
 * The one path every member takes: run as the host's system principal, and log and list a
 * rejection before it rejects. A refusal, such as a slug an admin has since given another node, is
 * the design working: it is logged at `warn`, and a `.dev` install's answer carries it to the
 * model. Any other rejection is logged at `error`, which raises a Workers Issue, since only we
 * can fix it.
 */
class Calls {
  readonly outcome: NewOntologyVersionOutcome;
  readonly plane: NewOntologyVersionPlane;
  readonly version: string;

  constructor(plane: NewOntologyVersionPlane, version: string, outcome: NewOntologyVersionOutcome = { differs: [], refused: [] }) {
    this.plane = plane;
    this.version = version;
    this.outcome = outcome;
  }

  run<T>(call: string, fn: () => T): T {
    try {
      return this.plane.asSystemPrincipal(fn);
    } catch (error) {
      const log = debug('nebula.Resources.newOntologyVersion');
      const data = { instanceName: this.plane.hostName(), version: this.version, call, error };
      if (error instanceof Error && !BUILT_IN_ERRORS.has(error.name)) log.warn('call refused', data);
      else log.error('call failed', data);
      this.outcome.refused.push({ call, error });
      throw error;
    }
  }
}

/**
 * The calls made through `at` for any mesh node but the host: each rejects with
 * `InvalidArgumentError` and is logged and listed as the host's own refusals are. A mesh node
 * has no awaitable call to another, so the hook has none to wait on there.
 */
class CallsElsewhere extends Calls {
  readonly #target: unknown;

  constructor(own: Calls, target: unknown) {
    super(own.plane, own.version, own.outcome);
    this.#target = target;
  }

  override run<T>(call: string, _fn: () => T): T {
    return super.run(call, () => {
      throw new InvalidArgumentError(`${call} through at(${JSON.stringify(this.#target)}) in onNewOntologyVersion names a mesh node other than `
        + `${this.plane.hostName()}, the one the hook runs in, and a mesh node has no awaitable call to another`);
    });
  }
}

/** `NewOntologyVersionContext['orgTree']`: each call is the server tree's call of the same name. */
class ContextOrgTree extends RpcTarget implements TreeApi {
  readonly #calls: Calls;

  constructor(calls: Calls) {
    super();
    this.#calls = calls;
  }

  /**
   * Resolves as a page's `ensureNode` does. A node that exists unlike what was asked for, as an
   * admin's rename, relabel or move leaves it, stands, and is logged at `warn` naming who created
   * it, which the first snapshot records: every later one records who changed it last.
   */
  async ensureNode(nodeId: string, parentNodeId: string, slug: string, label: string, grants?: NodeGrant[]): Promise<EnsureNodeResult> {
    const calls = this.#calls;
    const result = calls.run('ensureNode', () => calls.plane.tree().ensureNode(nodeId, parentNodeId, slug, label, grants));
    const { value } = result.node;
    if (value.slug !== slug || value.label !== label || !value.parents.includes(parentNodeId)) {
      debug('nebula.Resources.newOntologyVersion').warn('node differs', {
        instanceName: calls.plane.hostName(), version: calls.version, nodeId,
        createdBy: creatorsOf(calls.plane.firstRecordedClaims(nodeId)),
      });
      if (!calls.outcome.differs.includes(nodeId)) calls.outcome.differs.push(nodeId);
    }
    return result;
  }

  async addEdge(parentNodeId: string, childNodeId: string): Promise<void> {
    this.#calls.run('addEdge', () => this.#calls.plane.tree().addEdge(parentNodeId, childNodeId));
  }

  async removeEdge(parentNodeId: string, childNodeId: string): Promise<void> {
    this.#calls.run('removeEdge', () => this.#calls.plane.tree().removeEdge(parentNodeId, childNodeId));
  }

  async reparentNode(childNodeId: string, oldParentId: string, newParentId: string): Promise<void> {
    this.#calls.run('reparentNode', () => this.#calls.plane.tree().reparentNode(childNodeId, oldParentId, newParentId));
  }

  async deleteNode(nodeId: string): Promise<void> {
    this.#calls.run('deleteNode', () => this.#calls.plane.tree().deleteNode(nodeId));
  }

  async undeleteNode(nodeId: string): Promise<void> {
    this.#calls.run('undeleteNode', () => this.#calls.plane.tree().undeleteNode(nodeId));
  }

  async renameNode(nodeId: string, newSlug: string): Promise<void> {
    this.#calls.run('renameNode', () => this.#calls.plane.tree().renameNode(nodeId, newSlug));
  }

  async relabelNode(nodeId: string, newLabel: string): Promise<void> {
    this.#calls.run('relabelNode', () => this.#calls.plane.tree().relabelNode(nodeId, newLabel));
  }

  async setPermission(nodeId: string, targetSub: string, level: PermissionTier): Promise<void> {
    this.#calls.run('setPermission', () => this.#calls.plane.tree().setPermission(nodeId, targetSub, level));
  }

  async revokePermission(nodeId: string, targetSub: string): Promise<void> {
    this.#calls.run('revokePermission', () => this.#calls.plane.tree().revokePermission(nodeId, targetSub));
  }

  async getState(): Promise<OrgNodes> {
    return this.#calls.run('getState', () => this.#calls.plane.tree().getState());
  }

  /** Whether `sub` holds `tier` at `nodeId`, by the server tree's check of grants, refusing a
   *  missing `sub` or node id as a page's `checkPermission` does; the tree's check refuses the
   *  node id. */
  async checkPermission(nodeId: string, tier: PermissionTier, sub: string): Promise<boolean> {
    return this.#calls.run('checkPermission', () => {
      if (typeof sub !== 'string' || sub === '') {
        throw new InvalidArgumentError('checkPermission names whose permission it checks, and no sub was given');
      }
      return this.#calls.plane.tree().checkPermission(nodeId, tier, sub);
    });
  }
}

/**
 * `NewOntologyVersionContext['resources']`. Each call passes the plane's gate at the object's
 * version and rejects with the gate's `OntologyStaleError` while it refuses, `checking` included,
 * with no retry. A call the gate admits rejects too: what it answers there is built with
 * migrations, which write and read records at a version the Star has not yet recorded.
 */
class ContextResources extends RpcTarget implements ResourcesApi {
  readonly #calls: Calls;

  constructor(calls: Calls) {
    super();
    this.#calls = calls;
  }

  #untilMigrations(call: string): never {
    return this.#calls.run(call, () => {
      const stale = this.#calls.plane.gate(this.#calls.version);
      if (stale) throw stale;
      throw new Error(`${call} in onNewOntologyVersion waits for migrations, which are not built yet`);
    });
  }

  async read(..._args: Parameters<ResourcesApi['read']>): Promise<never> {
    return this.#untilMigrations('read');
  }

  async queryCurrent(..._args: Parameters<ResourcesApi['queryCurrent']>): Promise<never> {
    return this.#untilMigrations('queryCurrent');
  }

  async transaction(..._args: Parameters<ResourcesApi['transaction']>): Promise<never> {
    return this.#untilMigrations('transaction');
  }
}

/** What `at` hands back: one mesh node's `resources` and `orgTree`. */
class ContextMeshNode extends RpcTarget {
  readonly #orgTree: ContextOrgTree;
  readonly #resources: ContextResources;

  constructor(orgTree: ContextOrgTree, resources: ContextResources) {
    super();
    this.#orgTree = orgTree;
    this.#resources = resources;
  }

  get orgTree(): ContextOrgTree {
    return this.#orgTree;
  }

  get resources(): ContextResources {
    return this.#resources;
  }
}

/**
 * The object `Resources.newOntologyVersionContext` returns. Its calls' outcome stays out of RPC's
 * reach, read through {@link NewOntologyVersionContextTarget.outcomeOf}, since a static member is
 * on no instance.
 */
export class NewOntologyVersionContextTarget extends RpcTarget implements NewOntologyVersionContext {
  readonly #calls: Calls;
  readonly #orgTree: ContextOrgTree;
  readonly #resources: ContextResources;

  constructor(plane: NewOntologyVersionPlane, version: string) {
    super();
    this.#calls = new Calls(plane, version);
    this.#orgTree = new ContextOrgTree(this.#calls);
    this.#resources = new ContextResources(this.#calls);
  }

  get orgTree(): ContextOrgTree {
    return this.#orgTree;
  }

  get resources(): ContextResources {
    return this.#resources;
  }

  get rootNodeId(): string {
    return ROOT_NODE_ID;
  }

  /**
   * A page's `at`, for a hook: the host's own tier or pair is this object's `resources` and
   * `orgTree`. It never throws. Any other target, a malformed one included, hands back an object
   * whose every call rejects with `InvalidArgumentError`, since a mesh node has no awaitable call to another.
   */
  at(target: MeshNodeTarget): ContextMeshNode {
    const { plane } = this.#calls;
    const host = plane.hostName();
    const own = typeof target === 'string'
      ? target === TIERS[host.split('.').length - 1]
      : target !== null && typeof target === 'object' && target.bindingName !== ''
        && target.instanceName === host && target.bindingName === plane.bindingName();
    if (own) return new ContextMeshNode(this.#orgTree, this.#resources);
    const elsewhere = new CallsElsewhere(this.#calls, target);
    return new ContextMeshNode(new ContextOrgTree(elsewhere), new ContextResources(elsewhere));
  }

  /** The nodes that resolved unlike what was asked for, and the calls refused, so far. */
  static outcomeOf(context: NewOntologyVersionContextTarget): NewOntologyVersionOutcome {
    return context.#calls.outcome;
  }
}
