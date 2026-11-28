// Supabase client + typed calls to the `quiz` Edge Function.
import { createClient } from '@supabase/supabase-js';
import type { AppConfig, ItemResponse, Mode, SessionPublic, SystemId } from '@engine/types.ts';
import type { CheckIn } from '@engine/safety.ts';
import type { Brief } from '@engine/progress.ts';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configured = !!(url && anon);
export const supabase = createClient(url ?? 'http://localhost', anon ?? 'missing', { auth: { persistSession: true } });

export class ApiError extends Error {
  constructor(public code: string, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data: s } = await supabase.auth.getSession();
  const res = await fetch(`${url}/functions/v1/quiz`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', apikey: anon!,
      Authorization: `Bearer ${s.session?.access_token ?? ''}`,
      ...(testNow() ? { 'x-kinetrix-now': testNow()! } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? 'error', json.message ?? 'Something went wrong. Please try again.', json);
  return json as T;
}

/** Local testing only: ?now=2026-12-01T14:35:00Z (the server ignores it unless ALLOW_TEST_CLOCK=true). */
function testNow(): string | null {
  if (!import.meta.env.DEV) return null;
  const n = new URLSearchParams(location.search).get('now');
  return n ? new Date(Date.parse(n) + (performance.now() - bootAt)).toISOString() : null;
}
const bootAt = performance.now();

export interface Status {
  now: string; config: AppConfig; openDate: string | null; nextOpening: string;
  state: 'closed' | 'open' | 'in_progress' | 'done'; mode: Mode | null; type: string | null;
}
export interface Start {
  date: string; session: SessionPublic; blockIdx: number; startedAt: string; deadline: string;
  skipIgnite: boolean; advice: string | null; resumed: boolean;
}
export interface Submit { blockIdx: number; acc: number | null; answered: number; total: number; nextIdx: number; suggestLighten: boolean }
export interface Finish { brief: Brief; norm: number; flagged: boolean; endedEarly: boolean }

export const api = {
  status: () => call<Status>({ action: 'status' }),
  start: (mode: Mode, checkIn?: CheckIn) => call<Start>({ action: 'start', mode, checkIn }),
  submit: (date: string, blockIdx: number, responses: Record<string, ItemResponse>) => call<Submit>({ action: 'submit', date, blockIdx, responses }),
  finish: (date: string, strain: number | null, mood: number | null, endedEarly: boolean) => call<Finish>({ action: 'finish', date, strain, mood, endedEarly }),
};

export interface Profile { user_id: string; handle: string; created_at: string; baseline_until: string; settings: Settings; levels: Record<string, { level: number; recent: number[] }> }
export interface Settings {
  sound?: boolean; reducedMotion?: boolean; highContrast?: boolean; fontScale?: 1 | 1.15 | 1.3;
  defaultMode?: Mode; board_opt_out?: boolean;
}
export interface ResultRow {
  quiz_date: string; mode: Mode; points: number; max_points: number; norm: number;
  systems: Partial<Record<SystemId, { acc: number; n: number }>>; strain: number | null; mood: number | null;
  ended_early: boolean; flagged: boolean;
}

export async function loadProfile(): Promise<Profile | null> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return null;
  const { data } = await supabase.from('profiles').select('user_id, handle, created_at, baseline_until, settings, levels').eq('user_id', u.user.id).maybeSingle();
  return (data as Profile | null) ?? null;
}

export async function recentResults(days = 28): Promise<ResultRow[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await supabase.from('results')
    .select('quiz_date, mode, points, max_points, norm, systems, strain, mood, ended_early, flagged')
    .gte('quiz_date', since).order('quiz_date', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ResultRow[];
}
