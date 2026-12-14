// Scoring. Accuracy first; speed only through fixed response windows.
// Points = accuracy × level weight (1 at level 1, 3 at level 10).
import type {
  BlockKeys, BlockPublic, ItemKey, ItemRef, ItemResponse, Mode, Part, PartKey, PublicItem, SystemId,
} from './types.ts';
import { levelWeight } from './scale.ts';
import { OK_ACC } from './ladder.ts';
import { laneNorm } from './generators/extra.ts';
import { levenshtein } from './solvers.ts';
import { scoreRewrite } from './recall.ts';

/** A rewrite answer arrives as one string per sentence box (or a single string). */
export const rewriteText = (v: unknown): string =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').join(' ') : typeof v === 'string' ? v : '';

export { levelWeight };
export const MODE_MAX: Record<Mode, number> = { 30: 1000, 20: 667 };
/** Latency slack added to response windows (input + render). */
export const WINDOW_SLACK_MS = 150;
/** Responses faster than this on choice/direction parts are implausible. */
export const FAST_RT_MS = 150;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, '');

function asNumber(v: unknown): number | null {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(/[,\s$£%]/g, '').replace('−', '-'));
    return isFinite(n) ? n : null;
  }
  return null;
}

const asIndexArray = (v: unknown): number[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is number => Number.isInteger(x)))] : [];

