// Daily composer: builds the shared quiz for both modes from the CLAUDE.md §7
// blueprints. Deterministic for a given (date, seed, curated pool).
//
// Generator games run as adaptive problem sets: one game per set, played item by item
// on the ladder (ladder.ts). The composer fixes which games, their seeds and set
// lengths; the browser builds each item at the level the ladder reaches. No game
// appears in two sets of the same session.
import type {
  AppConfig, BlockKeys, BlockKind, BlockPublic, CuratedItem, DailyQuiz, GameDef, GameId, ItemKey, ItemRef, Level,
  Mode, Phase, PublicItem, SessionKeys, SessionPublic, SessionType, SetSpec, SystemId, WikiPassage,
} from './types.ts';
import { Rng } from './rng.ts';
import { CURATED_BY_ID, GAMES, GAME_BY_ID, ROTATION, TIER_WEIGHT } from './registry.ts';
import { curatedToGen, LONG_TEXT_WORDS, stageWords } from './curated.ts';
import { rotationWeekFor, sessionTypeFor } from './time.ts';
import { splitSentences } from './recall.ts';
import { fromOldLevel, lerp } from './scale.ts';

export interface BlockSpec { kind: BlockKind; minutes: number; title: string; variant?: 'wiki' | 'switch-reflex' | 'delayed' }

export const PHASE_OF: Record<BlockKind, Phase> = {
  ignite: 'S3', engage: 'S2', dual: 'S2', fade: 'S1', deep: 'S0', planning: 'S0', compute: 'S0',
  endurance: 'S0', due: 'S0', setup: 'S0', review: 'close', close: 'close',
};
export const SCORED_KINDS = new Set<BlockKind>(['ignite', 'engage', 'dual', 'deep', 'planning', 'compute', 'endurance']);

const INTRO: Record<BlockKind, string> = {
  ignite: 'Fast sets with instant feedback. Each set starts at your level and climbs with every answer.',
  engage: 'Problem sets, one style each. Every answer raises the level; two misses in a row step it back.',
  dual: 'Several tasks at once. A short single-task baseline comes first.',
  fade: 'Slowing down. Breathe in slowly, breathe out slowly, then think about what the next topic might explain.',
  deep: 'Quiet focus. No timer pressure on each item and no live score. Feedback at the end.',
  planning: 'Plan before you answer. No speed score.',
  compute: 'Quiet computation. Bigger calculations, no timer on each item.',
  endurance: 'Quiet endurance. Steady attention over a longer stretch. No live score.',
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
        b('planning', 5, 'Planning'), b('compute', 4, 'Compute'), b('close', 1, 'Close'),
      ];
    }
    return [
      b('ignite', 3, 'Ignite: switch and reflex', 'switch-reflex'), b('dual', 6, 'Dual task'), b('engage', 8, 'Engage'),
      b('fade', 1, 'Fade'), b('planning', 5, 'Planning'), b('compute', 6, 'Compute'), b('close', 1, 'Close'),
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
  /** Games already given a set (or a fixed item) in this session: a style doesn't come back. */
  usedGames: Set<GameId>;
  wiki?: WikiPassage | null;
}

interface Built { item: PublicItem; key: ItemKey; ref: ItemRef }

const focusOf = (ctx: Ctx) => (ctx.rotationWeek === 0 ? { fast: [], engage: [], deep: [] } : ROTATION[ctx.rotationWeek]);

/** Calculation-heavy games get extra turns. */
export const COMPUTE_WEIGHT = 1.6;

function gameWeight(g: { id: GameId; tier: 'A' | 'B' | 'C'; system: SystemId; compute?: boolean }, ctx: Ctx, focus: GameId[]): number {
  let w = TIER_WEIGHT[g.tier];
  if (focus.includes(g.id)) w *= 2.5;
  if ((ctx.recent[g.system] ?? 1) === 0) w *= 1.5; // overdue skill
  if (g.compute) w *= COMPUTE_WEIGHT;
  return w;
}

/** Level for fixed (non-adaptive) generator items: a solid working intensity. */
export const FIXED_LEVEL: Level = 5;
/** Level used to size sets and budgets before the ladder runs. */
export const PLAN_LEVEL: Level = 5;
/** The ladder's ceiling in the calm baseline weeks. */
export const BASELINE_CAP = 7;

