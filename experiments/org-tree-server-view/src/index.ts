/**
 * What the plane's in-memory view of the org tree buys a host, and what rebuilding it costs once
 * the tree lives in `Snapshots`. RESULTS.md has the question, the arms and the findings.
 *
 * One object holds one tree of n nodes three ways, plus app resources beside it:
 *
 * - `T_Nodes`, `T_Edges`, `T_Permissions`: today's tables, as `OrgTree.#createSchema` makes them.
 * - `S3`: a copy of `Snapshots` holding a row per node (`_OrgNode`), per edge (`_OrgEdge`, at its
 *   child) and per grant (`_OrgGrant`, at its node).
 * - `S1`: a copy of `Snapshots` holding one row per node, whose value folds in its parents and its
 *   grants.
 *
 * Both `S` tables carry `Snapshots`' two indexes, a partial index over the tree's current rows
 * (`_cur`), the app's resources (two `todo` rows per node), and a history of tree changes.
 *
 * Timing is the runtime's: every `run` and `ping` logs `{ probe, seq }` first, and scripts/logs.mjs
 * joins that line to the invocation's cpuTimeMs and wallTimeMs in Workers Logs.
 */
import { DurableObject } from 'cloudflare:workers';
import { diff, parse, preprocess, stringify } from '@lumenize/structured-clone';
import { Gen, makeModel, ROOT, type Model, type Tier } from './model';
import { addGrant, buildView, descendants, effective, emptyState, fingerprint, type State, type View } from './view';

const END = '9999-01-01T00:00:00.000Z';
const LOCATION_HINT = 'enam';
const TREE_TYPES = `('_OrgNode','_OrgEdge','_OrgGrant')`;

export const ARMS = {
  rebuild: ['tables', 's3written', 's3cur', 's1written', 's1cur'],
  perm: ['view', 's3sql', 's1sql'],
  subtree: ['view-root', 's3sql-root', 'view-mid', 's3sql-mid'],
  // What a host spends sending a tab the tree: the whole tree from memory, as `getState()` and
  // `#broadcastTree` do today, against a live query of node rows, read from SQL as any query's
  // first read is, or built from memory as a query answered by the tree's view would be.
  serve: ['first-memory', 'first-memrows', 'first-query-node', 'first-query-cur', 'change-memory', 'change-query'],
} as const;
type What = keyof typeof ARMS;

function schema(t: string) {
  return `
    CREATE TABLE IF NOT EXISTS ${t} (
      resourceId TEXT NOT NULL, nodeId TEXT NOT NULL, typeName TEXT NOT NULL, ontologyVersion TEXT NOT NULL,
      validFrom TEXT NOT NULL, validTo TEXT NOT NULL DEFAULT '${END}', recordedClaims TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)), value TEXT NOT NULL,
      PRIMARY KEY (resourceId, validFrom)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_${t}_node ON ${t}(nodeId, typeName) WHERE validTo = '${END}';
    CREATE INDEX IF NOT EXISTS idx_${t}_written ON ${t}(typeName, validFrom);`;
}

