// Daily composer: builds the shared quiz for both modes from the CLAUDE.md §7
// blueprints. Deterministic for a given (date, seed, curated pool).
import type {
  AppConfig, BlockKeys, BlockKind, BlockPublic, CuratedItem, DailyQuiz, GameDef, GameId, ItemKey, ItemRef, Level,
  Mode, Phase, PublicItem, SessionKeys, SessionPublic, SessionType, SystemId,
} from './types.ts';
import { Rng } from './rng.ts';
import { CURATED_BY_ID, GAMES, GAME_BY_ID, ROTATION, TIER_WEIGHT } from './registry.ts';
import { curatedToGen, LONG_TEXT_WORDS, stageWords } from './curated.ts';
import { rotationWeekFor, sessionTypeFor } from './time.ts';

export interface BlockSpec { kind: BlockKind; minutes: number; title: string; variant?: 'wiki' | 'switch-reflex' | 'delayed' }

export const PHASE_OF: Record<BlockKind, Phase> = {
  ignite: 'S3', engage: 'S2', dual: 'S2', fade: 'S1', deep: 'S0', planning: 'S0', calibration: 'S0',
  endurance: 'S0', due: 'S0', setup: 'S0', review: 'close', close: 'close',
};
export const SCORED_KINDS = new Set<BlockKind>(['engage', 'dual', 'deep', 'planning', 'calibration', 'endurance']);

const INTRO: Record<BlockKind, string> = {
  ignite: 'Warm-up. Quick items with instant feedback. This part is not scored.',
  engage: 'Short rounds. Feedback after each round.',
  dual: 'Two tasks at once. A short single-task baseline comes first.',
  fade: 'Slowing down. Breathe in slowly, breathe out slowly, then think about what the next topic might explain.',
  deep: 'Quiet focus. No timer pressure on each item and no live score. Feedback at the end.',
  planning: 'Plan before you answer. No speed score.',
  calibration: 'Answer, then set how confident you are. Honest confidence scores best.',
  endurance: 'Quiet endurance. Steady attention over a longer stretch. No sound and no live score.',
  due: 'Your personal review: items you missed before and delayed tests. Counts for your dashboard only.',
  setup: 'Settle in. Sit comfortably, silence notifications, and start when ready.',
  review: 'Review: one gain, one error, your next review.',
  close: 'Done for today. Quiet summary.',
};

/** CLAUDE.md §7 session blueprints; minutes include instructions. */
export function blueprint(type: SessionType, mode: Mode, date: string): BlockSpec[] {
  const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
  const b = (kind: BlockKind, minutes: number, title: string, variant?: BlockSpec['variant']): BlockSpec => ({ kind, minutes, title, variant });
  if (type === 'A') {
    if (mode === 20) {
      return [
        b('ignite', 3, 'Ignite'), b('engage', 5, 'Engage'), b('fade', 1, 'Fade'),
        ...(monday ? [b('deep', 10, 'Deep: wiki recall', 'wiki')] : [b('due', 2, 'Due recall'), b('deep', 8, 'Deep')]),
        b('close', 1, 'Close'),
      ];
    }
    return [
      b('ignite', 3, 'Ignite'), b('engage', 8, 'Engage'), b('fade', 2, 'Fade'),
      ...(monday
        ? [b('due', 2, 'Due recall'), b('deep', 10, 'Deep: wiki recall', 'wiki'), b('due', 3, 'Delayed questions', 'delayed')]
        : [b('due', 2, 'Due recall'), b('deep', 13, 'Deep')]),
      b('close', 2, 'Close'),
    ];
  }
  if (type === 'B') {
    if (mode === 20) {
      return [
        b('ignite', 3, 'Ignite: switch and reflex', 'switch-reflex'), b('dual', 6, 'Dual task'), b('fade', 1, 'Fade'),
        b('planning', 5, 'Planning'), b('calibration', 4, 'Calibration'), b('close', 1, 'Close'),
      ];
    }
    return [
      b('ignite', 3, 'Ignite: switch and reflex', 'switch-reflex'), b('dual', 6, 'Dual task'), b('engage', 8, 'Engage'),
      b('fade', 1, 'Fade'), b('planning', 5, 'Planning'), b('calibration', 6, 'Calibration'), b('close', 1, 'Close'),
    ];
  }
  if (mode === 20) return [b('setup', 1, 'Setup'), b('endurance', 16, 'Endurance'), b('review', 3, 'Review')];
  return [b('due', 2, 'Due recall'), b('planning', 5, 'Planning'), b('endurance', 20, 'Endurance'), b('review', 3, 'Review')];
}

