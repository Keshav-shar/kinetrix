import { describe, expect, it } from 'vitest';
import {
  checkInAdvice, loadAdvice, scorePart, sessionTotals, sharpDrop, updateLevels, scheduleReviews, openQuizDate,
  blockDeadline, weekStart, type BlockSummary, type Part, type AppConfig, type BlockPublic,
} from '../supabase/functions/_shared/engine/index.ts';

const choice: Part = { ui: 'choice', q: 'x', options: ['a', 'b', 'c'] };

describe('scorePart', () => {
  it('choice with alternatives', () => {
    expect(scorePart({ t: 'one', a: 1, alt: [2] }, choice, 2)).toBe(1);
    expect(scorePart({ t: 'one', a: 1 }, choice, 0)).toBe(0);
  });
  it('response windows: late or missing timing is a miss', () => {
    const p: Part = { ...choice, windowMs: 1500 };
    expect(scorePart({ t: 'one', a: 0 }, p, 0, 1400)).toBe(1);
    expect(scorePart({ t: 'one', a: 0 }, p, 0, 2000)).toBe(0);
    expect(scorePart({ t: 'one', a: 0 }, p, 0, null)).toBe(0);
  });
  it('multi: hits minus false alarms', () => {
    const p: Part = { ui: 'multi', q: 'x', options: ['a', 'b', 'c', 'd'] };
    expect(scorePart({ t: 'set', a: [0, 2] }, p, [0, 2])).toBe(1);
    expect(scorePart({ t: 'set', a: [0, 2] }, p, [0])).toBe(0.5);
    expect(scorePart({ t: 'set', a: [0, 2] }, p, [0, 1])).toBe(0);
    expect(scorePart({ t: 'set', a: [0, 2] }, p, [0, 1, 2, 3])).toBe(0);
  });
  it('numeric ranges, separators and units', () => {
    const p: Part = { ui: 'numeric', q: 'x' };
    expect(scorePart({ t: 'num', a: 52, lo: 40, hi: 65 }, p, '48')).toBe(1);
    expect(scorePart({ t: 'num', a: 2491 }, p, '2,491')).toBe(1);
    expect(scorePart({ t: 'num', a: -3 }, p, '−3')).toBe(1);
    expect(scorePart({ t: 'num', a: 52, lo: 40, hi: 65 }, p, '70')).toBe(0);
  });
  it('order: pairwise agreement gives partial credit', () => {
    const p: Part = { ui: 'order', q: 'x', segments: ['a', 'b', 'c'] };
    expect(scorePart({ t: 'order', a: [2, 0, 1] }, p, [2, 0, 1])).toBe(1);
    expect(scorePart({ t: 'order', a: [2, 0, 1] }, p, [2, 1, 0])).toBeCloseTo(2 / 3);
  });
  it('direction: stop trials reward withholding; go trials need the window', () => {
    const p: Part = { ui: 'direction', q: 'x', windowMs: 1500, direction: { tokens: [], dirs: ['L', 'R'] } };
    expect(scorePart({ t: 'dir', a: null }, p, null)).toBe(1);
    expect(scorePart({ t: 'dir', a: null }, p, 'L', 400)).toBe(0);
    expect(scorePart({ t: 'dir', a: 'L' }, p, 'L', 400)).toBe(1);
    expect(scorePart({ t: 'dir', a: 'L' }, p, 'L', 3000)).toBe(0);
  });
  it('wait: early taps are errors, catch trials reward no tap', () => {
    const p: Part = { ui: 'wait', q: 'x' };
    expect(scorePart({ t: 'wait', goAt: 1000, windowMs: 800 }, p, 1300)).toBe(1);
    expect(scorePart({ t: 'wait', goAt: 1000, windowMs: 800 }, p, 900)).toBe(0);
    expect(scorePart({ t: 'wait', goAt: null, windowMs: 800 }, p, null)).toBe(1);
  });
  it('stream: hits within one step, false alarms cost half', () => {
    const p: Part = { ui: 'stream', q: 'x' };
    expect(scorePart({ t: 'stream', targets: [5, 10] }, p, [5, 11])).toBe(1);
    expect(scorePart({ t: 'stream', targets: [5, 10] }, p, [5, 11, 20])).toBe(0.75);
  });
  it('recall words: any order, one-letter slips accepted for longer words, no double counting', () => {
    const p: Part = { ui: 'recall', q: 'x', inputs: 3 };
    expect(scorePart({ t: 'words', a: ['lantern', 'apple', 'key'] }, p, ['Apple', 'lanturn', 'key'])).toBe(1);
    expect(scorePart({ t: 'words', a: ['apple', 'key'] }, p, ['apple', 'apple'])).toBe(0.5);
    expect(scorePart({ t: 'words', a: ['54321'] }, p, ['54322'])).toBe(0); // digit strings need an exact match
  });
  it('evidence market: correctness, discounted by points spent on clues', () => {
    const p: Part = { ui: 'market', q: 'x', market: { budget: 100, causes: ['a', 'b'], clues: [{ label: 'c', cost: 20, text: '' }] } };
    expect(scorePart({ t: 'market', a: 1, useless: 0 }, p, { bought: [], pick: 1 })).toBe(1);
    expect(scorePart({ t: 'market', a: 1, useless: 0 }, p, { bought: [0], pick: 1 })).toBeCloseTo(0.9);
    expect(scorePart({ t: 'market', a: 1, useless: 0 }, p, { bought: [], pick: 0 })).toBe(0);
  });
  it('parallel lanes: probes, final values (case and spaces ignored) and update order', () => {
    const p: Part = {
      ui: 'lanes', q: 'x',
      lanes: { lanes: [{ name: 'A', kind: 'num', start: '3' }, { name: 'B', kind: 'str', start: '"ka"' }], steps: [], stepMs: 1000, probes: [{ after: 3, lane: 0 }], orderSegs: ['x', 'y', 'z'] },
    };
    const key = { t: 'lanes' as const, probes: ['7'], finals: ['-4', 'karo'], order: [2, 0, 1] };
    expect(scorePart(key, p, { probes: ['7'], finals: ['−4', 'Ka Ro'], order: [2, 0, 1] })).toBe(1);
    expect(scorePart(key, p, { probes: ['8'], finals: ['-4', 'karo'], order: [2, 0, 1] })).toBe(0.75);
    expect(scorePart(key, p, {})).toBe(0);
  });
});

