// Number sense, spatial and judgment generators (real-world framed where possible).
import type { GenOut, GraphSpec, Level } from '../types.ts';
import { Rng, shuffleOptions } from '../rng.ts';
import { failingDependents, foldPunch, modPow, type Fold } from '../solvers.ts';
import { DAYS, SERVICES } from '../data/words.ts';
import { at, lerp } from '../scale.ts';

const fmt = (n: number) => n.toLocaleString('en-US');

// ---------- Number sense ----------
/** 47 × 53 = 50² − 3² */
export function structureShortcut(rng: Rng, level: Level): GenOut {
  let a: number, b: number, hint: string;
  if (level <= 4) {
    const m = rng.int(2, 9) * 10, d = rng.int(1, level <= 2 ? 3 : 5);
    a = m - d; b = m + d; hint = 'Look for a shared midpoint.';
  } else if (level <= 6) {
    const m = rng.int(2, 9) * 10, d = rng.int(1, 4) * (rng.chance(0.5) ? 1 : -1);
    a = m + d; b = m + d; hint = 'Square near a round number.';
  } else if (level <= 8) {
    a = rng.pick([99, 101, 999, 25, 125]); b = rng.int(12, 89); hint = 'Use a round neighbour.';
  } else {
    // three-digit midpoints and squares, no hint
    const m = rng.int(11, 39) * 10, d = rng.int(1, 9);
    if (rng.chance(0.5)) { a = m - d; b = m + d; } else { a = m + d; b = m + d; }
    hint = 'Find the structure.';
  }
  return {
    parts: [{ ui: 'numeric', q: `${a} × ${b} = ?  (${hint})` }],
    estSec: 25 + level * 2, key: { parts: [{ t: 'num', a: a * b }] },
  };
}

/** What day is 100 days after Monday? */
export function calendarJump(rng: Rng, level: Level): GenOut {
  const start = rng.int(0, 6);
  const n = rng.int(10, at(level, [60, 100, 200, 300, 400, 700, 1000, 2000, 5000, 10000]));
  const ans = (start + n) % 7;
  const back = level >= 5 && rng.chance(0.4);
  const target = back ? (((start - n) % 7) + 7) % 7 : ans;
  return {
    parts: [{ ui: 'choice', q: `What day is ${n} days ${back ? 'before' : 'after'} ${DAYS[start]}?`, options: DAYS.slice() }],
    estSec: 25, key: { parts: [{ t: 'one', a: target }] },
  };
}

/** Remainder of 7^100 divided by 5? */
export function cycleFinder(rng: Rng, level: Level): GenOut {
  const base = rng.int(2, 9);
  const exp = rng.int(20, at(level, [60, 90, 120, 300, 500, 1000, 2000, 5000, 10000, 20000]));
  const mod = level <= 4 ? rng.pick([3, 4, 5, 10]) : level <= 7 ? rng.pick([6, 7, 9, 11]) : rng.pick([7, 9, 11, 13, 12]);
  const ask = mod === 10 ? `last digit of ${base}^${exp}` : `remainder of ${base}^${exp} divided by ${mod}`;
  return {
    parts: [{ ui: 'numeric', q: `What is the ${ask}?` }],
    estSec: 40 + level * 6, key: { parts: [{ t: 'num', a: modPow(base, exp, mod) }] },
  };
}

// ---------- Dashboard liar ----------
interface Field { label: string; value: number; show: (v: number) => string }
interface Constraint { fields: number[]; solve: (target: number, v: number[]) => number | null; holds: (v: number[]) => boolean }

/** Exactly one field can be changed to make every constraint hold. */
export function liarCandidates(fields: Field[], cons: Constraint[]): number[] {
  const vals = fields.map((f) => f.value);
  const out: number[] = [];
  fields.forEach((_, f) => {
    const involved = cons.filter((c) => c.fields.includes(f));
    if (cons.filter((c) => !c.fields.includes(f)).some((c) => !c.holds(vals))) return;
    if (involved.length === 0) return;
    const sol = involved[0].solve(f, vals);
    if (sol === null) return;
    const trial = vals.slice(); trial[f] = sol;
    if (involved.every((c) => c.holds(trial))) out.push(f);
  });
  return out;
}

// shown percentages are whole numbers, so anything within rounding reads as consistent to a person
const close = (a: number, b: number, tol = 0.5) => Math.abs(a - b) < tol;

