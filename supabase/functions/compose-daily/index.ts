// Called by pg_cron shortly after 00:00 UTC. Composes today's and tomorrow's quiz (idempotent).
import { addDays, utcDate } from '../_shared/engine/index.ts';
import { ensureQuiz } from '../_shared/service/quiz.ts';
import { serviceClient, SupabaseStore } from '../_shared/supabaseStore.ts';

Deno.serve(async (req) => {
  const cronSecret = Deno.env.get('CRON_SECRET');
  const quizSecret = Deno.env.get('QUIZ_SECRET');
  if (!cronSecret || !quizSecret) return new Response('server misconfigured', { status: 500 });
  if (req.headers.get('x-cron-secret') !== cronSecret) return new Response('forbidden', { status: 403 });
  const store = new SupabaseStore(serviceClient());
  const today = utcDate(new Date());
  const done: string[] = [];
  for (const date of [today, addDays(today, 1)]) { await ensureQuiz(store, date, quizSecret); done.push(date); }
  return new Response(JSON.stringify({ composed: done }), { headers: { 'Content-Type': 'application/json' } });
});
