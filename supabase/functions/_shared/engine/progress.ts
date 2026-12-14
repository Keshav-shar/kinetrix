// Personal progression, review scheduling, the post-quiz brief and the safety rules.
import type { BlockPublic, BlockKeys, CuratedItem, GameId, ItemRef, Level, PublicItem, ItemKey, SetSpec, SystemId } from './types.ts';
import { SYSTEMS } from './types.ts';
import { Rng } from './rng.ts';
import { GAME_BY_ID } from './registry.ts';
import { memoryHeistDelayed } from './generators/memory.ts';
import { curatedToGen } from './curated.ts';
import { CURATED_BY_ID } from './registry.ts';
import type { BlockSummary, GameResult, MissedItem, SessionTotals } from './scoring.ts';
import { addDays } from './time.ts';
import { clampLevel, fromOldLevel } from './scale.ts';

// ---------- Levels (tuning rules, not brain-based thresholds) ----------
/** Per system: recent accuracies (for the brief) and the mean working level of its games (1–10). */
export interface SystemLevel { level: Level; recent: number[] }
/** Per game: the level its next set starts at. */
export interface GameLevel { work: number; n: number }
export type Levels = Partial<Record<SystemId, SystemLevel>> & { games?: Record<GameId, GameLevel> };

/** A set starts here when the game has no history: a solid level, not an easy one. */
export const DEFAULT_START = 4;
export const START_MIN = 2;
export const START_MAX = 8;

/** Start level for a game's next set. */
export function startLevelFor(levels: Levels | null | undefined, game: GameId): Level {
  const w = levels?.games?.[game]?.work;
  return Math.max(START_MIN, Math.min(START_MAX, Math.round(w ?? DEFAULT_START)));
}


/** Working levels move halfway toward what each session measured; system levels follow their games. */
export function updateLevels(levels: Levels, systems: SessionTotals['systems'], games: GameResult[] = [], systemOf: (g: GameId) => SystemId | undefined = () => undefined): Levels {
  const out: Levels = JSON.parse(JSON.stringify(levels ?? {}));
  const gl = (out.games ??= {});
  for (const r of games) {
    const m = Math.max(START_MIN, Math.min(9, r.measured));
    const cur = gl[r.game];
    gl[r.game] = cur ? { work: Math.max(START_MIN, Math.min(9, Math.round((cur.work + m) / 2))), n: cur.n + 1 } : { work: m, n: 1 };
  }
  for (const [sys, v] of Object.entries(systems) as [SystemId, { acc: number; n: number }][]) {
    if (!v || v.n < 1) continue;
    const cur = (out[sys] ??= { level: DEFAULT_START, recent: [] });
    cur.recent = [...cur.recent, v.acc].slice(-4);
  }
  // a system's level is the mean working level of its games
  const bySys: Partial<Record<SystemId, number[]>> = {};
  for (const [g, v] of Object.entries(gl)) { const s = systemOf(g); if (s) (bySys[s] ??= []).push(v.work); }
  for (const [sys, ws] of Object.entries(bySys) as [SystemId, number[]][]) {
    const cur = (out[sys] ??= { level: DEFAULT_START, recent: [] });
    cur.level = clampLevel(ws.reduce((a, b) => a + b, 0) / ws.length);
  }
  return out;
}

// ---------- Review queue ----------
export type ReviewKind = 'error_vault' | 'delayed_recall';
export interface ReviewEntry { ref: ItemRef; dueDate: string; kind: ReviewKind; studiedOn: string }
export const REVIEW_CAP = 30;
export const MAX_NEW_REVIEWS = 3;

/** Missed ideas come back as new versions after 1, 3 or 7 days; memory routes get one delayed test at 3 days. */
export function scheduleReviews(date: string, missed: MissedItem[], memoryRefs: ItemRef[], existing: number): ReviewEntry[] {
  const room = Math.max(0, REVIEW_CAP - existing);
  const out: ReviewEntry[] = [];
  for (const r of memoryRefs) out.push({ ref: r, dueDate: addDays(date, 3), kind: 'delayed_recall', studiedOn: date });
  const delays = [1, 3, 7];
  missed.filter((m) => m.ref.game !== 'memory-heist').slice(0, MAX_NEW_REVIEWS).forEach((m, i) => {
    out.push({ ref: m.ref, dueDate: addDays(date, delays[i % 3]), kind: 'error_vault', studiedOn: date });
  });
  return out.slice(0, room);
}

