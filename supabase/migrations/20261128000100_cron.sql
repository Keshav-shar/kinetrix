-- Daily jobs. Requires two Vault secrets (see README):
--   kinetrix_functions_url  e.g. https://<project-ref>.supabase.co/functions/v1
--   kinetrix_cron_secret    same value as the CRON_SECRET function secret
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Compose today's and tomorrow's quiz shortly after midnight UTC (idempotent; quiz start also composes lazily).
select cron.schedule('kinetrix-compose', '5 0 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'kinetrix_functions_url') || '/compose-daily',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kinetrix_cron_secret')),
    body := '{}'::jsonb)
$$);

-- Retention purge.
select cron.schedule('kinetrix-purge', '20 0 * * *', $$ select public.kinetrix_purge() $$);
