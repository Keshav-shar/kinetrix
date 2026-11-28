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

/** The quiz date a user can start right now, or null if no window is open. */
export function openQuizDate(now: Date, cfg: AppConfig): string | null {
  // a window can cross midnight UTC, so check today and yesterday
  for (const date of [utcDate(now), addDays(utcDate(now), -1)]) {
    if (now >= opensAt(date, cfg) && now <= startClosesAt(date, cfg)) return date;
  }
  return null;
}

/** Next opening at or after now (for the countdown). */
export function nextOpening(now: Date, cfg: AppConfig): { date: string; at: Date } {
  const open = openQuizDate(now, cfg);
  if (open) return { date: open, at: opensAt(open, cfg) };
  const today = utcDate(now);
  const t = opensAt(today, cfg);
  return now < t ? { date: today, at: t } : { date: addDays(today, 1), at: opensAt(addDays(today, 1), cfg) };
}

export function sessionDeadline(startedAt: Date, mode: Mode, cfg: AppConfig): Date {
  return new Date(startedAt.getTime() + (mode + cfg.graceMin) * 60_000);
}

/** Latest acceptable submit time for block idx: start + minutes through that block + grace. */
export function blockDeadline(startedAt: Date, blocks: BlockPublic[], idx: number, cfg: AppConfig): Date {
  const mins = blocks.slice(0, idx + 1).reduce((s, b) => s + b.minutes, 0);
  return new Date(startedAt.getTime() + (mins + cfg.graceMin) * 60_000);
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
