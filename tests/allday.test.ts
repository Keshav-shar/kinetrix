// All-day mode: the quiz can be started any time during the local quiz day; window mode is unchanged.
import { beforeEach, describe, expect, it } from 'vitest';
import { nextOpening, openQuizDate, quizClosesAt, type AppConfig } from '../supabase/functions/_shared/engine/index.ts';
import { quizStatus, startQuiz } from '../supabase/functions/_shared/service/quiz.ts';
import { MemoryStore } from './memoryStore.ts';

const IST: AppConfig = { quizUtcTime: '14:30', startWindowMin: 60, graceMin: 5, launchDate: '2026-11-02', accessMode: 'day', dayOffsetMin: 330 };
const WINDOW: AppConfig = { ...IST, accessMode: 'window' };

describe('all-day mode', () => {
  it('maps any moment to the local (IST) quiz date', () => {
    expect(openQuizDate(new Date('2026-11-30T18:31:00Z'), IST)).toBe('2026-12-01'); // 00:01 IST Dec 1
    expect(openQuizDate(new Date('2026-12-01T09:00:00Z'), IST)).toBe('2026-12-01');
    expect(openQuizDate(new Date('2026-12-01T18:29:00Z'), IST)).toBe('2026-12-01'); // 23:59 IST
    expect(openQuizDate(new Date('2026-12-01T18:30:00Z'), IST)).toBe('2026-12-02');
  });

  it('closes at local midnight and the next day opens then', () => {
    expect(quizClosesAt('2026-12-01', IST).toISOString()).toBe('2026-12-01T18:29:59.999Z');
    const n = nextOpening(new Date('2026-12-01T09:00:00Z'), IST);
    expect(n.date).toBe('2026-12-02');
    expect(n.at.toISOString()).toBe('2026-12-01T18:30:00.000Z');
  });

  it('window mode is unchanged', () => {
    expect(openQuizDate(new Date('2026-12-01T09:00:00Z'), WINDOW)).toBeNull();
    expect(openQuizDate(new Date('2026-12-01T14:45:00Z'), WINDOW)).toBe('2026-12-01');
    expect(quizClosesAt('2026-12-01', WINDOW).toISOString()).toBe('2026-12-01T15:30:00.000Z');
  });
});

describe('all-day mode service flow', () => {
  let store: MemoryStore;
  beforeEach(() => { store = new MemoryStore(IST); store.profiles.set('u1', { userId: 'u1', handle: 'keshav', baselineUntil: '2026-12-15', levels: {} }); });

  it('status is open all day with the day end as the close, and the type of today', async () => {
    const s = await quizStatus(store, new Date('2026-12-01T03:00:00Z'), 'u1'); // 08:30 IST
    expect(s.state).toBe('open');
    expect(s.openDate).toBe('2026-12-01');
    expect(s.closesAt).toBe('2026-12-01T18:29:59.999Z');
    expect(s.type).toBe('C'); // Tuesday
  });

  it('starts at any hour, once per day', async () => {
    const r = await startQuiz(store, new Date('2026-12-01T04:00:00Z'), 'secret', 'u1', { mode: 20 });
    expect(r.date).toBe('2026-12-01');
    const again = await startQuiz(store, new Date('2026-12-01T12:00:00Z'), 'secret', 'u1', { mode: 20 });
    expect(again.resumed).toBe(true);
  });
});
