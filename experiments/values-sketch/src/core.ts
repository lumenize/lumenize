import { ARMS, type Sketch } from './sketches';

/** A small seeded generator, so every arm of a distribution sees the same values. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POINTS = [1, 2, 3, 5, 8, 13, 21];
const POINT_WEIGHTS = [0.1, 0.2, 0.3, 0.2, 0.12, 0.06, 0.02];

/** `n` values of the named distribution. */
export function generate(dist: string, n: number, seed = 1): Float64Array {
  const u = mulberry32(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    switch (dist) {
      case 'lognormal': out[i] = Math.exp(3 + 1.2 * normal()); break; // cycle time in hours
      case 'pareto': out[i] = Math.pow(1 - u(), -1 / 1.5); break; // a very heavy upper tail
      case 'offset': out[i] = 1000 + normal(); break; // narrow spread on a large offset
      case 'uniform': out[i] = 100 * u(); break;
      case 'normal0': out[i] = normal(); break; // half the values negative
      case 'points': {
        let r = u();
        let k = 0;
        while (k < POINTS.length - 1 && r >= POINT_WEIGHTS[k]) { r -= POINT_WEIGHTS[k]; k++; }
        out[i] = POINTS[k];
        break;
      }
      default: throw new Error(`unknown dist ${dist}`);
    }
  }
  return out;
}

/** One sketch per part. `sorted` gives each part its own slice of the value range. */
function buildParts(arm: string, data: Float64Array, parts: number): Sketch[] {
  const make = ARMS[arm];
  if (!make) throw new Error(`unknown arm ${arm}`);
  const size = Math.ceil(data.length / parts);
  const out: Sketch[] = [];
  for (let p = 0; p < parts; p++) {
    const s = make();
    const end = Math.min(data.length, (p + 1) * size);
    for (let i = p * size; i < end; i++) s.add(data[i]);
    s.finish();
    out.push(s);
  }
  return out;
}

function mergeAll(arm: string, parts: Sketch[]): Sketch {
  const into = ARMS[arm]();
  for (const p of parts) into.merge(p);
  into.finish();
  return into;
}

const QS = [0.5, 0.9, 0.95, 0.99, 0.999, 0.9999, 0.99999];

function lowerBound(a: Float64Array, v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (a[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}
function upperBound(a: Float64Array, v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (a[mid] <= v) lo = mid + 1; else hi = mid; }
  return lo;
}

function score(s: Sketch, sorted: Float64Array) {
  const n = sorted.length;
  return QS.map((q) => {
    const rank = Math.floor(q * (n - 1));
    const truth = sorted[rank];
    const est = s.quantile(q);
    const lo = lowerBound(sorted, est);
    const hi = upperBound(sorted, est);
    const rankOff = rank < lo ? lo - rank : rank >= hi ? rank - hi + 1 : 0;
    return {
      q, truth, est,
      /** How far the answer is from the true value, as a fraction of it. */
      relErr: Math.abs(est - truth) / Math.abs(truth),
      /** How far the answer's rank is from the asked rank, as a fraction of what lies beyond q. */
      tailRankErr: rankOff / (n * (1 - q)),
    };
  });
}

const sizeOf = (s: Sketch) => ({ units: s.units(), json: JSON.stringify(s.plain()).length, packed: s.packedBytes() });

export interface Params { dist: string; arm: string; n: number; parts: number; arr: 'iid' | 'sorted'; k: number }

/** Accuracy and size: the same data as one sketch, and as `parts` sketches merged in a few orders. */
export function accuracy(p: Params) {
  const raw = generate(p.dist, p.n);
  const sorted = Float64Array.from(raw).sort();
  const data = p.arr === 'sorted' ? sorted : raw;

  const single = ARMS[p.arm]();
  for (let i = 0; i < data.length; i++) single.add(data[i]);
  single.finish();

  const partsSeq = buildParts(p.arm, data, p.parts);
  let units = 0;
  let json = 0;
  let packed = 0;
  for (const s of partsSeq) { const z = sizeOf(s); units += z.units; json += z.json; packed += z.packed; }
  const part = { units: units / p.parts, json: json / p.parts, packed: packed / p.parts };
  const seq = mergeAll(p.arm, partsSeq);

  const shuffledParts = buildParts(p.arm, data, p.parts);
  const u = mulberry32(7);
  for (let i = shuffledParts.length - 1; i > 0; i--) {
    const j = Math.floor(u() * (i + 1));
    [shuffledParts[i], shuffledParts[j]] = [shuffledParts[j], shuffledParts[i]];
  }
  const shuffled = mergeAll(p.arm, shuffledParts);

  // Pairwise, as a rollup of rollups would merge: neighbours first, then their results.
  let level = buildParts(p.arm, data, p.parts);
  while (level.length > 1) {
    const next: Sketch[] = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) level[i].merge(level[i + 1]);
      level[i].finish();
      next.push(level[i]);
    }
    level = next;
  }
  const tree = level[0];

  return {
    part, merged: sizeOf(seq),
    single: score(single, sorted), seq: score(seq, sorted), shuffled: score(shuffled, sorted), tree: score(tree, sorted),
  };
}

/**
 * CPU arms, one per request so Workers Logs' cpuTimeMs is that phase's cost:
 * `gen` generates only, `build` adds building the parts, `merge` adds merging them all `k` times.
 */
export function cpu(p: Params, phase: string) {
  const data = generate(p.dist, p.n);
  let check = 0;
  if (phase === 'gen') {
    for (let i = 0; i < data.length; i++) check += data[i];
    return { check };
  }
  const parts = buildParts(p.arm, data, p.parts);
  if (phase === 'build') return { check: parts.reduce((a, s) => a + s.units(), 0) };
  for (let r = 0; r < p.k; r++) check += mergeAll(p.arm, parts).quantile(0.99);
  return { check };
}
