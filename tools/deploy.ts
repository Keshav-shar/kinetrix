// One-command production deploy:  npm run deploy
// Idempotent: the first run creates everything, later runs update it. Reads .env.production.local.
//   1. Supabase: link, apply migrations, deploy functions, set function secrets
//   2. Auth: verified email required, site URL + redirects, custom SMTP, Kinetrix email templates
//   3. Database: daily quiz time, cron Vault secrets, curated question bank
//   4. Web: build with the project's URL + anon key, deploy to Cloudflare Pages
// Flags: --skip-web, --skip-api, --dry-run (print the plan only), --yes (confirm hosted Supabase changes)
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadContent } from './content.ts';

const ROOT = join(import.meta.dirname, '..');
const ENV_FILE = join(ROOT, '.env.production.local');
const args = new Set(process.argv.slice(2));
const dry = args.has('--dry-run');

function loadEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    console.error('Missing .env.production.local. Copy .env.production.example and fill it in.');
    process.exit(1);
  }
  const env: Record<string, string> = {};
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^#\r\n]*))/.exec(line);
    if (!m) continue;
    const val = (m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (val) env[m[1]] = val;
  }
  return env;
}

const env = loadEnv();
const need = (k: string) => { if (!env[k]) { console.error(`Set ${k} in .env.production.local`); process.exit(1); } return env[k]; };
// generated once, kept stable across deploys
for (const k of ['QUIZ_SECRET', 'CRON_SECRET']) {
  if (!env[k]) {
    env[k] = randomBytes(32).toString('hex');
    if (!dry) appendFileSync(ENV_FILE, `\n${k}=${env[k]}\n`);
    console.log(`Generated ${k} (saved to .env.production.local).`);
  }
}

const REF = need('SUPABASE_PROJECT_REF');
if (!/^[a-z0-9]{20}$/.test(REF)) { console.error('SUPABASE_PROJECT_REF should be the 20-character project id.'); process.exit(1); }
const TOKEN = need('SUPABASE_ACCESS_TOKEN');
const PAGES = env.CF_PAGES_PROJECT || 'kinetrix';
if (!/^[a-z0-9-]{1,58}$/.test(PAGES)) { console.error('CF_PAGES_PROJECT must be lowercase letters, digits, hyphens.'); process.exit(1); }
const SITE_URL = (env.SITE_URL || `https://${PAGES}.pages.dev`).replace(/\/$/, '');
const QUIZ_TIME = env.QUIZ_UTC_TIME || '14:30';
if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(QUIZ_TIME)) { console.error('QUIZ_UTC_TIME must be HH:MM (UTC).'); process.exit(1); }
const ACCESS_MODE = (env.QUIZ_ACCESS_MODE || 'window').toLowerCase();
if (ACCESS_MODE !== 'window' && ACCESS_MODE !== 'day') { console.error('QUIZ_ACCESS_MODE must be window or day.'); process.exit(1); }
const DAY_OFFSET = Number(env.QUIZ_DAY_OFFSET_MIN || '0');
if (!Number.isInteger(DAY_OFFSET) || DAY_OFFSET < -720 || DAY_OFFSET > 840) { console.error('QUIZ_DAY_OFFSET_MIN must be whole minutes between -720 and 840.'); process.exit(1); }
const API_URL = `https://${REF}.supabase.co`;

