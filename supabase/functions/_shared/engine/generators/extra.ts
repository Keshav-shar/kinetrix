// Games added in Stage 3 (CLAUDE.md catalogue): attention, multitasking, working memory, memory craft,
// spatial, language, signature and decision games. Every generator is seeded and deterministic.
import type { FaceSpec, GenOut, Level, Part, PartKey, Shape } from '../types.ts';
import { Rng, shuffleOptions } from '../rng.ts';
import { CONCRETE_NOUNS, PEOPLE, ROUTE } from '../data/words.ts';
import { PRECISION } from '../data/precision.ts';
import { PASSAGES } from '../data/passages.ts';
import { makeProgram } from './memory.ts';
import { foldsToCube, mirror, normShape, rotations, shapeKey, type Cells } from '../solvers.ts';
import { at, clampLevel, lerp } from '../scale.ts';

const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** Old four-step table (levels 1, 3, 5, 7 on the 1–10 scale), interpolated between steps and
 *  extended past the last step along its final slope. */
const L = (level: Level, xs: [number, number, number, number]) => {
  const o = (clampLevel(level) - 1) / 2; // 0..4.5
  const i = Math.min(2, Math.floor(o));
  const f = o - i;
  return Math.round(xs[i] + (xs[i + 1] - xs[i]) * f);
};

// ---------- Attention ----------

/** Tap only blue circles with an odd number, over a 30-second storm. */
export function targetStorm(rng: Rng, level: Level): GenOut {
  const durMs = 30_000;
  const n = L(level, [26, 30, 34, 38]);
  const ttl = Math.max(800, L(level, [1800, 1550, 1350, 1150]));
  for (;;) {
    const events = [...Array(n)].map(() => ({
      at: rng.int(300, durMs - ttl - 100),
      x: r3(0.08 + rng.next() * 0.84), y: r3(0.08 + rng.next() * 0.84),
      color: (rng.chance(0.5) ? 'blue' : rng.chance(0.5) ? 'red' : 'green') as 'blue' | 'red' | 'green',
      n: rng.int(1, 20), ttl,
    })).sort((a, b) => a.at - b.at);
    const targets = events.map((e, i) => (e.color === 'blue' && e.n % 2 === 1 ? i : -1)).filter((i) => i >= 0);
    if (targets.length < 4 || targets.length > n / 2) continue;
    return {
      parts: [{ ui: 'storm', q: 'Tap only BLUE circles with an ODD number.', storm: { events, durMs } }],
      estSec: 34, key: { parts: [{ t: 'storm', targets }] },
    };
  }
}

/** Some identical dots flash, then all move; pick the ones that flashed. */
export function dotTracker(rng: Rng, level: Level): GenOut {
  const n = L(level, [8, 8, 9, 10]);
  const k = level >= 9 ? 5 : L(level, [3, 3, 4, 4]);
  const speed = lerp(level, 0.12, 0.3, { round: false }); // screen fractions per second
  const frameMs = 200;
  const durMs = L(level, [8000, 9000, 10000, 10000]);
  const pos = [...Array(n)].map(() => [0.1 + rng.next() * 0.8, 0.1 + rng.next() * 0.8]);
  const vel = pos.map(() => { const a = rng.next() * Math.PI * 2; return [Math.cos(a) * speed, Math.sin(a) * speed]; });
  const frames: [number, number][][] = [];
  for (let t = 0; t <= durMs; t += frameMs) {
    frames.push(pos.map(([x, y]) => [r3(x), r3(y)] as [number, number]));
    pos.forEach((p, i) => {
      for (const d of [0, 1]) {
        p[d] += vel[i][d] * (frameMs / 1000);
        if (p[d] < 0.05) { p[d] = 0.1 - p[d]; vel[i][d] *= -1; }
        if (p[d] > 0.95) { p[d] = 1.9 - p[d]; vel[i][d] *= -1; }
      }
    });
  }
  const targets = rng.sample([...Array(n).keys()], k).sort((a, b) => a - b);
  return {
    parts: [{
      ui: 'dots', q: `Watch the ${k} dots that flash, follow them as everything moves, then tap those ${k}.`,
      options: [...Array(n)].map((_, i) => `Dot ${i + 1}`),
      dots: { frames, frameMs, targets, flashMs: 2000 },
    }],
    estSec: Math.ceil(durMs / 1000) + 10, key: { parts: [{ t: 'set', a: targets }] },
  };
}

const NEEDLES: [string, string][] = [['m', 'rn'], ['w', 'vv'], ['d', 'cl'], ['O', '0'], ['l', 'I']];
/** Find the single odd cell (e.g. one "rn" among "m"). */
export function needleSearch(rng: Rng, level: Level): GenOut {
  const cols = L(level, [7, 8, 10, 12]);
  const rows = L(level, [5, 6, 7, 8]);
  const [base, needle] = level <= 3 ? NEEDLES[0] : rng.pick(NEEDLES.slice(0, level <= 5 ? 3 : 5));
  const idx = rng.int(0, cols * rows - 1);
  const cells = [...Array(cols * rows)].map((_, i) => (i === idx ? needle : base));
  return {
    parts: [{ ui: 'gridpick', q: `Find the single “${needle}” among the “${base}”.`, grid: { cols, cells }, windowMs: Math.max(4000, L(level, [10000, 9000, 8000, 7000])) }],
    estSec: 10, key: { parts: [{ t: 'one', a: idx }] },
  };
}

