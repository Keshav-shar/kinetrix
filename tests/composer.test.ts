import { describe, expect, it } from 'vitest';
import {
  addDays, composeDaily, GAME_BY_ID, LONG_TEXT_WORDS, PHASE_OF, rotationWeekFor, scoreBlock, sessionTypeFor, stageWords,
  type AppConfig, type Mode, type PublicItem,
} from '../supabase/functions/_shared/engine/index.ts';
import { loadContent } from '../tools/content.ts';
import { perfectValue } from './memoryStore.ts';

const cfg: AppConfig = { quizUtcTime: '14:30', startWindowMin: 60, graceMin: 5, launchDate: '2026-11-02' };
const curated = loadContent().map((x) => x.item);
const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']; // Mon..Sun

describe('composer', () => {
  it('maps weekdays to A C B A A C C (Sunday quiet endurance)', () => {
    expect(week.map(sessionTypeFor).join('')).toBe('ACBAACC');
  });

  it('rotation: two calm baseline weeks, then weeks 1-4 cycle', () => {
    expect(rotationWeekFor('2026-11-02', cfg)).toBe(0);
    expect(rotationWeekFor('2026-11-15', cfg)).toBe(0);
    expect(rotationWeekFor('2026-11-16', cfg)).toBe(1);
    expect(rotationWeekFor('2026-12-14', cfg)).toBe(1 + ((4) % 4));
    expect(rotationWeekFor(addDays('2026-11-16', 7 * 4), cfg)).toBe(1);
  });

  for (const date of week) {
    it(`${date}: block minutes sum exactly to 20 and 30; fades separate lively and quiet phases`, () => {
      const q = composeDaily({ date, seed: `s/${date}`, cfg, curated });
      for (const mode of [20, 30] as Mode[]) {
        const blocks = q.public[mode].blocks;
        expect(blocks.reduce((s, b) => s + b.minutes, 0)).toBe(mode);
        for (let i = 1; i < blocks.length; i++) {
          const prev = blocks[i - 1].phase, cur = blocks[i].phase;
          if ((prev === 'S3' || prev === 'S2') && cur === 'S0') throw new Error(`no fade before S0 in block ${i}`);
        }
        for (const b of blocks) {
          expect(b.phase).toBe(PHASE_OF[b.kind]);
          const item = (it: PublicItem) => it as unknown as Record<string, unknown>;
          for (const it of b.items) {
            expect(item(it).key).toBeUndefined();
            if (b.phase !== 'S0') expect(stageWords(it)).toBeLessThanOrEqual(LONG_TEXT_WORDS);
            if (it.clientKey) expect(b.kind === 'ignite' || ['silent-rule'].includes(it.game) || !b.scored).toBe(true);
          }
          const est = b.items.reduce((s, it) => s + it.estSec, 0) + (b.sets ?? []).reduce((s, st) => s + st.maxItems * st.estSec, 0);
          if (b.items.length || b.sets?.length) {
            expect(est).toBeLessThanOrEqual(b.minutes * 60 * 1.8);
            expect(est).toBeGreaterThanOrEqual(b.minutes * 60 * 0.5);
          }
          for (const st of b.sets ?? []) {
            expect(st.maxItems).toBeGreaterThanOrEqual(2);
            expect(st.maxItems).toBeLessThanOrEqual(30);
          }
          if (['ignite', 'engage', 'dual', 'planning', 'compute', 'endurance'].includes(b.kind)) expect(b.items.length + (b.sets?.length ?? 0)).toBeGreaterThan(0);
          if (['ignite', 'engage', 'dual', 'compute'].includes(b.kind)) expect(b.sets?.length ?? 0).toBeGreaterThan(0);
        }
        // keys exist for every public item
        q.keys[mode].blocks.forEach((k, i) => {
          for (const it of blocks[i].items) expect(k.keys[it.id]).toBeDefined();
        });
      }
    });
  }

  it('is deterministic for the same date and seed, and differs across seeds', () => {
    const a = composeDaily({ date: week[0], seed: 'x', cfg, curated });
    const b = composeDaily({ date: week[0], seed: 'x', cfg, curated });
    const c = composeDaily({ date: week[0], seed: 'y', cfg, curated });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a.public)).not.toBe(JSON.stringify(c.public));
  });

  it('Monday deep block uses a wiki recall passage; B days start with signalled switch', () => {
    const mon = composeDaily({ date: week[0], seed: 'm', cfg, curated });
    const deep = mon.public[20].blocks.find((b) => b.kind === 'deep')!;
    expect(deep.items[0].game).toBe('wiki-recall');
    const wed = composeDaily({ date: week[2], seed: 'w', cfg, curated });
    expect(wed.public[30].blocks[0].sets![0].game).toBe('signalled-switch');
    const dual = wed.public[30].blocks.find((b) => b.kind === 'dual')!;
    expect(dual.sets![0].game).toBe('register-machine'); // single-task baseline first
    expect(dual.sets![1].game).toBe('parallel-lanes');
    expect(dual.sets!.map((s) => s.game)).not.toContain('three-timers');
  });

  it('a problem style never repeats within a session, and retired or calibration styles never appear', () => {
    for (let i = 0; i < 40; i++) {
      const q = composeDaily({ date: addDays(week[0], i), seed: `rep/${i}`, cfg, curated });
      for (const mode of [20, 30] as Mode[]) {
        const games = q.public[mode].blocks.filter((b) => b.kind !== 'due').flatMap((b) => [
          ...(b.sets ?? []).map((s) => s.game),
          ...b.items.filter((it) => GAME_BY_ID[it.game]).map((it) => it.game),
        ]);
        expect(new Set(games).size).toBe(games.length);
        for (const g of games) expect(GAME_BY_ID[g].retired).toBeFalsy();
        expect(q.public[mode].blocks.map((b) => b.kind as string)).not.toContain('calibration');
      }
    }
  });

  it('shuffled curated keys still score a perfect answer as correct', () => {
    const q = composeDaily({ date: week[0], seed: 'shuffle', cfg, curated });
    for (const mode of [20, 30] as Mode[]) q.public[mode].blocks.forEach((b, i) => {
      const keys = q.keys[mode].blocks[i];
      const responses = Object.fromEntries(b.items.map((it) => [it.id, {
        v: keys.keys[it.id].parts.map(perfectValue),
        iv: keys.keys[it.id].interrupt?.t === 'one' ? (keys.keys[it.id].interrupt as { a: number }).a : undefined,
        ivs: keys.keys[it.id].interrupts?.map((x) => (x.t === 'one' ? x.a : undefined)), irts: keys.keys[it.id].interrupts?.map(() => 1000),
        irt: 1000,
        rt: it.parts.map(() => 400),
      }]));
      const s = scoreBlock(b, keys, responses);
      expect(s.points).toBeCloseTo(s.max, 6);
    });
  });

  it('baseline weeks skip signature games in Engage', () => {
    const q = composeDaily({ date: '2026-11-05', seed: 'base', cfg, curated }); // Thursday, week 0
    const engage = q.public[30].blocks.find((b) => b.kind === 'engage')!;
    for (const s of engage.sets ?? []) expect(GAME_BY_ID[s.game].signature).toBeFalsy();
  });
});
