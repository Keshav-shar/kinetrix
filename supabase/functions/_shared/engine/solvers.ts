// Independent solvers and verifiers. Generators use them to reject ambiguous
// items; tests use them to re-check every generated answer.

// ---------- Number series: a library of "simple rules" ----------
// A rule only counts as fitting if the shown terms give at least two checks
// beyond the terms needed to fix its parameters. Any fitting rule that
// predicts a different next term makes the item ambiguous.

export interface SeriesFit { rule: string; next: number }

const EPS = 1e-9;
const isInt = (x: number) => Math.abs(x - Math.round(x)) < EPS;

function fitPoly(t: number[], degree: number): number | null {
  // constant k-th differences
  let d = t.slice();
  const stack: number[][] = [d];
  for (let k = 0; k < degree; k++) {
    d = d.slice(1).map((v, i) => v - d[i]);
    stack.push(d);
  }
  const last = stack[degree];
  if (last.length < 3) return null; // need >= 2 checks beyond the parameter term
  if (!last.every((v) => Math.abs(v - last[0]) < EPS)) return null;
  // extrapolate
  let add = last[0];
  for (let k = degree - 1; k >= 0; k--) { add = stack[k][stack[k].length - 1] + add; }
  return add;
}

function fitGeometric(t: number[]): number | null {
  if (t.length < 4 || t.some((v) => v === 0)) return null;
  const r = t[1] / t[0];
  for (let i = 2; i < t.length; i++) if (Math.abs(t[i] - t[i - 1] * r) > EPS) return null;
  return t[t.length - 1] * r;
}

function fitAffineRecurrence(t: number[]): number | null {
  // x_{n+1} = a x_n + b ; params from 3 terms, need >= 2 checks -> 5 terms
  if (t.length < 5) return null;
  const den = t[1] - t[0];
  if (Math.abs(den) < EPS) return null;
  const a = (t[2] - t[1]) / den;
  const b = t[1] - a * t[0];
  for (let i = 3; i < t.length; i++) if (Math.abs(t[i] - (a * t[i - 1] + b)) > EPS) return null;
  return a * t[t.length - 1] + b;
}

function fitSecondOrder(t: number[]): number | null {
  // x_{n+2} = p x_{n+1} + q x_n ; params from 4 terms, need >= 2 checks -> 6 terms
  if (t.length < 6) return null;
  const det = t[1] * t[1] - t[0] * t[2];
  if (Math.abs(det) < EPS) return null;
  const p = (t[2] * t[1] - t[0] * t[3]) / det;
  const q = (t[1] * t[3] - t[2] * t[2]) / det;
  for (let i = 4; i < t.length; i++) if (Math.abs(t[i] - (p * t[i - 1] + q * t[i - 2])) > EPS) return null;
  return p * t[t.length - 1] + q * t[t.length - 2];
}

function fitRatioArithmetic(t: number[]): number | null {
  // ratios form an arithmetic sequence (1,1,2,6,24 -> x1,x2,x3,x4)
  if (t.length < 5 || t.some((v) => v === 0)) return null;
  const r = t.slice(1).map((v, i) => v / t[i]);
  const dr = r[1] - r[0];
  for (let i = 2; i < r.length; i++) if (Math.abs(r[i] - r[i - 1] - dr) > EPS) return null;
  return t[t.length - 1] * (r[r.length - 1] + dr);
}

function fitInterleaved(t: number[]): number | null {
  // two alternating arithmetic series; next term belongs to series (len % 2)
  if (t.length < 7) return null;
  const evens = t.filter((_, i) => i % 2 === 0);
  const odds = t.filter((_, i) => i % 2 === 1);
  // each sub-series may be arithmetic or geometric
  const arith = (s: number[]) => {
    const d = s[1] - s[0];
    if (s.every((v, i) => i === 0 || Math.abs(v - s[i - 1] - d) < EPS)) return s[s.length - 1] + d;
    if (s[0] !== 0) {
      const r = s[1] / s[0];
      if (s.every((v, i) => i === 0 || Math.abs(v - s[i - 1] * r) < EPS)) return s[s.length - 1] * r;
    }
    return null;
  };
  if (evens.length < 3 || odds.length < 3) return null;
  const ne = arith(evens), no = arith(odds);
  if (ne === null || no === null) return null;
  return t.length % 2 === 0 ? ne : no;
}

export function fitSeries(t: number[]): SeriesFit[] {
  const fits: SeriesFit[] = [];
  const add = (rule: string, v: number | null) => { if (v !== null && isFinite(v)) fits.push({ rule, next: v }); };
  add('arithmetic', fitPoly(t, 1));
  add('quadratic', fitPoly(t, 2));
  add('cubic', fitPoly(t, 3));
  add('geometric', fitGeometric(t));
  add('affine', fitAffineRecurrence(t));
  add('second-order', fitSecondOrder(t));
  add('ratio-arith', fitRatioArithmetic(t));
  add('interleaved', fitInterleaved(t));
  return fits;
}