/** Panel A, a blank, then panel B with one value changed: which cell? */
export function changeHunt(rng: Rng, level: Level): GenOut {
  const cols = L(level, [3, 4, 4, 5]);
  const rows = L(level, [3, 3, 4, 4]);
  const a = [...Array(cols * rows)].map(() => String(rng.int(10, 99)));
  const idx = rng.int(0, a.length - 1);
  const b = a.slice();
  // from level 6 only one digit changes
  const oneDigit = level >= 6;
  const pickV = () => (oneDigit
    ? Number(rng.chance(0.5) ? `${a[idx][0]}${rng.int(0, 9)}` : `${rng.int(1, 9)}${a[idx][1]}`)
    : rng.int(10, 99));
  let v = pickV();
  while (String(v) === a[idx]) v = pickV();
  b[idx] = String(v);
  return {
    stage: { grid: { cols, cells: a }, studyMs: Math.max(1500, L(level, [4000, 3500, 3000, 2500])), gapMs: 600 },
    parts: [{ ui: 'gridpick', q: 'One number changed. Which cell?', grid: { cols, cells: b } }],
    estSec: 12, key: { parts: [{ t: 'one', a: idx }] },
  };
}

// ---------- Multitasking ----------

function equation(rng: Rng, level: Level): { text: string; truth: boolean } {
  const a = rng.int(2, level >= 8 ? 29 : level >= 5 ? 19 : 12), b = rng.int(2, level >= 5 ? 12 : 9);
  const op = rng.pick(level >= 3 ? ['+', '−', '×'] : ['+', '−']);
  const real = op === '+' ? a + b : op === '−' ? a - b : a * b;
  const truth = rng.chance(0.5);
  const shown = truth ? real : real + rng.pick([-2, -1, 1, 2, 10]);
  return { text: `${a} ${op} ${b} = ${shown}`, truth };
}

/** Keep a finger or pointer on a moving dot while judging equations. */
export function trackAndJudge(rng: Rng, level: Level): GenOut {
  const frameMs = 200, durMs = 15_000;
  const speed = lerp(level, 0.1, 0.26, { round: false });
  const p = [0.5, 0.5];
  let ang = rng.next() * Math.PI * 2;
  const frames: [number, number][] = [];
  for (let t = 0; t <= durMs; t += frameMs) {
    frames.push([r3(p[0]), r3(p[1])]);
    ang += (rng.next() - 0.5) * 0.8;
    p[0] += Math.cos(ang) * speed * (frameMs / 1000); p[1] += Math.sin(ang) * speed * (frameMs / 1000);
    for (const d of [0, 1]) if (p[d] < 0.1 || p[d] > 0.9) { p[d] = Math.min(0.9, Math.max(0.1, p[d])); ang += Math.PI; }
  }
  const nEq = level >= 9 ? 10 : level >= 7 ? 8 : 6;
  const eqs = [...Array(nEq)].map(() => equation(rng, level));
  return {
    parts: [{
      ui: 'track', q: 'Keep your pointer (or finger) on the moving dot, and judge each equation True or False with the keys T/F or the buttons.',
      track: { frames, frameMs, eqs: eqs.map((e) => e.text), eqMs: durMs / nEq },
    }],
    estSec: 20, key: { parts: [{ t: 'track', truths: eqs.map((e) => e.truth) }] },
  };
}

/** Solve sums while restarting three hidden timers before they run out. */
export function threeTimers(rng: Rng, level: Level): GenOut {
  const durs = at(level, [[25000, 35000, 50000], [25000, 35000, 50000], [20000, 30000, 45000], [20000, 30000, 45000], [18000, 27000, 40000], [18000, 27000, 40000], [15000, 24000, 35000]]);
  const totalMs = level <= 4 ? 60_000 : 75_000;
  const puzzles: { q: string; options: string[] }[] = [];
  const answers: number[] = [];
  for (let i = 0; i < 24; i++) {
    const a = rng.int(6, level >= 5 ? 49 : 29), b = rng.int(3, level >= 5 ? 29 : 19);
    const plus = rng.chance(0.5);
    const ans = plus ? a + b : a - b;
    const { options, answer } = shuffleOptions(rng, String(ans), [String(ans + rng.pick([1, 2, 10])), String(ans - rng.pick([1, 2, 10]))]);
    puzzles.push({ q: `${a} ${plus ? '+' : '−'} ${b}`, options });
    answers.push(answer);
  }
  return {
    parts: [{ ui: 'timers', q: 'Solve sums, and restart each timer before it runs out. Their clocks are hidden: tap Peek to glance.', timers: { durs, totalMs, puzzles } }],
    estSec: totalMs / 1000 + 8, key: { parts: [{ t: 'timers', answers, durs, totalMs }] },
  };
}

