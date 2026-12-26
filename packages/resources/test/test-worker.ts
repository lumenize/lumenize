/**
 * The test Worker for `@lumenize/resources`: a host node composing the Resources plane as `Star`
 * does, beside Mesh's auth, so a test's Client logs in and reaches it as a page's Client does.
 *
 * The host serves one ontology version, compiled here on first use rather than pulled from a
 * Galaxy: a `Board`, and a `Note` whose `board` relationship a query follows. Every tier's page
 * connects to it under the `STAR` binding, the one `NebulaClient` names by default.
 */
import { defineRoutes, mesh, ScopedMeshDO } from '@lumenize/mesh';
import { ABOUT_ID, ABOUT_NODE_ID, END_OF_TIME, Resources, ROOT_NODE_ID } from '@lumenize/resources';
import type {
  InstallOntologyVersionAnswer, OntologySource, OrgNodeValue, ResourcesHost, ResourcesRequests, ResourcesResults, TransactionResult,
} from '@lumenize/resources';
import type { OntologyVersionRow } from '@lumenize/resources/ontology-version';
import { PLATFORM_TYPE_DECLARATIONS } from '@lumenize/resources/platform-types';
import { NewOntologyVersionContextTarget } from '../src/new-ontology-version-context';
import type { NewOntologyVersionOutcome } from '../src/new-ontology-version-context';
import { extractTypeMetadata, generateParseModule } from '@lumenize/ts-runtime-parser-validator/compile';
// Mesh's own test auth, so a login here runs the Registry, its routes and the hosted upgrade exactly
// as Mesh's suites do.
import { authFacadeFor, meshTestFetch } from '../../mesh/test/support/test-auth';

export { AuthRegistry, Profile } from '../../mesh/test/support/test-auth';

/** The one version the host serves. */
export const ONTOLOGY_VERSION = 'v1';

/**
 * Its types: the platform's own, from `src/platform-types.ts`; then a `Note` belongs to a `Board`, so a Board's Notes are a query, and a `Deal` has what a
 * filter needs: an index over two fields, a field with none, and a `Map` no query reaches. A Deal's
 * `at`, `big` and `also` carry what JSON cannot: a `Date`, a `BigInt`, and a second field that can
 * name the same `Map` as `scores`.
 */
export const TYPES = `${PLATFORM_TYPE_DECLARATIONS}
interface Board { title: string; }
interface Note {
  title: string;
  /** @index */
  board: Board;
}
/** @index stage, amount */
interface Deal {
  title: string;
  stage: 'lead' | 'open' | 'won';
  amount?: number;
  owner?: string;
  scores?: Map<string, number>;
  at?: Date;
  big?: bigint;
  also?: Map<string, number>;
}`;

/** Compiled once per isolate, on the first op that needs it. */
let row: OntologyVersionRow | undefined;
function compiledRow(): OntologyVersionRow {
  if (!row) {
    const md = extractTypeMetadata(TYPES);
    row = {
      version: ONTOLOGY_VERSION,
      files: { 'types.d.ts': TYPES },
      validatorBundle: generateParseModule(md.writeShapeTypeDefinitions, md.relationships),
      relationships: md.relationships,
      fields: md.fields,
      indexes: md.indexes,
    };
  }
  return row;
}

/** `version` over the host's types, with `hook` as its bundled `index.ts` when given. */
export function rowFor(version: string, hook: string | undefined): OntologyVersionRow {
  return { ...compiledRow(), version, ...(hook === undefined ? {} : { indexBundle: hook }) };
}

/**
 * Throw when a seed left a resource with other than one row marked `latest`, its newest, as no
 * write leaves it. Every seed that writes `Snapshots` rows by hand ends with it.
 */
