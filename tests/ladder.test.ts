import { describe, expect, it } from 'vitest';
import { measuredLevel, startLadder, stepLadder, type LadderState } from '../supabase/functions/_shared/engine/index.ts';

const run = (d0: number, oks: boolean[], cap?: number) => {
  let s: LadderState = startLadder(d0, cap);
  const levels: number[] = [];
  for (const ok of oks) { levels.push(s.d); s = stepLadder(s, ok); }
  return { levels, s };
};

describe('adaptive ladder', () => {
  it('raises the level after every item unless two misses come in a row', () => {
    // ✓ ✗ ✓ ✗ ✓ : never two misses in a row, so it keeps climbing
    expect(run(4, [true, false, true, false, true]).levels).toEqual([4, 5, 6, 7, 8]);
    expect(run(4, [true, false, true, false, true]).s.d).toBe(9);
  });

  it('two misses in a row return to the level of the first miss, which becomes a floor', () => {
    // from 4: ✓ → 5; ✗ at 5 → 6; ✗ at 6 → back to 5 (floor 5); ✗ → stays 5; ✓ → 6
    const { levels, s } = run(4, [true, false, false, false, true]);
    expect(levels).toEqual([4, 5, 6, 5, 5]);
    expect(s.d).toBe(6);
    expect(s.floor).toBe(5);
  });

  it('never falls below the floor, and a later floor only moves up', () => {
    const { levels, s } = run(3, [false, false, false, false, true, true, false, false, false]);
    // ✗@3 → 4, ✗@4 → 3 (floor 3), ✗ → 3, ✗ → 3, ✓@3 → 4, ✓@4 → 5, ✗@5 → 6, ✗@6 → 5 (floor 5), ✗ → 5
    expect(levels).toEqual([3, 4, 3, 3, 3, 4, 5, 6, 5]);
    expect(s.d).toBe(5);
    expect(s.floor).toBe(5);
  });

  it('stops at the cap (10, or lower in baseline weeks)', () => {
    expect(run(8, Array(6).fill(true)).levels).toEqual([8, 9, 10, 10, 10, 10]);
    expect(run(5, Array(5).fill(true), 7).levels).toEqual([5, 6, 7, 7, 7]);
  });

  it('measures the level to start near next time', () => {
    expect(measuredLevel(run(4, [true, false, false]).s)).toBe(5); // locked floor
    expect(measuredLevel(run(4, [true, true, true]).s)).toBe(5); // highest solved (6) minus one
    expect(measuredLevel(run(4, [false]).s)).toBeNull();
  });
});