function dashboardFamily(rng: Rng): { title: string; fields: Field[]; cons: Constraint[] } {
  const fam = rng.int(0, 2);
  if (fam === 0) {
    const req = rng.int(8, 60) * 100, rate = rng.pick([1, 2, 3, 4, 5, 6, 8]);
    const err = (req * rate) / 100;
    const fields: Field[] = [
      { label: 'Requests', value: req, show: fmt }, { label: 'Errors', value: err, show: fmt },
      { label: 'Successful', value: req - err, show: fmt }, { label: 'Error rate', value: rate, show: (v) => `${v}%` },
    ];
    const cons: Constraint[] = [
      { fields: [0, 1, 2], holds: (v) => v[0] - v[1] === v[2], solve: (t, v) => (t === 0 ? v[1] + v[2] : t === 1 ? v[0] - v[2] : v[0] - v[1]) },
      { fields: [0, 1, 3], holds: (v) => close((v[1] / v[0]) * 100, v[3]), solve: (t, v) => (t === 0 ? (v[1] * 100) / v[3] : t === 1 ? (v[0] * v[3]) / 100 : (v[1] / v[0]) * 100) },
    ];
    return { title: 'API health, last hour', fields, cons };
  }
  if (fam === 1) {
    const orders = rng.int(20, 90) * 10, avg = rng.int(12, 60), refunds = rng.int(1, 20) * 50;
    const revenue = orders * avg;
    const fields: Field[] = [
      { label: 'Orders', value: orders, show: fmt }, { label: 'Average order', value: avg, show: (v) => `$${v}` },
      { label: 'Revenue', value: revenue, show: (v) => `$${fmt(v)}` }, { label: 'Refunds', value: refunds, show: (v) => `$${fmt(v)}` },
      { label: 'Net', value: revenue - refunds, show: (v) => `$${fmt(v)}` },
    ];
    const cons: Constraint[] = [
      { fields: [0, 1, 2], holds: (v) => v[0] * v[1] === v[2], solve: (t, v) => (t === 0 ? v[2] / v[1] : t === 1 ? v[2] / v[0] : v[0] * v[1]) },
      { fields: [2, 3, 4], holds: (v) => v[2] - v[3] === v[4], solve: (t, v) => (t === 2 ? v[3] + v[4] : t === 3 ? v[2] - v[4] : v[2] - v[3]) },
    ];
    return { title: 'Shop sales, yesterday', fields, cons };
  }
  const visitors = rng.int(20, 90) * 100, conv = rng.pick([2, 4, 5, 8, 10]);
  const signups = (visitors * conv) / 100, paidPct = rng.pick([10, 20, 25, 50]);
  const paid = (signups * paidPct) / 100;
  const fields: Field[] = [
    { label: 'Visitors', value: visitors, show: fmt }, { label: 'Sign-ups', value: signups, show: fmt },
    { label: 'Sign-up rate', value: conv, show: (v) => `${v}%` }, { label: 'Paid', value: paid, show: fmt },
    { label: 'Paid share of sign-ups', value: paidPct, show: (v) => `${v}%` },
  ];
  const cons: Constraint[] = [
    { fields: [0, 1, 2], holds: (v) => close((v[1] / v[0]) * 100, v[2]), solve: (t, v) => (t === 0 ? (v[1] * 100) / v[2] : t === 1 ? (v[0] * v[2]) / 100 : (v[1] / v[0]) * 100) },
    { fields: [1, 3, 4], holds: (v) => close((v[3] / v[1]) * 100, v[4]), solve: (t, v) => (t === 1 ? (v[3] * 100) / v[4] : t === 3 ? (v[1] * v[4]) / 100 : (v[3] / v[1]) * 100) },
  ];
  return { title: 'Sign-up funnel, this week', fields, cons };
}

/** Requests 1,200; errors 36; success 1,164; error rate 4%. Which is wrong? */
export function dashboardLiar(rng: Rng, level: Level): GenOut {
  for (;;) {
    const { title, fields, cons } = dashboardFamily(rng);
    if (fields.some((x) => !Number.isInteger(x.value))) continue;
    const liar = rng.int(0, fields.length - 1);
    const f = fields[liar];
    const isPct = f.show(1).endsWith('%');
    const delta = isPct ? rng.pick([1, 2, -1]) : Math.max(1, Math.round(f.value * rng.pick([0.1, 0.2, 0.05]) / 10) * 10) * (rng.chance(0.5) ? 1 : -1);
    if (f.value + delta <= 0) continue;
    f.value += delta;
    if (cons.every((c) => c.holds(fields.map((x) => x.value)))) continue;
    const cands = liarCandidates(fields, cons);
    if (cands.length !== 1 || cands[0] !== liar) continue;
    return {
      stage: { text: `${title}\n${fields.map((x) => `${x.label}: ${x.show(x.value)}`).join('\n')}` },
      parts: [{ ui: 'choice', q: 'Exactly one figure is inconsistent. Which?', options: fields.map((x) => x.label) }],
      estSec: 45 + level * 3, key: { parts: [{ t: 'one', a: liar }] },
    };
  }
}