/** Count numbers above 50 (heard, or flashed at the edge) while sorting shapes. */
export function earAndEye(rng: Rng, level: Level): GenOut {
  const len = L(level, [8, 10, 12, 14]);
  const stepMs = Math.max(1500, L(level, [3000, 2700, 2400, 2200]));
  const numbers = [...Array(len)].map(() => rng.int(11, 99));
  const shapes = [...Array(len)].map(() => (rng.chance(0.5) ? 'circle' : 'square') as 'circle' | 'square');
  return {
    parts: [{ ui: 'eareye', q: 'Sort each shape (circle left, square right) and count the numbers ABOVE 50 you hear or see at the edge.', eareye: { numbers, stepMs, shapes } }],
    estSec: Math.ceil((len * stepMs) / 1000) + 12,
    key: { parts: [{ t: 'eareye', count: numbers.filter((x) => x > 50).length, sorts: shapes.map((s) => (s === 'circle' ? 0 : 1)) }] },
  };
}

const SVCS = ['checkout', 'search', 'login', 'payments', 'email', 'reports'];
/** Code trace with several alerts; a later alert changes the priority rule. */
export function missionControl(rng: Rng, level: Level): GenOut {
  const p = makeProgram(rng, level, L(level, [5, 6, 6, 7]));
  const stepMs = lerp(level, 3000, 2200);
  const t1 = rng.pick([80, 85, 90]);
  const vip = rng.pick(SVCS);
  const t2 = rng.pick([92, 95]);
  const a1 = { svc: rng.pick(SVCS), load: rng.int(t1 - 10, t1 + 10) };
  const a2 = { svc: rng.pick(SVCS.filter((s) => s !== vip)), load: rng.int(t1 - 2, t2 + 3) };
  const a3 = { svc: rng.chance(0.5) ? vip : rng.pick(SVCS.filter((s) => s !== vip)), load: rng.int(60, t2 + 3) };
  const urgent1 = a1.load >= t1;
  const newRule = (a: { svc: string; load: number }) => a.svc === vip || a.load >= t2;
  const at = [2, 3, p.lines.length - 1];
  const opts = ['Escalate', 'No action'];
  const part = (q: string): Part => ({ ui: 'choice', windowMs: 20000, q, options: opts });
  return {
    stage: { lines: p.lines, stepMs },
    interrupts: [
      { at: at[0], part: part(`ALERT: ${a1.svc} CPU at ${a1.load}%. Rule: escalate at or above ${t1}%.`) },
      { at: at[1], part: part(`RULE CHANGE from now on: escalate only ${vip} alerts, or any alert at or above ${t2}%. ALERT: ${a2.svc} CPU at ${a2.load}%.`) },
      { at: at[2], part: part(`ALERT: ${a3.svc} CPU at ${a3.load}%.`) },
    ],
    parts: p.vars.map((v) => ({ ui: 'numeric', q: `Resume: final value of ${v}?` } as Part)),
    estSec: Math.ceil((p.lines.length * stepMs) / 1000) + 30 + 8 * p.vars.length,
    key: {
      interrupts: [urgent1, newRule(a2), newRule(a3)].map((u) => ({ t: 'one', a: u ? 0 : 1 } as PartKey)),
      parts: p.vars.map((v) => ({ t: 'num' as const, a: p.final[v] })),
    },
  };
}

// ---------- Working memory ----------

const CONSONANTS = 'BCDFGHJKLMNPQRSTVWXZ'.split('');
/** Judge equations, see a letter after each, then recall the letters in order. */
export function operationSpan(rng: Rng, level: Level): GenOut {
  const n = L(level, [3, 4, 5, 6]);
  const eqs = [...Array(n)].map(() => equation(rng, level));
  const letters = rng.sample(CONSONANTS, n);
  return {
    parts: [{ ui: 'ospan', q: 'Judge each equation, remember the letter that follows, then type all the letters in order.', ospan: { eqs: eqs.map((e) => e.text), letters, letterMs: lerp(level, 1000, 600) } }],
    estSec: n * 7 + 12, key: { parts: [{ t: 'ospan', eq: eqs.map((e) => e.truth), letters }] },
  };
}

/** Solve each sum, but type the answer from n steps back. */
export function mathsNBack(rng: Rng, level: Level): GenOut {
  const back = level <= 2 ? 1 : level <= 8 ? 2 : 3;
  const len = back + L(level, [5, 6, 7, 8]);
  const items: string[] = [], vals: number[] = [];
  for (let i = 0; i < len; i++) {
    if (level >= 5 && rng.chance(0.35)) { const a = rng.int(2, level >= 8 ? 15 : 9), b = rng.int(2, 9); items.push(`${a} × ${b}`); vals.push(a * b); }
    else { const a = rng.int(1, level >= 8 ? 49 : 19), b = rng.int(1, level >= 8 ? 19 : 9); const minus = level >= 3 && a > b && rng.chance(0.4); items.push(`${a} ${minus ? '−' : '+'} ${b}`); vals.push(minus ? a - b : a + b); }
  }
  return {
    parts: [{ ui: 'nback', q: `Each step shows a sum. Type the answer to the sum from ${back} step${back > 1 ? 's' : ''} back.`, nback: { items, back, stepMs: 0 } }],
    estSec: len * 5 + 6, key: { parts: [{ t: 'seq', a: vals.slice(0, len - back) }] },
  };
}