export function requireOneLatest(sql: { exec(query: string): { toArray(): Array<Record<string, unknown>> } }): void {
  const wrong = sql.exec('SELECT resourceId FROM Snapshots GROUP BY resourceId HAVING SUM(latest) <> 1').toArray();
  if (wrong.length) throw new Error(`a seed left ${wrong.map((r) => r.resourceId).join(', ')} with other than one latest row`);
}

/** Where a test keeps the row this host's source answers in place of {@link ONTOLOGY_VERSION}'s:
 *  the source's, as a Galaxy's current row is, so a wipe of the plane leaves it. */
const CURRENT_ROW_KEY = 'test:current-row';
/** Where a test names the installer this host's source answers in place of the Star's rule. */
const INSTALLER_KEY = 'test:installer';
/** Where {@link ResourcesHostDO.installAnsweredForTest} keeps each answer, by the test's key. */
const INSTALL_ANSWER_PREFIX = 'test:install-answer:';

/** A host node composing the Resources plane, with `Star`'s two doors. */
export class ResourcesHostDO extends ScopedMeshDO<Env> implements ResourcesHost {
  #resources!: Resources;

  protected ontologySource(): OntologySource {
    return {
      current: () => this.ctx.storage.kv.get<OntologyVersionRow>(CURRENT_ROW_KEY) ?? compiledRow(),
      // The loader caches by id across the Worker, so the id carries the host's name.
      bundleId: (version) => `${this.ctx.id.name ?? 'host'}/${version}`,
      // The Star's rule, the Galaxy above as its system principal, read from the stamped name
      // as the Star reads it, unless a test named another installer or none.
      installer: () => {
        const named = this.ctx.storage.kv.get<{ installer: string | null }>(INSTALLER_KEY);
        if (named) return named.installer ?? undefined;
        return `system:${this.lmz.instanceName!.split('.').slice(0, 2).join('.')}`;
      },
    };
  }

  /** The plane, for a subclass's fixtures. */
  protected get plane(): Resources {
    return this.#resources;
  }

  onStart(): void {
    this.#resources = new Resources(this.ctx, () => this.lmz, this.ontologySource());
  }

  /** The plane's request surface, as `Star`'s one `@mesh()` door returns it. */
  @mesh()
  get resources(): ResourcesRequests {
    return this.#resources.requests;
  }

  /** The plane's response-leg surface; no `@mesh()`, as on `Star`. */
  get resourcesResults(): ResourcesResults {
    return this.#resources.results;
  }

  /** Create an `_InviteStatus` at the root as the host's own system principal, through the plane's
   *  write path, as an invite writes its row: no Client can write the type. */
  seedInviteStatusForTest(resourceId: string): Promise<TransactionResult> {
    return this.lmz.asSystemPrincipal(() => this.plane.doTransaction({
      [resourceId]: { op: 'create', typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, value: { node: ROOT_NODE_ID, email: 'x@example.com', tier: 'read', state: 'sent' } },
    }, ''));
  }

  /** Create an `_About` at `nodeId` as the host's own system principal, through the plane's write
   *  path: a Client may only `update` the type, so something else has to write it first. */
  seedAboutForTest(resourceId: string, nodeId: string): Promise<TransactionResult> {
    return this.lmz.asSystemPrincipal(() => this.plane.doTransaction({
      [resourceId]: { op: 'create', typeName: '_About', nodeId, value: {} },
    }, ''));
  }

  /** What an app's `onNewOntologyVersion` would be handed at `version`, returned over Workers RPC
   *  as a Star's hook reaches it from its facet. */
  hookContextForTest(version: string): NewOntologyVersionContextTarget {
    return this.plane.newOntologyVersionContext(version);
  }

  /** What one context's calls came to after a `getState` through `at(target)`, as an install's answer reads it. */
  async hookOutcomeForTest(version: string, target: 'universe' | 'galaxy' | 'star'): Promise<NewOntologyVersionOutcome> {
    const context = this.plane.newOntologyVersionContext(version);
    await context.at(target).orgTree.getState().catch(() => {});
    return NewOntologyVersionContextTarget.outcomeOf(context);
  }