/** Typical duration per game and level, measured once from a fixed seed (avoids generating items twice). */
const EST_CACHE = new Map<string, number>();
export function estimateSec(g: GameDef, level: Level): number {
  const k = `${g.id}/${level}`;
  let v = EST_CACHE.get(k);
  if (v === undefined) { v = g.generate(new Rng(`estimate/${k}`), level).estSec; EST_CACHE.set(k, v); }
  return v;
}

function buildGen(g: GameDef, rng: Rng, label: string, level: Level, id: string): Built {
  const seed = rng.childSeed(label);
  const out = g.generate(new Rng(seed), level);
  const item: PublicItem = {
    id, game: g.id, system: g.system, level, title: g.name,
    stage: out.stage, parts: out.parts, interrupt: out.interrupt, interrupts: out.interrupts, estSec: out.estSec,
  };
  if (g.clientKey) item.clientKey = out.key;
  return { item, key: out.key, ref: { game: g.id, level, seed, scale: 10 } };
}

function buildCurated(c: CuratedItem, id: string, rng: Rng): Built {
  const out = curatedToGen(c, rng.child(`c/${c.id}`));
  const meta = CURATED_BY_ID[c.game];
  const level = fromOldLevel(c.level); // authored content uses the 1–4 scale
  return {
    item: { id, game: c.game, system: c.system, level, title: meta?.name ?? c.title, stage: out.stage, parts: out.parts, estSec: out.estSec },
    key: out.key, ref: { game: c.game, level: c.level, curatedId: c.id },
  };
}

/** Systems already used in a block are down-weighted so each block covers more categories. */
export const REPEAT_SYSTEM_WEIGHT = 0.3;

function pickGame(
  rng: Rng, kind: BlockKind, ctx: Ctx, focus: GameId[],
  opts: { signature?: boolean; usedSystems?: Set<SystemId>; only?: GameId[]; skip?: Set<GameId>; allowRepeat?: boolean } = {},
): GameDef | null {
  const ok = (g: GameDef) => g.fits.includes(kind) && !g.needsSound && !g.retired && !opts.skip?.has(g.id) &&
    (opts.signature === undefined || !!g.signature === opts.signature) && (!opts.only || opts.only.includes(g.id));
  let cands = GAMES.filter((g) => ok(g) && !ctx.usedGames.has(g.id));
  // pool exhausted: only an otherwise empty block may repeat a style
  if (!cands.length && opts.allowRepeat) cands = GAMES.filter(ok);
  if (!cands.length) return null;
  return rng.weighted(cands.map((g) => {
    let w = gameWeight(g, ctx, focus);
    if (opts.usedSystems?.has(g.system)) w *= REPEAT_SYSTEM_WEIGHT;
    return [g, w] as [GameDef, number];
  }));
}

/** Per-item time limits for lively thinking items (S2): 2.0× the estimate at level 1, 1.1× at level 10. */
export const limitFactor = (level: Level) => lerp(level, 2.0, 1.1, { round: false });
export const TIMED_KINDS = new Set<BlockKind>(['engage', 'dual']);
export function itemLimitSec(item: PublicItem): number | undefined {
  // fast items keep their own response windows; streams, lanes and interrupts pace themselves
  if (item.parts.some((p) => p.windowMs || p.ui === 'stream' || p.ui === 'wait' || p.ui === 'direction' || p.ui === 'lanes')) return undefined;
  if (item.interrupt || item.interrupts?.length) return undefined;
  return Math.max(15, Math.round(item.estSec * limitFactor(item.level)));
}

/** Seconds of play a set aims for: long enough to settle into a style, then move on. */
export const SET_SEC: Partial<Record<BlockKind, number>> = { ignite: 80, engage: 200, dual: 170, compute: 200, planning: 150, endurance: 300, due: 200, deep: 300 };
/** Fewest items in a set: heavy items (a minute or more) need fewer to settle in. */
export const setMinItems = (estSec: number) => (estSec >= 90 ? 2 : estSec >= 40 ? 3 : 4);
/** Most items in a set: quick reflex trials repeat many times, thinking items fewer. */
export const setMaxItems = (estSec: number) => (estSec <= 6 ? 30 : 15);