/** Squares light up in order; repeat them (backward at higher levels). */
export function spatialSpan(rng: Rng, level: Level): GenOut {
  const size = level >= 8 ? 5 : 4;
  const len = L(level, [3, 4, 5, 6]);
  const backward = level >= 5;
  const seq: number[] = [];
  while (seq.length < len) { const c = rng.int(0, size * size - 1); if (!seq.includes(c)) seq.push(c); }
  return {
    parts: [{ ui: 'span', q: backward ? 'Watch the squares light up, then tap them in REVERSE order.' : 'Watch the squares light up, then tap them in the same order.', span: { size, seq, stepMs: lerp(level, 800, 550), backward } }],
    estSec: len * 2 + 6, key: { parts: [{ t: 'seq', a: backward ? seq.slice().reverse() : seq }] },
  };
}

// ---------- Number sense ----------

/** Mental arithmetic, sized by level. */
export function mentalMaths(rng: Rng, level: Level): GenOut {
  let q: string, a: number;
  if (level <= 2) { const x = rng.int(12, 89), y = rng.int(12, 89); q = `${x} + ${y}`; a = x + y; }
  else if (level <= 4) { const x = rng.int(12, 49), y = rng.int(3, 9); q = `${x} × ${y}`; a = x * y; }
  else if (level === 5) { const x = rng.int(120, 499), y = rng.int(13, 99); q = `${x} − ${y}`; a = x - y; }
  else if (level <= 7) { const x = rng.int(12, 29), y = rng.int(12, 29); q = `${x} × ${y}`; a = x * y; }
  else if (level === 8) { const x = rng.int(21, 79), y = rng.int(21, 79); q = `${x} × ${y}`; a = x * y; }
  else if (level === 9) { const x = rng.int(101, 199), y = rng.int(11, 29); q = `${x} × ${y}`; a = x * y; }
  else { const x = rng.int(23, 89), y = rng.int(13, 49), z = rng.int(101, 999); q = `${x} × ${y} − ${z}`; a = x * y - z; }
  return { parts: [{ ui: 'numeric', q: `${q} = ?` }], estSec: at(level, [8, 8, 10, 10, 12, 18, 18, 25, 35, 45]), key: { parts: [{ t: 'num', a }] } };
}

// ---------- Long-term memory ----------

/** Study word pairs, do a short sum, then recall partners from cues. */
export function pairedLinks(rng: Rng, level: Level): GenOut {
  const n = L(level, [5, 6, 8, 10]);
  const words = rng.sample(CONCRETE_NOUNS, n * 2);
  const pairs = [...Array(n)].map((_, i) => [words[2 * i], words[2 * i + 1]]);
  const asked = rng.sample([...Array(n).keys()], Math.min(level >= 7 ? 6 : 4, n));
  const x = rng.int(12, level >= 5 ? 89 : 39), y = level >= 5 ? rng.int(3, 9) : rng.int(12, 39);
  const breakQ = level >= 5 ? { q: `${x} × ${y}`, a: x * y } : { q: `${x} + ${y}`, a: x + y };
  const stepMs = Math.max(1500, L(level, [3000, 2800, 2500, 2200]));
  return {
    stage: { lines: pairs.map(([a, b]) => `${a.toUpperCase()}  —  ${b.toUpperCase()}`), stepMs },
    parts: [
      { ui: 'numeric', q: `Interference: ${breakQ.q} = ?` },
      ...asked.map((i) => ({ ui: 'recall', q: `${pairs[i][0].toUpperCase()} was paired with…?`, inputs: 1 } as Part)),
    ],
    estSec: Math.ceil((n * stepMs) / 1000) + 10 + asked.length * 7,
    key: { parts: [{ t: 'num', a: breakQ.a }, ...asked.map((i) => ({ t: 'words', a: [pairs[i][1]] } as PartKey))] },
  };
}

function randomFace(rng: Rng): FaceSpec {
  return {
    skin: rng.int(0, 4), hair: rng.int(0, 5), style: rng.int(0, 3), eyes: rng.int(0, 2), brows: rng.int(0, 2),
    mouth: rng.int(0, 2), nose: rng.int(0, 2), glasses: rng.chance(0.3), beard: rng.chance(0.25),
  };
}
const faceDiff = (a: FaceSpec, b: FaceSpec) => (Object.keys(a) as (keyof FaceSpec)[]).filter((k) => a[k] !== b[k]).length;

