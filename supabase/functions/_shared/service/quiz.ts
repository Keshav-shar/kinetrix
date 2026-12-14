// Server-side quiz flow. Pure logic over a Store interface, so it runs in Deno
// (Edge Functions, Supabase store) and in Vitest (memory store).
import {
  blockDeadline, quizClosesAt, buildDueBlock, checkInAdvice, composeDaily, makeBrief, MODE_MAX, openQuizDate, nextOpening,
  scheduleReviews, scoreBlock, scoreItem, scoredMaxOf, sectionScores, sessionDeadline, sessionTotals, sessionTypeFor, sharpDrop, updateLevels,
  replaySets, responseIds, startLevelFor, personalWikiItem, BASELINE_CAP, MAX_LEVEL, GAME_BY_ID, OK_ACC,
  type AppConfig, type BlockKeys, type BlockPublic, type BlockSummary, type Brief, type CheckIn, type CuratedItem,
  type DailyQuiz, type GameResult, type ItemRef, type ItemResponse, type Levels, type Mode, type ReviewEntry, type SectionScore, type SessionPublic,
  type SessionTotals, type SystemId, type WikiPassage, rewriteText, scoreRewrite,
} from '../engine/index.ts';

export interface Profile { userId: string; handle: string; baselineUntil: string; levels: Levels }

export interface AttemptState {
  mode: Mode;
  startedAt: string;
  blockIdx: number;
  skipIgnite: boolean;
  late: boolean;
  summaries: BlockSummary[];
  /** Personal blocks (public + keys) replacing shared ones: due reviews, and wiki recall cut to this reader's level. */
  due: { block: BlockPublic; keys: BlockKeys }[];
  dueReviewIds: string[];
  /** Start level of each problem set (set id → level), from this user's working levels. */
  ladderStart?: Record<string, number>;
  /** Highest level a set may climb to (lower in the calm baseline weeks). */
  ladderCap?: number;
  /** Some submitted set levels didn't follow the ladder. */
  tampered?: boolean;
}
export interface Attempt { userId: string; date: string; state: AttemptState }

export interface ResultRow {
  userId: string; date: string; mode: Mode; points: number; maxPoints: number; norm: number;
  systems: SessionTotals['systems']; rtDiag: { igniteMedianMs: number | null } | null;
  strain: number | null; mood: number | null; endedEarly: boolean; flagged: boolean;
}

export interface Store {
  getConfig(): Promise<AppConfig>;
  getQuiz(date: string): Promise<DailyQuiz | null>;
  insertQuiz(q: DailyQuiz): Promise<void>; // must ignore a conflicting existing row
  recentSystems(date: string, days: number): Promise<Partial<Record<SystemId, number>>>;
  curatedPool(date: string): Promise<CuratedItem[]>; // active and not used in the last 365 days
  curatedByIds(ids: string[]): Promise<CuratedItem[]>;
  markCuratedUsed(ids: string[], date: string): Promise<void>;
  getProfile(userId: string): Promise<Profile | null>;
  setLevels(userId: string, levels: Levels): Promise<void>;
  getAttempt(userId: string, date: string): Promise<Attempt | null>;
  insertAttempt(a: Attempt): Promise<boolean>; // false if one already exists
  updateAttempt(a: Attempt): Promise<void>;
  deleteAttempt(userId: string, date: string): Promise<void>;
  hasResult(userId: string, date: string): Promise<boolean>;
  insertResult(r: ResultRow): Promise<void>;
  /** Keep these sections as the user's latest, dropping any earlier quiz's. Never replaces a later quiz's. */
  replaceLatestSections(userId: string, date: string, sections: SectionScore[]): Promise<void>;
  recentNorms(userId: string, n: number): Promise<{ norm: number; mode: Mode }[]>;
  dueReviews(userId: string, date: string, limit: number): Promise<(ReviewEntry & { id: string })[]>;
  deleteReviews(ids: string[]): Promise<void>;
  countReviews(userId: string): Promise<number>;
  addReviews(userId: string, entries: ReviewEntry[]): Promise<void>;
  /** Random Wikipedia passage for wiki recall; optional (tests and offline runs use the curated fallback). */
  fetchWiki?(): Promise<WikiPassage | null>;
}

