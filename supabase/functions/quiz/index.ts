// POST /functions/v1/quiz  { action: 'status' | 'start' | 'submit' | 'finish', ... }
// One function for the whole flow keeps cold starts and free-tier invocations low.
import { finishQuiz, QuizError, quizStatus, startQuiz, submitBlock } from '../_shared/service/quiz.ts';
import { serviceClient, SupabaseStore } from '../_shared/supabaseStore.ts';

const ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*';
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-kinetrix-now',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const secret = Deno.env.get('QUIZ_SECRET');
  if (!secret) return json({ error: 'server_misconfigured' }, 500);

  const db = serviceClient();
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: auth, error: authErr } = await db.auth.getUser(token);
  if (authErr || !auth?.user) return json({ error: 'unauthorized' }, 401);
  const userId = auth.user.id;

  // Test clock for local end-to-end runs only. Never set ALLOW_TEST_CLOCK in production.
  let now = new Date();
  const fake = req.headers.get('x-kinetrix-now');
  if (fake && Deno.env.get('ALLOW_TEST_CLOCK') === 'true') now = new Date(fake);

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  if (JSON.stringify(body).length > 200_000) return json({ error: 'too_large' }, 413);

  const store = new SupabaseStore(db);
  try {
    switch (body.action) {
      case 'status': return json(await quizStatus(store, now, userId));
      case 'start': return json(await startQuiz(store, now, secret, userId, { mode: body.mode, checkIn: body.checkIn }));
      case 'submit': return json(await submitBlock(store, now, userId, { date: body.date, blockIdx: body.blockIdx, responses: body.responses ?? {} }));
      case 'finish': return json(await finishQuiz(store, userId, { date: body.date, strain: body.strain, mood: body.mood, endedEarly: body.endedEarly }));
      default: return json({ error: 'unknown_action' }, 400);
    }
  } catch (e) {
    if (e instanceof QuizError) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
});