/** True if every fitting simple rule agrees on `answer` and at least one fits. */
export function seriesUnambiguous(t: number[], answer: number): boolean {
  const fits = fitSeries(t);
  if (fits.length === 0) return false;
  return fits.every((f) => Math.abs(f.next - answer) < 1e-6);
}

// ---------- Permutations / brute force helpers ----------
export function permutations<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr.slice()];
  const out: T[][] = [];
  arr.forEach((v, i) => {
    for (const p of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) out.push([v, ...p]);
  });
  return out;
}

// ---------- Logic grid ----------
// People 0..n-1; each category assigns a distinct value index per person.
export type GridClue =
  | { k: 'is'; p: number; c: number; v: number }
  | { k: 'not'; p: number; c: number; v: number }
  | { k: 'link'; c1: number; v1: number; c2: number; v2: number } // whoever has v1 in c1 has v2 in c2
  | { k: 'notlink'; c1: number; v1: number; c2: number; v2: number };

export type GridSolution = number[][]; // [category][person] = value

export function gridSatisfies(sol: GridSolution, clue: GridClue): boolean {
  switch (clue.k) {
    case 'is': return sol[clue.c][clue.p] === clue.v;
    case 'not': return sol[clue.c][clue.p] !== clue.v;
    case 'link': {
      const p = sol[clue.c1].indexOf(clue.v1);
      return sol[clue.c2][p] === clue.v2;
    }
    case 'notlink': {
      const p = sol[clue.c1].indexOf(clue.v1);
      return sol[clue.c2][p] !== clue.v2;
    }
  }
}

export function gridSolutions(n: number, cats: number, clues: GridClue[], limit = 2): GridSolution[] {
  const perms = permutations([...Array(n).keys()]);
  const out: GridSolution[] = [];
  const rec = (acc: number[][]) => {
    if (out.length >= limit) return;
    if (acc.length === cats) {
      if (clues.every((c) => gridSatisfies(acc, c))) out.push(acc.map((r) => r.slice()));
      return;
    }
    for (const p of perms) {
      acc.push(p);
      // prune: clues only on available categories
      const ok = clues.every((c) => {
        const maxC = c.k === 'is' || c.k === 'not' ? c.c : Math.max(c.c1, c.c2);
        return maxC >= acc.length || gridSatisfies(acc, c);
      });
      if (ok) rec(acc);
      acc.pop();
      if (out.length >= limit) return;
    }
  };
  rec([]);
  return out;
}

// ---------- Knights and knaves ----------
// Statement evaluated against assignment (true = truth-teller).
export type KStatement =
  | { k: 'liar'; who: number }
  | { k: 'truthful'; who: number }
  | { k: 'bothLiars'; a: number; b: number }
  | { k: 'same'; a: number; b: number }
  | { k: 'different'; a: number; b: number }
  | { k: 'atLeastOneLiar'; among: number[] }
  | { k: 'exactlyOneTruthful'; among: number[] };

export function evalStatement(s: KStatement, w: boolean[]): boolean {
  switch (s.k) {
    case 'liar': return !w[s.who];
    case 'truthful': return w[s.who];
    case 'bothLiars': return !w[s.a] && !w[s.b];
    case 'same': return w[s.a] === w[s.b];
    case 'different': return w[s.a] !== w[s.b];
    case 'atLeastOneLiar': return s.among.some((i) => !w[i]);
    case 'exactlyOneTruthful': return s.among.filter((i) => w[i]).length === 1;
  }
}

export function knightSolutions(n: number, said: { by: number; s: KStatement }[]): boolean[][] {
  const out: boolean[][] = [];
  for (let m = 0; m < 1 << n; m++) {
    const w = [...Array(n).keys()].map((i) => !!(m & (1 << i)));
    if (said.every(({ by, s }) => evalStatement(s, w) === w[by])) out.push(w);
  }
  return out;
}

// ---------- Cryptarithm (letters to distinct digits) ----------
export function cryptSolutions(terms: string[], total: string, limit = 2): Record<string, number>[] {
  const letters = [...new Set([...terms.join(''), ...total])];
  const leading = new Set([...terms.map((w) => w[0]), total[0]]);
  const out: Record<string, number>[] = [];
  const used = new Array(10).fill(false);
  const asg: Record<string, number> = {};
  const val = (w: string) => [...w].reduce((s, ch) => s * 10 + asg[ch], 0);
  const rec = (i: number) => {
    if (out.length >= limit) return;
    if (i === letters.length) {
      if (terms.reduce((s, w) => s + val(w), 0) === val(total)) out.push({ ...asg });
      return;
    }
    for (let d = 0; d <= 9; d++) {
      if (used[d] || (d === 0 && leading.has(letters[i]))) continue;
      used[d] = true; asg[letters[i]] = d;
      rec(i + 1);
      used[d] = false; delete asg[letters[i]];
    }
  };
  rec(0);
  return out;
}

// ---------- Dependency graph ----------
/** edges [a, b] mean "a depends on b". Returns nodes that fail when `down` stops. */
export function failingDependents(n: number, edges: [number, number][], down: number): number[] {
  const failed = new Set<number>([down]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [a, b] of edges) {
      if (failed.has(b) && !failed.has(a)) { failed.add(a); changed = true; }
    }
  }
  failed.delete(down);
  return [...failed].sort((x, y) => x - y);
}