export class QuizError extends Error {
  constructor(public code: string, message: string, public status = 400, public extra: Record<string, unknown> = {}) { super(message); }
}

export async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compose and store the quiz for a date if it doesn't exist yet (idempotent). */
export async function ensureQuiz(store: Store, date: string, secret: string): Promise<DailyQuiz> {
  const existing = await store.getQuiz(date);
  if (existing) return existing;
  const cfg = await store.getConfig();
  const [curated, recentSystems] = await Promise.all([store.curatedPool(date), store.recentSystems(date, 14)]);
  // Monday has the wiki recall block; fetch one passage for the date (both modes share it)
  const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
  const wiki = monday && store.fetchWiki ? await store.fetchWiki().catch(() => null) : null;
  const quiz = composeDaily({ date, seed: await hmacHex(secret, `kinetrix/${date}`), cfg, curated, recentSystems, wiki });
  await store.insertQuiz(quiz);
  const stored = (await store.getQuiz(date)) ?? quiz; // another request may have won the race
  await store.markCuratedUsed(stored.curatedUsed, date); // idempotent
  return stored;
}

/** The session as this user sees it: shared blocks with personal due blocks swapped in. */
function personalSession(quiz: DailyQuiz, st: AttemptState): { pub: SessionPublic; keys: BlockKeys[] } {
  const pub: SessionPublic = { ...quiz.public[st.mode], blocks: quiz.public[st.mode].blocks.slice() };
  const keys = quiz.keys[st.mode].blocks.slice();
  for (const d of st.due) { pub.blocks[d.block.idx] = d.block; keys[d.block.idx] = d.keys; }
  return { pub, keys };
}

export interface StartResult {
  date: string; session: SessionPublic; blockIdx: number; startedAt: string; deadline: string;
  skipIgnite: boolean; advice: string | null; resumed: boolean;
  /** Start level per problem set, and the ladder's ceiling. */
  ladderStart: Record<string, number>; ladderCap: number;
}

/** Start levels for every problem set in a session, from the user's working levels. */
function ladderStarts(pub: SessionPublic, levels: Levels): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of pub.blocks) for (const s of b.sets ?? []) out[s.id] = startLevelFor(levels, s.game);
  return out;
}