export function setLength(estSec: number, targetSec: number): number {
  return Math.max(setMinItems(estSec), Math.min(setMaxItems(estSec), Math.round(targetSec / Math.max(1, estSec))));
}

const safeDecode = (u: string) => { try { return decodeURI(u); } catch { return u; } };

/** Words of passage per wiki level: 70 words at level 1 up to the whole passage near level 10. */
export const wikiWordsFor = (level: Level) => lerp(level, 70, 320);

/** Whole sentences from the start of a passage, up to `maxWords` (at least three sentences). */
export function trimPassage(text: string, maxWords: number): string {
  const sentences = splitSentences(text);
  const out: string[] = [];
  let n = 0;
  for (const s of sentences) {
    const w = s.split(/\s+/).filter(Boolean).length;
    if (out.length >= 3 && n + w > maxWords) break;
    out.push(s); n += w;
  }
  return out.join(' ');
}

/** Wiki recall item from a fetched Wikipedia passage: read, hide, rewrite word for word.
 *  The passage is cut to whole sentences for the reader's level (longer as the level rises). */
export function buildWikiItem(w: WikiPassage, id: string, level: Level = FIXED_LEVEL): Built {
  const text = trimPassage(w.text, wikiWordsFor(level));
  const sentences = splitSentences(text);
  const words = text.split(/\s+/).filter(Boolean).length;
  return {
    item: {
      id, game: 'wiki-recall', system: 'ltm', level, title: CURATED_BY_ID['wiki-recall']?.name ?? 'Wiki recall',
      stage: { text: sentences.join('\n'), hideOnContinue: true, source: `Wikipedia: “${w.title}” (CC BY-SA 4.0) · ${safeDecode(w.url)}` },
      parts: [{
        ui: 'rewrite', lines: sentences.length,
        q: `Rewrite the passage from memory, as close to word for word as you can: one box per sentence (${sentences.length}). A slip in the middle doesn't cost the words after it.`,
      }],
      estSec: Math.min(600, Math.round(words * 1.9 + 60)),
    },
    // the key keeps the full passage so the item can be rebuilt for another reader's level
    key: { parts: [{ t: 'rewrite', text: text.replace(/\s+/g, ' ').trim(), full: w.text }] },
    ref: { game: 'wiki-recall', level, scale: 10 },
  };
}

