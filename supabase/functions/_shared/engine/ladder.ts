// Adaptive ladder for a problem set. Shared by the browser (to pick the next item)
// and the server (to replay and check the levels the browser chose).
//
// Each item steps the level up, including after a single miss. Two misses in a
// row send the level back to where the first of those misses happened, and that
// level becomes a floor: further misses stay there and never fall lower.
import type { Level } from './types.ts';
import { MAX_LEVEL, clampLevel } from './scale.ts';

export interface LadderState {
  d: Level;
  /** Lowest level the set may return to (0 until two misses in a row set it). */
  floor: number;
  /** Consecutive misses so far. */
  missRun: number;
  /** Level of the first miss in the current run of misses. */
  firstMissD: number;
  /** Highest level answered correctly in this set (0 if none). */
  peakOk: number;
  /** Highest cap this set may climb to (lower in calm baseline weeks). */
  cap: number;
}

/** An item counts as solved at this accuracy or better. */
export const OK_ACC = 0.75;

export function startLadder(d0: number, cap = MAX_LEVEL): LadderState {
  const d = Math.min(cap, clampLevel(d0));
  return { d, floor: 0, missRun: 0, firstMissD: 0, peakOk: 0, cap };
}

export function stepLadder(s: LadderState, ok: boolean): LadderState {
  const up = (d: number) => Math.min(s.cap, d + 1);
  if (ok) return { ...s, d: up(s.d), missRun: 0, peakOk: Math.max(s.peakOk, s.d) };
  if (s.missRun === 0) return { ...s, d: up(s.d), missRun: 1, firstMissD: s.d };
  const floor = Math.max(s.floor, s.firstMissD);
  return { ...s, d: floor, floor, missRun: s.missRun + 1 };
}

/** Level to start a set at next time, from how this set went. */
export function measuredLevel(s: LadderState): number | null {
  if (s.floor > 0) return s.floor;
  if (s.peakOk > 0) return s.peakOk - 1;
  return null;
}
