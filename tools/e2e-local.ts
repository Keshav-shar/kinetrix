// End-to-end check against the LOCAL Supabase stack (npx supabase start + functions serve).
//   npm run e2e:local
// Creates throwaway users on *.kinetrix.test, plays a full session through the real Edge Function,
// checks RLS / grants / retention, then deletes the users. Refuses to run against non-local URLs.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { BlockPublic, ItemResponse, SessionPublic } from '../supabase/functions/_shared/engine/index.ts';
import { perfectValue, playSets } from '../tests/memoryStore.ts';

const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const URL_ = status.API_URL as string;
const ANON = status.ANON_KEY as string;
const SERVICE = status.SERVICE_ROLE_KEY as string;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(URL_)) throw new Error(`Refusing to run against ${URL_}`);
const CRON_SECRET = /CRON_SECRET=(\S+)/.exec(readFileSync('supabase/functions/.env', 'utf8'))?.[1];

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
};

async function rest(path: string, opts: { token?: string; method?: string; body?: unknown; service?: boolean; headers?: Record<string, string> } = {}) {
  const key = opts.service ? SERVICE : ANON;
  const res = await fetch(`${URL_}${path}`, {
    method: opts.method ?? 'GET',
    headers: { apikey: key, Authorization: `Bearer ${opts.token ?? key}`, 'Content-Type': 'application/json', ...(opts.headers ?? {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

async function makeUser(tag: string) {
  const email = `e2e-${tag}-${Date.now()}@kinetrix.test`;
  const password = randomBytes(18).toString('base64url');
  const created = await rest('/auth/v1/admin/users', { service: true, method: 'POST', body: { email, password, email_confirm: true } });
  if (created.status >= 300) throw new Error(`create user failed: ${JSON.stringify(created.json)}`);
  const login = await rest('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (!login.json?.access_token) throw new Error('login failed');
  return { id: created.json.id as string, token: login.json.access_token as string };
}

const quiz = (token: string, body: Record<string, unknown>, now: Date) =>
  rest('/functions/v1/quiz', { token, method: 'POST', body, headers: { 'x-kinetrix-now': now.toISOString() } });

const FORBIDDEN = /"(keys|key|answer|targets|goAt)"\s*:/;

/** Perfect answers to fixed items, plus every problem set played perfectly on the ladder. */
function perfectResponses(b: BlockPublic, keys: any, start: Record<string, number>, cap: number): Record<string, ItemResponse> {
  const fixed = Object.fromEntries(b.items.map((it) => {
    const k = keys.keys[it.id];
    return [it.id, {
      v: k.parts.map(perfectValue),
      iv: k.interrupt?.t === 'one' ? k.interrupt.a : undefined, irt: 2000,
      ivs: k.interrupts?.map((x: any) => (x.t === 'one' ? x.a : undefined)), irts: k.interrupts?.map(() => 2000),
      rt: it.parts.map(() => 500),
    }];
  }));
  return { ...fixed, ...playSets(b, start, cap, true) };
}

async function main() {
  const cfg = (await rest('/rest/v1/app_config?select=*')).json[0];
  const today = process.env.KX_DATE ?? new Date().toISOString().slice(0, 10); // KX_DATE=YYYY-MM-DD tests another weekday
  const open = new Date(`${today}T${cfg.quiz_utc_time}:00Z`);
  const t0 = new Date(open.getTime() + 5 * 60_000);
  console.log(`Local stack ${URL_}; quiz ${today} opens ${cfg.quiz_utc_time} UTC (test clock).`);

  const a = await makeUser('a');
  const b = await makeUser('b');
  try {
    console.log('\nAccounts and grants');
    const p1 = await rest('/rest/v1/profiles', { token: a.token, method: 'POST', body: { user_id: a.id, handle: `e2ea${Date.now() % 1e6}`, age_confirmed: true, settings: { sound: false } } });
    check('user can create own profile', p1.status === 201, JSON.stringify(p1.json));
    await rest('/rest/v1/profiles', { token: b.token, method: 'POST', body: { user_id: b.id, handle: `e2eb${Date.now() % 1e6}`, age_confirmed: true } });
    const spoof = await rest('/rest/v1/profiles', { token: a.token, method: 'POST', body: { user_id: b.id, handle: 'spoofer_x', age_confirmed: true } });
    check('user cannot create a profile for someone else', spoof.status >= 400);
    const noAge = await rest('/rest/v1/profiles', { token: a.token, method: 'POST', body: { user_id: a.id, handle: 'noage_x', age_confirmed: false } });
    check('age confirmation is required', noAge.status >= 400);
    const base = await rest(`/rest/v1/profiles?user_id=eq.${a.id}`, { token: a.token, method: 'PATCH', body: { baseline_until: '2000-01-01' } });
    check('user cannot shorten their own baseline (column grant)', base.status >= 400);
    const lv = await rest(`/rest/v1/profiles?user_id=eq.${a.id}`, { token: a.token, method: 'PATCH', body: { levels: { wm: { level: 4 } } } });
    check('user cannot set their own levels', lv.status >= 400);
    for (const t of ['daily_quiz', 'attempts', 'items']) {
      const r = await rest(`/rest/v1/${t}?select=*&limit=1`, { token: a.token });
      check(`signed-in user cannot read ${t}`, r.status >= 400 || (Array.isArray(r.json) && r.json.length === 0), `status ${r.status}`);
    }
    const anonQuiz = await rest('/rest/v1/daily_quiz?select=keys&limit=1');
    check('anonymous cannot read answer keys', anonQuiz.status >= 400 || (Array.isArray(anonQuiz.json) && anonQuiz.json.length === 0));

    console.log('\nSchedule and composition');
    const closed = await quiz(a.token, { action: 'start', mode: 20 }, new Date(open.getTime() - 10 * 60_000));
    check('start before the window is refused', closed.status === 409 && closed.json?.error === 'closed', JSON.stringify(closed.json));
    const late = await quiz(a.token, { action: 'start', mode: 20 }, new Date(open.getTime() + (cfg.start_window_min + 1) * 60_000));
    check('start after the window is refused', late.status === 409 && late.json?.error === 'closed');
    const st = await quiz(a.token, { action: 'status' }, t0);
    check('status reports the window open', st.status === 200 && st.json?.state === 'open', JSON.stringify(st.json));
    if (CRON_SECRET) {
      const cronBad = await rest('/functions/v1/compose-daily', { method: 'POST', body: {}, headers: { 'x-cron-secret': 'wrong' } });
      check('compose-daily rejects a wrong cron secret', cronBad.status === 403, `status ${cronBad.status}`);
      const cronOk = await rest('/functions/v1/compose-daily', { method: 'POST', body: {}, headers: { 'x-cron-secret': CRON_SECRET } });
      check('compose-daily composes today and tomorrow', cronOk.status === 200 && cronOk.json?.composed?.length === 2, JSON.stringify(cronOk.json));
    }
    const noAuth = await rest('/functions/v1/quiz', { method: 'POST', body: { action: 'status' } });
    check('quiz function rejects anonymous callers', noAuth.status === 401, `status ${noAuth.status}`);

    console.log('\nUser A: full 30-minute session with perfect answers');
    const sA = await quiz(a.token, { action: 'start', mode: 30, checkIn: { sleep: 3, energy: 3, mood: 3 } }, t0);
    check('start returns a session', sA.status === 200 && sA.json?.session?.blocks?.length > 0, JSON.stringify(sA.json).slice(0, 300));
    const session: SessionPublic = sA.json.session;
    check('block minutes total 30', session.blocks.reduce((s, x) => s + x.minutes, 0) === 30);
    const leaks = session.blocks.flatMap((x) => x.items).filter((it) => { const { clientKey: _c, ...rest } = it; return FORBIDDEN.test(JSON.stringify(rest)); });
    check('no answer keys in the served session', leaks.length === 0, `${leaks.length} items leak`);
    const scoredWithKeys = session.blocks.filter((x) => x.scored).flatMap((x) => x.items).filter((it) => it.clientKey && it.game !== 'silent-rule');
    check('scored items never carry client keys (except silent rule)', scoredWithKeys.length === 0);
    console.log(`    session type ${session.type}: ${session.blocks.map((x) => `${x.kind}(${x.items.length}+${x.sets?.length ?? 0} sets)`).join(' → ')}`);

    const resumed = await quiz(a.token, { action: 'start', mode: 30 }, t0);
    check('second start resumes the same attempt', resumed.json?.resumed === true);
    const locked = await quiz(a.token, { action: 'start', mode: 20 }, t0);
    check('switching mode mid-attempt is refused', locked.json?.error === 'mode_locked');
    const skip = await quiz(a.token, { action: 'submit', date: today, blockIdx: 1, responses: {} }, t0);
    check('out-of-order submit is refused', skip.json?.error === 'out_of_order');

    const keysRow = (await rest(`/rest/v1/daily_quiz?quiz_date=eq.${today}&select=keys`, { service: true })).json[0];
    const attemptRow = async () => (await rest(`/rest/v1/attempts?user_id=eq.${a.id}&quiz_date=eq.${today}&select=state`, { service: true })).json[0];
    const due = (await attemptRow())?.state?.due ?? [];
    let t = t0.getTime();
    for (const blk of session.blocks) {
      if (blk.kind === 'close' || blk.kind === 'review') break;
      const keys = blk.kind === 'due' ? due.find((d: any) => d.block.idx === blk.idx)?.keys : keysRow.keys['30'].blocks[blk.idx];
      t += blk.minutes * 60_000 * 0.6;
      const r = await quiz(a.token, { action: 'submit', date: today, blockIdx: blk.idx, responses: perfectResponses(blk, keys, sA.json.ladderStart, sA.json.ladderCap) }, new Date(t));
      if (r.status !== 200) { check(`submit block ${blk.idx} (${blk.kind})`, false, JSON.stringify(r.json)); break; }
      if (FORBIDDEN.test(JSON.stringify(r.json))) check(`submit ${blk.idx} leaks no keys`, false);
    }
    check('all blocks submitted in order', ((await attemptRow())?.state?.blockIdx ?? 0) >= session.blocks.filter((x) => x.kind !== 'close' && x.kind !== 'review').length);
    const fin = await quiz(a.token, { action: 'finish', date: today, strain: 2, mood: 4 }, new Date(t));
    check('finish returns a brief', fin.status === 200 && !!fin.json?.brief, JSON.stringify(fin.json));
    check('perfect answers score 1000', fin.json?.norm === 1000, `norm ${fin.json?.norm}`);
    check('session not flagged', fin.json?.flagged === false);
    check('attempt (raw state) deleted after finish', !(await attemptRow()));
    const mine = await rest(`/rest/v1/results?select=*&quiz_date=eq.${today}`, { token: a.token });
    check('user can read own result', mine.json?.length === 1);
    check('result row is small (< 1 KB)', JSON.stringify(mine.json?.[0] ?? {}).length < 1024, `${JSON.stringify(mine.json?.[0] ?? {}).length} bytes`);
    const secA = await rest('/rest/v1/latest_quiz_sections?select=*', { token: a.token });
    check('user can read the latest quiz by section', secA.json?.length === 1 && secA.json[0].quiz_date === today && secA.json[0].sections.reduce((s: number, x: any) => s + x.points, 0) === 1000, JSON.stringify(secA.json));
    const again = await quiz(a.token, { action: 'start', mode: 30 }, t0);
    check('second attempt the same day is refused', again.json?.error === 'done');

    console.log('\nUser B: tired check-in, ends early');
    const sB = await quiz(b.token, { action: 'start', mode: 20, checkIn: { sleep: 1, energy: 2, mood: 2 } }, t0);
    check('tired check-in skips the warm-up', sB.json?.skipIgnite === true && /Lighter day/.test(sB.json?.advice ?? ''));
    const sharedA = JSON.stringify(session.blocks.filter((x) => x.kind !== 'due').map((x) => x.items.map((i) => i.id + i.game)));
    const sB30 = keysRow.keys['20'] ? true : false;
    check('20-minute keys exist for the same date', sB30);
    void sharedA;
    await quiz(b.token, { action: 'submit', date: today, blockIdx: 0, responses: {} }, t0);
    const finB = await quiz(b.token, { action: 'finish', date: today, endedEarly: true, strain: 4, mood: 2 }, new Date(t0.getTime() + 120_000));
    check('ending early saves a partial result', finB.status === 200 && finB.json?.endedEarly === true);
    const otherRes = await rest(`/rest/v1/results?select=*&user_id=eq.${a.id}`, { token: b.token });
    check("user B cannot read user A's results", Array.isArray(otherRes.json) && otherRes.json.length === 0);

    const secB = await rest(`/rest/v1/latest_quiz_sections?select=*&user_id=eq.${a.id}`, { token: b.token });
    check("user B cannot read user A's sections", Array.isArray(secB.json) && secB.json.length === 0);

    console.log('\nLeaderboard');
    const wk = today;
    const lb1 = await rest('/rest/v1/rpc/weekly_leaderboard', { token: a.token, method: 'POST', body: { p_week: wk } });
    check('baseline users are not ranked', lb1.status === 200 && !(lb1.json ?? []).some((r: any) => r.is_me), JSON.stringify(lb1.json));
    await rest(`/rest/v1/profiles?user_id=eq.${a.id}`, { service: true, method: 'PATCH', body: { baseline_until: '2000-01-01' } });
    const lb2 = await rest('/rest/v1/rpc/weekly_leaderboard', { token: a.token, method: 'POST', body: { p_week: wk } });
    const me = (lb2.json ?? []).find((r: any) => r.is_me);
    check('after baseline, user appears with their best sessions', !!me && me.total === 1000 && me.counted === 1, JSON.stringify(me));
    const anonLb = await rest('/rest/v1/rpc/weekly_leaderboard', { method: 'POST', body: { p_week: wk } });
    check('anonymous cannot call the leaderboard', anonLb.status >= 400);

    console.log('\nRetention');
    const purge = await rest('/rest/v1/rpc/kinetrix_purge', { token: a.token, method: 'POST', body: {} });
    check('users cannot run the purge', purge.status >= 400);
  } finally {
    for (const u of [a, b]) await rest(`/auth/v1/admin/users/${u.id}`, { service: true, method: 'DELETE' });
    const left = await rest(`/rest/v1/results?select=user_id&user_id=in.(${a.id},${b.id})`, { service: true });
    check('deleting a user cascades their data', Array.isArray(left.json) && left.json.length === 0);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