/** Illness 1 in 1,000; test catches 99%; false positives 5%. Chance of illness after a positive? */
export function baseRate(rng: Rng, level: Level): GenOut {
  for (;;) {
    const per = rng.pick([100, 200, 500, 1000, 2000]);
    const sens = rng.pick([80, 90, 95, 99]);
    const fpr = rng.pick([1, 2, 5, 10]);
    const p = 1 / per;
    const post = (sens / 100 * p) / (sens / 100 * p + fpr / 100 * (1 - p)) * 100;
    const r = (x: number) => `${x < 10 ? x.toFixed(1) : Math.round(x)}%`;
    const correct = r(post);
    const distract = [...new Set([r(sens), r(100 - fpr), r(Math.min(99, post * 10)), r(post / 5)])].filter((d) => d !== correct);
    if (distract.length < 3) continue;
    const ctx = rng.pick([
      ['A condition affects', 'a screening test', 'has the condition'],
      ['A fraud pattern affects', 'a fraud alert', 'is fraudulent'],
      ['A defect affects', 'a factory sensor', 'is defective'],
    ]);
    const unit = ctx[0].startsWith('A condition') ? 'people' : ctx[0].startsWith('A fraud') ? 'transactions' : 'parts';
    const { options, answer } = shuffleOptions(rng, correct, distract.slice(0, 3));
    return {
      stage: { text: `${ctx[0]} 1 in ${fmt(per)} ${unit}. ${ctx[1][0].toUpperCase()}${ctx[1].slice(1)} catches ${sens}% of true cases and wrongly flags ${fpr}% of the rest.` },
      parts: [{ ui: 'choice', q: `One is flagged. Roughly what is the chance it ${ctx[2]}?`, options }],
      estSec: 60, key: { parts: [{ t: 'one', a: answer }] },
    };
  }
}

// ---------- Judgment ----------
/** A: 60% gain 100, 40% lose 100. B: 10% gain 500, 90% lose 40. */
export function expectedValue(rng: Rng, level: Level): GenOut {
  for (;;) {
    const mk = () => {
      const p = rng.pick([10, 20, 25, 40, 50, 60, 75, 80, 90]);
      const gain = rng.int(1, level >= 8 ? 90 : level >= 5 ? 50 : 20) * 10, loss = rng.int(1, level >= 8 ? 40 : 20) * 5;
      return { p, gain, loss, ev: (p * gain - (100 - p) * loss) / 100 };
    };
    const a = mk(), b = mk();
    if (!Number.isInteger(a.ev) || !Number.isInteger(b.ev) || Math.abs(a.ev - b.ev) < 2) continue;
    const better = a.ev > b.ev ? 0 : 1;
    const desc = (o: typeof a, n: string) => `${n}: ${o.p}% chance to gain ${o.gain}, ${100 - o.p}% chance to lose ${o.loss}.`;
    return {
      stage: { text: `${desc(a, 'Option A')}\n${desc(b, 'Option B')}` },
      parts: [
        { ui: 'choice', q: 'Which has the higher average outcome?', options: ['Option A', 'Option B'] },
        { ui: 'numeric', q: 'What is that option\'s expected value per play?' },
      ],
      estSec: 50 + level * 3,
      key: { parts: [{ t: 'one', a: better }, { t: 'num', a: better === 0 ? a.ev : b.ev }] },
    };
  }
}

// ---------- Spatial ----------
const HEAD = ['north', 'east', 'south', 'west'];
const VEC = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Face north. Turn right, walk 3; turn right, walk 4. Distance from start? */
export function mindWalk(rng: Rng, level: Level): GenOut {
  const legs = lerp(level, 2, 7);
  for (;;) {
    let h = 0, x = 0, y = 0;
    const steps: string[] = [];
    for (let i = 0; i < legs; i++) {
      const turn = rng.pick(level >= 5 ? ['right', 'left', 'around'] : ['right', 'left']);
      h = (h + (turn === 'right' ? 1 : turn === 'left' ? 3 : 2)) % 4;
      const d = rng.pick([2, 3, 4, 5, 6, 8, 12]);
      x += VEC[h][0] * d; y += VEC[h][1] * d;
      steps.push(`turn ${turn}, walk ${d}`);
    }
    const dist = Math.hypot(x, y);
    if (!Number.isInteger(dist) || dist === 0) continue;
    return {
      stage: { text: `Face north. Then: ${steps.join('; ')}.` },
      parts: [
        { ui: 'choice', q: 'Which way are you facing now?', options: HEAD.map((s) => s[0].toUpperCase() + s.slice(1)) },
        { ui: 'numeric', q: 'Straight-line distance from the start?' },
      ],
      estSec: 30 + legs * 8, key: { parts: [{ t: 'one', a: h }, { t: 'num', a: dist }] },
    };
  }
}

