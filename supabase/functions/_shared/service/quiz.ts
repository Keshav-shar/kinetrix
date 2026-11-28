// Server-side quiz flow. Pure logic over a Store interface, so it runs in Deno
// (Edge Functions, Supabase store) and in Vitest (memory store).
import {
  blockDeadline, buildDueBlock, checkInAdvice, composeDaily, makeBrief, MODE_MAX, openQuizDate, nextOpening,
  scheduleReviews, scoreBlock, scoredMaxOf, sessionDeadline, sessionTotals, sessionTypeFor, sharpDrop, updateLevels,
  type AppConfig, type BlockKeys, type BlockPublic, type BlockSummary, type Brief, type CheckIn, type CuratedItem,
  type DailyQuiz, type ItemRef, type ItemResponse, type Levels, type Mode, type ReviewEntry, type SessionPublic,
  type SessionTotals, type SystemId,
} from '../engine/index.ts';

export interface Profile { userId: string; handle: string; baselineUntil: string; levels: Levels }

export interface AttemptState {
  mode: Mode;
  startedAt: string;
  blockIdx: number;
  skipIgnite: boolean;
  late: boolean;
  summaries: BlockSummary[];
  /** Personal due blocks (public + keys), replacing the shared fallback. */
  due: { block: BlockPublic; keys: BlockKeys }[];
  dueReviewIds: string[];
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
  recentNorms(userId: string, n: number): Promise<{ norm: number; mode: Mode }[]>;
  dueReviews(userId: string, date: string, limit: number): Promise<(ReviewEntry & { id: string })[]>;
  deleteReviews(ids: string[]): Promise<void>;
  countReviews(userId: string): Promise<number>;
  addReviews(userId: string, entries: ReviewEntry[]): Promise<void>;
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
  const quiz = composeDaily({ date, seed: await hmacHex(secret, `kinetrix/${date}`), cfg, curated, recentSystems });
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
      deadline: sessionDeadline(new Date(a.state.startedAt), a.state.mode, cfg).toISOString(),
      skipIgnite: a.state.skipIgnite, advice: null, resumed: true,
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
  const state: AttemptState = {
    mode: body.mode, startedAt: now.toISOString(), blockIdx: 0, skipIgnite: advice.skipIgnite, late: false,
    summaries: [], due, dueReviewIds: dueIds,
  };
  const ok = await store.insertAttempt({ userId, date, state });
  if (!ok) {
    const a = await store.getAttempt(userId, date);
    if (a) return resume(a);
  }
  const { pub } = personalSession(quiz, state);
  return {
    date, session: pub, blockIdx: 0, startedAt: state.startedAt,
    deadline: sessionDeadline(now, body.mode, cfg).toISOString(), skipIgnite: advice.skipIgnite,
    advice: advice.message, resumed: false,
  };
}

export interface SubmitResult { blockIdx: number; acc: number | null; answered: number; total: number; nextIdx: number; suggestLighten: boolean }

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
  if (now > sessionDeadline(started, st.mode, cfg)) throw new QuizError('expired', 'Time is up. Finish to save your result.', 409);
  if (now > blockDeadline(started, pub.blocks, body.blockIdx, cfg)) st.late = true;

  const block = pub.blocks[body.blockIdx];
  const skip = st.skipIgnite && block.kind === 'ignite';
  const responses = skip ? {} : sanitize(body.responses, block);
  const sum = scoreBlock(block, keys[body.blockIdx], responses);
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
  return { blockIdx: body.blockIdx, acc, answered: sum.answered, total: sum.total, nextIdx: st.blockIdx, suggestLighten };
}

/** Keep only responses for items in this block, with bounded sizes. */
function sanitize(responses: Record<string, ItemResponse>, block: BlockPublic): Record<string, ItemResponse> {
  const out: Record<string, ItemResponse> = {};
  if (!responses || typeof responses !== 'object') return out;
  for (const it of block.items) {
    const r = responses[it.id];
    if (!r || !Array.isArray(r.v)) continue;
    out[it.id] = {
      v: r.v.slice(0, it.parts.length).map((x) => (typeof x === 'string' ? x.slice(0, 200) : Array.isArray(x) ? x.slice(0, 400) : x)),
      iv: r.iv, irt: typeof r.irt === 'number' ? r.irt : null,
      rt: Array.isArray(r.rt) ? r.rt.slice(0, it.parts.length) : undefined,
      conf: Array.isArray(r.conf) ? r.conf.slice(0, it.parts.length) : undefined,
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
  const totals = sessionTotals(st.mode, scoredMaxOf(pub.blocks), st.summaries);
  const flagged = totals.flagged || st.late;
  const lastWithItems = pub.blocks.reduce((m, b) => (b.items.length ? b.idx : m), -1);
  const endedEarly = !!body.endedEarly || st.blockIdx <= lastWithItems;
  const clampRating = (v: unknown) => (typeof v === 'number' && v >= 1 && v <= 5 ? Math.round(v) : null);

  const levels = updateLevels(profile.levels, totals.systems);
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
  await store.setLevels(userId, levels);
  await store.deleteAttempt(userId, body.date); // raw state is not retained
  return { brief: makeBrief(totals, st.summaries, reviews, profile.levels), norm: totals.norm, flagged, endedEarly };
}

export interface StatusResult {
  now: string; config: AppConfig; openDate: string | null; nextOpening: string;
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
  return { now: now.toISOString(), config: cfg, openDate: open, nextOpening: next.at.toISOString(), state, mode, type: sessionTypeFor(next.date) };
}