  /**
   * SQLite's plan for each statement a page read of the tree's nodes runs against `Snapshots`:
   * the plane is built again over a `sql.exec` that keeps every statement, the read is made
   * through `findCurrent`, which checks no caller, and each kept statement is explained.
   */
  treePagePlanForTest(): string[] {
    const statements: Array<{ query: string; bindings: unknown[] }> = [];
    const bound = (target: object, prop: string | symbol): unknown => {
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    };
    const sql = new Proxy(this.ctx.storage.sql, {
      get: (target, prop) => prop !== 'exec' ? bound(target, prop) : (query: string, ...bindings: unknown[]) => {
        statements.push({ query, bindings });
        return target.exec(query, ...bindings);
      },
    });
    const storage = new Proxy(this.ctx.storage, { get: (target, prop) => prop === 'sql' ? sql : bound(target, prop) });
    const ctx = new Proxy(this.ctx, { get: (target, prop) => prop === 'storage' ? storage : bound(target, prop) });
    const plane = new Resources(ctx, () => this.lmz, this.ontologySource());
    statements.length = 0;
    const found = plane.findCurrent({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: {} });
    if (found.length === 0) throw new Error('the tree read found no node');
    return statements
      .filter(({ query }) => /FROM Snapshots/.test(query) && /ORDER BY/.test(query))
      .flatMap(({ query, bindings }) => this.ctx.storage.sql.exec(`EXPLAIN QUERY PLAN ${query}`, ...bindings).toArray().map((row) => row.detail as string));
  }

  // ── Probes for `actUnderClaimsOf`, which only a host's own code calls (act-under-claims-of.test.ts).
  // A test calls them on the stub, so no call context is running: whatever the block reads came
  // from the stored record.

  /** The current `validFrom` of `resourceId`, read from storage. */
  currentValidFrom(resourceId: string): string | undefined {
    const row = this.ctx.storage.sql.exec(
      'SELECT validFrom FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1', resourceId).toArray()[0];
    return row?.validFrom as string | undefined;
  }