export class TreeDO extends DurableObject<Env> {
  #view: View | null = null;
  #targets: { perm: Array<{ node: string; sub: string }>; mid: string; ids: string; changed: Array<{ id: string; moment: string }> } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS T_Nodes (nodeId TEXT PRIMARY KEY, slug TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
        deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS T_Edges (parentNodeId TEXT NOT NULL, childNodeId TEXT NOT NULL,
        PRIMARY KEY (parentNodeId, childNodeId)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS idx_T_Edges_child ON T_Edges(childNodeId);
      CREATE TABLE IF NOT EXISTS T_Permissions (nodeId TEXT NOT NULL, sub TEXT NOT NULL,
        permission TEXT NOT NULL CHECK(permission IN ('admin', 'write', 'read')), PRIMARY KEY (nodeId, sub)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS idx_T_Permissions_sub ON T_Permissions(sub);
      ${schema('S3')}
      ${schema('S1')}
      CREATE INDEX IF NOT EXISTS idx_S3_cur ON S3(typeName, resourceId) WHERE typeName IN ${TREE_TYPES} AND validTo = '${END}';
      CREATE INDEX IF NOT EXISTS idx_S1_cur ON S1(typeName, resourceId) WHERE typeName = '_OrgNode' AND validTo = '${END}';
      CREATE INDEX IF NOT EXISTS idx_S3_parent ON S3(json_extract(value, '$.parent')) WHERE typeName = '_OrgEdge' AND validTo = '${END}';
    `);
  }

  get #sql() { return this.ctx.storage.sql; }

  // ─── Setup, in steps, so no one call nears the CPU limit ─────────────────────

  /** `tree` writes every arm's tree rows, `filler:<k>` a slice of the app's rows, `history` the changes. */
  setup(n: number, step: string) {
    const m = makeModel(n);
    const sql = this.#sql;
    let clock = Date.UTC(2026, 11, 1);
    const at = () => new Date(clock++).toISOString();
    const claims = (p: { sub: string; profileId: string }) => JSON.stringify({ sub: p.sub, profileId: p.profileId, access: { authScope: 'acme.crm.tenant1', scopeAdmin: false }, aud: 'acme.crm.tenant1' });
    const by = claims(m.people[0]!);
    const put = (t: string, id: string, node: string, type: string, vf: string, value: unknown, deleted = 0, who = by) =>
      sql.exec(`INSERT INTO ${t} (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, value) VALUES (?, ?, ?, 'platform', ?, '${END}', ?, ?, ?)`,
        id, node, type, vf, who, deleted, stringify(value));
    const close = (t: string, id: string, vf: string, until: string) =>
      sql.exec(`UPDATE ${t} SET validTo = ? WHERE resourceId = ? AND validFrom = ?`, until, id, vf);

    if (step === 'tree') {
      const parents = new Map<string, string[]>();
      for (const e of m.edges) (parents.get(e.child) ?? parents.set(e.child, []).get(e.child)!).push(e.parent);
      const grants = new Map<string, Record<string, Tier>>();
      for (const g of m.grants) (grants.get(g.node) ?? grants.set(g.node, {}).get(g.node)!)[g.sub] = g.tier;
      for (const id of m.order) {
        const nd = m.nodes.get(id)!;
        sql.exec('INSERT INTO T_Nodes (nodeId, slug, label, deleted) VALUES (?, ?, ?, 0)', id, nd.slug, nd.label);
        const vf = at();
        put('S3', id, id, '_OrgNode', vf, { slug: nd.slug, label: nd.label, deleted: false });
        put('S1', id, id, '_OrgNode', vf, { slug: nd.slug, label: nd.label, deleted: false, parents: parents.get(id) ?? [], grants: grants.get(id) ?? {} });
      }
      for (const e of m.edges) {
        sql.exec('INSERT INTO T_Edges (parentNodeId, childNodeId) VALUES (?, ?)', e.parent, e.child);
        put('S3', e.id, e.child, '_OrgEdge', at(), { parent: e.parent, child: e.child });
      }
      for (const g of m.grants) {
        sql.exec('INSERT INTO T_Permissions (nodeId, sub, permission) VALUES (?, ?, ?)', g.node, g.sub, g.tier);
        put('S3', g.id, g.node, '_OrgGrant', at(), { node: g.node, sub: g.sub, tier: g.tier });
      }
      this.ctx.storage.kv.put('clock', clock);
      return { nodes: m.order.length, edges: m.edges.length, grants: m.grants.length };
    }

    clock = this.ctx.storage.kv.get<number>('clock') ?? clock;
    if (step.startsWith('filler:')) {
      // Two `todo` rows per node, the k-th slice of them: the app's own resources, at random nodes.
      const [k, of] = step.slice(7).split('/').map(Number) as [number, number];
      const g = new Gen(n * 31 + k);
      const count = Math.ceil((2 * n) / of);
      for (let i = 0; i < count; i++) {
        const id = g.uuid(); const node = g.pick(m.order); const vf = at();
        const value = { title: `Todo ${k}-${i}`, done: g.rng() < 0.5, notes: 'x'.repeat(200) };
        put('S3', id, node, 'todo', vf, value);
        put('S1', id, node, 'todo', vf, value);
      }
      this.ctx.storage.kv.put('clock', clock);
      return { filler: count };
    }

    if (step === 'history') {
      // n changes, each a relabel or a grant's tier, the same in every arm. S3 rewrites the row the
      // change is about; S1 rewrites the node's one row, as a grant there lives in its value.
      const g = new Gen(n * 17);
      const s3vf = new Map<string, string>(); const s1vf = new Map<string, string>();
      for (const r of sql.exec(`SELECT resourceId, validFrom FROM S3 WHERE typeName IN ${TREE_TYPES}`)) s3vf.set(r.resourceId as string, r.validFrom as string);
      for (const r of sql.exec(`SELECT resourceId, validFrom FROM S1 WHERE typeName = '_OrgNode'`)) s1vf.set(r.resourceId as string, r.validFrom as string);
      const s1value = new Map<string, any>();
      for (const r of sql.exec(`SELECT resourceId, value FROM S1 WHERE typeName = '_OrgNode'`)) s1value.set(r.resourceId as string, parse(r.value as string));
      const labels = new Map([...m.nodes].map(([id, nd]) => [id, nd.label]));
      for (let i = 0; i < n; i++) {
        const vf = at();
        const who = claims(g.pick(m.people));
        if (g.rng() < 0.5) {
          const id = g.pick(m.order); const label = `Label ${i}`;
          labels.set(id, label);
          sql.exec('UPDATE T_Nodes SET label = ? WHERE nodeId = ?', label, id);
          const nd = m.nodes.get(id)!;
          close('S3', id, s3vf.get(id)!, vf); put('S3', id, id, '_OrgNode', vf, { slug: nd.slug, label, deleted: false }, 0, who); s3vf.set(id, vf);
          const v = s1value.get(id); v.label = label;
          close('S1', id, s1vf.get(id)!, vf); put('S1', id, id, '_OrgNode', vf, v, 0, who); s1vf.set(id, vf);
        } else {
          const gr = g.pick(m.grants); gr.tier = gr.tier === 'read' ? 'write' : 'read';
          sql.exec('UPDATE T_Permissions SET permission = ? WHERE nodeId = ? AND sub = ?', gr.tier, gr.node, gr.sub);
          close('S3', gr.id, s3vf.get(gr.id)!, vf); put('S3', gr.id, gr.node, '_OrgGrant', vf, { node: gr.node, sub: gr.sub, tier: gr.tier }, 0, who); s3vf.set(gr.id, vf);
          const v = s1value.get(gr.node); v.grants[gr.sub] = gr.tier;
          close('S1', gr.node, s1vf.get(gr.node)!, vf); put('S1', gr.node, gr.node, '_OrgNode', vf, v, 0, who); s1vf.set(gr.node, vf);
        }
      }
      this.ctx.storage.kv.put('clock', clock);
      const count = (q: string) => this.#sql.exec(q).one().c as number;
      return {
        s3Rows: count('SELECT count(*) AS c FROM S3'), s1Rows: count('SELECT count(*) AS c FROM S1'),
        s3TreeVersions: count(`SELECT count(*) AS c FROM S3 WHERE typeName IN ${TREE_TYPES}`),
        s1TreeVersions: count(`SELECT count(*) AS c FROM S1 WHERE typeName = '_OrgNode'`),
        dbBytes: this.ctx.storage.sql.databaseSize,
      };
    }
    throw new Error(`unknown step ${step}`);
  }

  // ─── The arms ────────────────────────────────────────────────────────────────

  #rebuild(arm: string): State {
    const sql = this.#sql;
    const s = emptyState();
    if (arm === 'tables') {
      for (const r of sql.exec('SELECT nodeId, slug, label, deleted FROM T_Nodes')) s.nodes.set(r.nodeId as string, { slug: r.slug as string, label: r.label as string, deleted: Boolean(r.deleted) });
      for (const r of sql.exec('SELECT parentNodeId, childNodeId FROM T_Edges')) s.edges.add(`${r.parentNodeId}:${r.childNodeId}`);
      for (const r of sql.exec('SELECT nodeId, sub, permission FROM T_Permissions')) addGrant(s, r.nodeId as string, r.sub as string, r.permission as Tier);
      return s;
    }
    const table = arm.startsWith('s3') ? 'S3' : 'S1';
    const read = (type: string) => arm.endsWith('written')
      ? sql.exec(`SELECT resourceId, value FROM ${table} INDEXED BY idx_${table}_written WHERE typeName = ? AND validTo = '${END}'`, type)
      : table === 'S3'
        ? sql.exec(`SELECT resourceId, value FROM S3 INDEXED BY idx_S3_cur WHERE typeName IN ${TREE_TYPES} AND validTo = '${END}' AND typeName = ?`, type)
        // A partial index serves only a statement whose WHERE spells its condition, so the type is a literal here.
        : sql.exec(`SELECT resourceId, value FROM S1 INDEXED BY idx_S1_cur WHERE typeName = '_OrgNode' AND validTo = '${END}' AND ? = '_OrgNode'`, type);
    if (table === 'S1') {
      for (const r of read('_OrgNode')) {
        const v = parse(r.value as string); const id = r.resourceId as string;
        s.nodes.set(id, { slug: v.slug, label: v.label, deleted: v.deleted });
        for (const p of v.parents) s.edges.add(`${p}:${id}`);
        for (const [sub, tier] of Object.entries(v.grants as Record<string, Tier>)) addGrant(s, id, sub, tier);
      }
      return s;
    }
    for (const r of read('_OrgNode')) { const v = parse(r.value as string); s.nodes.set(r.resourceId as string, { slug: v.slug, label: v.label, deleted: v.deleted }); }
    for (const r of read('_OrgEdge')) { const v = parse(r.value as string); s.edges.add(`${v.parent}:${v.child}`); }
    for (const r of read('_OrgGrant')) { const v = parse(r.value as string); addGrant(s, v.node, v.sub, v.tier); }
    return s;
  }

  #prepare(n: number) {
    if (!this.#view) this.#view = buildView(this.#rebuild('tables'));
    if (!this.#targets) {
      const m: Model = makeModel(n);
      const g = new Gen(n * 7);
      const deep = m.order.filter((id) => m.nodes.get(id)!.depth >= 4);
      const perm: Array<{ node: string; sub: string }> = [];
      for (let i = 0; i < 64; i++) {
        const node = g.pick(deep);
        // Half a person granted at an ancestor, half anyone, most of whom the walk denies at the root.
        const ancestors = [...this.#ancestorsOf(node)];
        const granted = m.grants.filter((gr) => ancestors.includes(gr.node));
        perm.push({ node, sub: i % 2 === 0 && granted.length ? g.pick(granted).sub : g.pick(m.people).sub });
      }
      let mid = ''; let most = -1;
      for (const id of m.order) if (m.nodes.get(id)!.depth === 1) { const k = descendants(this.#view, id).size; if (k > most) { most = k; mid = id; } }
      const ids = JSON.stringify([...this.#view.state.nodes.keys()]);
      // Node rows with a version before their current one, so a change's patch can be cut from it.
      const changed = this.#sql.exec(`SELECT resourceId, max(validFrom) AS moment FROM S1 WHERE typeName = '_OrgNode'
        GROUP BY resourceId HAVING count(*) >= 2 LIMIT 64`).toArray().map((r) => ({ id: r.resourceId as string, moment: r.moment as string }));
      this.#targets = { perm, mid, ids, changed };
    }
    return { view: this.#view, targets: this.#targets };
  }

  #ancestorsOf(node: string): Set<string> {
    const out = new Set<string>([node]); const q = [node];
    while (q.length) for (const p of this.#view!.parentsByChild.get(q.pop()!) ?? []) if (!out.has(p)) { out.add(p); q.push(p); }
    return out;
  }

  #permSql(arm: string, sub: string, node: string): Tier | null {
    const sql = this.#sql; const RANK = { read: 1, write: 2, admin: 3 };
    let best: Tier | null = null; const seen = new Set<string>(); const q = [node];
    while (q.length) {
      const cur = q.pop()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      let parents: string[];
      if (arm === 's1sql') {
        const v = parse(sql.exec('SELECT value FROM S1 WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1', cur).one().value as string);
        const tier = v.grants[sub] as Tier | undefined;
        if (tier && (!best || RANK[tier] > RANK[best])) best = tier;
        parents = v.parents;
      } else {
        for (const r of sql.exec(`SELECT json_extract(value, '$.tier') AS tier FROM S3 INDEXED BY idx_S3_node WHERE nodeId = ? AND typeName = '_OrgGrant' AND validTo = '${END}' AND json_extract(value, '$.sub') = ?`, cur, sub)) {
          const tier = r.tier as Tier;
          if (!best || RANK[tier] > RANK[best]) best = tier;
        }
        parents = sql.exec(`SELECT json_extract(value, '$.parent') AS p FROM S3 INDEXED BY idx_S3_node WHERE nodeId = ? AND typeName = '_OrgEdge' AND validTo = '${END}'`, cur).toArray().map((r) => r.p as string);
      }
      if (best === 'admin') return best;
      for (const p of parents) if (!seen.has(p)) q.push(p);
    }
    return best;
  }

  #subtreeSql(node: string): number {
    return this.#sql.exec(`
      WITH RECURSIVE sub(id) AS (
        SELECT ?
        UNION
        SELECT json_extract(e.value, '$.child') FROM sub JOIN S3 e INDEXED BY idx_S3_parent
          ON json_extract(e.value, '$.parent') = sub.id AND e.typeName = '_OrgEdge' AND e.validTo = '${END}'
      )
      SELECT count(*) - 1 AS c FROM sub`, node).one().c as number;
  }

  /** One send of the tree to one tab, encoded as Mesh puts it on the wire; answers the bytes. */
  #serve(arm: string, view: View, targets: NonNullable<TreeDO['_t']>, i: number): number {
    const sql = this.#sql;
    const meta = (r: Record<string, SqlStorageValue>) => ({
      nodeId: r.nodeId, typeName: r.typeName, ontologyVersion: r.ontologyVersion, validFrom: r.validFrom,
      validTo: r.validTo, recordedClaims: JSON.parse(r.recordedClaims as string), deleted: Boolean(r.deleted),
    });
    if (arm === 'first-memory' || arm === 'change-memory') {
      // `getState()` copies the cached state, and Mesh encodes the push that carries it.
      return stringify({ value: structuredClone(view.state) }).length;
    }
    if (arm === 'first-memrows') {
      // The same rows a query of `_OrgNode` would answer, built from the view instead of read.
      const parents = view.parentsByChild;
      const snapshots = [...view.state.nodes].map(([id, n]) => ({
        resourceId: id,
        value: { slug: n.slug, label: n.label, deleted: n.deleted, parents: [...(parents.get(id) ?? [])], grants: Object.fromEntries(view.state.permissions.get(id) ?? []) },
        meta: { nodeId: id, typeName: '_OrgNode', ontologyVersion: 'platform', validFrom: '2026-12-01T00:00:00.000Z', validTo: END, recordedClaims: { sub: 'x', profileId: 'y' }, deleted: false },
      }));
      return stringify({ moment: '2026-12-01T00:00:00.000Z', snapshots }).length;
    }
    if (arm === 'first-query-node' || arm === 'first-query-cur') {
      // A query's first read: the subtree bound as one JSON array, as `#readPage` binds it, each row
      // parsed as `snapshotOfRow` parses it, and the page encoded.
      const rows = arm === 'first-query-node'
        ? sql.exec(`SELECT resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, value
            FROM S1 INDEXED BY idx_S1_node WHERE nodeId IN (SELECT value FROM json_each(?)) AND typeName = '_OrgNode' AND validTo = '${END}'`, targets.ids)
        : sql.exec(`SELECT resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, value
            FROM S1 INDEXED BY idx_S1_cur WHERE typeName = '_OrgNode' AND validTo = '${END}'`);
      const snapshots = [];
      for (const r of rows) snapshots.push({ resourceId: r.resourceId, value: parse(r.value as string), meta: meta(r) });
      return stringify({ moment: '2026-12-01T00:00:00.000Z', snapshots }).length;
    }
    // change-query: one node row changed, so the push is that row's patch, cut from the version
    // before, as `#changes` reads both versions by key and `diff`s their encodings.
    const { id, moment } = targets.changed[i % targets.changed.length]!;
    const both = sql.exec(`SELECT nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, value
      FROM S1 WHERE resourceId = ? AND (validFrom = ? OR validTo = ?)`, id, moment, moment).toArray();
    const after = both.find((r) => r.validFrom === moment)!; const before = both.find((r) => r.validTo === moment)!;
    const snap = (r: Record<string, SqlStorageValue>) => ({ value: parse(r.value as string), meta: meta(r) });
    const d = diff(preprocess(snap(before)), preprocess(snap(after)));
    const patch = d.kind === 'patches' ? d.patches : snap(after);
    return stringify({ moment, pushes: { q: { previousMoment: before.validFrom, patch: { [id]: patch }, previousValidFrom: { [id]: before.validFrom } } }, resources: {} }).length;
  }