/** Fold a square in half twice; punch once. Holes on opening? */
export function foldAndPunch(rng: Rng, level: Level): GenOut {
  const nFolds = at(level, [1, 2, 2, 2, 3, 3, 3, 3, 4, 4]);
  const folds: Fold[] = [];
  for (let i = 0; i < nFolds; i++) folds.push(rng.pick<Fold>(['L', 'R', 'T', 'B']));
  const onFold = level >= 7 && rng.chance(0.5);
  // compute final region to place the punch
  let r = { x0: 0, x1: 1, y0: 0, y1: 1 };
  let lastLine: { axis: 'x' | 'y'; at: number } = { axis: 'x', at: 0.5 };
  for (const f of folds) {
    const mx = (r.x0 + r.x1) / 2, my = (r.y0 + r.y1) / 2;
    if (f === 'L') { r = { ...r, x0: mx }; lastLine = { axis: 'x', at: mx }; }
    if (f === 'R') { r = { ...r, x1: mx }; lastLine = { axis: 'x', at: mx }; }
    if (f === 'T') { r = { ...r, y0: my }; lastLine = { axis: 'y', at: my }; }
    if (f === 'B') { r = { ...r, y1: my }; lastLine = { axis: 'y', at: my }; }
  }
  const cx = r.x0 + (r.x1 - r.x0) * 0.37, cy = r.y0 + (r.y1 - r.y0) * 0.41;
  const punch: [number, number] = onFold ? (lastLine.axis === 'x' ? [lastLine.at, cy] : [cx, lastLine.at]) : [cx, cy];
  const holes = foldPunch(folds, punch).length;
  const name: Record<Fold, string> = { L: 'left half over the right', R: 'right half over the left', T: 'top half down over the bottom', B: 'bottom half up over the top' };
  return {
    stage: { text: `A square sheet is folded: ${folds.map((f) => name[f]).join(', then ')}. One hole is punched through every layer ${onFold ? 'exactly on the last fold line' : 'away from all folds and edges'}.` },
    parts: [{ ui: 'numeric', q: 'How many holes when the sheet is fully opened?' }],
    estSec: 30 + nFolds * 8, key: { parts: [{ t: 'num', a: holes }] },
  };
}

/** Study a service graph; it vanishes; which services fail if one stops? */
export function blackoutMap(rng: Rng, level: Level): GenOut {
  const n = Math.min(SERVICES.length, lerp(level, 6, 11));
  for (;;) {
    const nodes = rng.sample(SERVICES, n);
    const order = rng.shuffle([...Array(n).keys()]); // topological order: later depends on earlier
    const edges: [number, number][] = [];
    for (let i = 1; i < n; i++) {
      const k = rng.int(1, Math.min(2, i));
      for (const j of rng.sample(order.slice(0, i), k)) edges.push([order[i], j]);
    }
    const graph: GraphSpec = { nodes, edges, note: 'An arrow X → Y means X depends on Y.' };
    const asks = level >= 8 ? 3 : level >= 5 ? 2 : 1;
    const downs = rng.sample([...Array(n).keys()], asks);
    const sets = downs.map((d) => failingDependents(n, edges, d));
    if (sets.some((s) => s.length === 0 || s.length >= n - 2)) continue;
    const studyMs = lerp(level, 30000, 18000);
    return {
      stage: { graph, studyMs },
      parts: downs.map((d) => ({ ui: 'multi' as const, q: `${nodes[d]} stops. Which other services fail?`, options: nodes.filter((_, i) => i !== d) })),
      estSec: studyMs / 1000 + 25 * asks,
      key: {
        parts: downs.map((d, k) => {
          const others = [...Array(n).keys()].filter((i) => i !== d);
          return { t: 'set' as const, a: sets[k].map((i) => others.indexOf(i)).sort((x, y) => x - y) };
        }),
      },
    };
  }
}