  /** Run a block under one snapshot's claims, and answer what it read, or what refused it. */
  probeActUnder(resourceId: string, validFrom: string, principal: string):
    { ran: boolean; claims?: Record<string, any>; error?: { name: string; message: string } } {
    let ran = false;
    try {
      const claims = this.#resources.actUnderClaimsOf(resourceId, validFrom, principal, () => {
        ran = true;
        return this.lmz.callContext.originAuth?.claims as Record<string, any> | undefined;
      });
      return { ran, claims };
    } catch (e) {
      return { ran, error: { name: (e as Error).name, message: (e as Error).message } };
    }
  }

  /** Create a `Board` at `nodeId` from inside the block, through the plane's own write path. */
  createUnder(resourceId: string, validFrom: string, principal: string, newId: string, nodeId: string): Promise<TransactionResult> {
    return this.#resources.actUnderClaimsOf(resourceId, validFrom, principal, () =>
      this.#resources.doTransaction({ [newId]: { op: 'create', typeName: 'Board', nodeId, value: { title: 'under a record' } } }, ''));
  }

  // ── Fixtures for the query tests (query/query-subscriptions.test.ts): what no Client can do.

  /**
   * Install another version's row, as a Star does when its Galaxy answers with one. `fields: false`
   * leaves the row as one compiled before queries took a filter.
   */
  installTypesForTest(version: string, types: string, options: { fields?: boolean } = {}): void {
    const md = extractTypeMetadata(types);
    const row: OntologyVersionRow = {
      version, files: { 'types.d.ts': types }, validatorBundle: generateParseModule(md.writeShapeTypeDefinitions, md.relationships),
      relationships: md.relationships,
      ...(options.fields === false ? {} : { fields: md.fields, indexes: md.indexes }),
    };
    this.#resources.results.onOntologyPulled(row);
  }

  /** The names of this host's query indexes, from the catalogue. */
  queryIndexesForTest(): string[] {
    return this.ctx.storage.sql.exec(`SELECT name FROM sqlite_master WHERE type = 'index' AND name GLOB 'idx_Snapshots_q_*' ORDER BY name`)
      .toArray().map((row) => row.name as string);
  }

  /** Write `count` current Deals straight into storage, in the form the plane stores them. */
  seedDealsForTest(count: number, nodeId: string, stage: string): void {
    for (let i = 0; i < count; i++) {
      this.ctx.storage.sql.exec(
        `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
         VALUES (?, ?, 'Deal', ?, ?, ?, '{"sub":"seed","profileId":"seed"}', 0, 1, ?)`,
        `seed-${String(i).padStart(5, '0')}`, nodeId, ONTOLOGY_VERSION, '2026-01-01T00:00:00.000Z', END_OF_TIME,
        JSON.stringify({ title: `Deal ${i}`, stage }),
      );
    }
    requireOneLatest(this.ctx.storage.sql);
  }

  /** Write `count` deleted Deals at `nodeId` straight to storage, each a current row closed at a
   *  delete's moment and the tombstone that delete wrote, whose title is `bytes` long. */
  seedDeletedDealsForTest(count: number, nodeId: string, bytes: number): void {
    const [made, deleted] = ['2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z'];
    for (let i = 0; i < count; i++) {
      const id = `gone-${String(i).padStart(5, '0')}`;
      const value = JSON.stringify({ title: `${i}:${'x'.repeat(bytes)}`, stage: 'open' });
      this.ctx.storage.sql.exec(
        `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
         VALUES (?, ?, 'Deal', ?, ?, ?, '{"sub":"seed","profileId":"seed"}', 0, 0, ?), (?, ?, 'Deal', ?, ?, ?, '{"sub":"seed","profileId":"seed"}', 1, 1, ?)`,
        id, nodeId, ONTOLOGY_VERSION, made, deleted, value, id, nodeId, ONTOLOGY_VERSION, deleted, deleted, value,
      );
    }
    requireOneLatest(this.ctx.storage.sql);
  }

  /** Install `version` over the host's types with a validator whose `parseBatch` waits `ms` first:
   *  the seam that holds a transaction at the validator's await, so a tree call can land inside it. */
  installHeldTypesForTest(version: string, ms: number): void {
    const md = extractTypeMetadata(TYPES);
    const bundle = generateParseModule(md.writeShapeTypeDefinitions, md.relationships);
    const declaration = 'export class ParserValidator extends DurableObject';
    if (bundle.split(declaration).length !== 2) throw new Error('the generated validator changed shape');
    this.#resources.results.onOntologyPulled({
      version, files: { 'types.d.ts': TYPES }, relationships: md.relationships, fields: md.fields, indexes: md.indexes,
      validatorBundle: `${bundle.replace(declaration, 'class HeldParserValidator extends DurableObject')}
export class ParserValidator extends HeldParserValidator {
  async parseBatch(items) { await new Promise((r) => setTimeout(r, ${ms})); return super.parseBatch(items); }
}
`,
    });
  }

  /**
   * Make `version`, over the host's types, what this host's source answers as current, with
   * `hook` as its bundled `index.ts` when given. With `land`, also hand the row to the plane as a
   * pull's answer does, so its install starts at once rather than at the next op that asks.
   */
  setCurrentForTest(version: string, hook: string | undefined, land: boolean): void {
    const current = rowFor(version, hook);
    this.ctx.storage.kv.put(CURRENT_ROW_KEY, current);
    if (land) this.#resources.results.onOntologyPulled(current);
  }

  /** Hand the plane a pull's answer naming `version` with no hook, as a late answer to an old ask
   *  does, and leave the source's current row as it is. */
  pullAnswerForTest(version: string): void {
    this.#resources.results.onOntologyPulled(rowFor(version, undefined));
  }

  /** The version the plane has recorded as installed, `''` before any. */
  installedVersionForTest(): string {
    return this.ctx.storage.kv.get<string[]>('ontology:_index')?.at(-1) ?? '';
  }

  /** Reset this object, as an eviction does: memory goes, storage stays. */
  abortForTest(): void {
    this.ctx.abort('test');
  }

  /** Whether the installed validator accepts `value` as a `typeName`. */
  async validForTest(typeName: string, value: unknown): Promise<boolean> {
    const { facet } = this.#resources.installedOntology();
    return (await facet.parseBatch(new Map([['probe', { typeName, value }]]))).get('probe')!.valid;
  }

  /**
   * Run each kind of tree call once, as this host's system principal, through a plane built over
   * this object's storage with a counter on `sql.exec`, the one way the plane's parts write.
   * Answers the rows each call wrote, by the call's name.
   */
  rowsWrittenByTreeCallsForTest(): Record<string, number> {
    let written = 0;
    const bound = (target: object, prop: string | symbol): unknown => {
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    };
    const sql = new Proxy(this.ctx.storage.sql, {
      get: (target, prop) => prop !== 'exec' ? bound(target, prop) : (query: string, ...bindings: unknown[]) => {
        const cursor = target.exec(query, ...bindings);
        written += cursor.rowsWritten;
        return cursor;
      },
    });
    const storage = new Proxy(this.ctx.storage, { get: (target, prop) => prop === 'sql' ? sql : bound(target, prop) });
    const ctx = new Proxy(this.ctx, { get: (target, prop) => prop === 'storage' ? storage : bound(target, prop) });
    const out: Record<string, number> = {};
    this.lmz.asSystemPrincipal(() => {
      const tree = new Resources(ctx, () => this.lmz, this.ontologySource()).requests.orgTree();
      const count = (name: string, run: () => unknown) => { written = 0; run(); out[name] = written; };
      const [a, b, c] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      count('ensureNode', () => tree.ensureNode(a, ROOT_NODE_ID, 'counted-a', 'A'));
      tree.ensureNode(b, ROOT_NODE_ID, 'counted-b', 'B');
      tree.ensureNode(c, a, 'counted-c', 'C');
      count('setPermission', () => tree.setPermission(a, 'someone', 'read'));
      count('setPermission, the tier held', () => tree.setPermission(a, 'someone', 'read'));
      count('revokePermission', () => tree.revokePermission(a, 'someone'));
      count('renameNode', () => tree.renameNode(a, 'counted-a2'));
      count('renameNode, the slug held', () => tree.renameNode(a, 'counted-a2'));
      count('relabelNode', () => tree.relabelNode(a, 'A2'));
      count('relabelNode, the label held', () => tree.relabelNode(a, 'A2'));
      count('addEdge', () => tree.addEdge(b, c));
      count('removeEdge', () => tree.removeEdge(b, c));
      count('reparentNode', () => tree.reparentNode(c, a, b));
      count('deleteNode', () => tree.deleteNode(c));
      count('deleteNode, already deleted', () => tree.deleteNode(c));
      count('undeleteNode', () => tree.undeleteNode(c));
    });
    return out;
  }

  /** Whether the surface the `@mesh()`-decorated `resources` getter hands the wire has `member`. */
  requestsHas(member: string): boolean {
    return member in this.#resources.requests;
  }

  /** Name `installer` as the one principal this host's source admits to hand it a row, or none
   *  when `null`, in place of the Star's rule. */
  setInstallerForTest(installer: string | null): void {
    this.ctx.storage.kv.put(INSTALLER_KEY, { installer });
  }

  /**
   * Hand `target` the row for `version`, with `hook` as its bundled `index.ts` when given, as a
   * landing does: by a mesh call, as this host's system principal when `asSystem` and under no
   * claims otherwise. The answer is kept under `key`. The test reaches this by Workers RPC, which
   * stamps no name, so the name is stamped here as a first mesh entry would.
   */
  sendInstallForTest(target: string, version: string, hook: string | undefined, asSystem: boolean, key: string): void {
    this.lmz.__init({ bindingName: 'STAR', instanceName: this.ctx.id.name! });
    const row = rowFor(version, hook);
    const send = () => this.lmz.call('STAR', target,
      this.ctn<ResourcesHostDO>().resources.installOntologyVersion(row),
      this.ctn<ResourcesHostDO>().installAnsweredForTest(key));
    if (asSystem) this.lmz.asSystemPrincipal(send);
    else send();
  }

  /** {@link sendInstallForTest}'s handler: keeps the answer, or the Error's name, message and own fields. */
  installAnsweredForTest(key: string, answer?: InstallOntologyVersionAnswer | Error): void {
    const kept = answer instanceof Error
      ? { error: { ...answer, name: answer.name, message: answer.message, cause: (answer.cause as Error | undefined)?.message } }
      : answer;
    this.ctx.storage.kv.put(`${INSTALL_ANSWER_PREFIX}${key}`, kept);
  }

  /** What {@link sendInstallForTest}'s call under `key` was answered, `undefined` until it is. */
  installAnswerForTest(key: string): unknown {
    return this.ctx.storage.kv.get(`${INSTALL_ANSWER_PREFIX}${key}`);
  }
}