/** Invented faces with names; recall the names after a short break. */
export function faceAndName(rng: Rng, level: Level): GenOut {
  const n = L(level, [3, 4, 5, 6]);
  const faces: FaceSpec[] = [];
  while (faces.length < n) { const f = randomFace(rng); if (faces.every((g) => faceDiff(f, g) >= 3)) faces.push(f); }
  const names = rng.sample(PEOPLE, n);
  const asked = rng.shuffle([...Array(n).keys()]).slice(0, Math.min(4, n));
  const x = rng.int(level >= 5 ? 12 : 3, level >= 5 ? 49 : 9), y = rng.int(3, 9);
  const nameOpts = names.slice().sort();
  return {
    stage: { faces: faces.map((face, i) => ({ face, name: names[i] })), studyMs: n * lerp(level, 4000, 2500) },
    parts: [
      { ui: 'numeric', q: `Interference: ${x} × ${y} = ?` },
      ...asked.map((i) => ({ ui: 'choice', q: 'What was this person called?', face: faces[i], options: nameOpts } as Part)),
      { ui: 'choice', q: 'Which cue helped you most? (Not scored.)', options: ['Hair', 'Glasses or beard', 'Eyes or face shape', 'The sound of the name', 'Nothing in particular'] },
    ],
    estSec: n * 4 + 8 + asked.length * 5 + 5,
    key: { parts: [{ t: 'num', a: x * y }, ...asked.map((i) => ({ t: 'one', a: nameOpts.indexOf(names[i]) } as PartKey)), { t: 'none' }] },
  };
}

/** Store a code on a memory route, solve three puzzles, then give the code in reverse. */
export function memoryVault(rng: Rng, level: Level): GenOut {
  const len = lerp(level, 4, 9);
  const code = [...Array(len)].map(() => rng.int(0, 9));
  const stepMs = Math.max(1200, L(level, [2600, 2300, 2000, 1800]));
  const big = level >= 6;
  const puzzles = [...Array(3)].map((_, i) => {
    const a = rng.int(big ? 13 : 4, big ? 49 : 19), b = rng.int(3, 9), c = rng.int(big ? 11 : 2, big ? 99 : 9);
    return i === 0 ? { q: `${a} + ${c}`, a: a + c } : i === 1 ? { q: `${a} × ${b}`, a: a * b } : { q: `${a} × ${b} − ${c}`, a: a * b - c };
  });
  return {
    stage: { lines: code.map((d, i) => `${ROUTE[i]} → ${d}`), stepMs },
    parts: [
      ...puzzles.map((p) => ({ ui: 'numeric', q: `Vault puzzle: ${p.q} = ?` } as Part)),
      { ui: 'recall', q: 'Now walk your route backwards: type the code in REVERSE order (digits only).', inputs: 1 },
    ],
    estSec: Math.ceil((len * stepMs) / 1000) + 30,
    key: { parts: [...puzzles.map((p) => ({ t: 'num', a: p.a } as PartKey)), { t: 'words', a: [code.slice().reverse().join('')] }] },
  };
}

// ---------- Spatial ----------

function growShape(rng: Rng, n: number): Cells {
  const cells: Cells = [[0, 0]];
  const has = (x: number, y: number) => cells.some((c) => c[0] === x && c[1] === y);
  while (cells.length < n) {
    const [x, y] = rng.pick(cells);
    const [dx, dy] = rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]);
    if (!has(x + dx, y + dy)) cells.push([x + dx, y + dy]);
  }
  return normShape(cells);
}
const CUBE_NETS: Cells[] = [ // the 11 cube nets
  [[0, 1], [1, 1], [2, 1], [3, 1], [0, 0], [0, 2]], [[0, 1], [1, 1], [2, 1], [3, 1], [0, 0], [1, 2]],
  [[0, 1], [1, 1], [2, 1], [3, 1], [0, 0], [2, 2]], [[0, 1], [1, 1], [2, 1], [3, 1], [0, 0], [3, 2]],
  [[0, 1], [1, 1], [2, 1], [3, 1], [1, 0], [1, 2]], [[0, 1], [1, 1], [2, 1], [3, 1], [1, 0], [2, 2]],
  [[0, 0], [1, 0], [1, 1], [2, 1], [3, 1], [3, 2]].map(([x, y]) => [x, y] as [number, number]),
  [[0, 0], [1, 0], [2, 0], [2, 1], [3, 1], [4, 1]], [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]],
  [[0, 0], [1, 0], [1, 1], [2, 1], [3, 1], [1, 2]], [[0, 0], [1, 0], [1, 1], [2, 1], [3, 1], [2, 2]],
];

/** Rotation (levels 1–4): which option is the shape turned, not flipped? Nets (5+): which folds into a cube? */
export function rotationNets(rng: Rng, level: Level): GenOut {
  const labels = ['A', 'B', 'C', 'D'];
  if (level <= 4) {
    for (;;) {
      const target = growShape(rng, level <= 2 ? 5 : level >= 4 ? 7 : 6);
      const rots = rotations(target);
      if (new Set(rots.map(shapeKey)).size < 4) continue; // needs 4 distinct turns
      const mir = rotations(mirror(target));
      if (mir.some((m) => rots.some((r) => shapeKey(r) === shapeKey(m)))) continue; // flipping must differ from turning
      const correct = rots[rng.int(1, 3)];
      const distractors = rng.sample(mir, 3);
      const { options: shapes, answer } = shuffleOptions(rng, correct, distractors);
      return {
        parts: [{ ui: 'shapes', q: 'Which option is the shape above, only TURNED (not flipped)?', target, shapes: shapes as Shape[], options: labels }],
        estSec: 15, key: { parts: [{ t: 'one', a: answer }] },
      };
    }
  }
  const net = rng.pick(CUBE_NETS);
  let correct: Cells = normShape(net);
  for (let i = rng.int(0, 3); i > 0; i--) correct = rotations(correct)[1];
  if (rng.chance(0.5)) correct = mirror(correct);
  const bad: Cells[] = [];
  while (bad.length < 3) {
    const s = growShape(rng, 6);
    if (!foldsToCube(s) && !bad.some((b) => shapeKey(b) === shapeKey(s))) bad.push(s);
  }
  const { options: shapes, answer } = shuffleOptions(rng, correct, bad);
  return {
    parts: [{ ui: 'shapes', q: 'Which of these flat patterns folds into a closed cube?', shapes: shapes as Shape[], options: labels }],
    estSec: 25, key: { parts: [{ t: 'one', a: answer }] },
  };
}