interface Ctx {
  date: string;
  rotationWeek: 0 | 1 | 2 | 3 | 4;
  recent: Partial<Record<SystemId, number>>;
  curated: CuratedItem[];
  usedCurated: Set<string>;
}

interface Built { item: PublicItem; key: ItemKey; ref: ItemRef }

const focusOf = (ctx: Ctx) => (ctx.rotationWeek === 0 ? { fast: [], engage: [], deep: [] } : ROTATION[ctx.rotationWeek]);

function gameWeight(g: { id: GameId; tier: 'A' | 'B' | 'C'; system: SystemId }, ctx: Ctx, focus: GameId[]): number {
  let w = TIER_WEIGHT[g.tier];
  if (focus.includes(g.id)) w *= 2.5;
  if ((ctx.recent[g.system] ?? 1) === 0) w *= 1.5; // overdue skill
  return w;
}

function levelAt(frac: number, ctx: Ctx): Level {
  const cap = ctx.rotationWeek === 0 ? 3 : 4; // calm baseline weeks: no time-pressure level
  return Math.min(cap, 1 + Math.floor(Math.max(0, Math.min(0.999, frac)) * 4)) as Level;
}

/** Typical duration per game and level, measured once from a fixed seed (avoids generating items twice). */
const EST_CACHE = new Map<string, number>();
function estimateSec(g: GameDef, level: Level): number {
  const k = `${g.id}/${level}`;
  let v = EST_CACHE.get(k);
  if (v === undefined) { v = g.generate(new Rng(`estimate/${k}`), level).estSec; EST_CACHE.set(k, v); }
  return v;
}

function buildGen(g: GameDef, rng: Rng, label: string, level: Level, id: string, clientKey: boolean): Built {
  const seed = rng.childSeed(label);
  const out = g.generate(new Rng(seed), level);
  const item: PublicItem = {
    id, game: g.id, system: g.system, level, title: g.name,
    stage: out.stage, parts: out.parts, interrupt: out.interrupt, estSec: out.estSec,
  };
  if (clientKey || g.clientKey) item.clientKey = out.key;
  return { item, key: out.key, ref: { game: g.id, level, seed } };
}

function buildCurated(c: CuratedItem, id: string, rng: Rng): Built {
  const out = curatedToGen(c, rng.child(`c/${c.id}`));
  const meta = CURATED_BY_ID[c.game];
  return {
    item: { id, game: c.game, system: c.system, level: c.level, title: meta?.name ?? c.title, stage: out.stage, parts: out.parts, estSec: out.estSec },
    key: out.key, ref: { game: c.game, level: c.level, curatedId: c.id },
  };
}

function pickGame(rng: Rng, kind: BlockKind, ctx: Ctx, focus: GameId[], opts: { exclude?: GameId; signature?: boolean; maxSec?: number } = {}): GameDef | null {
  const cands = GAMES.filter((g) => g.fits.includes(kind) && !g.needsSound && g.id !== opts.exclude &&
    (opts.signature === undefined || !!g.signature === opts.signature));
  if (!cands.length) return null;
  return rng.weighted(cands.map((g) => [g, gameWeight(g, ctx, focus)] as [GameDef, number]));
}

