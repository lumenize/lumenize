/**
 * What a tab is sent for the org tree, and what it costs the tab to build a tree it can crawl, in
 * each of four shapes. Pure Node: every byte is `stringify` from @lumenize/structured-clone, the
 * encoding Mesh puts on the wire, and every patch is its `diff`. RESULTS.md has the findings.
 *
 *   npx tsx experiments/org-tree-client-shape/scripts/sizes.ts            # all sizes
 *   NS=1000 npx tsx experiments/org-tree-client-shape/scripts/sizes.ts    # one size
 *
 * The shapes:
 *   T      today: the whole `OrgTreeState` on every change, its Maps in primary-key order, as
 *          `#buildState` reads them back
 *   Tdiff  fast-follow Item 14: a `diff` of `OrgTreeState`, the Maps in creation order (the order
 *          column that item considers), so a new node appends
 *   Q3     three live queries, `_OrgNode`, `_OrgEdge`, `_OrgGrant`, each row a snapshot with the
 *          `meta` every resource carries, pushed as the query upgrade's DI14 patch
 *   Q1     one live query, `_OrgNode`, whose value folds in the node's parents and its grants
 */
import { deflateRawSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { stringify, parse, preprocess, postprocess, diff, applyMergePatch } from '@lumenize/structured-clone';
import { buildOrgTreeView, makeEdgeKey } from '../../../packages/resources/src/org-ops';
import type { OrgTreeState, PermissionTier, EdgeKey } from '../../../packages/resources/src/org-ops';

const END = '9999-01-01T00:00:00.000Z';
const ROOT = '00000000-0000-4000-8000-000000000000';
const TREE_VERSION = 'platform'; // DI4's fixed ontologyVersion for a tree row

// ─── A seeded generator, so every run builds the same trees ──────────────────

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(1);
const hex = (n: number) => Array.from({ length: n }, () => Math.floor(rng() * 16).toString(16)).join('');
const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(rng() * 4)]}${hex(3)}-${hex(12)}`;
const pick = <T>(a: T[]) => a[Math.floor(rng() * a.length)]!;

// ─── The model every shape is built from ─────────────────────────────────────

interface Person { sub: string; profileId: string }
interface NodeM { id: string; slug: string; label: string; deleted: boolean; depth: number; validFrom: string; by: Person }
interface EdgeM { id: string; parent: string; child: string; validFrom: string; by: Person }
interface GrantM { id: string; node: string; sub: string; tier: PermissionTier; validFrom: string; by: Person }
interface Model { order: string[]; nodes: Map<string, NodeM>; edges: Map<string, EdgeM>; grants: Map<string, GrantM>; people: Person[]; clock: number }

const moment = (m: Model) => new Date(Date.UTC(2026, 11, 2) + m.clock++).toISOString();

/**
 * A tree of `n` nodes shaped like a multi-user app: a node per person under the root, granting
 * them `admin`; the rest under any node up to six deep; one in twenty with a second parent created
 * before it, so no cycle; and three in ten carrying a grant to a random person.
 */
function makeModel(n: number): Model {
  rng = mulberry32(n);
  const m: Model = { order: [], nodes: new Map(), edges: new Map(), grants: new Map(), people: [], clock: 0 };
  const people = Math.max(3, Math.round(n / 10));
  for (let i = 0; i < people; i++) m.people.push({ sub: uuid(), profileId: uuid() });
  const owner = m.people[0]!;
  const addNode = (id: string, slug: string, label: string, depth: number, by: Person) => {
    m.nodes.set(id, { id, slug, label, deleted: false, depth, validFrom: moment(m), by });
    m.order.push(id);
  };
  const addEdge = (parent: string, child: string, by: Person) => {
    const id = uuid();
    m.edges.set(id, { id, parent, child, validFrom: moment(m), by });
  };
  const addGrant = (node: string, sub: string, tier: PermissionTier, by: Person) => {
    const id = uuid();
    m.grants.set(id, { id, node, sub, tier, validFrom: moment(m), by });
  };
  addNode(ROOT, 'root', 'Root', 0, owner);
  addGrant(ROOT, owner.sub, 'admin', owner);
  for (const [i, p] of m.people.entries()) {
    if (m.order.length >= n) break;
    const id = uuid();
    addNode(id, `user-${i}`, `User ${i}`, 1, owner);
    addEdge(ROOT, id, owner);
    addGrant(id, p.sub, 'admin', owner);
  }
  while (m.order.length < n) {
    const candidates = m.order.slice(1).filter((id) => m.nodes.get(id)!.depth < 6);
    const parent = m.nodes.get(pick(candidates))!;
    const id = uuid();
    const by = pick(m.people);
    addNode(id, `n${m.order.length}`, `Node ${m.order.length}`, parent.depth + 1, by);
    addEdge(parent.id, id, by);
    if (rng() < 0.05) {
      const earlier = pick(m.order.slice(1, m.order.length - 1));
      if (earlier && earlier !== parent.id) addEdge(earlier, id, by);
    }
    if (rng() < 0.3) addGrant(id, pick(m.people).sub, pick(['read', 'write', 'write', 'admin'] as PermissionTier[]), by);
  }
  return m;
}

const clone = (m: Model): Model => ({
  order: [...m.order],
  nodes: new Map([...m.nodes].map(([k, v]) => [k, { ...v }])),
  edges: new Map(m.edges),
  grants: new Map([...m.grants].map(([k, v]) => [k, { ...v }])),
  people: m.people,
  clock: m.clock,
});

// ─── The shapes ──────────────────────────────────────────────────────────────

function toState(m: Model, order: 'pk' | 'creation'): OrgTreeState {
  const ids = order === 'pk' ? [...m.order].sort() : m.order;
  const nodes = new Map(ids.map((id) => {
    const n = m.nodes.get(id)!;
    return [id, { slug: n.slug, label: n.label, deleted: n.deleted }];
  }));
  const edgeList = [...m.edges.values()];
  if (order === 'pk') edgeList.sort((a, b) => (a.parent + a.child < b.parent + b.child ? -1 : 1));
  const edges = new Set<EdgeKey>(edgeList.map((e) => makeEdgeKey(e.parent, e.child)));
  const grantList = [...m.grants.values()];
  if (order === 'pk') grantList.sort((a, b) => (a.node + a.sub < b.node + b.sub ? -1 : 1));
  const permissions = new Map<string, Map<string, PermissionTier>>();
  for (const g of grantList) {
    let at = permissions.get(g.node);
    if (!at) permissions.set(g.node, at = new Map());
    at.set(g.sub, g.tier);
  }
  return { nodes, edges, permissions };
}

const meta = (nodeId: string, typeName: string, validFrom: string, by: Person, deleted = false) => ({
  nodeId, typeName, ontologyVersion: TREE_VERSION, validFrom, validTo: END,
  recordedClaims: { sub: by.sub, profileId: by.profileId }, deleted,
});

type Snap = { value: unknown; meta: ReturnType<typeof meta> };

function q3Rows(m: Model): Record<'_OrgNode' | '_OrgEdge' | '_OrgGrant', Map<string, Snap>> {
  const node = new Map<string, Snap>();
  for (const n of m.nodes.values()) {
    node.set(n.id, { value: { slug: n.slug, label: n.label, deleted: n.deleted }, meta: meta(n.id, '_OrgNode', n.validFrom, n.by) });
  }
  const edge = new Map<string, Snap>();
  for (const e of m.edges.values()) edge.set(e.id, { value: { parent: e.parent, child: e.child }, meta: meta(e.child, '_OrgEdge', e.validFrom, e.by) });
  const grant = new Map<string, Snap>();
  for (const g of m.grants.values()) grant.set(g.id, { value: { node: g.node, sub: g.sub, tier: g.tier }, meta: meta(g.node, '_OrgGrant', g.validFrom, g.by) });
  return { _OrgNode: node, _OrgEdge: edge, _OrgGrant: grant };
}

/** One row per node, whose value holds its parents and its grants (Q1). Its version is its last
 *  write, whichever of those changed. */
function q1Rows(m: Model): Map<string, Snap> {
  const parents = new Map<string, string[]>();
  for (const e of m.edges.values()) (parents.get(e.child) ?? parents.set(e.child, []).get(e.child)!).push(e.parent);
  const grants = new Map<string, Record<string, PermissionTier>>();
  for (const g of m.grants.values()) (grants.get(g.node) ?? grants.set(g.node, {}).get(g.node)!)[g.sub] = g.tier;
  const rows = new Map<string, Snap>();
  for (const n of m.nodes.values()) {
    let validFrom = n.validFrom; let by = n.by;
    for (const e of m.edges.values()) if (e.child === n.id && e.validFrom > validFrom) { validFrom = e.validFrom; by = e.by; }
    for (const g of m.grants.values()) if (g.node === n.id && g.validFrom > validFrom) { validFrom = g.validFrom; by = g.by; }
    rows.set(n.id, {
      value: { slug: n.slug, label: n.label, deleted: n.deleted, parents: parents.get(n.id) ?? [], grants: grants.get(n.id) ?? {} },
      meta: meta(n.id, '_OrgNode', validFrom, by),
    });
  }
  return rows;
}

// ─── Bytes ───────────────────────────────────────────────────────────────────

const bytes = (v: unknown) => {
  const s = stringify(v);
  return { raw: Buffer.byteLength(s), deflate: deflateRawSync(s).length };
};

const page = (rows: Map<string, Snap>) => ({
  moment: '2026-12-02T15:00:00.000Z',
  snapshots: [...rows].map(([resourceId, s]) => ({ resourceId, ...s })),
});

/** The push a live query is sent for a change: each row that entered whole, each that changed as
 *  `diff`'s patches over its snapshot's encoding, and `null` for one that left. */
function queryPatch(before: Map<string, Snap>, after: Map<string, Snap>) {
  const patch: Record<string, unknown> = {};
  const previousValidFrom: Record<string, string> = {};
  for (const [id, a] of after) {
    const b = before.get(id);
    if (!b) { patch[id] = a; continue; }
    const d = diff(preprocess(b), preprocess(a));
    if (d.kind === 'same') continue;
    patch[id] = d.kind === 'full' ? a : d.patches;
    if (d.kind !== 'full') previousValidFrom[id] = b.meta.validFrom;
  }
  for (const id of before.keys()) if (!after.has(id)) patch[id] = null;
  return Object.keys(patch).length === 0 ? null : { previousMoment: '2026-12-02T14:00:00.000Z', patch, previousValidFrom };
}

function message(pushes: Record<string, unknown>) {
  return { moment: '2026-12-02T15:04:05.123Z', pushes, resources: {} };
}

// ─── The changes ─────────────────────────────────────────────────────────────

type Change = { name: string; apply: (m: Model) => void };

function changes(base: Model): Change[] {
  rng = mulberry32(base.order.length + 7);
  const leaves = base.order.filter((id) => base.nodes.get(id)!.depth >= 3);
  const someNode = pick(leaves);
  const granted = pick([...base.grants.values()].filter((g) => g.node !== ROOT));
  const singleParent = pick([...base.edges.values()].filter((e) => e.parent !== ROOT));
  const newParent = pick(base.order.filter((id) => base.nodes.get(id)!.depth === 2 && id !== singleParent.parent));
  const actor = base.people[1]!;
  return [
    { name: 'createNode', apply: (m) => {
      const id = uuid(); const v = moment(m);
      m.nodes.set(id, { id, slug: 'groceries', label: 'Groceries', deleted: false, depth: 4, validFrom: v, by: actor }); m.order.push(id);
      const e = uuid(); m.edges.set(e, { id: e, parent: someNode, child: id, validFrom: v, by: actor });
    } },
    { name: 'relabelNode', apply: (m) => { const n = m.nodes.get(someNode)!; n.label = 'Weekly groceries'; n.validFrom = moment(m); n.by = actor; } },
    { name: 'setPermission (new)', apply: (m) => {
      const id = uuid(); m.grants.set(id, { id, node: someNode, sub: base.people[2]!.sub, tier: 'read', validFrom: moment(m), by: actor });
    } },
    { name: 'setPermission (tier)', apply: (m) => { const g = m.grants.get(granted.id)!; g.tier = g.tier === 'read' ? 'write' : 'read'; g.validFrom = moment(m); g.by = actor; } },
    { name: 'revokePermission', apply: (m) => { m.grants.delete(granted.id); m.clock++; } },
    { name: 'addEdge (second parent)', apply: (m) => {
      const id = uuid(); m.edges.set(id, { id, parent: newParent, child: someNode, validFrom: moment(m), by: actor });
    } },
    { name: 'reparentNode', apply: (m) => {
      m.edges.delete(singleParent.id);
      const id = uuid(); m.edges.set(id, { id, parent: newParent, child: singleParent.child, validFrom: moment(m), by: actor });
    } },
    { name: 'deleteNode', apply: (m) => { const n = m.nodes.get(someNode)!; n.deleted = true; n.validFrom = moment(m); n.by = actor; } },
  ];
}

// ─── Building a tree a tab can crawl ─────────────────────────────────────────

function median(f: () => void, runs = 9): number {
  const t: number[] = [];
  for (let i = 0; i < runs; i++) { const s = performance.now(); f(); t.push(performance.now() - s); }
  return t.sort((a, b) => a - b)[Math.floor(runs / 2)]!;
}

function buildFromQ3(pages: Record<string, string>): void {
  const nodes = new Map(); const edges = new Set<EdgeKey>(); const permissions = new Map<string, Map<string, PermissionTier>>();
  for (const s of parse(pages._OrgNode!).snapshots) nodes.set(s.resourceId, { slug: s.value.slug, label: s.value.label, deleted: s.value.deleted });
  for (const s of parse(pages._OrgEdge!).snapshots) edges.add(makeEdgeKey(s.value.parent, s.value.child));
  for (const s of parse(pages._OrgGrant!).snapshots) {
    let at = permissions.get(s.value.node); if (!at) permissions.set(s.value.node, at = new Map()); at.set(s.value.sub, s.value.tier);
  }
  buildOrgTreeView({ nodes, edges, permissions });
}

function buildFromQ1(text: string): void {
  const nodes = new Map(); const edges = new Set<EdgeKey>(); const permissions = new Map<string, Map<string, PermissionTier>>();
  for (const s of parse(text).snapshots) {
    nodes.set(s.resourceId, { slug: s.value.slug, label: s.value.label, deleted: s.value.deleted });
    for (const p of s.value.parents) edges.add(makeEdgeKey(p, s.resourceId));
    const g = Object.entries(s.value.grants as Record<string, PermissionTier>);
    if (g.length) permissions.set(s.resourceId, new Map(g));
  }
  buildOrgTreeView({ nodes, edges, permissions });
}

/**
 * What a tab spends applying one Q1 push to a tree it already holds: each patched node's snapshot
 * patched, its parents and grants put back into the maps, and the view's two indexes moved for
 * that node alone. Today's tab rebuilds the whole view from the whole tree instead.
 */
function q1Incremental(rows: Map<string, Snap>, push: { patch: Record<string, unknown> }) {
  const view = { parentsByChild: new Map<string, Set<string>>(), childrenByParent: new Map<string, Set<string>>() };
  const grants = new Map<string, Record<string, PermissionTier>>();
  for (const [id, s] of rows) {
    const v = s.value as { parents: string[]; grants: Record<string, PermissionTier> };
    view.parentsByChild.set(id, new Set(v.parents));
    for (const p of v.parents) (view.childrenByParent.get(p) ?? view.childrenByParent.set(p, new Set()).get(p)!).add(id);
    grants.set(id, v.grants);
  }
  const text = stringify(push);
  return median(() => {
    const { patch } = parse(text) as { patch: Record<string, unknown> };
    for (const [id, p] of Object.entries(patch)) {
      const before = rows.get(id);
      const after = p === null ? null
        : Array.isArray(p) ? postprocess(p.reduce((t, q) => applyMergePatch(t, q), preprocess(before)))
        : p as Snap;
      for (const old of view.parentsByChild.get(id) ?? []) view.childrenByParent.get(old)?.delete(id);
      if (!after) { view.parentsByChild.delete(id); grants.delete(id); continue; }
      const v = (after as Snap).value as { parents: string[]; grants: Record<string, PermissionTier> };
      view.parentsByChild.set(id, new Set(v.parents));
      for (const q of v.parents) (view.childrenByParent.get(q) ?? view.childrenByParent.set(q, new Set()).get(q)!).add(id);
      grants.set(id, v.grants);
    }
  }, 31);
}

// ─── Run ─────────────────────────────────────────────────────────────────────

const sizes = (process.env.NS ?? '100,1000,10000').split(',').map(Number);
const out: Record<string, unknown> = {};
const fmt = (b: { raw: number; deflate: number }) => `${b.raw} / ${b.deflate}`;

for (const n of sizes) {
  const base = makeModel(n);
  const rows = { counts: { nodes: base.nodes.size, edges: base.edges.size, grants: base.grants.size } };
  const q3 = q3Rows(base);
  const initial = {
    T: bytes({ value: toState(base, 'pk') }),
    Q3: (() => {
      const parts = (['_OrgNode', '_OrgEdge', '_OrgGrant'] as const).map((t) => bytes(page(q3[t])));
      return { raw: parts.reduce((s, p) => s + p.raw, 0), deflate: parts.reduce((s, p) => s + p.deflate, 0) };
    })(),
    Q1: bytes(page(q1Rows(base))),
  };
  const perChange: Record<string, Record<string, { raw: number; deflate: number }>> = {};
  const applyMs: Record<string, number> = {};
  for (const c of changes(base)) {
    const after = clone(base);
    c.apply(after);
    const tdiff = diff(preprocess(toState(base, 'creation')), preprocess(toState(after, 'creation')));
    const q3a = q3Rows(after);
    const q3pushes: Record<string, unknown> = {};
    for (const t of ['_OrgNode', '_OrgEdge', '_OrgGrant'] as const) {
      const p = queryPatch(q3[t], q3a[t]);
      if (p) q3pushes[`hash-of-${t}`] = p;
    }
    const q1p = queryPatch(q1Rows(base), q1Rows(after));
    if (q1p) applyMs[c.name] = q1Incremental(q1Rows(base), q1p);
    perChange[c.name] = {
      T: bytes({ value: toState(after, 'pk') }),
      Tdiff: tdiff.kind === 'full' ? bytes({ value: toState(after, 'creation') }) : bytes({ patches: tdiff.kind === 'patches' ? tdiff.patches : [] }),
      Q3: bytes(message(q3pushes)),
      Q1: bytes(message(q1p ? { 'hash-of-_OrgNode': q1p } : {})),
    };
  }
  // What a tab spends turning what arrived into a tree it can crawl, the parse included.
  const tText = stringify({ value: toState(base, 'pk') });
  const q3Text = { _OrgNode: stringify(page(q3._OrgNode)), _OrgEdge: stringify(page(q3._OrgEdge)), _OrgGrant: stringify(page(q3._OrgGrant)) };
  const q1Text = stringify(page(q1Rows(base)));
  const buildMs = {
    T: median(() => buildOrgTreeView(parse(tText).value)),
    Q3: median(() => buildFromQ3(q3Text)),
    Q1: median(() => buildFromQ1(q1Text)),
  };
  out[n] = { ...rows, initial, perChange, buildMs, applyMs };

  console.log(`\n## ${n} nodes: ${rows.counts.edges} edges, ${rows.counts.grants} grants`);
  console.log(`initial (raw / deflate bytes): T ${fmt(initial.T)} · Q3 ${fmt(initial.Q3)} · Q1 ${fmt(initial.Q1)}`);
  console.log(`build a crawlable tree (ms, median of 9): T ${buildMs.T.toFixed(2)} · Q3 ${buildMs.Q3.toFixed(2)} · Q1 ${buildMs.Q1.toFixed(2)}`);
  console.log('| change | T | Tdiff | Q3 | Q1 |');
  console.log('|---|---|---|---|---|');
  for (const [name, s] of Object.entries(perChange)) console.log(`| ${name} | ${fmt(s.T!)} | ${fmt(s.Tdiff!)} | ${fmt(s.Q3!)} | ${fmt(s.Q1!)} |`);
  console.log(`a tab applying one change (ms, median of 31): today, rebuild from the whole tree ${buildMs.T.toFixed(2)} · Q1 incremental ${Object.entries(applyMs).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(', ')}`);
}

writeFileSync(new URL('../results/sizes.json', import.meta.url), JSON.stringify(out, null, 2));