// ---------- Language ----------

/** Pick the most precise word for the stated meaning. */
export function wordPrecision(rng: Rng, _level: Level): GenOut {
  const it = rng.pick(PRECISION);
  const correct = it.options[it.a];
  const { options, answer } = shuffleOptions(rng, correct, it.options.filter((_, i) => i !== it.a));
  return {
    stage: { text: it.s },
    parts: [{ ui: 'choice', q: 'Which word fits the meaning most precisely?', options }],
    estSec: 12, key: { parts: [{ t: 'one', a: answer }] },
  };
}

/** Read a short passage, hide it, then explain it aloud (or typed) for two minutes. */
export function spokenRecall(rng: Rng, _level: Level): GenOut {
  const p = rng.pick(PASSAGES);
  return {
    stage: { text: `${p.title}\n\n${p.text}`, hideOnContinue: true },
    parts: [{ ui: 'explain', q: 'Explain the passage in your own words, as if to a friend, for up to two minutes. Speak (where your browser supports it) or type.', explain: { seconds: 120 } }],
    estSec: 220, key: { parts: [{ t: 'ideas', a: p.ideas }] },
  };
}

// ---------- Signature: liar's boardroom ----------

const REGIONS = ['North', 'South', 'East', 'West'];
/** Four short reports from one dataset; one conflicts with the numbers. A chart title may overstate its data. */
export function liarsBoardroom(rng: Rng, level: Level): GenOut {
  for (;;) {
    const vals = REGIONS.map(() => rng.int(30, 140) * 10);
    const sorted = vals.slice().sort((a, b) => b - a);
    const ratio = sorted[0] / sorted[1];
    if (sorted[0] === sorted[1] || ratio > 1.6) continue;
    const total = vals.reduce((s, v) => s + v, 0);
    const [i, j, k] = rng.sample([0, 1, 2, 3], 3);
    const share = Math.round((vals[k] / total) * 100);
    const reports = [
      { text: (n: number) => `${REGIONS[i]} sold ${n.toLocaleString('en-US')} units.`, v: vals[i] },
      { text: (n: number) => `${REGIONS[i]} sold ${n.toLocaleString('en-US')} ${vals[i] >= vals[j] ? 'more' : 'fewer'} units than ${REGIONS[j]}.`, v: Math.abs(vals[i] - vals[j]) },
      { text: (n: number) => `${REGIONS[j]} and ${REGIONS[k]} together sold ${n.toLocaleString('en-US')} units.`, v: vals[j] + vals[k] },
      { text: (n: number) => `${REGIONS[k]} made up ${n}% of all units sold.`, v: share },
    ];
    if (reports[1].v === 0) continue;
    const order = rng.shuffle([0, 1, 2, 3]);
    const liar = rng.int(0, 3);
    const lines = order.map((r, pos) => {
      const rep = reports[r];
      let n = rep.v;
      if (pos === liar) n = r === 3 ? Math.max(1, rep.v + rng.pick([-9, -7, 6, 8])) + (rep.v <= 9 ? 9 : 0) : rep.v + (rep.v > 300 ? rng.pick([-1, 1]) : 1) * rng.int(8, 25) * 10;
      return `Report ${pos + 1}: ${rep.text(n)}`;
    });
    const top = REGIONS[vals.indexOf(sorted[0])];
    const overstated = rng.chance(level >= 5 ? 0.5 : 0.4);
    const title = overstated ? `${top} sold more than double every other region` : rng.pick([`${top} led sales this quarter`, `Sales were highest in ${top}`]);
    return {
      stage: {
        text: `Quarterly units sold by region. Exactly one report conflicts with the chart.\n${lines.join('\n')}`,
        bars: { title, labels: REGIONS, values: vals, unit: 'units' },
      },
      parts: [
        { ui: 'choice', q: 'Which report conflicts with the numbers?', options: ['Report 1', 'Report 2', 'Report 3', 'Report 4'] },
        { ui: 'choice', q: `Is the chart title “${title}” supported by its data?`, options: ['Supported', 'Overstated'] },
      ],
      estSec: 45 + level * 3,
      key: { parts: [{ t: 'one', a: liar }, { t: 'one', a: overstated ? 1 : 0 }] },
    };
  }
}

// ---------- Signature: evidence market ----------

