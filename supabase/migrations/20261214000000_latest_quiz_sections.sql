-- Per-section scores of each user's most recent quiz only.
-- One row per user: finishing a later quiz drops the old row and writes the new one, so this never grows.
-- The reference to results also removes the row when that result is purged or the account is deleted.
create table if not exists public.latest_quiz_sections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  quiz_date date not null,
  sections jsonb not null check (pg_column_size(sections) < 4096),
  foreign key (user_id, quiz_date) references public.results (user_id, quiz_date) on delete cascade
);
alter table public.latest_quiz_sections enable row level security;
drop policy if exists "read own latest sections" on public.latest_quiz_sections;
create policy "read own latest sections" on public.latest_quiz_sections for select using (auth.uid() = user_id);
revoke all on public.latest_quiz_sections from anon, authenticated;
grant select on public.latest_quiz_sections to authenticated;
grant select, insert, update, delete on public.latest_quiz_sections to service_role;
