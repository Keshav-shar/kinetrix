# Kinetrix

One scheduled brain-training session a day, at the same global time for everyone, in a 20- or 30-minute mode. Each session follows the stimulation curve in `CLAUDE.md`: a lively start, a stepwise fade, then quiet deep work and a fixed end. A weekly board ranks each person's best 4 sessions. The server keeps only a short summary of each session.

There is no LLM in the app. Questions come from 36 seeded generators, each with an independent verifier, plus a curated bank in `/content`.

## Stack (free tiers)

| Part | Service | Free-tier notes (recheck before launch) |
|---|---|---|
| Frontend | Vite + React PWA on **Cloudflare Pages** | Static hosting |
| Auth + DB | **Supabase** (Postgres + Auth) | 500 MB DB. The project pauses after a week with no activity; the daily cron keeps it active. |
| Server logic | **Supabase Edge Functions** `quiz`, `compose-daily` | About 500k invocations a month. A 30-minute session uses about 8. |
| Scheduler | Supabase `pg_cron` + `pg_net` | Composes the quiz at 00:05 UTC and purges old data at 00:20 UTC |

## Layout

```
supabase/functions/_shared/engine/   pure TS: generators, solvers, composer, scoring, time, safety
supabase/functions/_shared/service/  quiz flow over a Store interface (tested with an in-memory store)
supabase/functions/quiz/             POST {action: status|start|submit|finish}
supabase/functions/compose-daily/    cron entry point (x-cron-secret)
supabase/migrations/                 schema, RLS, column grants, leaderboard RPC, purge, cron
content/*.json                       curated bank (source of truth) -> npm run import:content
apps/web/                            the PWA
tests/                               Vitest: generators (10k seeds), composer, scoring, service flow
```

## Local development

Needs Node 22 and Docker Desktop (running).

```sh
npm install
npm test                                # engine + service tests
KX_SEEDS=10000 npm test                 # full 10,000-seed generator verification
npm run validate:content && npm run import:content   # checks /content, writes supabase/seed.sql

npx supabase start                      # local Postgres/Auth/Functions; prints the anon key
cp supabase/functions/.env.example supabase/functions/.env   # set QUIZ_SECRET, CRON_SECRET
npx supabase functions serve --env-file supabase/functions/.env
cp apps/web/.env.example apps/web/.env.local                  # paste the anon key
npm run dev                             # http://localhost:5173
```

- **Set the quiz time to now (local only):** `update app_config set quiz_utc_time = '14:30';` in Studio (http://localhost:54323).
- **Test clock (local only):** with `ALLOW_TEST_CLOCK=true`, open `http://localhost:5173/?now=2026-12-01T14:35:00Z` to pretend it's that time.
- **UI preview without a backend:** `http://localhost:5173/?preview=A&mode=30` (or `B`, `C`). It composes a session in the browser and scores it locally. It runs only in dev and isn't in production builds.

## Deploy (free: Supabase + Cloudflare Pages)

One command creates everything the first time and updates it every time after:

```sh
cp .env.production.example .env.production.local   # fill in (gitignored)
npm run deploy           # everything
npm run deploy:web       # only the site (UI changes)
npm run deploy:api       # only database, functions, auth, content
npx tsx tools/deploy.ts --dry-run   # print the plan without touching anything
```

`tools/deploy.ts` does all of this:
- links the Supabase project, applies migrations and deploys both functions
- sets the function secrets; `QUIZ_SECRET` and `CRON_SECRET` are generated once and saved
- configures auth: verified email required, site URL and redirects, SMTP, and the Kinetrix email templates
- sets the daily quiz time and the cron Vault secrets
- upserts `/content` and composes today's quiz
- builds the site with the project's URL and anon key, then publishes it to `https://<CF_PAGES_PROJECT>.pages.dev`

**Email:** verification and reset emails need SMTP. Supabase's built-in mailer is only for testing. Free options:
- **Brevo:** free daily allowance; verify a single sender address.
- **Resend:** needs a domain you own.

Put the SMTP details in `.env.production.local`.

**Never set `ALLOW_TEST_CLOCK` in production.** The deploy script doesn't.

**All-day mode (optional):** by default the quiz has a timed start window (`QUIZ_UTC_TIME` + 60 minutes). To let people start the day's quiz any time from local midnight to midnight instead, set in `.env.production.local`:

```
QUIZ_ACCESS_MODE=day          # or window (default)
QUIZ_DAY_OFFSET_MIN=330       # the day's time zone as minutes from UTC (330 = IST)
```

Then run `npm run deploy:api`. The timed-window code is unchanged and comes back as soon as you set `QUIZ_ACCESS_MODE=window`.

## Data kept

| Table | What | How long |
|---|---|---|
| `profiles` | handle, settings, per-skill level | until account deletion |
| `results` | one row per session (about 400 B): points, accuracy per skill, strain, mood, flags | 180 days, then rolled into `monthly_summary` |
| `latest_quiz_sections` | one row per user: section points, accuracy and failed items of the most recent quiz | replaced when a later quiz is finished |
| `review_queue` | at most 30 references to missed items and delayed tests | until tested |
| `attempts` | in-progress state, including block summaries | deleted on finish, or after 24 h |
| `daily_quiz` | the day's items and answer keys (server only) | 35 days |

Raw answers are scored and discarded. Answer keys never reach the browser, except in unscored warm-up items and silent rule, which needs per-move feedback.

## Safety behaviour

The rules come from `CLAUDE.md`:

- One attempt per day. No retakes, no streaks and no "play again". Every session has a fixed end.
- A check-in before the session: if the user is tired, the unscored warm-up is skipped and 20 minutes is suggested.
- **End session** is always available and saves progress.
- After a sharp drop in a block, the app offers to stop.
- If recent strain or mood ratings are heavy, the app suggests lighter days or a break.
- No flashing; optional sound; reduced motion is respected.
- New users have a 14-day baseline off the board.
- The 20-minute mode scores at most 667 and the 30-minute mode 1000, so points per minute are equal and there is no reward for pushing on when tired.

## Content

- The starter bank has 22 original items across 14 curated game types.
- The plan's v1 target is 1,200 or more. Write new items in `/content/*.json`. The schema is `CuratedItem` in `engine/types.ts`.
- Run `npm run validate:content` before importing. Options and segments are shuffled with the day's seed, so key position doesn't matter.
- Record `source` and `licence` for every item. Use original text, or CC BY-SA or public-domain sources with attribution.
