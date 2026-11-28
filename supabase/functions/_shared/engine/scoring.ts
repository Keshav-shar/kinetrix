// Scoring. Accuracy first; speed only through fixed response windows.
// Points = accuracy × level weight. Ignite/reflex blocks are diagnostics only.
import type {
  BlockKeys, BlockPublic, ItemKey, ItemRef, ItemResponse, Level, Mode, Part, PartKey, PublicItem, SystemId,
} from './types.ts';
import { levenshtein } from './solvers.ts';

export const LEVEL_WEIGHT: Record<Level, number> = { 1: 1, 2: 1.5, 3: 2, 4: 3 };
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
export function scorePart(key: PartKey, part: Part, v: unknown, rt?: number | null, conf?: number | null): number {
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
  }
  // calibration: blend correctness with a Brier-style confidence score
  if (part.confidence) {
    const c = typeof conf === 'number' ? clamp01(conf) : 0.5;
    const outcome = acc >= 0.999 ? 1 : 0;
    acc = 0.5 * acc + 0.5 * (1 - (c - outcome) ** 2);
  }
  return acc;
}

export interface ItemScore { acc: number; points: number; max: number; correct: boolean; fast: number; timed: number; rts: number[] }

export function scoreItem(item: PublicItem, key: ItemKey, resp?: ItemResponse): ItemScore {
  const w = LEVEL_WEIGHT[item.level];
  const accs: number[] = [];
  let fast = 0, timed = 0;
  const rts: number[] = [];
  item.parts.forEach((p, i) => {
    const k = key.parts[i];
    const v = resp?.v?.[i];
    const rt = resp?.rt?.[i] ?? null;
    accs.push(resp ? scorePart(k, p, v === undefined ? null : v, rt, resp.conf?.[i] ?? null) : 0);
    if ((p.ui === 'choice' || p.ui === 'direction') && typeof rt === 'number') {
      timed++; rts.push(rt);
      if (rt < FAST_RT_MS) fast++;
    }
  });
  if (item.interrupt && key.interrupt) {
    accs.push(resp ? scorePart(key.interrupt, item.interrupt.part, resp.iv ?? null, resp.irt ?? null, null) : 0);
  }
  const acc = accs.length ? accs.reduce((s, a) => s + a, 0) / accs.length : 0;
  return { acc, points: acc * w, max: w, correct: acc >= 0.999, fast, timed, rts };
}

export interface MissedItem { itemId: string; ref: ItemRef; q: string; answer: string }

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
  missed: MissedItem[];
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
    fast: 0, timed: 0, answered: 0, total: block.items.length, missed: [],
  };
  const rts: number[] = [];
  for (const item of block.items) {
    const key = keys.keys[item.id];
    if (!key) continue;
    const resp = responses[item.id];
    const s = scoreItem(item, key, resp);
    if (resp) sum.answered++;
    sum.points += s.points; sum.max += s.max;
    sum.fast += s.fast; sum.timed += s.timed; rts.push(...s.rts);
    const sys = (sum.systems[item.system] ??= { c: 0, n: 0 });
    sys.n++; sys.c += s.acc;
    if (resp && !s.correct && sum.missed.length < 5 && keys.refs[item.id]) {
      const pi = item.parts.findIndex((p, i) => scorePart(key.parts[i], p, resp.v?.[i] ?? null, resp.rt?.[i] ?? null, null) < 0.999);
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

/** Maximum possible points of the scored blocks of a session. */
export function scoredMaxOf(blocks: BlockPublic[]): number {
  return blocks.filter((b) => b.scored).reduce((s, b) => s + b.items.reduce((t, it) => t + LEVEL_WEIGHT[it.level], 0), 0);
}