function pickCurated(rng: Rng, kind: BlockKind, ctx: Ctx, games: GameId[] | null, focus: GameId[], maxSec: number): CuratedItem | null {
  const cands = ctx.curated.filter((c) => {
    const meta = CURATED_BY_ID[c.game];
    if (!meta || !meta.fits.includes(kind) || ctx.usedCurated.has(c.id)) return false;
    if (games && !games.includes(c.game)) return false;
    if (c.estSec > maxSec) return false;
    // long passages only in quiet (S0) blocks
    if (PHASE_OF[kind] !== 'S0' && stageWords(c) > LONG_TEXT_WORDS) return false;
    return true;
  });
  if (!cands.length) return null;
  const c = rng.weighted(cands.map((x) => [x, gameWeight({ id: x.game, tier: x.tier, system: x.system }, ctx, focus)] as [CuratedItem, number]));
  ctx.usedCurated.add(c.id);
  return c;
}

/** Fill a block's time budget. Items share prefixes across modes because RNG labels are per block kind and ordinal. */
function fillBlock(spec: BlockSpec, blockIdx: number, ordinal: number, ctx: Ctx, seed: string): Built[] {
  const rng = new Rng(`${seed}/${spec.kind}/${ordinal}`);
  const budget = Math.max(0, spec.minutes * 60 - 20);
  const out: Built[] = [];
  let t = 0;
  const focus = focusOf(ctx);
  const id = () => `${blockIdx}.${out.length}`;
  const label = () => `i${out.length}`;
  const pushGen = (g: GameDef, level: Level, clientKey = false) => {
    const b = buildGen(g, rng, label(), level, id(), clientKey);
    out.push(b); t += b.item.estSec;
  };
  const pushCurated = (c: CuratedItem) => { const b = buildCurated(c, id(), rng); out.push(b); t += b.item.estSec; };

  /** Rounds of generator items until the budget is used. */
  const fillWith = (kind: BlockKind, until: number, focusList: GameId[], roundMax = 3) => {
    let last: GameId | undefined;
    let guard = 0;
    while (t < until && guard++ < 200) {
      const g = pickGame(rng, kind, ctx, focusList, { exclude: last, signature: kind === 'engage' ? false : undefined });
      if (!g) break;
      const probe = estimateSec(g, levelAt(t / until, ctx));
      if (out.length && probe > (until - t) * 1.6) continue; // too long for what is left
      const n = Math.min(g.run ?? 2, roundMax);
      for (let j = 0; j < n && t < until; j++) pushGen(g, levelAt(t / until, ctx));
      last = g.id;
    }
  };

  switch (spec.kind) {
    case 'ignite': {
      const segs: { g: GameDef; sec: number }[] = [];
      if (spec.variant === 'switch-reflex') {
        segs.push({ g: GAME_BY_ID['signalled-switch'], sec: 120 - 10 });
        const reflex = GAMES.filter((g) => g.fits.includes('ignite') && g.system === 'reflex');
        segs.push({ g: rng.weighted(reflex.map((g) => [g, gameWeight(g, ctx, focus.fast)] as [GameDef, number])), sec: 60 - 10 });
      } else {
        const a = pickGame(rng, 'ignite', ctx, focus.fast)!;
        const b = pickGame(rng, 'ignite', ctx, focus.fast, { exclude: a.id })!;
        segs.push({ g: a, sec: budget / 2 }, { g: b, sec: budget / 2 });
      }
      for (const s of segs) {
        const start = t;
        while (t - start < s.sec) pushGen(s.g, levelAt((t - start) / s.sec, ctx), true);
      }
      break;
    }
    case 'engage': {
      if (ctx.rotationWeek !== 0) {
        const sig = pickGame(rng, 'engage', ctx, focus.engage, { signature: true });
        if (sig) pushGen(sig, 2);
      }
      fillWith('engage', budget, focus.engage, 3);
      break;
    }
    case 'dual': {
      // single-task baselines first, always in the same order
      pushGen(GAME_BY_ID['register-machine'], 1);
      let flip = 0;
      while (t < budget) pushGen(GAME_BY_ID[flip++ % 2 === 0 ? 'interrupt-resume' : 'inbox-under-load'], levelAt(t / budget, ctx));
      break;
    }
    case 'deep': {
      if (spec.variant === 'wiki') {
        const c = pickCurated(rng, 'deep', ctx, ['wiki-recall'], focus.deep, budget);
        if (c) pushCurated(c);
      } else {
        const c = pickCurated(rng, 'deep', ctx, null, focus.deep, budget);
        if (c) pushCurated(c);
        if (budget - t > 240) {
          const c2 = pickCurated(rng, 'deep', ctx, null, focus.deep, budget - t);
          if (c2) pushCurated(c2);
        }
      }
      if ((focus.deep.includes('memory-heist') || rng.chance(0.35)) && budget - t >= 150) {
        pushGen(GAME_BY_ID['memory-heist'], levelAt(t / budget, ctx));
      }
      fillWith('deep', budget, focus.deep, 1);
      break;
    }
    case 'planning': {
      const c = pickCurated(rng, 'planning', ctx, null, [], budget);
      if (c) pushCurated(c);
      fillWith('planning', budget, [], 1);
      break;
    }
    case 'calibration': {
      fillWith('calibration', budget, focus.engage, 1);
      for (const b of out) {
        const p = b.item.parts.find((x) => x.ui === 'choice');
        if (p) p.confidence = true;
      }
      break;
    }
    case 'endurance': {
      pushGen(GAME_BY_ID['rare-target'], 1);
      const c = pickCurated(rng, 'endurance', ctx, null, focus.deep, Math.max(0, budget - t));
      if (c) pushCurated(c);
      fillWith('endurance', budget, [], 1);
      break;
    }
    case 'due': {
      fillWith('due', budget, [], 1); // shared fallback; replaced per user at quiz start
      break;
    }
    default:
      break; // fade, setup, review, close: no items
  }
  return out;
}

