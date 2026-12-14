// Global schedule: one quiz per UTC date, opening at a fixed UTC time.
import type { AppConfig, BlockPublic, Mode, SessionType } from './types.ts';

export const DAY_MS = 86_400_000;

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export function utcDate(d: Date): string { return d.toISOString().slice(0, 10); }

export function opensAt(date: string, cfg: AppConfig): Date {
  return new Date(`${date}T${cfg.quizUtcTime}:00Z`);
}

export function startClosesAt(date: string, cfg: AppConfig): Date {
  return new Date(opensAt(date, cfg).getTime() + cfg.startWindowMin * 60_000);
}

// ---------- all-day mode (accessMode 'day') ----------
// The quiz for date D can be started any time from local midnight to local midnight (offset dayOffsetMin).
// The timed-window functions above and below are unchanged; they branch here only when all-day mode is on.
export const isAllDay = (cfg: AppConfig) => cfg.accessMode === 'day';

export function dayOpensAt(date: string, cfg: AppConfig): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) - (cfg.dayOffsetMin ?? 0) * 60_000);
}
export function dayClosesAt(date: string, cfg: AppConfig): Date {
  return new Date(dayOpensAt(date, cfg).getTime() + DAY_MS - 1);
}
/** The quiz day containing now (always open in all-day mode). */
export function openDayDate(now: Date, cfg: AppConfig): string {
  return utcDate(new Date(now.getTime() + (cfg.dayOffsetMin ?? 0) * 60_000));
}
/** Last moment a quiz for this date can be started, in either mode. */
export function quizClosesAt(date: string, cfg: AppConfig): Date {
  return isAllDay(cfg) ? dayClosesAt(date, cfg) : startClosesAt(date, cfg);
}

/** The quiz date a user can start right now, or null if no window is open. */
export function openQuizDate(now: Date, cfg: AppConfig): string | null {
  if (isAllDay(cfg)) return openDayDate(now, cfg);
  // a window can cross midnight UTC, so check today and yesterday
  for (const date of [utcDate(now), addDays(utcDate(now), -1)]) {
    if (now >= opensAt(date, cfg) && now <= startClosesAt(date, cfg)) return date;
  }
  return null;
}

/** Next opening at or after now (for the countdown). */
export function nextOpening(now: Date, cfg: AppConfig): { date: string; at: Date } {
  if (isAllDay(cfg)) { // the next quiz day starts at the coming local midnight
    const next = addDays(openDayDate(now, cfg), 1);
    return { date: next, at: dayOpensAt(next, cfg) };
  }
  const open = openQuizDate(now, cfg);
  if (open) return { date: open, at: opensAt(open, cfg) };
  const today = utcDate(now);
  const t = opensAt(today, cfg);
  return now < t ? { date: today, at: t } : { date: addDays(today, 1), at: opensAt(addDays(today, 1), cfg) };
}

/** Minutes allowed for "how to play" cards (the client pauses the block clock while one is open):
 *  half a minute per distinct game in blocks 0..uptoIdx, capped at 6. Derived from the session, not the client. */
export function howToAllowanceMin(blocks: BlockPublic[], uptoIdx = blocks.length - 1): number {
  const games = new Set<string>();
  for (const b of blocks.slice(0, uptoIdx + 1)) for (const it of b.items ?? []) games.add(`${b.idx}/${it.game}`);
  return Math.min(6, games.size * 0.5);
}

export function sessionDeadline(startedAt: Date, mode: Mode, cfg: AppConfig, blocks: BlockPublic[] = []): Date {
  return new Date(startedAt.getTime() + (mode + cfg.graceMin + howToAllowanceMin(blocks)) * 60_000);
}

/** Latest acceptable submit time for block idx: start + minutes through that block + grace + how-to allowance. */
export function blockDeadline(startedAt: Date, blocks: BlockPublic[], idx: number, cfg: AppConfig): Date {
  const mins = blocks.slice(0, idx + 1).reduce((s, b) => s + b.minutes, 0);
  return new Date(startedAt.getTime() + (mins + cfg.graceMin + howToAllowanceMin(blocks, idx)) * 60_000);
}

/** Monday of the ISO week containing date. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

/** Mon A, Tue C, Wed B, Thu A, Fri A, Sat C, Sun C (Sunday quiet endurance instead of rest). */
export function sessionTypeFor(date: string): SessionType {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return (['C', 'A', 'C', 'B', 'A', 'A', 'C'] as SessionType[])[dow];
}

/** 0 during the two global calm baseline weeks, then 1..4 cycling. */
export function rotationWeekFor(date: string, cfg: AppConfig): 0 | 1 | 2 | 3 | 4 {
  const days = Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${cfg.launchDate}T00:00:00Z`)) / DAY_MS);
  const weeks = Math.floor(days / 7);
  if (weeks < 2) return 0;
  return ((((weeks - 2) % 4) + 4) % 4 + 1) as 1 | 2 | 3 | 4;
}