export const MARKET_CAUSES: { cause: string; rules: string }[] = [
  { cause: 'Database overload', rules: 'Database CPU stayed below 40% throughout the outage.' },
  { cause: 'Bad deploy', rules: 'No deploys happened in the 48 hours before the outage.' },
  { cause: 'Network partition', rules: 'Every region could reach every other region the whole time.' },
  { cause: 'Expired certificate', rules: 'Every TLS certificate is valid for at least another six months.' },
  { cause: 'DNS misconfiguration', rules: "DNS records haven't changed in a month and resolve correctly." },
  { cause: 'Disk full', rules: 'Every disk was below 60% full during the outage.' },
];
export const MARKET_USELESS = ['The outage began during peak evening traffic.', 'Several customers reported the problem on social media.', 'The on-call engineer was paged within two minutes.'];

/** Start with 100 points; buy clues, then accuse a cause. One costly clue adds nothing. */
export function evidenceMarket(rng: Rng, level: Level): GenOut {
  const picked = rng.sample(MARKET_CAUSES, 4);
  const truth = rng.int(0, 3);
  const clues = picked
    .map((c, i) => (i === truth ? null : { label: `Check: ${c.cause.toLowerCase()}`, cost: rng.int(6, 14), text: c.rules }))
    .filter((x): x is { label: string; cost: number; text: string } => !!x);
  clues.push({ label: 'Full incident timeline', cost: L(level, [20, 25, 25, 30]), text: rng.pick(MARKET_USELESS) });
  const order = rng.shuffle([...clues.keys()]);
  const shuffled = order.map((i) => clues[i]);
  return {
    stage: { text: 'Checkout is failing for every customer. One of four causes is responsible. Each clue costs points; you may accuse at any time.' },
    parts: [{ ui: 'market', q: 'Buy only the clues that could change your answer, then accuse a cause.', market: { budget: 100, causes: picked.map((c) => c.cause), clues: shuffled } }],
    estSec: 60, key: { parts: [{ t: 'market', a: truth, useless: order.indexOf(clues.length - 1) }] },
  };
}

// ---------- Decisions: pressure ladder ----------

/** A calm round, a paced reset, then the same task with shorter response windows. */
export function pressureLadder(rng: Rng, level: Level): GenOut {
  const n = 5;
  const calmMs = 2500;
  const pressMs = Math.max(600, L(level, [1300, 1150, 1000, 850]));
  const parts: Part[] = [];
  const keys: PartKey[] = [];
  const flank = (windowMs: number) => {
    const mid = rng.pick<'L' | 'R'>(['L', 'R']);
    const side = rng.chance(0.4) ? mid : mid === 'L' ? 'R' : 'L';
    const sym = (d: string) => (d === 'L' ? '<' : '>');
    parts.push({ ui: 'direction', q: 'Middle arrow?', windowMs, direction: { tokens: [0, 1, 2, 3, 4].map((i) => ({ t: sym(i === 2 ? mid : side), size: 'l' as const })), dirs: ['L', 'R'] } });
    keys.push({ t: 'dir', a: mid });
  };
  for (let i = 0; i < n; i++) flank(calmMs);
  parts.push({ ui: 'pause', q: 'Paced reset: breathe in for 4, out for 6. The next round is faster.', pauseSec: 15 });
  keys.push({ t: 'none' });
  for (let i = 0; i < n; i++) flank(pressMs);
  return { parts, estSec: Math.ceil((n * calmMs + n * pressMs) / 1000) + 15 + 6, key: { parts: keys } };
}

// ---------- Multitasking: parallel lanes ----------

const SYLLABLES = ['ka', 'ro', 'mi', 'tu', 'ze', 'la', 'po', 'ni', 'su', 've', 'da', 'fi'];
const TOKENS = 'BDFGHKLMNPRSTVZ'.split('');

/** Normalised forms used to compare lane values (shared with scoring). */
export const laneNorm = (kind: 'num' | 'str' | 'seq', v: unknown): string => {
  const s = String(v ?? '').trim();
  if (kind === 'num') return s.replace(/[,\s]/g, '').replace('−', '-');
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
};

/**
 * Two to four hidden values change one update at a time, mixed across lanes: numbers (+ − × ÷ and,
 * higher up, other lanes), words built from syllables, and token lists. Mid-run probes pause the
 * stream to ask one lane's current value; the end asks every lane and the order of some updates.
 */