/** Build a user's personal due block: new versions of missed items, delayed tests, then shared fallback. */
export function buildDueBlock(
  shared: BlockPublic, sharedKeys: BlockKeys, due: ReviewEntry[], curatedById: Record<string, CuratedItem>, date: string,
): { block: BlockPublic; keys: BlockKeys } {
  const items: PublicItem[] = [];
  const keys: Record<string, ItemKey> = {};
  const refs: Record<string, ItemRef> = {};
  const budget = shared.minutes * 60 - 20;
  let t = 0;
  for (const e of due) {
    if (t >= budget) break;
    const id = `${shared.idx}.p${items.length}`;
    let built: { item: PublicItem; key: ItemKey } | null = null;
    const r = e.ref;
    // refs saved before the 1–10 scale carry 1–4 levels
    const level = r.scale === 10 ? r.level : fromOldLevel(r.level);
    if (e.kind === 'delayed_recall' && r.game === 'memory-heist' && r.seed) {
      // same seed and word count as the studied route: old 1–4 refs map to the levels giving 6, 8, 10, 12 words
      const out = memoryHeistDelayed(new Rng(r.seed), r.scale === 10 ? r.level : [1, 3, 5, 6][r.level - 1] ?? 1, e.studiedOn);
      built = { item: { id, game: r.game, system: 'ltm', level, title: 'Memory heist: delayed', parts: out.parts, estSec: out.estSec }, key: out.key };
    } else if (r.curatedId && curatedById[r.curatedId]) {
      const c = curatedById[r.curatedId];
      const out = curatedToGen(c, new Rng(`review/${c.id}/${date}`));
      built = { item: { id, game: c.game, system: c.system, level: fromOldLevel(c.level), title: `${CURATED_BY_ID[c.game]?.name ?? c.title} (review)`, stage: out.stage, parts: out.parts, estSec: out.estSec }, key: out.key };
    } else if (GAME_BY_ID[r.game] && r.seed) {
      const g = GAME_BY_ID[r.game];
      const out = g.generate(new Rng(`${r.seed}/review/${date}`), level); // a new version, same skill and level
      built = { item: { id, game: g.id, system: g.system, level, title: `${g.name} (review)`, stage: out.stage, parts: out.parts, interrupt: out.interrupt, interrupts: out.interrupts, estSec: out.estSec, ...(g.clientKey ? { clientKey: out.key } : {}) }, key: out.key };
    }
    if (!built) continue;
    items.push(built.item); keys[id] = built.key; refs[id] = { ...r, level, scale: 10 }; t += built.item.estSec;
  }
  for (const it of shared.items) {
    if (t >= budget) break;
    items.push(it); keys[it.id] = sharedKeys.keys[it.id]; refs[it.id] = sharedKeys.refs[it.id]; t += it.estSec;
  }
  // the shared fallback set fills whatever time the reviews leave
  const sets: SetSpec[] = [];
  for (const st of shared.sets ?? []) {
    const n = Math.min(st.maxItems, Math.floor((budget - t) / Math.max(1, st.estSec)));
    if (n < 2) break;
    sets.push({ ...st, maxItems: n }); t += n * st.estSec;
  }
  return { block: { ...shared, items, sets }, keys: { idx: shared.idx, keys, refs } };
}

// ---------- Brief (Close screen) ----------
export interface Brief { gain: string; error: string | null; errorAnswer: string | null; nextReview: string | null; points: number; norm: number }

const SYS_NAME = Object.fromEntries(SYSTEMS.map((s) => [s.id, s.name])) as Record<SystemId, string>;

export function makeBrief(totals: SessionTotals, summaries: BlockSummary[], reviews: ReviewEntry[], levels: Levels): Brief {
  const entries = (Object.entries(totals.systems) as [SystemId, { acc: number; n: number }][]).filter(([, v]) => v.n >= 2);
  // gain: best relative to this person's recent average for the system
  let gain = 'You finished a full session at a steady pace.';
  if (entries.length) {
    const scored = entries.map(([k, v]) => {
      const rec = levels[k]?.recent ?? [];
      const base = rec.length ? rec.reduce((s, a) => s + a, 0) / rec.length : v.acc;
      return { k, v, rel: v.acc - base };
    }).sort((a, b) => b.rel - a.rel || b.v.acc - a.v.acc);
    const top = scored[0];
    gain = `${SYS_NAME[top.k]}: ${Math.round(top.v.acc * 100)}% accuracy${top.rel > 0.04 ? ', above your recent average' : ''}.`;
  }
  const miss = summaries.filter((s) => s.scored).flatMap((s) => s.missed)[0] ?? null;
  const next = reviews.map((r) => r.dueDate).sort()[0] ?? null;
  return { gain, error: miss?.q ?? null, errorAnswer: miss?.answer ?? null, nextReview: next, points: totals.points, norm: totals.norm };
}

export * from './safety.ts';