/** Rebuilds a composed wiki item for one reader's level (the key keeps the full passage). */
export function personalWikiItem(item: PublicItem, key: ItemKey, level: Level): { item: PublicItem; key: ItemKey } | null {
  const k = key.parts[0];
  if (item.game !== 'wiki-recall' || k?.t !== 'rewrite' || !item.stage?.source?.startsWith('Wikipedia')) return null;
  const m = /^Wikipedia: “(.*)” \(CC BY-SA 4\.0\) · (.*)$/.exec(item.stage.source);
  const b = buildWikiItem({ title: m?.[1] ?? 'Wikipedia', url: m?.[2] ?? '', text: k.full ?? k.text }, item.id, level);
  b.item.stage = { ...b.item.stage, source: item.stage.source };
  return { item: b.item, key: b.key };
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

/** Fill a block's time budget with fixed items and/or problem sets. RNG labels are per block kind and ordinal. */
function fillBlock(spec: BlockSpec, blockIdx: number, ordinal: number, ctx: Ctx, seed: string): { built: Built[]; sets: SetSpec[] } {
  const rng = new Rng(`${seed}/${spec.kind}/${ordinal}`);
  const budget = Math.max(0, spec.minutes * 60 - 20);
  const out: Built[] = [];
  const sets: SetSpec[] = [];
  let t = 0;
  const focus = focusOf(ctx);
  const id = () => `${blockIdx}.${out.length}`;
  const timed = TIMED_KINDS.has(spec.kind);
  const pushGen = (g: GameDef, level: Level) => {
    const b = buildGen(g, rng, `i${out.length}`, level, id());
    out.push(b); t += b.item.estSec; ctx.usedGames.add(g.id);
  };
  const pushCurated = (c: CuratedItem) => { const b = buildCurated(c, id(), rng); out.push(b); t += b.item.estSec; };
  const usedSystems = new Set<SystemId>();

  /** One problem set of a game, sized to `targetSec` and to what is left of the budget. */
  const pushSet = (g: GameDef, targetSec: number, fixedN?: number) => {
    const est = estimateSec(g, PLAN_LEVEL);
    const left = Math.max(est, budget - t);
    const n = fixedN ?? Math.max(setMinItems(est), Math.min(setLength(est, targetSec), Math.ceil(left / est)));
    sets.push({
      id: `${blockIdx}.s${sets.length}`, game: g.id, seed: rng.childSeed(`set${sets.length}`), maxItems: n, estSec: est,
      ...(timed ? { timed: true } : {}), ...(spec.kind === 'ignite' ? { feedback: true } : {}),
    });
    t += n * est;
    ctx.usedGames.add(g.id); usedSystems.add(g.system);
  };

  /** Sets until the budget is used, each a different game not yet used this session. */
  const fillSets = (kind: BlockKind, focusList: GameId[], opts: { signature?: boolean; only?: GameId[] } = {}) => {
    let guard = 0;
    const skip = new Set<GameId>();
    while (t < budget - 15 && guard++ < 60) {
      const empty = !out.length && !sets.length;
      const g = pickGame(rng, kind, ctx, focusList, { ...opts, usedSystems, skip, allowRepeat: empty });
      if (!g) break;
      const est = estimateSec(g, PLAN_LEVEL);
      // a game that can't fit even a short set is skipped for this block, unless the block is still empty
      if (!empty && est * setMinItems(est) > (budget - t) * 1.5) { skip.add(g.id); continue; }
      pushSet(g, SET_SEC[kind] ?? 150);
    }
  };

  /** Fixed items (deep fill): one per game, at a solid working level. */
  const fillFixed = (kind: BlockKind, focusList: GameId[]) => {
    let guard = 0;
    const skip = new Set<GameId>();
    while (t < budget && guard++ < 60) {
      const g = pickGame(rng, kind, ctx, focusList, { usedSystems, skip, allowRepeat: !out.length });
      if (!g) break;
      const probe = estimateSec(g, FIXED_LEVEL);
      if (out.length && probe > (budget - t) * 1.6) { skip.add(g.id); continue; }
      pushGen(g, FIXED_LEVEL);
      usedSystems.add(g.system);
    }
  };

  switch (spec.kind) {
    case 'ignite': {
      if (spec.variant === 'switch-reflex') {
        pushSet(GAME_BY_ID['signalled-switch'], 110);
        const reflex = GAMES.filter((g) => g.fits.includes('ignite') && g.system === 'reflex' && !g.retired && !ctx.usedGames.has(g.id));
        pushSet(rng.weighted(reflex.map((g) => [g, gameWeight(g, ctx, focus.fast)] as [GameDef, number])), 50);
      } else {
        for (let k = 0; k < 2; k++) {
          const g = pickGame(rng, 'ignite', ctx, focus.fast, { usedSystems, allowRepeat: true });
          if (g) pushSet(g, budget / 2);
        }
      }
      break;
    }
    case 'engage': {
      if (ctx.rotationWeek !== 0) {
        const sig = pickGame(rng, 'engage', ctx, focus.engage, { signature: true, usedSystems });
        if (sig) pushSet(sig, SET_SEC.engage!);
      }
      fillSets('engage', focus.engage, { signature: false });
      break;
    }
    case 'dual': {
      // single-task baseline first, then parallel lanes, then the other dual-task games
      if (!ctx.usedGames.has('register-machine')) pushSet(GAME_BY_ID['register-machine'], 90, 2);
      if (!ctx.usedGames.has('parallel-lanes')) pushSet(GAME_BY_ID['parallel-lanes'], SET_SEC.dual!);
      fillSets('dual', focus.engage, { only: DUAL_GAMES });
      break;
    }
    case 'deep': {
      if (spec.variant === 'wiki') {
        if (ctx.wiki) {
          const b = buildWikiItem(ctx.wiki, id());
          out.push(b); t += b.item.estSec;
        } else {
          const c = pickCurated(rng, 'deep', ctx, ['wiki-recall'], focus.deep, budget);
          if (c) pushCurated(c);
        }
      } else {
        const c = pickCurated(rng, 'deep', ctx, null, focus.deep, budget);
        if (c) pushCurated(c);
        if (budget - t > 240) {
          const c2 = pickCurated(rng, 'deep', ctx, null, focus.deep, budget - t);
          if (c2) pushCurated(c2);
        }
      }
      if ((focus.deep.includes('memory-heist') || rng.chance(0.35)) && budget - t >= 150 && !ctx.usedGames.has('memory-heist')) {
        pushGen(GAME_BY_ID['memory-heist'], FIXED_LEVEL);
      }
      // leftover deep time is one or two untimed sets, not a string of one-off items
      if (budget - t >= 90) fillSets('deep', focus.deep);
      else fillFixed('deep', focus.deep);
      break;
    }
    case 'planning': {
      const c = pickCurated(rng, 'planning', ctx, null, [], budget);
      if (c) pushCurated(c);
      fillSets('planning', []);
      break;
    }
    case 'compute': {
      fillSets('compute', focus.engage);
      break;
    }
    case 'endurance': {
      pushGen(GAME_BY_ID['rare-target'], 3);
      const c = pickCurated(rng, 'endurance', ctx, null, focus.deep, Math.max(0, budget - t));
      if (c) pushCurated(c);
      fillSets('endurance', []);
      break;
    }
    case 'due': {
      // shared fallback: one set of a single style, trimmed per user at quiz start to make room for their reviews
      const g = pickGame(rng, 'due', ctx, [], { usedSystems, allowRepeat: true });
      if (g) pushSet(g, budget);
      break;
    }
    default:
      break; // fade, setup, review, close: no items
  }
  if (timed) {
    for (const b of out) { const l = itemLimitSec(b.item); if (l) b.item.limitSec = l; }
  }
  return { built: out, sets };
}

/** Games for the multitasking block, besides the register-machine baseline. */
export const DUAL_GAMES: GameId[] = ['parallel-lanes', 'interrupt-resume', 'inbox-under-load', 'track-and-judge', 'mission-control', 'ear-and-eye'];

export interface ComposeInput {
  date: string;
  seed: string;
  cfg: AppConfig;
  curated?: CuratedItem[];
  recentSystems?: Partial<Record<SystemId, number>>;
  /** Wikipedia passage for the Monday wiki recall block (fetched once per date); curated fallback when absent. */
  wiki?: WikiPassage | null;
}

export function composeSession(mode: Mode, input: ComposeInput, ctxBase: Omit<Ctx, 'usedCurated' | 'usedGames'>): { pub: SessionPublic; keys: SessionKeys; used: string[] } {
  const type = sessionTypeFor(input.date);
  const specs = blueprint(type, mode, input.date);
  const ctx: Ctx = { ...ctxBase, usedCurated: new Set(), usedGames: new Set() };
  const ordinals: Partial<Record<BlockKind, number>> = {};
  const blocks: BlockPublic[] = [];
  const keys: BlockKeys[] = [];
  specs.forEach((spec, idx) => {
    const ord = (ordinals[spec.kind] = (ordinals[spec.kind] ?? -1) + 1);
    const { built, sets } = fillBlock(spec, idx, ord, ctx, input.seed);
    blocks.push({
      idx, kind: spec.kind, phase: PHASE_OF[spec.kind], minutes: spec.minutes,
      scored: SCORED_KINDS.has(spec.kind), title: spec.title, intro: INTRO[spec.kind],
      items: built.map((b) => b.item),
      ...(sets.length ? { sets } : {}),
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
    wiki: input.wiki ?? null,
  };
  const s30 = composeSession(30, input, ctxBase);
  const s20 = composeSession(20, input, ctxBase);
  const systems = new Set<SystemId>();
  for (const s of [s30, s20]) for (const b of s.pub.blocks) if (b.scored) {
    for (const it of b.items) systems.add(it.system);
    for (const st of b.sets ?? []) systems.add(GAME_BY_ID[st.game].system);
  }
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