// ---------- Fold and punch ----------
export type Fold = 'L' | 'R' | 'T' | 'B'; // which half folds over onto the other
/** Paper is [0,1]x[0,1]. Returns distinct hole positions after unfolding. */
export function foldPunch(folds: Fold[], punch: [number, number]): [number, number][] {
  // Track the visible region through folds, then reflect the punch back out.
  let region = { x0: 0, x1: 1, y0: 0, y1: 1 };
  const lines: { axis: 'x' | 'y'; at: number }[] = [];
  for (const f of folds) {
    const mx = (region.x0 + region.x1) / 2, my = (region.y0 + region.y1) / 2;
    if (f === 'L') { lines.push({ axis: 'x', at: mx }); region = { ...region, x0: mx }; }
    if (f === 'R') { lines.push({ axis: 'x', at: mx }); region = { ...region, x1: mx }; }
    if (f === 'T') { lines.push({ axis: 'y', at: my }); region = { ...region, y0: my }; }
    if (f === 'B') { lines.push({ axis: 'y', at: my }); region = { ...region, y1: my }; }
  }
  let pts: [number, number][] = [punch];
  for (let i = lines.length - 1; i >= 0; i--) {
    const { axis, at } = lines[i];
    const next: [number, number][] = [];
    for (const [x, y] of pts) {
      next.push([x, y]);
      next.push(axis === 'x' ? [2 * at - x, y] : [x, 2 * at - y]);
    }
    pts = next;
  }
  const key = (p: [number, number]) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  const seen = new Map<string, [number, number]>();
  for (const p of pts) seen.set(key(p), p);
  return [...seen.values()];
}

// ---------- Misc ----------
export function modPow(base: number, exp: number, mod: number): number {
  let r = 1 % mod, b = base % mod, e = exp;
  while (e > 0) { if (e & 1) r = (r * b) % mod; b = (b * b) % mod; e >>= 1; }
  return r;
}

export function minWeighings(coins: number): number {
  let k = 0, cap = 1;
  while (cap < coins) { cap *= 3; k++; }
  return k;
}

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

// ---------- polyomino shapes (rotation and cube nets) ----------
export type Cells = [number, number][];

/** Translate to the origin and sort, so equal shapes compare equal as strings. */
export function normShape(s: Cells): Cells {
  const mx = Math.min(...s.map((c) => c[0])), my = Math.min(...s.map((c) => c[1]));
  return s.map(([x, y]) => [x - mx, y - my] as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
export const shapeKey = (s: Cells) => JSON.stringify(normShape(s));
export const rotate90 = (s: Cells): Cells => normShape(s.map(([x, y]) => [-y, x] as [number, number]));
export const mirror = (s: Cells): Cells => normShape(s.map(([x, y]) => [-x, y] as [number, number]));
export function rotations(s: Cells): Cells[] {
  const out: Cells[] = [normShape(s)];
  for (let i = 0; i < 3; i++) out.push(rotate90(out[out.length - 1]));
  return out;
}
/** Same shape allowing rotation only (no flipping). */
export const sameUnderRotation = (a: Cells, b: Cells) => rotations(a).some((r) => shapeKey(r) === shapeKey(b));

/** Roll a cube across the cells (breadth-first from the first cell); a cube net puts all 6 faces down exactly once. */
export function foldsToCube(s: Cells): boolean {
  if (s.length !== 6) return false;
  const key = (c: [number, number]) => `${c[0]},${c[1]}`;
  const cells = new Map(s.map((c) => [key(c), c]));
  if (cells.size !== 6) return false;
  // orientation: which face is Up, Down, North, South, East, West
  type O = { U: number; D: number; N: number; S: number; E: number; W: number };
  const roll = (o: O, d: 'E' | 'W' | 'N' | 'S'): O => {
    if (d === 'E') return { ...o, D: o.E, E: o.U, U: o.W, W: o.D };
    if (d === 'W') return { ...o, D: o.W, W: o.U, U: o.E, E: o.D };
    if (d === 'N') return { ...o, D: o.N, N: o.U, U: o.S, S: o.D };
    return { ...o, D: o.S, S: o.U, U: o.N, N: o.D };
  };
  const start = s[0];
  const seen = new Map<string, O>([[key(start), { U: 0, D: 1, N: 2, S: 3, E: 4, W: 5 }]]);
  const queue: [number, number][] = [start];
  while (queue.length) {
    const c = queue.shift()!;
    const o = seen.get(key(c))!;
    for (const [dx, dy, d] of [[1, 0, 'E'], [-1, 0, 'W'], [0, -1, 'N'], [0, 1, 'S']] as const) {
      const n: [number, number] = [c[0] + dx, c[1] + dy];
      if (!cells.has(key(n)) || seen.has(key(n))) continue;
      seen.set(key(n), roll(o, d));
      queue.push(n);
    }
  }
  if (seen.size !== 6) return false; // not connected
  return new Set([...seen.values()].map((o) => o.D)).size === 6;
}
