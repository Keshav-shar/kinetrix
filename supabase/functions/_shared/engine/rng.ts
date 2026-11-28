// Deterministic seeded RNG (xmur3 string hash -> sfc32). Same seed, same quiz.

function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

export class Rng {
  private a: number; private b: number; private c: number; private d: number;
  readonly seed: string;

  constructor(seed: string) {
    this.seed = seed;
    const h = xmur3(seed);
    this.a = h(); this.b = h(); this.c = h(); this.d = h();
    for (let i = 0; i < 12; i++) this.next();
  }

  /** Float in [0, 1). */
  next(): number {
    this.a >>>= 0; this.b >>>= 0; this.c >>>= 0; this.d >>>= 0;
    let t = (this.a + this.b) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.d = (this.d + 1) | 0;
    t = (t + this.d) | 0;
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }

  /** Integer in [lo, hi] inclusive. */
  int(lo: number, hi: number): number { return lo + Math.floor(this.next() * (hi - lo + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }

  shuffle<T>(arr: readonly T[]): T[] {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  sample<T>(arr: readonly T[], n: number): T[] { return this.shuffle(arr).slice(0, n); }

  weighted<T>(entries: readonly [T, number][]): T {
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let r = this.next() * total;
    for (const [v, w] of entries) { if ((r -= w) < 0) return v; }
    return entries[entries.length - 1][0];
  }

  /** Child RNG with an independent stream, for per-item seeds that can be replayed. */
  child(label: string): Rng { return new Rng(`${this.seed}/${label}`); }
  childSeed(label: string): string { return `${this.seed}/${label}`; }
}

/** Shuffle options and return the new index of the correct one. */
export function shuffleOptions<T>(rng: Rng, correct: T, distractors: T[]): { options: T[]; answer: number } {
  const options = rng.shuffle([correct, ...distractors]);
  return { options, answer: options.indexOf(correct) };
}
