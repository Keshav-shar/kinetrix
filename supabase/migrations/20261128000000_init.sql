-- Kinetrix schema. Only post-quiz summaries are kept; raw answers never touch disk
-- beyond the in-progress attempt, which is deleted on finish (or after 24 h).

-- ---------- Config (single row, readable by everyone) ----------
create table public.app_config (
  id smallint primary key default 1 check (id = 1),
  quiz_utc_time text not null default '14:30' check (quiz_utc_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  start_window_min smallint not null default 60 check (start_window_min between 10 and 240),
  grace_min smallint not null default 5 check (grace_min between 0 and 15),
  launch_date date not null default current_date
);
insert into public.app_config default values;
alter table public.app_config enable row level security;
create policy "config is public" on public.app_config for select using (true);
revoke insert, update, delete on public.app_config from anon, authenticated;

-- ---------- Profiles ----------
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  handle text not null unique check (handle ~ '^[A-Za-z0-9_]{3,20}$'),
  created_at timestamptz not null default now(),
  baseline_until date not null default (current_date + 14), -- calm baseline weeks: off the board
  age_confirmed boolean not null check (age_confirmed),
  settings jsonb not null default '{}'::jsonb check (pg_column_size(settings) < 2048),
  levels jsonb not null default '{}'::jsonb
);
alter table public.profiles enable row level security;
create policy "read own profile" on public.profiles for select using (auth.uid() = user_id);
create policy "create own profile" on public.profiles for insert with check (auth.uid() = user_id);
create policy "update own profile" on public.profiles for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- users may only touch these columns; baseline and levels are server-owned
revoke all on public.profiles from anon, authenticated;
grant select (user_id, handle, created_at, baseline_until, settings, levels) on public.profiles to authenticated;
grant insert (user_id, handle, age_confirmed, settings) on public.profiles to authenticated;
grant update (handle, settings) on public.profiles to authenticated;

-- ---------- Daily quiz (server only: contains answer keys) ----------
create table public.daily_quiz (
  quiz_date date primary key,
  session_type text not null check (session_type in ('A', 'B', 'C')),
  rotation_week smallint not null,
  public jsonb not null,
  keys jsonb not null,
  systems text[] not null default '{}',
  curated_used text[] not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.daily_quiz enable row level security;
revoke all on public.daily_quiz from anon, authenticated;

-- ---------- In-progress attempts (server only, short-lived) ----------
create table public.attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  quiz_date date not null,
  started_at timestamptz not null default now(),
  state jsonb not null,
  primary key (user_id, quiz_date) -- one attempt per user per day
);
alter table public.attempts enable row level security;
revoke all on public.attempts from anon, authenticated;

-- ---------- Results: the only long-lived per-session data ----------
create table public.results (
  user_id uuid not null references auth.users (id) on delete cascade,
  quiz_date date not null,
  mode smallint not null check (mode in (20, 30)),
  points real not null,
  max_points real not null,
  norm smallint not null check (norm between 0 and 1000),
  systems jsonb not null,
  rt_diag jsonb,
  strain smallint check (strain between 1 and 5),
  mood smallint check (mood between 1 and 5),
  ended_early boolean not null default false,
  flagged boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, quiz_date)
);
create index results_week_idx on public.results (quiz_date);
alter table public.results enable row level security;
create policy "read own results" on public.results for select using (auth.uid() = user_id);
revoke all on public.results from anon, authenticated;
grant select on public.results to authenticated;

create table public.monthly_summary (
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null,
  sessions int not null,
  avg_norm real not null,
  system_avg jsonb,
  primary key (user_id, month)
);
alter table public.monthly_summary enable row level security;
create policy "read own summaries" on public.monthly_summary for select using (auth.uid() = user_id);
revoke all on public.monthly_summary from anon, authenticated;
grant select on public.monthly_summary to authenticated;

