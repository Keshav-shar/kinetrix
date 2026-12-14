-- Explicit table privileges.
-- The init migration only *revoked* privileges and relied on Supabase's default grants
-- (anon/authenticated/service_role get table access automatically). This hosted project
-- doesn't auto-grant new public tables to the API roles, so:
--   * service_role (used by the quiz and compose-daily Edge Functions) could not read
--     app_config, daily_quiz, attempts, ... -> every quiz call failed with server_error,
--     and the Home screen never got a status to render.
--   * anon/authenticated could not read app_config, so the UI fell back to 14:30 UTC.
-- Grants are idempotent, so this is safe on projects that did auto-grant.

grant usage on schema public to anon, authenticated, service_role;

-- Server role used by the Edge Functions (RLS is bypassed; privileges are still required).
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- Public config row (RLS policy "config is public" already allows the read).
grant select on public.app_config to anon, authenticated;

-- Re-state the browser grants from the init migration so this file documents all of them.
grant select (user_id, handle, created_at, baseline_until, settings, levels) on public.profiles to authenticated;
grant insert (user_id, handle, age_confirmed, settings) on public.profiles to authenticated;
grant update (handle, settings) on public.profiles to authenticated;
grant select on public.results to authenticated;
grant select on public.monthly_summary to authenticated;
grant select (id, due_date, kind) on public.review_queue to authenticated;