export async function startQuiz(
  store: Store, now: Date, secret: string, userId: string, body: { mode: Mode; checkIn?: CheckIn },
): Promise<StartResult> {
  const cfg = await store.getConfig();
  if (body.mode !== 20 && body.mode !== 30) throw new QuizError('bad_mode', 'Mode must be 20 or 30.');
  const date = openQuizDate(now, cfg);
  if (!date) {
    const next = nextOpening(now, cfg);
    throw new QuizError('closed', 'The quiz window is closed.', 409, { nextOpening: next.at.toISOString() });
  }
  const profile = await store.getProfile(userId);
  if (!profile) throw new QuizError('no_profile', 'Finish onboarding first.', 403);
  if (await store.hasResult(userId, date)) throw new QuizError('done', 'Today\'s quiz is already complete. See you tomorrow.', 409);
  const quiz = await ensureQuiz(store, date, secret);

  const resume = async (a: Attempt): Promise<StartResult> => {
    if (a.state.mode !== body.mode) throw new QuizError('mode_locked', `You already started the ${a.state.mode}-minute quiz today.`, 409, { mode: a.state.mode });
    const { pub } = personalSession(quiz, a.state);
    return {
      date, session: pub, blockIdx: a.state.blockIdx, startedAt: a.state.startedAt,
      deadline: sessionDeadline(new Date(a.state.startedAt), a.state.mode, cfg, pub.blocks).toISOString(),
      skipIgnite: a.state.skipIgnite, advice: null, resumed: true,
      ladderStart: a.state.ladderStart ?? ladderStarts(pub, profile.levels), ladderCap: a.state.ladderCap ?? MAX_LEVEL,
    };
  };
  const existing = await store.getAttempt(userId, date);
  if (existing) return resume(existing);

  const advice = body.checkIn ? checkInAdvice(body.checkIn) : { skipIgnite: false, suggest20: false, message: null };
  // personal due blocks
  const due: AttemptState['due'] = [];
  const dueIds: string[] = [];
  const dueBlocks = quiz.public[body.mode].blocks.filter((b) => b.kind === 'due');
  if (dueBlocks.length) {
    const reviews = await store.dueReviews(userId, date, 8);
    const curated = await store.curatedByIds(reviews.map((r) => r.ref.curatedId).filter((x): x is string => !!x));
    const byId = Object.fromEntries(curated.map((c) => [c.id, c]));
    let rest = reviews;
    for (const b of dueBlocks) {
      const take = rest.slice(0, 4);
      rest = rest.slice(4);
      const built = buildDueBlock(b, quiz.keys[body.mode].blocks[b.idx], take, byId, date);
      due.push(built);
      dueIds.push(...take.map((r) => r.id));
    }
  }
  // wiki recall: the passage is cut to whole sentences for this reader's level
  for (const b of quiz.public[body.mode].blocks) {
    const it = b.items.find((x) => x.game === 'wiki-recall');
    if (!it || due.some((d) => d.block.idx === b.idx)) continue;
    const bk = quiz.keys[body.mode].blocks[b.idx];
    const p = personalWikiItem(it, bk.keys[it.id], startLevelFor(profile.levels, 'wiki-recall'));
    if (!p) continue;
    due.push({
      block: { ...b, items: b.items.map((x) => (x.id === it.id ? p.item : x)) },
      keys: { ...bk, keys: { ...bk.keys, [it.id]: p.key }, refs: { ...bk.refs, [it.id]: { ...bk.refs[it.id], level: p.item.level, scale: 10 } } },
    });
  }
  const state: AttemptState = {
    mode: body.mode, startedAt: now.toISOString(), blockIdx: 0, skipIgnite: advice.skipIgnite, late: false,
    summaries: [], due, dueReviewIds: dueIds,
    ladderStart: {}, ladderCap: quiz.rotationWeek === 0 ? BASELINE_CAP : MAX_LEVEL,
  };
  state.ladderStart = ladderStarts(personalSession(quiz, state).pub, profile.levels);
  const ok = await store.insertAttempt({ userId, date, state });
  if (!ok) {
    const a = await store.getAttempt(userId, date);
    if (a) return resume(a);
  }
  const { pub } = personalSession(quiz, state);
  return {
    date, session: pub, blockIdx: 0, startedAt: state.startedAt,
    deadline: sessionDeadline(now, body.mode, cfg, pub.blocks).toISOString(), skipIgnite: advice.skipIgnite,
    advice: advice.message, resumed: false, ladderStart: state.ladderStart!, ladderCap: state.ladderCap!,
  };
}

/** Word-by-word feedback for rewrite items, returned after the block (S0: feedback at the end of the task). */
export interface RewriteReview { itemId: string; title: string; source: string | null; words: string[]; hit: boolean[]; acc: number }
export interface SubmitResult {
  blockIdx: number; acc: number | null; answered: number; total: number; nextIdx: number; suggestLighten: boolean;
  review?: RewriteReview[];
}

