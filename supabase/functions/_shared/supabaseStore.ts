// Store backed by Supabase Postgres (service role; RLS bypassed, so every query filters by user explicitly).
// Deno only (imported by Edge Functions).
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { AppConfig, CuratedItem, DailyQuiz, Levels, Mode, ReviewEntry, SectionScore, SystemId, WikiPassage } from './engine/index.ts';
import { addDays, fetchWikiPassage } from './engine/index.ts';
import type { Attempt, Profile, ResultRow, Store } from './service/quiz.ts';

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export class SupabaseStore implements Store {
  private cfg: AppConfig | null = null;
  constructor(private db: SupabaseClient) {}

  fetchWiki(): Promise<WikiPassage | null> {
    return fetchWikiPassage((url, init) => fetch(url, init));
  }

  async getConfig(): Promise<AppConfig> {
    if (this.cfg) return this.cfg;
    const row = must(await this.db.from('app_config').select('*').eq('id', 1).single()) as Record<string, unknown>;
    this.cfg = {
      quizUtcTime: String(row.quiz_utc_time), startWindowMin: Number(row.start_window_min),
      accessMode: row.access_mode === 'day' ? 'day' : 'window', dayOffsetMin: Number(row.day_offset_min ?? 0),
      graceMin: Number(row.grace_min), launchDate: String(row.launch_date),
    };
    return this.cfg;
  }

  async getQuiz(date: string): Promise<DailyQuiz | null> {
    const row = must(await this.db.from('daily_quiz').select('*').eq('quiz_date', date).maybeSingle()) as Record<string, any> | null;
    if (!row) return null;
    return {
      date, type: row.session_type, rotationWeek: row.rotation_week, public: row.public, keys: row.keys,
      systems: row.systems, curatedUsed: row.curated_used,
    };
  }

  async insertQuiz(q: DailyQuiz): Promise<void> {
    must(await this.db.from('daily_quiz').upsert({
      quiz_date: q.date, session_type: q.type, rotation_week: q.rotationWeek, public: q.public, keys: q.keys,
      systems: q.systems, curated_used: q.curatedUsed,
    }, { onConflict: 'quiz_date', ignoreDuplicates: true }));
  }

  async recentSystems(date: string, days: number) {
    const rows = must(await this.db.from('daily_quiz').select('systems').gte('quiz_date', addDays(date, -days)).lt('quiz_date', date)) as { systems: SystemId[] }[];
    const counts: Partial<Record<SystemId, number>> = {};
    for (const r of rows) for (const s of r.systems) counts[s] = (counts[s] ?? 0) + 1;
    return counts;
  }

  async curatedPool(date: string): Promise<CuratedItem[]> {
    const cutoff = addDays(date, -365);
    const rows = must(await this.db.from('items').select('payload').eq('status', 'active')
      .or(`last_used.is.null,last_used.lte.${cutoff}`).limit(2000)) as { payload: CuratedItem }[];
    return rows.map((r) => r.payload);
  }

  async curatedByIds(ids: string[]): Promise<CuratedItem[]> {
    if (!ids.length) return [];
    const rows = must(await this.db.from('items').select('payload').in('id', ids)) as { payload: CuratedItem }[];
    return rows.map((r) => r.payload);
  }

  async markCuratedUsed(ids: string[], date: string) {
    if (ids.length) must(await this.db.from('items').update({ last_used: date }).in('id', ids));
  }

  async getProfile(userId: string): Promise<Profile | null> {
    const row = must(await this.db.from('profiles').select('user_id, handle, baseline_until, levels').eq('user_id', userId).maybeSingle()) as Record<string, any> | null;
    return row ? { userId, handle: row.handle, baselineUntil: row.baseline_until, levels: row.levels ?? {} } : null;
  }

  async setLevels(userId: string, levels: Levels) {
    must(await this.db.from('profiles').update({ levels }).eq('user_id', userId));
  }

  async getAttempt(userId: string, date: string): Promise<Attempt | null> {
    const row = must(await this.db.from('attempts').select('state').eq('user_id', userId).eq('quiz_date', date).maybeSingle()) as { state: Attempt['state'] } | null;
    return row ? { userId, date, state: row.state } : null;
  }

  async insertAttempt(a: Attempt): Promise<boolean> {
    const r = await this.db.from('attempts').insert({ user_id: a.userId, quiz_date: a.date, started_at: a.state.startedAt, state: a.state });
    if (r.error) { if (r.error.code === '23505') return false; throw new Error(r.error.message); }
    return true;
  }

  async updateAttempt(a: Attempt) {
    must(await this.db.from('attempts').update({ state: a.state }).eq('user_id', a.userId).eq('quiz_date', a.date));
  }

  async deleteAttempt(userId: string, date: string) {
    must(await this.db.from('attempts').delete().eq('user_id', userId).eq('quiz_date', date));
  }

  async hasResult(userId: string, date: string) {
    const r = await this.db.from('results').select('quiz_date', { count: 'exact', head: true }).eq('user_id', userId).eq('quiz_date', date);
    if (r.error) throw new Error(r.error.message);
    return (r.count ?? 0) > 0;
  }

  async insertResult(r: ResultRow) {
    must(await this.db.from('results').insert({
      user_id: r.userId, quiz_date: r.date, mode: r.mode, points: r.points, max_points: r.maxPoints, norm: r.norm,
      systems: r.systems, rt_diag: r.rtDiag, strain: r.strain, mood: r.mood, ended_early: r.endedEarly, flagged: r.flagged,
    }));
  }

  async replaceLatestSections(userId: string, date: string, sections: SectionScore[]) {
    // drop the earlier quiz's row, then add this one; if a later quiz's row is still there, it stays
    must(await this.db.from('latest_quiz_sections').delete().eq('user_id', userId).lt('quiz_date', date));
    must(await this.db.from('latest_quiz_sections').upsert({ user_id: userId, quiz_date: date, sections }, { onConflict: 'user_id', ignoreDuplicates: true }));
  }

  async recentNorms(userId: string, n: number) {
    const rows = must(await this.db.from('results').select('norm, mode').eq('user_id', userId).order('quiz_date', { ascending: false }).limit(n)) as { norm: number; mode: Mode }[];
    return rows;
  }

  async dueReviews(userId: string, date: string, limit: number) {
    const rows = must(await this.db.from('review_queue').select('id, ref, due_date, kind, studied_on').eq('user_id', userId)
      .lte('due_date', date).order('due_date').limit(limit)) as Record<string, any>[];
    return rows.map((r) => ({ id: String(r.id), ref: r.ref, dueDate: r.due_date, kind: r.kind, studiedOn: r.studied_on }));
  }

  async deleteReviews(ids: string[]) {
    if (ids.length) must(await this.db.from('review_queue').delete().in('id', ids.map(Number)));
  }

  async countReviews(userId: string) {
    const r = await this.db.from('review_queue').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }

  async addReviews(userId: string, entries: ReviewEntry[]) {
    if (!entries.length) return;
    must(await this.db.from('review_queue').insert(entries.map((e) => ({
      user_id: userId, ref: e.ref, due_date: e.dueDate, kind: e.kind, studied_on: e.studiedOn,
    }))));
  }
}