describe('session totals', () => {
  const block = (scored: boolean, points: number, max: number, fast = 0, timed = 0): BlockSummary => ({
    idx: 0, scored, points, max, systems: { wm: { c: 1, n: 2 } }, rtMedian: null, fast, timed, answered: 1, total: 1, missed: [],
  });
  it('normalises to 1000 (30 min) and 667 (20 min): equal points per minute', () => {
    expect(sessionTotals(30, 10, [block(true, 10, 10)]).norm).toBe(1000);
    expect(sessionTotals(20, 10, [block(true, 10, 10)]).norm).toBe(667);
    expect(sessionTotals(30, 20, [block(true, 10, 10)]).norm).toBe(500); // unsubmitted scored block counts as zero
    expect(sessionTotals(30, 10, [block(true, 5, 10), block(false, 100, 100)]).norm).toBe(500); // unscored ignored
  });
  it('flags implausibly fast sessions', () => {
    expect(sessionTotals(30, 10, [block(true, 10, 10, 8, 20)]).flagged).toBe(true);
    expect(sessionTotals(30, 10, [block(true, 10, 10, 1, 20)]).flagged).toBe(false);
  });
});

describe('progression and safety', () => {
  it('working levels move halfway toward what each session measured; systems follow their games', () => {
    const sys = (g: string) => (g === 'mental-maths' ? 'number' as const : 'wm' as const);
    let l = updateLevels({}, { number: { acc: 0.8, n: 6 } }, [{ game: 'mental-maths', measured: 7 }], sys);
    expect(l.games!['mental-maths'].work).toBe(7);
    l = updateLevels(l, { number: { acc: 0.5, n: 6 } }, [{ game: 'mental-maths', measured: 3 }], sys);
    expect(l.games!['mental-maths'].work).toBe(5);
    expect(l.number!.level).toBe(5);
    expect(l.number!.recent).toEqual([0.8, 0.5]);
    l = updateLevels(l, {}, [{ game: 'mental-maths', measured: 20 }], sys);
    expect(l.games!['mental-maths'].work).toBe(7); // measured capped at 9
  });
  it('review queue respects the cap and spacing', () => {
    const missed = [1, 2, 3, 4].map((i) => ({ itemId: `${i}`, ref: { game: 'matrix', level: 1 as const, seed: `${i}` }, q: '', answer: '' }));
    const r = scheduleReviews('2026-12-01', missed, [{ game: 'memory-heist', level: 1, seed: 'm' }], 0);
    expect(r.map((x) => x.dueDate)).toEqual(['2026-12-04', '2026-12-02', '2026-12-04', '2026-12-08']);
    expect(scheduleReviews('2026-12-01', missed, [], 29)).toHaveLength(1);
  });
  it('check-in: tired skips Ignite and suggests 20 min', () => {
    expect(checkInAdvice({ sleep: 1, energy: 2, mood: 2 }).skipIgnite).toBe(true);
    expect(checkInAdvice({ sleep: 3, energy: 3, mood: 3 }).skipIgnite).toBe(false);
  });
  it('sharp drop and load advice', () => {
    expect(sharpDrop(0.4, 0.8)).toBe(true);
    expect(sharpDrop(0.7, 0.8)).toBe(false);
    const heavy = { strain: 5, mood: 3 }, ok = { strain: 2, mood: 4 };
    expect(loadAdvice([heavy, heavy, heavy, ok])).toBe('lighten');
    expect(loadAdvice(Array(7).fill(heavy))).toBe('break');
    expect(loadAdvice([ok, heavy, heavy, heavy])).toBe('none');
  });
});

describe('time windows', () => {
  const cfg: AppConfig = { quizUtcTime: '23:30', startWindowMin: 60, graceMin: 5, launchDate: '2026-11-02' };
  it('start window can cross midnight UTC', () => {
    expect(openQuizDate(new Date('2026-12-01T23:40:00Z'), cfg)).toBe('2026-12-01');
    expect(openQuizDate(new Date('2026-12-02T00:20:00Z'), cfg)).toBe('2026-12-01');
    expect(openQuizDate(new Date('2026-12-02T00:40:00Z'), cfg)).toBe(null);
    expect(openQuizDate(new Date('2026-12-01T23:00:00Z'), cfg)).toBe(null);
  });
  it('block deadlines accumulate minutes plus grace', () => {
    const blocks = [{ minutes: 3 }, { minutes: 5 }] as BlockPublic[];
    expect(blockDeadline(new Date('2026-12-01T00:00:00Z'), blocks, 1, cfg).toISOString()).toBe('2026-12-01T00:13:00.000Z');
  });
  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
    expect(weekStart('2026-11-30')).toBe('2026-11-30');
  });
});