export interface ComposeInput {
  date: string;
  seed: string;
  cfg: AppConfig;
  curated?: CuratedItem[];
  recentSystems?: Partial<Record<SystemId, number>>;
}

export function composeSession(mode: Mode, input: ComposeInput, ctxBase: Omit<Ctx, 'usedCurated'>): { pub: SessionPublic; keys: SessionKeys; used: string[] } {
  const type = sessionTypeFor(input.date);
  const specs = blueprint(type, mode, input.date);
  const ctx: Ctx = { ...ctxBase, usedCurated: new Set() };
  const ordinals: Partial<Record<BlockKind, number>> = {};
  const blocks: BlockPublic[] = [];
  const keys: BlockKeys[] = [];
  specs.forEach((spec, idx) => {
    const ord = (ordinals[spec.kind] = (ordinals[spec.kind] ?? -1) + 1);
    const built = fillBlock(spec, idx, ord, ctx, input.seed);
    blocks.push({
      idx, kind: spec.kind, phase: PHASE_OF[spec.kind], minutes: spec.minutes,
      scored: SCORED_KINDS.has(spec.kind), title: spec.title, intro: INTRO[spec.kind],
      items: built.map((b) => b.item),
    });
    keys.push({
      idx,
      keys: Object.fromEntries(built.map((b) => [b.item.id, b.key])),
      refs: Object.fromEntries(built.map((b) => [b.item.id, b.ref])),
    });
  });
  return { pub: { mode, type, blocks }, keys: { mode, blocks: keys }, used: [...ctx.usedCurated] };
}

export function composeDaily(input: ComposeInput): DailyQuiz {
  const ctxBase = {
    date: input.date,
    rotationWeek: rotationWeekFor(input.date, input.cfg),
    recent: input.recentSystems ?? {},
    curated: input.curated ?? [],
  };
  const s30 = composeSession(30, input, ctxBase);
  const s20 = composeSession(20, input, ctxBase);
  const systems = new Set<SystemId>();
  for (const s of [s30, s20]) for (const b of s.pub.blocks) if (b.scored) for (const it of b.items) systems.add(it.system);
  return {
    date: input.date,
    type: sessionTypeFor(input.date),
    rotationWeek: ctxBase.rotationWeek,
    public: { 30: s30.pub, 20: s20.pub },
    keys: { 30: s30.keys, 20: s20.keys },
    curatedUsed: [...new Set([...s30.used, ...s20.used])],
    systems: [...systems],
  };
}
