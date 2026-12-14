-- All-day mode: optionally let people start the daily quiz any time during the quiz day
-- (local midnight to midnight at day_offset_min), instead of within the start window.
-- 'window' keeps the original timed behaviour and is the default.
alter table public.app_config
  add column if not exists access_mode text not null default 'window' check (access_mode in ('window', 'day')),
  add column if not exists day_offset_min smallint not null default 0 check (day_offset_min between -720 and 840);

grant select on public.app_config to anon, authenticated;
grant select, insert, update, delete on public.app_config to service_role;
