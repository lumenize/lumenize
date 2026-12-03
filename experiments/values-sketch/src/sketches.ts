/**
 * The candidate structures for a cube cell's `values`, each written here with no dependency.
 * Every one answers the same few calls: add a value, merge another of its kind, read a quantile,
 * and say how big it is.
 */
export interface Sketch {
  n: number;
  add(x: number): void;
  /** Called once a part is fully built, before it is measured or merged. */
  finish(): void;
  merge(other: Sketch): void;
  quantile(q: number): number;
  /** Buckets or centroids held. */
  units(): number;
  /** What would be stored, as plain data. */
  plain(): unknown;
  /** Bytes if each unit were packed as tightly as its fields allow. */
  packedBytes(): number;
}

/**
 * DDSketch (Masson, Rim, Lee 2019): bucket i covers (gamma^(i-1), gamma^i], so every value in it
 * is within `alpha` of the bucket's representative. Negative values mirror into a second store.
 * Buckets live in a Map with number keys.
 */
export class DDMap implements Sketch {
  n = 0; zero = 0; min = Infinity; max = -Infinity;
  pos = new Map<number, number>();
  neg = new Map<number, number>();
  readonly gamma: number;
  readonly invLn: number;
  constructor(readonly alpha = 0.01) {
    this.gamma = (1 + alpha) / (1 - alpha);
    this.invLn = 1 / Math.log(this.gamma);
  }
  add(x: number): void {
    this.n++;
    if (x < this.min) this.min = x;
    if (x > this.max) this.max = x;
    if (x > 0) {
      const k = Math.ceil(Math.log(x) * this.invLn);
      this.pos.set(k, (this.pos.get(k) ?? 0) + 1);
    } else if (x < 0) {
      const k = Math.ceil(Math.log(-x) * this.invLn);
      this.neg.set(k, (this.neg.get(k) ?? 0) + 1);
    } else this.zero++;
  }
  finish(): void {}
  merge(other: Sketch): void {
    const o = other as DDMap;
    this.n += o.n; this.zero += o.zero;
    if (o.min < this.min) this.min = o.min;
    if (o.max > this.max) this.max = o.max;
    for (const [k, c] of o.pos) this.pos.set(k, (this.pos.get(k) ?? 0) + c);
    for (const [k, c] of o.neg) this.neg.set(k, (this.neg.get(k) ?? 0) + c);
  }
  #value(k: number): number { return (2 * Math.pow(this.gamma, k)) / (this.gamma + 1); }
  quantile(q: number): number {
    const rank = Math.floor(q * (this.n - 1));
    let seen = 0;
    const clamp = (v: number) => Math.min(this.max, Math.max(this.min, v));
    for (const k of [...this.neg.keys()].sort((a, b) => b - a)) {
      seen += this.neg.get(k)!;
      if (seen > rank) return clamp(-this.#value(k));
    }
    seen += this.zero;
    if (seen > rank) return 0;
    for (const k of [...this.pos.keys()].sort((a, b) => a - b)) {
      seen += this.pos.get(k)!;
      if (seen > rank) return clamp(this.#value(k));
    }
    return this.max;
  }
  units(): number { return this.pos.size + this.neg.size; }
  plain(): unknown {
    return { n: this.n, zero: this.zero, min: this.min, max: this.max, pos: [...this.pos], neg: [...this.neg] };
  }
  /** A 2-byte bucket index and a 4-byte count per bucket. */
  packedBytes(): number { return 32 + this.units() * 6; }
}

/** The same DDSketch with buckets in a plain object, whose keys are strings. Positive values only. */
export class DDObj implements Sketch {
  n = 0; min = Infinity; max = -Infinity;
  pos: Record<string, number> = {};
  readonly gamma: number;
  readonly invLn: number;
  constructor(readonly alpha = 0.01) {
    this.gamma = (1 + alpha) / (1 - alpha);
    this.invLn = 1 / Math.log(this.gamma);
  }
  add(x: number): void {
    this.n++;
    if (x < this.min) this.min = x;
    if (x > this.max) this.max = x;
    const k = Math.ceil(Math.log(x) * this.invLn);
    this.pos[k] = (this.pos[k] ?? 0) + 1;
  }
  finish(): void {}
  merge(other: Sketch): void {
    const o = other as DDObj;
    this.n += o.n;
    if (o.min < this.min) this.min = o.min;
    if (o.max > this.max) this.max = o.max;
    for (const k in o.pos) this.pos[k] = (this.pos[k] ?? 0) + o.pos[k];
  }
  quantile(q: number): number {
    const rank = Math.floor(q * (this.n - 1));
    let seen = 0;
    for (const k of Object.keys(this.pos).map(Number).sort((a, b) => a - b)) {
      seen += this.pos[k];
      if (seen > rank) return Math.min(this.max, Math.max(this.min, (2 * Math.pow(this.gamma, k)) / (this.gamma + 1)));
    }
    return this.max;
  }
  units(): number { return Object.keys(this.pos).length; }
  plain(): unknown { return { n: this.n, min: this.min, max: this.max, pos: this.pos }; }
  packedBytes(): number { return 24 + this.units() * 6; }
}

/** A count per distinct value, in a Map with number keys. Exact. */
export class ExactMap implements Sketch {
  n = 0;
  counts = new Map<number, number>();
  add(x: number): void { this.n++; this.counts.set(x, (this.counts.get(x) ?? 0) + 1); }
  finish(): void {}
  merge(other: Sketch): void {
    const o = other as ExactMap;
    this.n += o.n;
    for (const [k, c] of o.counts) this.counts.set(k, (this.counts.get(k) ?? 0) + c);
  }
  quantile(q: number): number {
    const rank = Math.floor(q * (this.n - 1));
    let seen = 0;
    for (const k of [...this.counts.keys()].sort((a, b) => a - b)) {
      seen += this.counts.get(k)!;
      if (seen > rank) return k;
    }
    return NaN;
  }
  units(): number { return this.counts.size; }
  plain(): unknown { return { n: this.n, counts: [...this.counts] }; }
  packedBytes(): number { return 8 + this.units() * 12; }
}

/** A count per distinct value in a plain object, so each key is a string converted back on read. */
export class ExactObj implements Sketch {
  n = 0;
  counts: Record<string, number> = {};
  add(x: number): void { this.n++; this.counts[x] = (this.counts[x] ?? 0) + 1; }
  finish(): void {}
  merge(other: Sketch): void {
    const o = other as ExactObj;
    this.n += o.n;
    for (const k in o.counts) this.counts[k] = (this.counts[k] ?? 0) + o.counts[k];
  }
  quantile(q: number): number {
    const rank = Math.floor(q * (this.n - 1));
    let seen = 0;
    for (const k of Object.keys(this.counts).map(Number).sort((a, b) => a - b)) {
      seen += this.counts[k];
      if (seen > rank) return k;
    }
    return NaN;
  }
  units(): number { return Object.keys(this.counts).length; }
  plain(): unknown { return { n: this.n, counts: this.counts }; }
  packedBytes(): number { return 8 + this.units() * 12; }
}

/**
 * A merging t-digest (Dunning). Centroids are (mean, weight) pairs kept sorted, and a scale
 * function bounds how much weight one may hold at each quantile, least at the ends. Its quantile
 * read follows the reference MergingDigest. `k1` is the arcsine scale and `k2` the logarithmic
 * one, which holds the ends tighter.
 */
export class TDigest implements Sketch {
  n = 0; min = Infinity; max = -Infinity;
  means: number[] = [];
  weights: number[] = [];
  #bufM: number[] = [];
  #bufW: number[] = [];
  constructor(readonly delta = 200, readonly scale: 'k1' | 'k2' = 'k2') {}
  add(x: number): void {
    this.n++;
    if (x < this.min) this.min = x;
    if (x > this.max) this.max = x;
    this.#bufM.push(x); this.#bufW.push(1);
    if (this.#bufM.length >= 5 * this.delta) this.#compress();
  }
  finish(): void { this.#compress(); }
  merge(other: Sketch): void {
    const o = other as TDigest;
    o.finish();
    this.n += o.n;
    if (o.min < this.min) this.min = o.min;
    if (o.max > this.max) this.max = o.max;
    for (let i = 0; i < o.means.length; i++) { this.#bufM.push(o.means[i]); this.#bufW.push(o.weights[i]); }
    if (this.#bufM.length >= 5 * this.delta) this.#compress();
  }
  #k(q: number): number {
    if (this.scale === 'k1') return (this.delta / (2 * Math.PI)) * Math.asin(2 * q - 1);
    const z = 4 * Math.log(Math.max(this.n / this.delta, 1)) + 24;
    return (this.delta / z) * Math.log(q / (1 - q));
  }
  #compress(): void {
    if (this.#bufM.length === 0) return;
    const M = this.means.concat(this.#bufM);
    const W = this.weights.concat(this.#bufW);
    this.#bufM = []; this.#bufW = [];
    const order = M.map((_, i) => i).sort((a, b) => M[a] - M[b]);
    const outM: number[] = [];
    const outW: number[] = [];
    const total = this.n;
    let soFar = 0;
    let kLeft = this.#k(0);
    let cm = M[order[0]];
    let cw = W[order[0]];
    for (let j = 1; j < order.length; j++) {
      const m = M[order[j]];
      const w = W[order[j]];
      const q2 = (soFar + cw + w) / total;
      if (this.#k(q2) - kLeft <= 1) {
        cm = (cm * cw + m * w) / (cw + w);
        cw += w;
      } else {
        outM.push(cm); outW.push(cw);
        soFar += cw;
        kLeft = this.#k(soFar / total);
        cm = m; cw = w;
      }
    }
    outM.push(cm); outW.push(cw);
    this.means = outM; this.weights = outW;
  }
  quantile(q: number): number {
    this.#compress();
    const M = this.means;
    const W = this.weights;
    const c = M.length;
    const total = this.n;
    if (c === 0) return NaN;
    if (c === 1) return M[0];
    const avg = (x1: number, w1: number, x2: number, w2: number) => (x1 * w1 + x2 * w2) / (w1 + w2);
    const index = q * total;
    if (index < 1) return this.min;
    if (W[0] > 1 && index < W[0] / 2) return this.min + ((index - 1) / (W[0] / 2 - 1)) * (M[0] - this.min);
    if (index > total - 1) return this.max;
    if (W[c - 1] > 1 && total - index <= W[c - 1] / 2) {
      return this.max - ((total - index - 1) / (W[c - 1] / 2 - 1)) * (this.max - M[c - 1]);
    }
    let soFar = W[0] / 2;
    for (let i = 0; i < c - 1; i++) {
      const dw = (W[i] + W[i + 1]) / 2;
      if (soFar + dw > index) {
        let left = 0;
        if (W[i] === 1) { if (index - soFar < 0.5) return M[i]; left = 0.5; }
        let right = 0;
        if (W[i + 1] === 1) { if (soFar + dw - index <= 0.5) return M[i + 1]; right = 0.5; }
        return avg(M[i], soFar + dw - index - right, M[i + 1], index - soFar - left);
      }
      soFar += dw;
    }
    const z1 = index - total - W[c - 1] / 2;
    const z2 = W[c - 1] / 2 - z1;
    return avg(M[c - 1], z1, this.max, z2);
  }
  units(): number { this.#compress(); return this.means.length; }
  plain(): unknown {
    this.#compress();
    return { n: this.n, min: this.min, max: this.max, means: this.means, weights: this.weights };
  }
  /** An 8-byte mean and a 4-byte weight per centroid. */
  packedBytes(): number { return 24 + this.units() * 12; }
}

export const ARMS: Record<string, () => Sketch> = {
  'dd-map': () => new DDMap(0.01),
  'dd-map-001': () => new DDMap(0.001),
  'dd-obj': () => new DDObj(0.01),
  'td-k1-200': () => new TDigest(200, 'k1'),
  'td-k2-200': () => new TDigest(200, 'k2'),
  'td-k2-100': () => new TDigest(100, 'k2'),
  'exact-map': () => new ExactMap(),
  'exact-obj': () => new ExactObj(),
};