const step = (s: string) => console.log(`\n▸ ${s}`);
/** Runs a fixed CLI command. Values passed in come from validated config, never from users. */
function run(cmd: string, extraEnv: Record<string, string> = {}) {
  console.log(`  $ ${cmd.replace(/(--password|-p) \S+/g, '$1 ****')}`);
  if (dry) return;
  execSync(cmd, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
}

async function mgmt(method: string, path: string, body?: unknown) {
  if (dry) { console.log(`  [api] ${method} ${path}`); return null; }
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}${path}`, {
    method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
const sql = (query: string) => mgmt('POST', '/database/query', { query });
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  const supaEnv = { SUPABASE_ACCESS_TOKEN: TOKEN, SUPABASE_DB_PASSWORD: env.SUPABASE_DB_PASSWORD ?? '' };
  const yes = args.has('--yes') ? ' --yes' : '';

  if (!args.has('--skip-api')) {
    step('Supabase: link project and apply migrations');
    run(`npx supabase link --project-ref ${REF}`, supaEnv);
    run(`npx supabase db push --include-all --remote${yes}`, supaEnv);

    step('Supabase: deploy Edge Functions');
    run(`npx supabase functions deploy quiz --remote=${REF}${yes}`, supaEnv);
    run(`npx supabase functions deploy compose-daily --no-verify-jwt --remote=${REF}${yes}`, supaEnv);

    step('Supabase: function secrets');
    await mgmt('POST', '/secrets', [
      { name: 'QUIZ_SECRET', value: env.QUIZ_SECRET },
      { name: 'CRON_SECRET', value: env.CRON_SECRET },
      { name: 'ALLOWED_ORIGIN', value: SITE_URL },
    ]);

    step('Auth: verified email, redirects, SMTP and templates');
    const tpl = (f: string) => readFileSync(join(ROOT, 'supabase', 'templates', f), 'utf8');
    const auth: Record<string, unknown> = {
      site_url: SITE_URL,
      uri_allow_list: [SITE_URL, `${SITE_URL}/**`, 'http://localhost:5173'].join(','),
      mailer_autoconfirm: false, // users must confirm their email
      external_email_enabled: true,
      password_min_length: 10,
      mailer_subjects_confirmation: 'Confirm your Kinetrix account',
      mailer_templates_confirmation_content: tpl('confirm.html'),
      mailer_subjects_recovery: 'Reset your Kinetrix password',
      mailer_templates_recovery_content: tpl('recovery.html'),
    };
    if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.SMTP_SENDER_EMAIL) {
      Object.assign(auth, {
        smtp_host: env.SMTP_HOST, smtp_port: String(env.SMTP_PORT || '587'), smtp_user: env.SMTP_USER, smtp_pass: env.SMTP_PASS,
        smtp_admin_email: env.SMTP_SENDER_EMAIL, smtp_sender_name: env.SMTP_SENDER_NAME || 'Kinetrix',
        rate_limit_email_sent: 100, // per hour; custom SMTP is required to raise it
      });
    } else {
      console.log('  ! No SMTP settings: Supabase\'s built-in mailer is for testing only and heavily limited. Add SMTP_* before inviting users.');
    }
    await mgmt('PATCH', '/config/auth', auth);

    step('Database: quiz time, cron secrets, question bank');
    await sql(`update public.app_config set access_mode = ${lit(ACCESS_MODE)}, day_offset_min = ${DAY_OFFSET} where id = 1;`);
    await sql(`update public.app_config set quiz_utc_time = ${lit(QUIZ_TIME)}, launch_date = coalesce((select launch_date from public.app_config where id = 1 and exists (select 1 from public.results)), current_date) where id = 1;`);
    for (const [name, value] of [['kinetrix_functions_url', `${API_URL}/functions/v1`], ['kinetrix_cron_secret', env.CRON_SECRET]]) {
      await sql(`delete from vault.secrets where name = ${lit(name)}; select vault.create_secret(${lit(value)}, ${lit(name)});`);
    }
    const items = loadContent().map((x) => x.item);
    for (let i = 0; i < items.length; i += 100) {
      const values = items.slice(i, i + 100).map((it) =>
        `(${lit(it.id)}, ${lit(it.game)}, ${lit(it.system)}, ${lit(it.tier)}, ${it.level}, ${lit(JSON.stringify(it))}::jsonb, ${lit(it.source)}, ${lit(it.licence)}, 'active')`).join(',\n');
      await sql(`insert into public.items (id, game, system, tier, level, payload, source, licence, status) values ${values}
        on conflict (id) do update set payload = excluded.payload, game = excluded.game, system = excluded.system, tier = excluded.tier, level = excluded.level, source = excluded.source, licence = excluded.licence;`);
    }
    console.log(`  ${items.length} curated items upserted.`);
    // Quizzes are composed ahead of time and never change. Drop the ones nobody has started yet (today and later)
    // so they are recomposed by the engine just deployed, and release the curated items they had reserved.
    const fresh = await sql(`with stale as (
        select q.quiz_date, q.curated_used from public.daily_quiz q
        where q.quiz_date >= current_date
          and not exists (select 1 from public.attempts a where a.quiz_date = q.quiz_date)
          and not exists (select 1 from public.results r where r.quiz_date = q.quiz_date)
      ), freed as (
        update public.items i set last_used = null from stale s
        where i.id = any(s.curated_used) and i.last_used = s.quiz_date returning i.id
      )
      delete from public.daily_quiz q using stale s where q.quiz_date = s.quiz_date returning q.quiz_date::text as d;`) as { d: string }[] | null;
    if (fresh) console.log(`  unstarted quizzes recomposed with this engine: ${fresh.map((r) => r.d).join(', ') || 'none'}`);
    // compose today's quiz now so the first visitors don't wait
    if (!dry) {
      const r = await fetch(`${API_URL}/functions/v1/compose-daily`, { method: 'POST', headers: { 'x-cron-secret': env.CRON_SECRET } });
      console.log(`  compose-daily: ${r.status} ${await r.text()}`);
    }
  }

  if (!args.has('--skip-web')) {
    step('Web: build and deploy to Cloudflare Pages');
    const cf = { CLOUDFLARE_API_TOKEN: need('CLOUDFLARE_API_TOKEN'), CLOUDFLARE_ACCOUNT_ID: need('CLOUDFLARE_ACCOUNT_ID') };
    let anon = 'dry-run';
    if (!dry) {
      const keys = await mgmt('GET', '/api-keys') as { name: string; api_key: string }[];
      anon = keys.find((k) => k.name === 'anon')?.api_key ?? '';
      if (!anon) throw new Error('Could not read the anon key from the Supabase API.');
    }
    run('npm -w apps/web run build', { VITE_SUPABASE_URL: API_URL, VITE_SUPABASE_ANON_KEY: anon, VITE_GOOGLE_AUTH: env.VITE_GOOGLE_AUTH ?? 'false' });
    try { run(`npx wrangler pages project create ${PAGES} --production-branch main`, cf); } catch { console.log('  (project already exists)'); }
    run(`npx wrangler pages deploy apps/web/dist --project-name ${PAGES} --branch main --commit-dirty=true`, cf);
  }

  console.log(`\n✔ Deployed. App: ${SITE_URL}`);
  console.log('  Update later: edit code or /content, then run `npm run deploy` again.');
}

main().catch((e) => { console.error(`\n✗ ${e.message}`); process.exit(1); });