  /** Type handle for `#serve`'s targets. */
  declare _t: { perm: Array<{ node: string; sub: string }>; mid: string; ids: string; changed: Array<{ id: string; moment: string }> } | null;

  /** Every arm that should agree, agreeing. */
  verify(n: number) {
    const { view, targets } = this.#prepare(n);
    const out: Record<string, unknown> = {};
    const want = fingerprint(view.state);
    for (const arm of ARMS.rebuild) out[`rebuild/${arm}`] = fingerprint(this.#rebuild(arm)) === want;
    for (const arm of ['s3sql', 's1sql']) out[`perm/${arm}`] = targets.perm.every(({ node, sub }) => this.#permSql(arm, sub, node) === effective(view, sub, node));
    out['perm/granted'] = targets.perm.filter(({ node, sub }) => effective(view, sub, node) !== null).length;
    out['subtree/root'] = this.#subtreeSql(ROOT) === descendants(view, ROOT).size;
    out['subtree/mid'] = this.#subtreeSql(targets.mid) === descendants(view, targets.mid).size;
    out.rootSize = descendants(view, ROOT).size;
    out.midSize = descendants(view, targets.mid).size;
    out.serveNodeRows = this.#serve('first-query-node', view, targets, 0) > 0 && this.#serve('first-query-cur', view, targets, 0) === this.#serve('first-query-node', view, targets, 0);
    out.changedRows = targets.changed.length;
    out.bytes = Object.fromEntries(ARMS.serve.map((arm) => [arm, this.#serve(arm, view, targets, 0)]));
    return out;
  }

  run(what: What, arm: string, reps: number, seq: number, n: number) {
    console.log(JSON.stringify({ probe: 'run', seq }));
    if (!(ARMS[what] as readonly string[]).includes(arm)) throw new Error(`unknown arm ${what}/${arm}`);
    let check = 0;
    if (what === 'rebuild') {
      for (let i = 0; i < reps; i++) check += buildView(this.#rebuild(arm)).parentsByChild.size;
      return { reps, check };
    }
    const { view, targets } = this.#prepare(n);
    if (what === 'serve') {
      for (let i = 0; i < reps; i++) check += this.#serve(arm, view, targets, i);
      return { reps, check };
    }
    if (what === 'perm') {
      for (let i = 0; i < reps; i++) {
        const { node, sub } = targets.perm[i % targets.perm.length]!;
        check += (arm === 'view' ? effective(view, sub, node) : this.#permSql(arm, sub, node)) ? 1 : 0;
      }
      return { reps, check };
    }
    const target = arm.endsWith('root') ? ROOT : targets.mid;
    for (let i = 0; i < reps; i++) check += arm.startsWith('view') ? descendants(view, target).size : this.#subtreeSql(target);
    return { reps, check };
  }

  ping(seq: number, n: number) {
    console.log(JSON.stringify({ probe: 'ping', seq }));
    if (n) this.#prepare(n);
    return {};
  }

  /** Rows written by each tree change in each arm, from the cursor. Run once, last: it adds rows. */
  writes(n: number) {
    const m = makeModel(n);
    const g = new Gen(n * 101);
    const sql = this.#sql;
    let clock = (this.ctx.storage.kv.get<number>('clock') ?? Date.UTC(2026, 11, 3)) + 1000;
    const at = () => new Date(clock++).toISOString();
    const by = JSON.stringify({ sub: m.people[1]!.sub, profileId: m.people[1]!.profileId });
    const w = (q: string, ...b: unknown[]) => sql.exec(q, ...b).rowsWritten;
    const ins = (t: string, id: string, node: string, type: string, vf: string, value: unknown, deleted = 0) =>
      w(`INSERT INTO ${t} (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, value) VALUES (?, ?, ?, 'platform', ?, '${END}', ?, ?, ?)`, id, node, type, vf, by, deleted, stringify(value));
    const cur = (t: string, id: string) => sql.exec(`SELECT validFrom, value FROM ${t} WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`, id).one();
    const bump = (t: string, id: string, change: (v: any) => void, deleted = 0) => {
      const c = cur(t, id); const v = parse(c.value as string); change(v); const vf = at();
      return w(`UPDATE ${t} SET validTo = ? WHERE resourceId = ? AND validFrom = ?`, vf, id, c.validFrom) + ins(t, id, id, '_OrgNode', vf, v, deleted);
    };
    const parent = g.pick(m.order.filter((id) => m.nodes.get(id)!.depth === 3));
    const other = g.pick(m.order.filter((id) => m.nodes.get(id)!.depth === 2));
    const sub = m.people[2]!.sub;
    const out: Record<string, Record<string, number>> = { tables: {}, S3: {}, S1: {} };

    // createNode, with no grant
    const node = g.uuid(); const edgeId = g.uuid(); let vf = at();
    out.tables!.createNode = w('INSERT INTO T_Nodes (nodeId, slug, label, deleted) VALUES (?, ?, ?, 0)', node, 'groceries', 'Groceries')
      + w('INSERT INTO T_Edges (parentNodeId, childNodeId) VALUES (?, ?)', parent, node);
    out.S3!.createNode = ins('S3', node, node, '_OrgNode', vf, { slug: 'groceries', label: 'Groceries', deleted: false })
      + ins('S3', edgeId, node, '_OrgEdge', vf, { parent, child: node });
    out.S1!.createNode = ins('S1', node, node, '_OrgNode', vf, { slug: 'groceries', label: 'Groceries', deleted: false, parents: [parent], grants: {} });

    // setPermission, a grant the node did not have
    const grantId = g.uuid(); vf = at();
    out.tables!['setPermission (new)'] = w('INSERT INTO T_Permissions (nodeId, sub, permission) VALUES (?, ?, ?) ON CONFLICT(nodeId, sub) DO UPDATE SET permission = excluded.permission', node, sub, 'read');
    out.S3!['setPermission (new)'] = ins('S3', grantId, node, '_OrgGrant', vf, { node, sub, tier: 'read' });
    out.S1!['setPermission (new)'] = bump('S1', node, (v) => { v.grants[sub] = 'read'; });

    // setPermission, a new tier for that grant
    out.tables!['setPermission (tier)'] = w('INSERT INTO T_Permissions (nodeId, sub, permission) VALUES (?, ?, ?) ON CONFLICT(nodeId, sub) DO UPDATE SET permission = excluded.permission', node, sub, 'write');
    { const c = cur('S3', grantId); vf = at();
      out.S3!['setPermission (tier)'] = w('UPDATE S3 SET validTo = ? WHERE resourceId = ? AND validFrom = ?', vf, grantId, c.validFrom)
        + ins('S3', grantId, node, '_OrgGrant', vf, { node, sub, tier: 'write' }); }
    out.S1!['setPermission (tier)'] = bump('S1', node, (v) => { v.grants[sub] = 'write'; });

    // relabelNode
    out.tables!.relabelNode = w('UPDATE T_Nodes SET label = ? WHERE nodeId = ?', 'Weekly', node);
    { const c = cur('S3', node); vf = at();
      out.S3!.relabelNode = w('UPDATE S3 SET validTo = ? WHERE resourceId = ? AND validFrom = ?', vf, node, c.validFrom)
        + ins('S3', node, node, '_OrgNode', vf, { slug: 'groceries', label: 'Weekly', deleted: false }); }
    out.S1!.relabelNode = bump('S1', node, (v) => { v.label = 'Weekly'; });

    // reparentNode: the old edge goes, a new one comes
    out.tables!.reparentNode = w('DELETE FROM T_Edges WHERE parentNodeId = ? AND childNodeId = ?', parent, node)
      + w('INSERT INTO T_Edges (parentNodeId, childNodeId) VALUES (?, ?)', other, node);
    { const c = cur('S3', edgeId); vf = at();
      out.S3!.reparentNode = w('UPDATE S3 SET validTo = ? WHERE resourceId = ? AND validFrom = ?', vf, edgeId, c.validFrom)
        + ins('S3', edgeId, node, '_OrgEdge', vf, { parent, child: node }, 1)
        + ins('S3', g.uuid(), node, '_OrgEdge', vf, { parent: other, child: node }); }
    out.S1!.reparentNode = bump('S1', node, (v) => { v.parents = [other]; });

    // revokePermission
    out.tables!.revokePermission = w('DELETE FROM T_Permissions WHERE nodeId = ? AND sub = ?', node, sub);
    { const c = cur('S3', grantId); vf = at();
      out.S3!.revokePermission = w('UPDATE S3 SET validTo = ? WHERE resourceId = ? AND validFrom = ?', vf, grantId, c.validFrom)
        + ins('S3', grantId, node, '_OrgGrant', vf, { node, sub, tier: 'write' }, 1); }
    out.S1!.revokePermission = bump('S1', node, (v) => { delete v.grants[sub]; });
    return out;
  }

  /** Ends this instance, so the next call starts with nothing in memory and SQLite's page cache empty. */
  abort() { this.ctx.abort(); }

  async colo() {
    const text = await (await fetch('https://cloudflare.com/cdn-cgi/trace')).text();
    return { colo: /colo=(\w+)/.exec(text)?.[1] ?? '?' };
  }

  wipe() { this.ctx.storage.deleteAll(); return {}; }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.BENCH_TOKEN || request.headers.get('x-bench-token') !== env.BENCH_TOKEN) return new Response('Unauthorized', { status: 401 });
    const url = new URL(request.url);
    const [, route, instance] = url.pathname.split('/');
    if (route !== 'op' || !instance) return new Response('Not Found', { status: 404 });
    const q = url.searchParams;
    const num = (k: string) => Number(q.get(k) ?? 0);
    const stub = env.TREE.getByName(instance, { locationHint: LOCATION_HINT });
    const t0 = Date.now();
    let out: object;
    try {
      switch (q.get('op')) {
        case 'setup': out = await stub.setup(num('n'), q.get('step')!); break;
        case 'verify': out = await stub.verify(num('n')); break;
        case 'run': out = await stub.run(q.get('what') as What, q.get('arm')!, num('reps'), num('seq'), num('n')); break;
        case 'ping': out = await stub.ping(num('seq'), num('n')); break;
        case 'writes': out = await stub.writes(num('n')); break;
        case 'abort': try { await stub.abort(); } catch { /* the abort ends the call it came in on */ } out = {}; break;
        case 'colo': out = await stub.colo(); break;
        case 'wipe': out = await stub.wipe(); break;
        default: return new Response('unknown op', { status: 400 });
      }
    } catch (e) {
      return new Response(e instanceof Error ? `${e.name}: ${e.message}` : String(e), { status: 500 });
    }
    return Response.json({ ...out, workerMs: Date.now() - t0, workerColo: (request.cf as { colo?: string } | undefined)?.colo });
  },
};