-- ---------- Review queue (error vault, delayed recall) ----------
create table public.review_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  ref jsonb not null check (pg_column_size(ref) < 512),
  due_date date not null,
  kind text not null check (kind in ('error_vault', 'delayed_recall')),
  studied_on date not null,
  created_at timestamptz not null default now()
);
create index review_queue_due_idx on public.review_queue (user_id, due_date);
alter table public.review_queue enable row level security;
create policy "read own reviews" on public.review_queue for select using (auth.uid() = user_id);
revoke all on public.review_queue from anon, authenticated;
grant select (id, due_date, kind) on public.review_queue to authenticated;

-- ---------- Curated question bank (server only) ----------
create table public.items (
  id text primary key,
  game text not null,
  system text not null,
  tier text not null check (tier in ('A', 'B', 'C')),
  level smallint not null check (level between 1 and 4),
  payload jsonb not null,
  source text not null,
  licence text not null,
  status text not null default 'active' check (status in ('active', 'draft', 'retired')),
  last_used date,
  created_at timestamptz not null default now()
);
create index items_pool_idx on public.items (status, last_used);
alter table public.items enable row level security;
revoke all on public.items from anon, authenticated;

-- ---------- Weekly leaderboard: best 4 normalised sessions per ISO week ----------
create or replace function public.weekly_leaderboard(p_week date)
returns table (rank bigint, handle text, total bigint, counted int, is_me boolean)
language sql stable security definer set search_path = public as $$
  with wk as (select date_trunc('week', p_week)::date as s),
  eligible as (
    select r.user_id, r.norm,
           row_number() over (partition by r.user_id order by r.norm desc) as rn
    from results r
    join profiles p on p.user_id = r.user_id
    cross join wk
    where r.quiz_date between wk.s and wk.s + 6
      and not r.flagged
      and r.quiz_date >= p.baseline_until
      and coalesce((p.settings ->> 'board_opt_out')::boolean, false) = false
  ),
  totals as (
    select user_id, sum(norm)::bigint as total, count(*)::int as counted
    from eligible where rn <= 4 group by user_id
  ),
  ranked as (select t.*, rank() over (order by t.total desc) as rnk from totals t)
  select r.rnk, p.handle, r.total, r.counted, r.user_id = auth.uid()
  from ranked r join profiles p using (user_id)
  where r.rnk <= 50 or r.user_id = auth.uid()
  order by r.rnk, p.handle;
$$;
revoke all on function public.weekly_leaderboard(date) from public, anon;
grant execute on function public.weekly_leaderboard(date) to authenticated;

-- ---------- Retention ----------
create or replace function public.kinetrix_purge() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from daily_quiz where quiz_date < current_date - 35;
  delete from attempts where started_at < now() - interval '24 hours';
  delete from review_queue where due_date < current_date - 30;

  -- roll results older than 180 days into monthly summaries, then delete them
  insert into monthly_summary (user_id, month, sessions, avg_norm, system_avg)
  select g.user_id, g.month, g.sessions, g.avg_norm,
         (select jsonb_object_agg(s.key, s.avg_acc) from (
            select e.key, round(avg((e.value ->> 'acc')::numeric), 3) as avg_acc
            from results r2 cross join lateral jsonb_each(r2.systems) e
            where r2.user_id = g.user_id and date_trunc('month', r2.quiz_date)::date = g.month
              and r2.quiz_date < current_date - 180
            group by e.key) s)
  from (select user_id, date_trunc('month', quiz_date)::date as month, count(*)::int as sessions, avg(norm)::real as avg_norm
        from results where quiz_date < current_date - 180 group by 1, 2) g
  on conflict (user_id, month) do update set
    avg_norm = (monthly_summary.avg_norm * monthly_summary.sessions + excluded.avg_norm * excluded.sessions)
               / (monthly_summary.sessions + excluded.sessions),
    sessions = monthly_summary.sessions + excluded.sessions,
    system_avg = coalesce(monthly_summary.system_avg, '{}'::jsonb) || coalesce(excluded.system_avg, '{}'::jsonb);
  delete from results where quiz_date < current_date - 180;
end $$;
revoke all on function public.kinetrix_purge() from public, anon, authenticated;

-- ---------- Account deletion (user-initiated) ----------
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid(); -- cascades to every table above
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
