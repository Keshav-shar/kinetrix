// In-memory Store used to test the server flow without Supabase.
import type { AppConfig, BlockPublic, CuratedItem, DailyQuiz, ItemKey, ItemResponse, Levels, Mode, PublicItem, ReviewEntry, SectionScore, SystemId } from '../supabase/functions/_shared/engine/index.ts';
import { addDays, buildSetItem, DEFAULT_START, itemOk, startLadder, stepLadder } from '../supabase/functions/_shared/engine/index.ts';
import type { Attempt, Profile, ResultRow, Store } from '../supabase/functions/_shared/service/quiz.ts';

export class MemoryStore implements Store {
  cfg: AppConfig;
  quizzes = new Map<string, DailyQuiz>();
  items: (CuratedItem & { lastUsed?: string })[] = [];
  profiles = new Map<string, Profile>();
  attempts = new Map<string, Attempt>();
  results = new Map<string, ResultRow>();
  latestSections = new Map<string, { date: string; sections: SectionScore[] }>();
  reviews: (ReviewEntry & { id: string; userId: string })[] = [];
  private seq = 0;

  constructor(cfg: AppConfig, items: CuratedItem[] = []) { this.cfg = cfg; this.items = items.map((i) => ({ ...i })); }
  private k(u: string, d: string) { return `${u}|${d}`; }
  /** Simulates JSON storage so tests catch non-serialisable state. */
  private clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }

  async getConfig() { return this.cfg; }
  async getQuiz(date: string) { const q = this.quizzes.get(date); return q ? this.clone(q) : null; }
  async insertQuiz(q: DailyQuiz) { if (!this.quizzes.has(q.date)) this.quizzes.set(q.date, this.clone(q)); }
  async recentSystems(date: string, days: number) {
    const counts: Partial<Record<SystemId, number>> = {};
    for (let i = 1; i <= days; i++) for (const s of this.quizzes.get(addDays(date, -i))?.systems ?? []) counts[s] = (counts[s] ?? 0) + 1;
    return counts;
  }
  async curatedPool(date: string) { return this.items.filter((i) => !i.lastUsed || i.lastUsed <= addDays(date, -365)); }
  async curatedByIds(ids: string[]) { return this.items.filter((i) => ids.includes(i.id)); }
  async markCuratedUsed(ids: string[], date: string) { for (const i of this.items) if (ids.includes(i.id)) i.lastUsed = date; }
  async getProfile(u: string) { const p = this.profiles.get(u); return p ? this.clone(p) : null; }
  async setLevels(u: string, levels: Levels) { const p = this.profiles.get(u); if (p) p.levels = this.clone(levels); }
  async getAttempt(u: string, d: string) { const a = this.attempts.get(this.k(u, d)); return a ? this.clone(a) : null; }
  async insertAttempt(a: Attempt) { const k = this.k(a.userId, a.date); if (this.attempts.has(k)) return false; this.attempts.set(k, this.clone(a)); return true; }
  async updateAttempt(a: Attempt) { this.attempts.set(this.k(a.userId, a.date), this.clone(a)); }
  async deleteAttempt(u: string, d: string) { this.attempts.delete(this.k(u, d)); }
  async hasResult(u: string, d: string) { return this.results.has(this.k(u, d)); }
  async insertResult(r: ResultRow) { const k = this.k(r.userId, r.date); if (this.results.has(k)) throw new Error('duplicate result'); this.results.set(k, this.clone(r)); }
  async replaceLatestSections(u: string, date: string, sections: SectionScore[]) {
    const cur = this.latestSections.get(u);
    if (!cur || cur.date < date) this.latestSections.set(u, this.clone({ date, sections }));
  }
  async recentNorms(u: string, n: number) {
    return [...this.results.values()].filter((r) => r.userId === u).sort((a, b) => b.date.localeCompare(a.date)).slice(0, n).map((r) => ({ norm: r.norm, mode: r.mode as Mode }));
  }
  async dueReviews(u: string, date: string, limit: number) {
    return this.reviews.filter((r) => r.userId === u && r.dueDate <= date).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, limit).map((r) => this.clone(r));
  }
  async deleteReviews(ids: string[]) { this.reviews = this.reviews.filter((r) => !ids.includes(r.id)); }
  async countReviews(u: string) { return this.reviews.filter((r) => r.userId === u).length; }
  async addReviews(u: string, entries: ReviewEntry[]) { for (const e of entries) this.reviews.push({ ...this.clone(e), id: String(++this.seq), userId: u }); }
}

/** A fully correct response value for any part key (used by flow tests). */
export function perfectValue(p: import('../supabase/functions/_shared/engine/index.ts').PartKey): unknown {
  switch (p.t) {
    case 'wait': return p.goAt === null ? null : p.goAt + 50;
    case 'stream': case 'storm': return p.targets;
    case 'rewrite': return [p.text];
    case 'ospan': return { eq: p.eq, letters: p.letters.join('') };
    case 'track': return { err: 0, ans: p.truths };
    case 'timers': return { restarts: p.durs.map((d) => { const r: number[] = []; for (let t = d - 1000; t < p.totalMs; t += d - 1000) r.push(t); return r; }), answers: p.answers };
    case 'market': return { bought: [], pick: p.a };
    case 'lanes': return { probes: p.probes, finals: p.finals, order: p.order };
    case 'ideas': return p.a.map((x) => x[0]).join('. ');
    case 'eareye': return { count: p.count, sorts: p.sorts };
    case 'none': return null;
    default: return p.a;
  }
}

/** A response to a built item: perfect, or a made-up wrong answer (shape only). */
export function respond(item: PublicItem, key: ItemKey, perfect: boolean): ItemResponse {
  if (!perfect) return { v: item.parts.map(() => 0), rt: item.parts.map(() => 600) };
  return {
    v: key.parts.map(perfectValue),
    iv: key.interrupt && key.interrupt.t === 'one' ? key.interrupt.a : undefined, irt: 2000,
    ivs: key.interrupts?.map((x) => (x.t === 'one' ? x.a : undefined)), irts: key.interrupts?.map(() => 2000),
    rt: item.parts.map(() => 500),
  };
}

/** Plays every problem set of a block on the ladder, the way the browser does. */
export function playSets(
  block: BlockPublic, start: Record<string, number>, cap: number, perfect: boolean | ((pos: number) => boolean),
): Record<string, ItemResponse> {
  const out: Record<string, ItemResponse> = {};
  for (const set of block.sets ?? []) {
    let st = startLadder(start[set.id] ?? DEFAULT_START, cap);
    for (let pos = 0; pos < set.maxItems; pos++) {
      const b = buildSetItem(set, pos, st.d);
      const r: ItemResponse = { ...respond(b.item, b.key, typeof perfect === 'function' ? perfect(pos) : perfect), lv: st.d };
      out[b.item.id] = r;
      st = stepLadder(st, itemOk(b.item, b.key, r));
    }
  }
  return out;
}
