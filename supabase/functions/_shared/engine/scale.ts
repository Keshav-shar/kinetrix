// Difficulty scale 1–10. The old 1–4 levels sit at 1, 3, 5 and 7; 8–10 push past them.
import type { Level } from './types.ts';

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 10;

export const clampLevel = (d: number): Level => Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.round(d)));

/** Value from a 10-entry table (index = level − 1); shorter tables repeat their last entry. */
export function at<T>(level: Level, table: readonly T[]): T {
  return table[Math.max(0, Math.min(table.length - 1, clampLevel(level) - 1))];
}

/** Steps a value from `a` at level 1 to `b` at level 10 (rounded unless `round: false`). */
export function lerp(level: Level, a: number, b: number, opts: { round?: boolean; min?: number; max?: number } = {}): number {
  const f = (clampLevel(level) - 1) / (MAX_LEVEL - 1);
  let v = a + (b - a) * f;
  if (opts.round !== false) v = Math.round(v);
  if (opts.min !== undefined) v = Math.max(opts.min, v);
  if (opts.max !== undefined) v = Math.min(opts.max, v);
  return v;
}

/** Converts a level stored on the old 1–4 scale (refs, authored content) to the 1–10 scale. */
export const fromOldLevel = (old: number): Level => clampLevel(2 * old - 1);

/** Item weight for points: 1 at level 1, 3 at level 10. */
export const levelWeight = (d: Level): number => 1 + (clampLevel(d) - 1) / 4.5;