/** A node under the host's root where its agent principal holds `write`, a starting grant. */
export const GRANTED_NODE_ID = '00000000-0000-4000-8000-00000000000a';
/** A sibling of it where the principal holds nothing. */
export const BARE_NODE_ID = '00000000-0000-4000-8000-00000000000b';
/** The host's agent principal. */
export const HOST_PRINCIPAL = 'agent:test';

/**
 * A host that creates the nodes of its tree in `onStart`, as its own system principal, through the
 * call a page makes, as a Galaxy does. Its fixtures are for what no Client can reach: the rows a
 * construction writes, and a write made as the host's agent principal. No route names its binding,
 * so a test calls the fixtures on its stub, and the first of them is the first thing to reach it.
 */
export class SelfBuildingHostDO extends ResourcesHostDO {
  override onStart(): void {
    super.onStart();
    this.#buildTree(this.plane);
  }

  /** Create this host's nodes in `plane`'s tree, keeping what each create and a query answered. */
  #buildTree(plane: Resources): void {
    const keep = (key: string, run: () => unknown) => {
      let outcome: unknown;
      try { outcome = run(); } catch (e) { outcome = `threw: ${(e as Error).message}`; }
      this.ctx.storage.kv.put(key, outcome);
    };
    this.lmz.asSystemPrincipal(() => {
      const tree = plane.requests.orgTree();
      const ensured = (r: { created: boolean; node: { value: { parents: string[] } } }) => ({ created: r.created, parents: r.node.value.parents });
      keep('start_granted', () => ensured(tree.ensureNode(GRANTED_NODE_ID, ROOT_NODE_ID, 'granted', 'Granted', [{ sub: HOST_PRINCIPAL, permission: 'write' }])));
      keep('start_bare', () => ensured(tree.ensureNode(BARE_NODE_ID, ROOT_NODE_ID, 'bare', 'Bare')));
      keep('start_query', () => plane.doQueryCurrent({ typeName: 'Board', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true }).snapshots.length);
    });
  }

  /** What the last construction kept under `key`, as JSON. */
  startOutcome(key: string): string {
    return JSON.stringify(this.ctx.storage.kv.get(key));
  }

  /** Stamp the node's name, as a first mesh entry would. */
  initForTest(instanceName: string): void {
    this.lmz.__init({ bindingName: 'SELF_BUILDING', instanceName });
  }

  /**
   * Construct the plane again over this object's storage and build the tree in it, as a wake
   * does, and count the rows that writes. The counter sits on `sql.exec`, the one way the plane's
   * parts write, and what each create answered is kept as at a real start.
   */
  rowsWrittenBySecondConstruction(): number {
    let written = 0;
    const bound = (target: object, prop: string | symbol): unknown => {
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    };
    const sql = new Proxy(this.ctx.storage.sql, {
      get: (target, prop) => prop !== 'exec' ? bound(target, prop) : (query: string, ...bindings: unknown[]) => {
        const cursor = target.exec(query, ...bindings);
        written += cursor.rowsWritten;
        return cursor;
      },
    });
    const storage = new Proxy(this.ctx.storage, { get: (target, prop) => prop === 'sql' ? sql : bound(target, prop) });
    const ctx = new Proxy(this.ctx, { get: (target, prop) => prop === 'storage' ? storage : bound(target, prop) });
    this.#buildTree(new Resources(ctx, () => this.lmz, this.ontologySource()));
    return written;
  }

  /** Revoke the agent principal's grant at `granted`, as an admin's revoke does. */
  dropStartingGrant(): void {
    this.lmz.asSystemPrincipal(() => this.plane.requests.orgTree().revokePermission(GRANTED_NODE_ID, HOST_PRINCIPAL));
  }

  /** Move the `granted` node from under the root to under `bare`, as an admin's move does, and
   *  answer every edge as stored. */
  moveGrantedUnderBare(): string[] {
    this.lmz.asSystemPrincipal(() => this.plane.requests.orgTree().reparentNode(GRANTED_NODE_ID, ROOT_NODE_ID, BARE_NODE_ID));
    return this.edges();
  }

  /** Each node's current snapshot as stored: its id and its value. */
  #storedNodes(): Array<{ nodeId: string; value: OrgNodeValue }> {
    return this.ctx.storage.sql.exec(
      `SELECT resourceId, value FROM Snapshots WHERE typeName = '_OrgNode' AND validTo = '9999-01-01T00:00:00.000Z' ORDER BY resourceId`,
    ).toArray().map((r) => ({ nodeId: r.resourceId as string, value: JSON.parse(r.value as string) }));
  }

  /** Every edge as stored, `parent>child`, sorted. */
  edges(): string[] {
    return this.#storedNodes().flatMap(({ nodeId, value }) => value.parents.map((parent) => `${parent}>${nodeId}`)).sort();
  }

  /** The tree as stored: each node's slug, and each grant. */
  treeRows(): { slugs: string[]; grants: Array<{ nodeId: string; sub: string; permission: string }> } {
    const nodes = this.#storedNodes();
    return {
      slugs: nodes.map(({ value }) => value.slug).sort(),
      grants: nodes.flatMap(({ nodeId, value }) => Object.entries(value.grants).map(([sub, { permission }]) => ({ nodeId, sub, permission }))),
    };
  }

  /** Create a `Board` at `nodeId` as the host's agent principal, through the plane's own write path. */
  createAsPrincipal(resourceId: string, nodeId: string): Promise<TransactionResult> {
    return this.lmz.asAgentPrincipal(HOST_PRINCIPAL, () =>
      this.plane.doTransaction({ [resourceId]: { op: 'create', typeName: 'Board', nodeId, value: { title: 'by the principal' } } }, ''));
  }

  /** Create a `Board` at `nodeId` as the agent principal through `ensureResources`, the write host
   *  code makes with nobody waiting on its answer, with a second `Board` in the same transaction
   *  where `beside` names one. Resolves `'created'`, `'taken'`, or the refusal's message. */
  ensureAsPrincipal(resourceId: string, nodeId: string, beside?: { id: string; nodeId: string }): Promise<string> {
    return this.lmz.asAgentPrincipal(HOST_PRINCIPAL, () =>
      this.plane.ensureResources({
        [resourceId]: { typeName: 'Board', nodeId, value: { title: 'ensured' } },
        ...(beside ? { [beside.id]: { typeName: 'Board', nodeId: beside.nodeId, value: { title: 'beside' } } } : {}),
      })
        .then((created) => (created ? 'created' : 'taken'), (error: Error) => error.message));
  }

  /** The `validFrom` of each stored snapshot of `resourceId`. */
  momentsOf(resourceId: string): string[] {
    return this.ctx.storage.sql.exec<{ validFrom: string }>('SELECT validFrom FROM Snapshots WHERE resourceId = ? ORDER BY validFrom', resourceId)
      .toArray().map((row) => row.validFrom);
  }

  /** Run `onStart` again over this object's storage, as the construction after an eviction does. */
  restartForTest(): void {
    this.onStart();
  }

  /** Remove every snapshot of the `about` node and of its `_About`, as a tree built before the
   *  plane wrote them holds. */
  forgetAboutForTest(): void {
    this.ctx.storage.sql.exec('DELETE FROM Snapshots WHERE resourceId IN (?, ?)', ABOUT_NODE_ID, ABOUT_ID);
  }

  /** Grant `sub` `write` at `about` and delete the node, as an admin may, through the tree. */
  grantThenDeleteAboutForTest(sub: string): void {
    this.lmz.asSystemPrincipal(() => {
      const tree = this.plane.requests.orgTree();
      tree.setPermission(ABOUT_NODE_ID, sub, 'write');
      tree.deleteNode(ABOUT_NODE_ID);
    });
  }

  /** Create an app's own node slugged `about` beneath the root, as an app's hook would, and
   *  answer its id. */
  appAboutForTest(): string {
    const nodeId = crypto.randomUUID();
    this.lmz.asSystemPrincipal(() => this.plane.requests.orgTree().ensureNode(nodeId, ROOT_NODE_ID, 'about', 'Our about page'));
    return nodeId;
  }

  /** The latest stored snapshot of the `about` node and of the `_About`, each `null` when none,
   *  and the ids of the current nodes slugged `about`. */
  aboutRowsForTest(): {
    node: { deleted: boolean; value: OrgNodeValue } | null;
    about: { typeName: string; nodeId: string; value: Record<string, string>; sub: string } | null;
    slugged: string[];
  } {
    const latest = (id: string) => this.ctx.storage.sql.exec(
      'SELECT typeName, nodeId, deleted, value, recordedClaims FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1', id,
    ).toArray()[0];
    const node = latest(ABOUT_NODE_ID);
    const about = latest(ABOUT_ID);
    return {
      node: node ? { deleted: Boolean(node.deleted), value: JSON.parse(node.value as string) } : null,
      about: about ? {
        typeName: about.typeName as string, nodeId: about.nodeId as string, value: JSON.parse(about.value as string),
        sub: (JSON.parse(about.recordedClaims as string) as { sub: string }).sub,
      } : null,
      slugged: this.#storedNodes().filter(({ value }) => value.slug === 'about').map(({ nodeId }) => nodeId),
    };
  }

  /** Who the stored snapshot of `resourceId` records as having written it. */
  recordedSubject(resourceId: string): string | undefined {
    const row = this.ctx.storage.sql.exec('SELECT recordedClaims FROM Snapshots WHERE resourceId = ?', resourceId).toArray()[0];
    return row ? (JSON.parse(row.recordedClaims as string) as { sub?: string }).sub : undefined;
  }
}

const TIERS = { universe: 'STAR', galaxy: 'STAR', star: 'STAR' } as const;

/** Every binding this Worker's Clients may name; any other is refused at its host's Gateway. */
defineRoutes({
  STAR: { tier: ['universe', 'galaxy', 'star'], hosts: true },
  PROFILE: 'unscoped',
  AUTH_FACADE: 'worker',
});

export const AuthFacade = authFacadeFor(TIERS);

export default {
  fetch: meshTestFetch(TIERS),
};
