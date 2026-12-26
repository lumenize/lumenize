/**
 * The org tree every arm stores, built from a seed so each call of a run builds the same one. The
 * same shape as experiments/org-tree-client-shape: a node per person under the root granting them
 * `admin`, the rest under any node up to six deep, one in twenty with a second parent created
 * before it, and three in ten carrying a grant to a random person.
 */
export type Tier = 'read' | 'write' | 'admin';
export interface Person { sub: string; profileId: string }
export interface NodeM { id: string; slug: string; label: string; deleted: boolean; depth: number }
export interface EdgeM { id: string; parent: string; child: string }
export interface GrantM { id: string; node: string; sub: string; tier: Tier }
export interface Model { order: string[]; nodes: Map<string, NodeM>; edges: EdgeM[]; grants: GrantM[]; people: Person[] }

export const ROOT = '00000000-0000-4000-8000-000000000000';

export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Gen {
  rng: () => number;
  constructor(seed: number) { this.rng = mulberry32(seed); }
  hex(n: number) { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(this.rng() * 16).toString(16); return s; }
  uuid() { return `${this.hex(8)}-${this.hex(4)}-4${this.hex(3)}-${'89ab'[Math.floor(this.rng() * 4)]}${this.hex(3)}-${this.hex(12)}`; }
  pick<T>(a: T[]): T { return a[Math.floor(this.rng() * a.length)]!; }
}

export function makeModel(n: number): Model {
  const g = new Gen(n);
  const m: Model = { order: [], nodes: new Map(), edges: [], grants: [], people: [] };
  const people = Math.max(3, Math.round(n / 10));
  for (let i = 0; i < people; i++) m.people.push({ sub: g.uuid(), profileId: g.uuid() });
  const node = (id: string, slug: string, label: string, depth: number) => { m.nodes.set(id, { id, slug, label, deleted: false, depth }); m.order.push(id); };
  node(ROOT, 'root', 'Root', 0);
  m.grants.push({ id: g.uuid(), node: ROOT, sub: m.people[0]!.sub, tier: 'admin' });
  for (const [i, p] of m.people.entries()) {
    if (m.order.length >= n) break;
    const id = g.uuid();
    node(id, `user-${i}`, `User ${i}`, 1);
    m.edges.push({ id: g.uuid(), parent: ROOT, child: id });
    m.grants.push({ id: g.uuid(), node: id, sub: p.sub, tier: 'admin' });
  }
  const shallow: string[] = m.order.slice(1);
  while (m.order.length < n) {
    const parent = m.nodes.get(g.pick(shallow))!;
    const id = g.uuid();
    node(id, `n${m.order.length}`, `Node ${m.order.length}`, parent.depth + 1);
    if (parent.depth + 1 < 6) shallow.push(id);
    m.edges.push({ id: g.uuid(), parent: parent.id, child: id });
    if (g.rng() < 0.05) {
      const earlier = g.pick(m.order.slice(1, m.order.length - 1));
      if (earlier && earlier !== parent.id) m.edges.push({ id: g.uuid(), parent: earlier, child: id });
    }
    if (g.rng() < 0.3) m.grants.push({ id: g.uuid(), node: id, sub: g.pick(m.people).sub, tier: g.pick(['read', 'write', 'write', 'admin'] as Tier[]) });
  }
  return m;
}