export async function submitBlock(
  store: Store, now: Date, userId: string, body: { date: string; blockIdx: number; responses: Record<string, ItemResponse> },
): Promise<SubmitResult> {
  const cfg = await store.getConfig();
  const a = await store.getAttempt(userId, body.date);
  if (!a) throw new QuizError('no_attempt', 'No quiz in progress.', 404);
  const quiz = await store.getQuiz(body.date);
  if (!quiz) throw new QuizError('no_quiz', 'Quiz not found.', 404);
  const st = a.state;
  const { pub, keys } = personalSession(quiz, st);
  if (body.blockIdx !== st.blockIdx) throw new QuizError('out_of_order', 'Blocks must be submitted in order.', 409, { expected: st.blockIdx });
  if (st.blockIdx >= pub.blocks.length) throw new QuizError('complete', 'All blocks submitted.', 409);
  const started = new Date(st.startedAt);
  if (now > sessionDeadline(started, st.mode, cfg, pub.blocks)) throw new QuizError('expired', 'Time is up. Finish to save your result.', 409);
  if (now > blockDeadline(started, pub.blocks, body.blockIdx, cfg)) st.late = true;

  const shared = pub.blocks[body.blockIdx];
  const skip = st.skipIgnite && shared.kind === 'ignite';
  const responses = skip ? {} : sanitize(body.responses, shared);
  // problem sets: rebuild every played item and check its level against the ladder
  const replay = replaySets(shared, keys[body.blockIdx], responses, (s) => st.ladderStart?.[s.id] ?? startLevelFor(null, s.game), st.ladderCap ?? MAX_LEVEL);
  const block = replay.block;
  const blockKeys = replay.keys;
  const sum = scoreBlock(block, blockKeys, responses);
  if (replay.mismatch) { sum.tampered = true; sum.points = 0; sum.missed = []; st.tampered = true; }
  if (skip) sum.scored = false; // a skipped Ignite doesn't count either way
  const games: GameResult[] = replay.outcomes.filter((o) => o.measured !== null).map((o) => ({ game: o.game, measured: o.measured! }));
  if (replay.outcomes.length) sum.peaks = Object.fromEntries(replay.outcomes.map((o) => [o.game, o.peak]));
  // wiki recall moves its level by one: up when recalled well, down when it went badly
  for (const it of block.items) {
    if (it.game !== 'wiki-recall' || !responses[it.id]) continue;
    const acc = scoreItem(it, blockKeys.keys[it.id], responses[it.id]).acc;
    games.push({ game: it.game, measured: it.level + (acc >= OK_ACC ? 1 : acc < 0.5 ? -1 : 0) });
  }
  if (games.length && !replay.mismatch) sum.games = games;
  st.summaries.push(sum);
  st.blockIdx++;
  await store.updateAttempt(a);

  const acc = sum.max > 0 && sum.answered > 0 ? sum.points / sum.max : null;
  let suggestLighten = false;
  if (acc !== null && block.scored) {
    const norms = await store.recentNorms(userId, 10);
    const med = norms.length >= 3 ? median(norms.map((n) => n.norm / MODE_MAX[n.mode])) : null;
    suggestLighten = sharpDrop(acc, med);
  }
  const review: RewriteReview[] = [];
  for (const it of block.items) {
    const k = blockKeys.keys[it.id];
    k?.parts.forEach((pk, i) => {
      if (pk.t !== 'rewrite') return;
      const r = scoreRewrite(pk.text, rewriteText(responses[it.id]?.v?.[i]));
      review.push({ itemId: it.id, title: it.title, source: it.stage?.source ?? null, words: r.words, hit: r.hit, acc: Math.round(r.acc * 100) / 100 });
    });
  }
  return {
    blockIdx: body.blockIdx, acc, answered: sum.answered, total: sum.total, nextIdx: st.blockIdx, suggestLighten,
    ...(review.length ? { review } : {}),
  };
}

/** Keep only responses for items in this block (fixed items and set positions), with bounded sizes. */
function sanitize(responses: Record<string, ItemResponse>, block: BlockPublic): Record<string, ItemResponse> {
  const out: Record<string, ItemResponse> = {};
  if (!responses || typeof responses !== 'object') return out;
  const clip = (x: unknown): unknown => {
    if (typeof x === 'string') return x.slice(0, 200);
    if (Array.isArray(x)) return x.slice(0, 400).map((y) => (typeof y === 'string' ? y.slice(0, 2000) : y));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).slice(0, 12).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 400).map((y) => (typeof y === 'string' ? y.slice(0, 200) : y)) : v]));
    return x;
  };
  for (const id of responseIds(block)) {
    const r = responses[id];
    if (!r || !Array.isArray(r.v)) continue;
    out[id] = {
      v: r.v.slice(0, 40).map(clip),
      iv: r.iv, irt: typeof r.irt === 'number' ? r.irt : null,
      ivs: Array.isArray(r.ivs) ? r.ivs.slice(0, 8) : undefined,
      irts: Array.isArray(r.irts) ? r.irts.slice(0, 8).map((x) => (typeof x === 'number' ? x : null)) : undefined,
      rt: Array.isArray(r.rt) ? r.rt.slice(0, 40) : undefined,
      ...(typeof r.lv === 'number' ? { lv: r.lv } : {}),
    };
  }
  return out;
}