export function parallelLanes(rng: Rng, level: Level): GenOut {
  const nLanes = level <= 3 ? 2 : level <= 6 ? 3 : 4;
  const kinds = (['num', 'str', 'num', 'seq'] as const).slice(0, nLanes);
  const names = ['A', 'B', 'C', 'D'].slice(0, nLanes);
  const nSteps = lerp(level, 8, 22);
  const stepMs = lerp(level, 2800, 1300);
  const bound = level >= 8 ? 999 : 200;
  const cross = level >= 6;
  for (;;) {
    const val: (number | string | string[])[] = kinds.map((k) =>
      k === 'num' ? rng.int(level >= 6 ? 10 : 2, level >= 6 ? 30 : 9) : k === 'str' ? rng.pick(SYLLABLES) : [rng.pick(TOKENS)]);
    const startText = (i: number) => {
      const v = val[i];
      return kinds[i] === 'num' ? String(v) : kinds[i] === 'str' ? `"${v}"` : `[${(v as string[]).join(' ')}]`;
    };
    const lanes = kinds.map((kind, i) => ({ name: names[i], kind, start: startText(i) }));
    const show = (i: number) => (kinds[i] === 'seq' ? (val[i] as string[]).join('') : String(val[i]));
    const steps: { lane: number; text: string }[] = [];
    const after: string[][] = []; // every lane's value after each step
    // each lane gets at least two updates; the rest are random
    const laneOrder = rng.shuffle([...[...Array(nLanes).keys()].flatMap((i) => [i, i]), ...[...Array(Math.max(0, nSteps - 2 * nLanes))].map(() => rng.int(0, nLanes - 1))]);
    let ok = true;
    for (const i of laneOrder) {
      const n = names[i];
      let text = '';
      if (kinds[i] === 'num') {
        const v = val[i] as number;
        const other = cross ? kinds.findIndex((k, j) => k === 'num' && j !== i) : -1;
        const op = rng.weighted<string>([['+', 3], ['−', 3], ['×', level >= 4 ? 1.5 : 0], ['÷', level >= 8 ? 1 : 0], ['lane', other >= 0 ? 1.2 : 0]]);
        if (op === '+') { const k = rng.int(2, level >= 6 ? 19 : 9); val[i] = v + k; text = `${n} ← ${n} + ${k}`; }
        else if (op === '−') { const k = rng.int(2, level >= 6 ? 19 : 9); val[i] = v - k; text = `${n} ← ${n} − ${k}`; }
        else if (op === '×') { const k = rng.int(2, 3); val[i] = v * k; text = `${n} ← ${n} × ${k}`; }
        else if (op === '÷') {
          const k = [2, 3, 4, 5].find((d) => v % d === 0 && v !== 0);
          if (!k) { val[i] = v + 4; text = `${n} ← ${n} + 4`; } else { val[i] = v / k; text = `${n} ← ${n} ÷ ${k}`; }
        } else { const o = val[other] as number; val[i] = v + o; text = `${n} ← ${n} + ${names[other]}`; }
        if (Math.abs(val[i] as number) > bound) { ok = false; break; }
      } else if (kinds[i] === 'str') {
        const v = val[i] as string;
        const op = rng.weighted<string>([['append', 3], ['prepend', 2], ['drop', v.length > 2 ? 1.5 : 0], ['reverse', level >= 6 ? 1 : 0]]);
        if (op === 'append') { const syl = rng.pick(SYLLABLES); val[i] = v + syl; text = `${n} ← ${n} + "${syl}"`; }
        else if (op === 'prepend') { const syl = rng.pick(SYLLABLES); val[i] = syl + v; text = `${n} ← "${syl}" + ${n}`; }
        else if (op === 'drop') { val[i] = v.slice(0, -1); text = `${n} ← ${n} without its last letter`; }
        else { val[i] = [...v].reverse().join(''); text = `${n} ← ${n} reversed`; }
        if ((val[i] as string).length > 12) { ok = false; break; }
      } else {
        const v = val[i] as string[];
        if (v.length > 1 && (v.length >= 5 || rng.chance(0.4))) { val[i] = v.slice(1); text = `${n} ← drop the first item of ${n}`; }
        else { const tk = rng.pick(TOKENS); val[i] = [...v, tk]; text = `${n} ← add ${tk} to the end of ${n}`; }
      }
      steps.push({ lane: i, text });
      after.push(names.map((_, j) => show(j)));
    }
    if (!ok) continue;
    // probes: pause after a step and ask one lane's current value
    const nProbes = level <= 2 ? 0 : level <= 7 ? 1 : level <= 9 ? 2 : 3;
    const probeAt = rng.sample([...Array(Math.max(0, steps.length - 5)).keys()].map((x) => x + 3), nProbes).sort((a, b) => a - b);
    const probes = probeAt.map((a) => ({ after: a, lane: rng.int(0, nLanes - 1) }));
    // order question over updates with distinct texts
    const nOrder = level <= 3 ? 3 : level <= 7 ? 4 : 5;
    const uniq = [...steps.keys()].filter((i) => steps.findIndex((s) => s.text === steps[i].text) === i);
    if (uniq.length < nOrder) continue;
    const chosen = rng.sample(uniq, nOrder);
    const segOrder = rng.shuffle(chosen);
    const orderSegs = segOrder.map((i) => steps[i].text);
    const order = chosen.slice().sort((a, b) => a - b).map((i) => segOrder.indexOf(i));
    return {
      parts: [{
        ui: 'lanes',
        q: 'Keep every lane\'s value in your head as the updates arrive. The stream may pause to ask for a lane; at the end give every lane, then the order of some updates.',
        lanes: { lanes, steps, stepMs, probes, orderSegs },
      }],
      estSec: Math.ceil((steps.length * stepMs) / 1000) + 10 * nProbes + 9 * nLanes + 6 * nOrder + 8,
      key: {
        parts: [{
          t: 'lanes',
          probes: probes.map((p) => after[p.after][p.lane]),
          finals: names.map((_, j) => show(j)),
          order,
        }],
      },
    };
  }
}