/** Accuracy in [0, 1] for one part. */
export function scorePart(key: PartKey, part: Part, v: unknown, rt?: number | null): number {
  // windowed parts: late or missing timing counts as a miss
  if (part.windowMs && key.t !== 'dir') {
    if (typeof rt !== 'number' || rt > part.windowMs + WINDOW_SLACK_MS) return 0;
  }
  let acc = 0;
  switch (key.t) {
    case 'one': {
      const ok = v === key.a || (key.alt ?? []).includes(v as number);
      acc = ok ? 1 : 0;
      break;
    }
    case 'set': {
      const picked = asIndexArray(v);
      const want = new Set(key.a);
      const hits = picked.filter((i) => want.has(i)).length;
      const fa = picked.length - hits;
      acc = want.size === 0 ? (fa === 0 ? 1 : 0) : clamp01((hits - fa) / want.size);
      break;
    }
    case 'num': {
      const n = asNumber(v);
      if (n === null) { acc = 0; break; }
      if (key.lo !== undefined && key.hi !== undefined) acc = n >= key.lo && n <= key.hi ? 1 : 0;
      else acc = Math.abs(n - key.a) <= (key.tol ?? 1e-9) ? 1 : 0;
      break;
    }
    case 'order': {
      const got = asIndexArray(v);
      if (got.length !== key.a.length) { acc = 0; break; }
      const pos = new Map(got.map((x, i) => [x, i]));
      let agree = 0, total = 0;
      for (let i = 0; i < key.a.length; i++) for (let j = i + 1; j < key.a.length; j++) {
        total++;
        if ((pos.get(key.a[i]) ?? -1) < (pos.get(key.a[j]) ?? -1)) agree++;
      }
      acc = total ? agree / total : 1;
      break;
    }
    case 'tags': {
      const got = Array.isArray(v) ? v : [];
      acc = key.a.length ? key.a.filter((t, i) => got[i] === t).length / key.a.length : 1;
      break;
    }
    case 'dir': {
      const inTime = typeof rt === 'number' && rt <= (part.windowMs ?? Infinity) + WINDOW_SLACK_MS;
      if (key.a === null) acc = v === null || v === undefined ? 1 : 0;
      else acc = v === key.a && inTime ? 1 : 0;
      break;
    }
    case 'wait': {
      const t = typeof v === 'number' ? v : null;
      if (key.goAt === null) acc = t === null ? 1 : 0;
      else acc = t !== null && t >= key.goAt && t <= key.goAt + key.windowMs + WINDOW_SLACK_MS ? 1 : 0;
      break;
    }
    case 'stream': {
      const presses = asIndexArray(v);
      const used = new Set<number>();
      let hits = 0;
      for (const t of key.targets) {
        const p = presses.find((x) => (x === t || x === t + 1) && !used.has(x));
        if (p !== undefined) { hits++; used.add(p); }
      }
      const fa = presses.length - used.size;
      acc = key.targets.length ? clamp01((hits - 0.5 * fa) / key.targets.length) : clamp01(1 - 0.25 * fa);
      break;
    }
    case 'words': {
      const got = (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map(norm).filter(Boolean);
      const remaining = key.a.map(norm);
      let matched = 0;
      for (const g of got) {
        const idx = remaining.findIndex((w) => w === g || (/[a-z]/.test(w) && w.length >= 5 && levenshtein(w, g) <= 1));
        if (idx >= 0) { matched++; remaining.splice(idx, 1); }
      }
      acc = key.a.length ? matched / key.a.length : 1;
      break;
    }
    case 'sort': {
      const got = Array.isArray(v) ? v : [];
      acc = key.a.length ? key.a.filter((p, i) => got[i] === p).length / key.a.length : 1;
      break;
    }
    case 'rewrite': {
      acc = scoreRewrite(key.text, rewriteText(v)).acc;
      break;
    }
    case 'seq': {
      const got = Array.isArray(v) ? v : [];
      const eq = (x: unknown, y: unknown) => String(x ?? '').trim().toLowerCase() === String(y).trim().toLowerCase();
      acc = key.a.length ? key.a.filter((x, i) => eq(got[i], x)).length / key.a.length : 1;
      break;
    }
    case 'ospan': {
      const o = (v && typeof v === 'object' ? v : {}) as { eq?: unknown[]; letters?: unknown };
      const typed = (typeof o.letters === 'string' ? o.letters.split('') : Array.isArray(o.letters) ? o.letters.map(String) : [])
        .map((x) => x.trim().toUpperCase()).filter(Boolean);
      const letterAcc = key.letters.filter((l, i) => typed[i] === l.toUpperCase()).length / key.letters.length;
      const eqs = Array.isArray(o.eq) ? o.eq : [];
      const eqAcc = key.eq.filter((t, i) => eqs[i] === t).length / key.eq.length;
      acc = 0.75 * letterAcc + 0.25 * eqAcc;
      break;
    }
    case 'track': {
      const o = (v && typeof v === 'object' ? v : {}) as { err?: unknown; ans?: unknown[] };
      const err = typeof o.err === 'number' && isFinite(o.err) ? o.err : 1;
      const ans = Array.isArray(o.ans) ? o.ans : [];
      const judge = key.truths.length ? key.truths.filter((t, i) => ans[i] === t).length / key.truths.length : 1;
      acc = 0.5 * clamp01(1 - err / 0.3) + 0.5 * judge;
      break;
    }
    case 'storm': {
      const taps = new Set(asIndexArray(v));
      const want = new Set(key.targets);
      const hits = [...taps].filter((i) => want.has(i)).length;
      const fa = taps.size - hits;
      acc = want.size ? clamp01((hits - 0.5 * fa) / want.size) : clamp01(1 - 0.25 * fa);
      break;
    }
    case 'timers': {
      const o = (v && typeof v === 'object' ? v : {}) as { restarts?: unknown[]; answers?: unknown[] };
      let missed = 0, possible = 0;
      key.durs.forEach((d, i) => {
        const raw = Array.isArray(o.restarts?.[i]) ? (o.restarts![i] as unknown[]) : [];
        const ts = [0, ...raw.filter((x): x is number => typeof x === 'number' && x > 0 && x < key.totalMs).sort((a, b) => a - b), key.totalMs];
        possible += Math.ceil(key.totalMs / d);
        for (let j = 1; j < ts.length; j++) if (ts[j] - ts[j - 1] > d + 500) missed++;
      });
      const timerScore = possible ? clamp01(1 - missed / possible) : 1;
      const answers = Array.isArray(o.answers) ? o.answers : [];
      const answered = answers.filter((x) => x !== null && x !== undefined).length;
      const correct = key.answers.filter((a, i) => answers[i] === a).length;
      const puzzle = answered ? (correct / answered) * Math.min(1, answered / 6) : 0;
      acc = 0.5 * timerScore + 0.5 * puzzle;
      break;
    }
    case 'market': {
      const o = (v && typeof v === 'object' ? v : {}) as { bought?: unknown; pick?: unknown };
      const m = part.market;
      const bought = [...new Set(asIndexArray(o.bought))].filter((i) => m && i < m.clues.length);
      const spent = m ? bought.reduce((s, i) => s + m.clues[i].cost, 0) : 0;
      const correct = o.pick === key.a ? 1 : 0;
      acc = clamp01(correct * (1 - 0.5 * Math.min(1, spent / (m?.budget ?? 100))));
      break;
    }
    case 'ideas': {
      const text = ` ${(typeof v === 'string' ? v : '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
      const has = (ph: string) => text.includes(` ${ph.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `);
      acc = key.a.length ? key.a.filter((alts) => alts.some(has)).length / key.a.length : 1;
      break;
    }
    case 'eareye': {
      const o = (v && typeof v === 'object' ? v : {}) as { count?: unknown; sorts?: unknown[] };
      const n = asNumber(o.count);
      const countAcc = n === null ? 0 : n === key.count ? 1 : Math.abs(n - key.count) === 1 ? 0.5 : 0;
      const sorts = Array.isArray(o.sorts) ? o.sorts : [];
      const sortAcc = key.sorts.length ? key.sorts.filter((x, i) => sorts[i] === x).length / key.sorts.length : 1;
      acc = 0.5 * countAcc + 0.5 * sortAcc;
      break;
    }
    case 'lanes': {
      const o = (v && typeof v === 'object' ? v : {}) as { probes?: unknown[]; finals?: unknown[]; order?: unknown };
      const st = part.lanes;
      const kindOf = (lane: number) => st?.lanes[lane]?.kind ?? 'str';
      const scores: number[] = [];
      key.probes.forEach((want, i) => {
        const k = kindOf(st?.probes[i]?.lane ?? 0);
        scores.push(laneNorm(k, o.probes?.[i]) === laneNorm(k, want) ? 1 : 0);
      });
      key.finals.forEach((want, j) => {
        const k = kindOf(j);
        scores.push(laneNorm(k, o.finals?.[j]) === laneNorm(k, want) ? 1 : 0);
      });
      scores.push(scorePart({ t: 'order', a: key.order }, part, o.order ?? null, null));
      acc = scores.reduce((s, x) => s + x, 0) / scores.length;
      break;
    }
    case 'none': acc = 1; break;
  }
  return acc;
}

export interface ItemScore { acc: number; points: number; max: number; correct: boolean; fast: number; timed: number; rts: number[] }

export function scoreItem(item: PublicItem, key: ItemKey, resp?: ItemResponse): ItemScore {
  const w = levelWeight(item.level);
  const accs: number[] = [];
  let fast = 0, timed = 0;
  const rts: number[] = [];
  item.parts.forEach((p, i) => {
    const k = key.parts[i];
    if (k.t === 'none') return; // paced resets and self-reports aren't scored
    const v = resp?.v?.[i];
    const rt = resp?.rt?.[i] ?? null;
    accs.push(resp ? scorePart(k, p, v === undefined ? null : v, rt) : 0);
    if ((p.ui === 'choice' || p.ui === 'direction') && typeof rt === 'number') {
      timed++; rts.push(rt);
      if (rt < FAST_RT_MS) fast++;
    }
  });
  if (item.interrupt && key.interrupt) {
    accs.push(resp ? scorePart(key.interrupt, item.interrupt.part, resp.iv ?? null, resp.irt ?? null) : 0);
  }
  item.interrupts?.forEach((ip, j) => {
    const k = key.interrupts?.[j];
    if (k) accs.push(resp ? scorePart(k, ip.part, resp.ivs?.[j] ?? null, resp.irts?.[j] ?? null) : 0);
  });
  const acc = accs.length ? accs.reduce((s, a) => s + a, 0) / accs.length : 0;
  return { acc, points: acc * w, max: w, correct: acc >= 0.999, fast, timed, rts };
}

export interface MissedItem { itemId: string; ref: ItemRef; q: string; answer: string }

/** What a session showed about one game: the ladder's settled level, or a fixed item's outcome. */
export interface GameResult { game: string; measured: number }

export interface BlockSummary {
  idx: number;
  scored: boolean;
  points: number;
  max: number;
  systems: Partial<Record<SystemId, { c: number; n: number }>>;
  rtMedian: number | null;
  fast: number;
  timed: number;
  answered: number;
  total: number;
  /** Answered items that didn't count as solved (accuracy under OK_ACC). */
  failed?: number;
  missed: MissedItem[];
  /** Per-game levels measured in this block (problem sets and wiki recall). */
  games?: GameResult[];
  /** Highest set level reached per game (for the brief). */
  peaks?: Record<string, number>;
  /** Submitted set levels didn't follow the ladder: the block scores zero. */
  tampered?: boolean;
}

export function answerText(part: Part, key: PartKey): string {
  switch (key.t) {
    case 'one': return part.options?.[key.a] ?? String(key.a);
    case 'set': return key.a.length ? key.a.map((i) => part.options?.[i] ?? i).join('; ') : 'None of them';
    case 'num': return key.lo !== undefined ? `${key.lo}–${key.hi}${part.unit ? ' ' + part.unit : ''}` : `${key.a}${part.unit ? ' ' + part.unit : ''}`;
    case 'order': return key.a.map((i, n) => `${n + 1}. ${part.segments?.[i] ?? i}`).join(' ');
    case 'tags': return key.a.map((t, i) => `${i + 1}: ${part.tags?.[t] ?? t}`).join(', ');
    case 'dir': return key.a ?? 'withhold';
    case 'wait': return 'tap on green';
    case 'stream': return `${key.targets.length} targets`;
    case 'words': return key.a.join(', ');
    case 'sort': return 'follow the current rule';
    case 'rewrite': { const w = key.text.split(/\s+/); return w.length > 40 ? `${w.slice(0, 40).join(' ')}…` : key.text; }
    case 'seq': return key.a.join(', ');
    case 'ospan': return `Letters ${key.letters.join(' ')}`;
    case 'track': return `Equations: ${key.truths.map((t) => (t ? 'true' : 'false')).join(', ')}`;
    case 'storm': return `${key.targets.length} targets`;
    case 'timers': return 'keep every timer running and solve the puzzles';
    case 'market': return part.market?.causes[key.a] ?? String(key.a);
    case 'ideas': return key.a.map((x) => x[0]).join('; ');
    case 'eareye': return `${key.count} numbers above 50`;
    case 'lanes': return `Final values: ${key.finals.map((f, j) => `${part.lanes?.lanes[j]?.name ?? j} = ${f}`).join(', ')}`;
    case 'none': return '';
  }
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function scoreBlock(block: BlockPublic, keys: BlockKeys, responses: Record<string, ItemResponse>): BlockSummary {
  const sum: BlockSummary = {
    idx: block.idx, scored: block.scored, points: 0, max: 0, systems: {}, rtMedian: null,
    fast: 0, timed: 0, answered: 0, total: block.items.length, failed: 0, missed: [],
  };
  const rts: number[] = [];
  for (const item of block.items) {
    const key = keys.keys[item.id];
    if (!key) continue;
    const resp = responses[item.id];
    const s = scoreItem(item, key, resp);
    if (resp) sum.answered++;
    if (resp && s.acc < OK_ACC && key.parts.some((p) => p.t !== 'none')) sum.failed!++;
    sum.points += s.points; sum.max += s.max;
    sum.fast += s.fast; sum.timed += s.timed; rts.push(...s.rts);
    const sys = (sum.systems[item.system] ??= { c: 0, n: 0 });
    sys.n++; sys.c += s.acc;
    // only items that can be rebuilt later (seeded or curated) go to the review queue
    const ref = keys.refs[item.id];
    if (resp && !s.correct && sum.missed.length < 5 && ref && (ref.seed || ref.curatedId)) {
      const pi = item.parts.findIndex((p, i) => scorePart(key.parts[i], p, resp.v?.[i] ?? null, resp.rt?.[i] ?? null) < 0.999);
      const part = item.parts[Math.max(0, pi)];
      sum.missed.push({
        itemId: item.id, ref: keys.refs[item.id],
        q: `${item.title}: ${part.q}`.slice(0, 200),
        answer: answerText(part, key.parts[Math.max(0, pi)]).slice(0, 300),
      });
    }
  }
  sum.rtMedian = median(rts);
  return sum;
}

export interface SessionTotals {
  points: number; max: number; norm: number;
  systems: Partial<Record<SystemId, { acc: number; n: number }>>;
  fast: number; timed: number; flagged: boolean;
}

/** Normalise scored blocks to 1000 (30 min) or 667 (20 min). Unsubmitted scored blocks count as zero. */
export function sessionTotals(mode: Mode, scoredMax: number, summaries: BlockSummary[]): SessionTotals {
  const scored = summaries.filter((s) => s.scored);
  const points = scored.reduce((s, b) => s + b.points, 0);
  const max = Math.max(scoredMax, scored.reduce((s, b) => s + b.max, 0));
  const systems: SessionTotals['systems'] = {};
  const agg: Partial<Record<SystemId, { c: number; n: number }>> = {};
  for (const b of summaries) for (const [k, v] of Object.entries(b.systems) as [SystemId, { c: number; n: number }][]) {
    const a = (agg[k] ??= { c: 0, n: 0 }); a.c += v.c; a.n += v.n;
  }
  for (const [k, v] of Object.entries(agg) as [SystemId, { c: number; n: number }][]) systems[k] = { acc: Math.round((v.c / v.n) * 100) / 100, n: v.n };
  const fast = scored.reduce((s, b) => s + b.fast, 0);
  const timed = scored.reduce((s, b) => s + b.timed, 0);
  return {
    points: Math.round(points * 100) / 100, max,
    norm: max > 0 ? Math.round((points / max) * MODE_MAX[mode]) : 0,
    systems, fast, timed, flagged: timed >= 10 && fast / timed > 0.2,
  };
}

/** Typical item weight for a set item whose level isn't known yet (block never played). */
const SET_ITEM_WEIGHT = levelWeight(5);

/** Maximum points of the scored blocks of a session. Submitted blocks count the items actually
 *  played (adaptive sets vary in length); unsubmitted blocks count an estimate, so they score zero. */
export function scoredMaxOf(blocks: BlockPublic[], summaries: BlockSummary[] = []): number {
  const done = new Map(summaries.map((s) => [s.idx, s]));
  return blocks.filter((b) => b.scored).reduce((s, b) => {
    const sum = done.get(b.idx);
    if (sum) return s + sum.max;
    const fixed = b.items.reduce((t, it) => t + levelWeight(it.level), 0);
    const sets = (b.sets ?? []).reduce((t, st) => t + st.maxItems * SET_ITEM_WEIGHT, 0);
    return s + fixed + sets;
  }, 0);
}

/** One section (block) of a finished quiz, on the same scale as the session's points. */
export interface SectionScore {
  title: string; scored: boolean;
  points: number; max: number;
  /** Level-weighted accuracy 0..1; null when nothing was answered. */
  acc: number | null;
  answered: number; failed: number; total: number;
}

/** Whole numbers close to `xs` that still add up to the rounded total (largest remainder). */
function roundToSum(xs: number[]): number[] {
  const out = xs.map(Math.floor);
  let left = Math.round(xs.reduce((s, x) => s + x, 0)) - out.reduce((s, x) => s + x, 0);
  const order = xs.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; out[i]++; left--; }
  return out;
}

/** Section by section scores. Scored sections add up to the session's points; sections that weren't reached score zero. */
export function sectionScores(mode: Mode, blocks: BlockPublic[], summaries: BlockSummary[]): SectionScore[] {
  const done = new Map(summaries.map((s) => [s.idx, s]));
  const rows = blocks.filter((b) => b.items.length || b.sets?.length).map((b) => {
    const sum = done.get(b.idx);
    const scored = sum?.scored ?? b.scored;
    return { b, sum, scored, points: scored ? sum?.points ?? 0 : 0, max: scored ? scoredMaxOf([b], summaries) : 0 };
  });
  const k = MODE_MAX[mode] / (rows.reduce((s, r) => s + r.max, 0) || 1);
  const points = roundToSum(rows.map((r) => r.points * k)), max = roundToSum(rows.map((r) => r.max * k));
  return rows.map(({ b, sum, scored }, i) => ({
    title: b.title, scored, points: points[i], max: max[i],
    acc: sum && sum.answered > 0 && sum.max > 0 ? Math.round((sum.points / sum.max) * 100) / 100 : null,
    answered: sum?.answered ?? 0, failed: sum?.failed ?? 0, total: sum?.total ?? 0,
  }));
}