function median(xs: number[]): number {
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface FinishResult { brief: Brief; norm: number; flagged: boolean; endedEarly: boolean }

export async function finishQuiz(
  store: Store, userId: string,
  body: { date: string; strain?: number | null; mood?: number | null; endedEarly?: boolean },
): Promise<FinishResult> {
  const a = await store.getAttempt(userId, body.date);
  if (!a) throw new QuizError('no_attempt', 'No quiz in progress.', 404);
  const quiz = await store.getQuiz(body.date);
  if (!quiz) throw new QuizError('no_quiz', 'Quiz not found.', 404);
  const profile = await store.getProfile(userId);
  if (!profile) throw new QuizError('no_profile', 'Profile missing.', 403);
  const st = a.state;
  const { pub, keys } = personalSession(quiz, st);
  const totals = sessionTotals(st.mode, scoredMaxOf(pub.blocks, st.summaries), st.summaries);
  const flagged = totals.flagged || st.late || !!st.tampered;
  const lastWithItems = pub.blocks.reduce((m, b) => (b.items.length || b.sets?.length ? b.idx : m), -1);
  const endedEarly = !!body.endedEarly || st.blockIdx <= lastWithItems;
  const clampRating = (v: unknown) => (typeof v === 'number' && v >= 1 && v <= 5 ? Math.round(v) : null);

  const levels = updateLevels(profile.levels, totals.systems, st.summaries.flatMap((s) => s.games ?? []), (g) => GAME_BY_ID[g]?.system);
  // memory routes studied today get one delayed test
  const memoryRefs: ItemRef[] = [];
  for (const s of st.summaries) {
    const b = pub.blocks[s.idx];
    for (const it of b.items) if (it.game === 'memory-heist' && keys[s.idx].refs[it.id] && !it.title.includes('delayed')) memoryRefs.push(keys[s.idx].refs[it.id]);
  }
  const missed = st.summaries.filter((s) => s.scored).flatMap((s) => s.missed);
  // tested personal reviews are done; each review item is tested once for the dashboard
  if (st.dueReviewIds.length) await store.deleteReviews(st.dueReviewIds);
  const reviews = scheduleReviews(body.date, missed, memoryRefs, await store.countReviews(userId));
  await store.addReviews(userId, reviews);

  const ignite = st.summaries.find((s) => pub.blocks[s.idx].kind === 'ignite');
  await store.insertResult({
    userId, date: body.date, mode: st.mode, points: totals.points, maxPoints: totals.max, norm: totals.norm,
    systems: totals.systems, rtDiag: { igniteMedianMs: ignite?.rtMedian ?? null },
    strain: clampRating(body.strain), mood: clampRating(body.mood), endedEarly, flagged,
  });
  // extra detail for the latest quiz only; the result is already saved, so a failure here mustn't block finishing
  await store.replaceLatestSections(userId, body.date, sectionScores(st.mode, pub.blocks, st.summaries))
    .catch((e) => console.error('latest sections not saved', e));
  await store.setLevels(userId, levels);
  await store.deleteAttempt(userId, body.date); // raw state is not retained
  return { brief: makeBrief(totals, st.summaries, reviews, profile.levels), norm: totals.norm, flagged, endedEarly };
}

export interface StatusResult {
  now: string; config: AppConfig; openDate: string | null; nextOpening: string;
  /** Last moment to start the open quiz (end of the start window, or end of the day in all-day mode). */
  closesAt: string | null;
  state: 'closed' | 'open' | 'in_progress' | 'done'; mode: Mode | null; type: string | null;
}

export async function quizStatus(store: Store, now: Date, userId: string): Promise<StatusResult> {
  const cfg = await store.getConfig();
  const open = openQuizDate(now, cfg);
  const next = nextOpening(now, cfg);
  let state: StatusResult['state'] = open ? 'open' : 'closed';
  let mode: Mode | null = null;
  if (open) {
    if (await store.hasResult(userId, open)) state = 'done';
    else {
      const a = await store.getAttempt(userId, open);
      if (a) { state = 'in_progress'; mode = a.state.mode; }
    }
  }
  return {
    now: now.toISOString(), config: cfg, openDate: open, nextOpening: next.at.toISOString(),
    closesAt: open ? quizClosesAt(open, cfg).toISOString() : null, state, mode, type: sessionTypeFor(open ?? next.date),
  };
}
