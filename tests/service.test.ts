import { beforeEach, describe, expect, it } from 'vitest';
import type { AppConfig, BlockPublic, ItemResponse, PublicItem, SessionPublic } from '../supabase/functions/_shared/engine/index.ts';
import { finishQuiz, QuizError, quizStatus, startQuiz, submitBlock } from '../supabase/functions/_shared/service/quiz.ts';
import { MemoryStore, perfectValue, playSets } from './memoryStore.ts';
import { loadContent } from '../tools/content.ts';

const cfg: AppConfig = { quizUtcTime: '14:30', startWindowMin: 60, graceMin: 5, launchDate: '2026-11-02' };
const SECRET = 'test-secret';
const at = (iso: string) => new Date(iso);
const MON = '2026-11-30';
const open = at(`${MON}T14:35:00Z`);

function setup() {
  const store = new MemoryStore(cfg, loadContent().map((x) => x.item));
  store.profiles.set('u1', { userId: 'u1', handle: 'alice', baselineUntil: '2026-11-01', levels: {} });
  store.profiles.set('u2', { userId: 'u2', handle: 'bob', baselineUntil: '2026-11-01', levels: {} });
  return store;
}

/** Answer with some made-up values (shape only). */
function blankResponses(items: PublicItem[]): Record<string, ItemResponse> {
  return Object.fromEntries(items.map((it) => [it.id, { v: it.parts.map(() => 0), rt: it.parts.map(() => 600) }]));
}

/** Made-up answers to fixed items, plus every set played (wrongly) on the ladder. */
function blankBlock(b: BlockPublic, start: Record<string, number>, cap: number): Record<string, ItemResponse> {
  return { ...blankResponses(b.items), ...playSets(b, start, cap, false) };
}

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof QuizError && e.code === code);
}

const FORBIDDEN = /"(keys|key|answer|targets|goAt)"\s*:/;
function assertNoKeys(session: SessionPublic) {
  for (const b of session.blocks) for (const it of b.items) {
    const { clientKey, ...rest } = it;
    expect(JSON.stringify(rest)).not.toMatch(FORBIDDEN);
    if (clientKey) expect(b.kind === 'ignite' || it.game === 'silent-rule' || !b.scored).toBe(true);
  }
}

describe('quiz flow', () => {
  let store: MemoryStore;
  beforeEach(() => { store = setup(); });

  it('rejects starts outside the global window', async () => {
    await expectCode(startQuiz(store, at(`${MON}T14:00:00Z`), SECRET, 'u1', { mode: 30 }), 'closed');
    await expectCode(startQuiz(store, at(`${MON}T15:31:00Z`), SECRET, 'u1', { mode: 30 }), 'closed');
  });

  it('requires onboarding', async () => {
    await expectCode(startQuiz(store, open, SECRET, 'nobody', { mode: 30 }), 'no_profile');
  });

  it('everyone gets the same shared items; no answer keys leave the server', async () => {
    const a = await startQuiz(store, open, SECRET, 'u1', { mode: 30 });
    const b = await startQuiz(store, open, SECRET, 'u2', { mode: 30 });
    assertNoKeys(a.session);
    const shared = (s: SessionPublic) => JSON.stringify(s.blocks.filter((x) => x.kind !== 'due'));
    expect(shared(a.session)).toBe(shared(b.session));
    expect(store.quizzes.size).toBe(1);
  });

  it('full run: one attempt per day, ordered blocks, result saved, raw state deleted', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 20 });
    // resume returns the same session; switching mode is refused
    const again = await startQuiz(store, open, SECRET, 'u1', { mode: 20 });
    expect(again.resumed).toBe(true);
    await expectCode(startQuiz(store, open, SECRET, 'u1', { mode: 30 }), 'mode_locked');
    await expectCode(submitBlock(store, open, 'u1', { date: MON, blockIdx: 1, responses: {} }), 'out_of_order');

    let t = open.getTime();
    for (const b of s.session.blocks) {
      if (b.kind === 'close') break;
      t += b.minutes * 60_000 * 0.8;
      const r = await submitBlock(store, new Date(t), 'u1', { date: MON, blockIdx: b.idx, responses: blankBlock(b, s.ladderStart, s.ladderCap) });
      expect(r.nextIdx).toBe(b.idx + 1);
      expect(JSON.stringify(r)).not.toMatch(FORBIDDEN);
    }
    const fin = await finishQuiz(store, 'u1', { date: MON, strain: 2, mood: 4 });
    expect(fin.endedEarly).toBe(false);
    expect(fin.norm).toBeGreaterThanOrEqual(0);
    expect(fin.norm).toBeLessThanOrEqual(667);
    expect(store.attempts.size).toBe(0);
    const row = store.results.get(`u1|${MON}`)!;
    expect(JSON.stringify(row).length).toBeLessThan(1024);
    await expectCode(startQuiz(store, open, SECRET, 'u1', { mode: 20 }), 'done');
    expect((await quizStatus(store, open, 'u1')).state).toBe('done');
  });

  it('perfect answers score the maximum (keys survive the round trip)', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 30 });
    const quiz = store.quizzes.get(MON)!;
    let t = open.getTime();
    for (const b of s.session.blocks) {
      if (b.kind === 'close') break;
      const keys = b.kind === 'due' ? store.attempts.get(`u1|${MON}`)!.state.due.find((d) => d.block.idx === b.idx)!.keys : quiz.keys[30].blocks[b.idx];
      const responses = Object.fromEntries(b.items.map((it) => {
        const k = keys.keys[it.id];
        return [it.id, {
          v: k.parts.map(perfectValue),
          iv: k.interrupt && k.interrupt.t === 'one' ? k.interrupt.a : undefined, irt: 2000,
          ivs: k.interrupts?.map((x) => (x.t === 'one' ? x.a : undefined)), irts: k.interrupts?.map(() => 2000),
          rt: it.parts.map(() => 500),
        }];
      }));
      Object.assign(responses, playSets(b, s.ladderStart, s.ladderCap, true));
      t += b.minutes * 60_000 * 0.5;
      await submitBlock(store, new Date(t), 'u1', { date: MON, blockIdx: b.idx, responses });
    }
    const fin = await finishQuiz(store, 'u1', { date: MON, strain: 1, mood: 5 });
    expect(fin.norm).toBe(1000);
    expect(fin.flagged).toBe(false);
  });

  it('section scores: add up to the result, count failed items, and only the latest quiz is kept', async () => {
    const play = async (date: string, now: Date, upTo: number) => {
      const s = await startQuiz(store, now, SECRET, 'u1', { mode: 20 });
      for (const b of s.session.blocks.slice(0, upTo)) {
        if (b.kind === 'close' || b.kind === 'review') break;
        await submitBlock(store, new Date(now.getTime() + 60_000), 'u1', { date, blockIdx: b.idx, responses: { ...blankResponses(b.items), ...playSets(b, s.ladderStart, s.ladderCap, (pos) => pos % 2 === 0) } });
      }
      return finishQuiz(store, 'u1', { date });
    };
    const fin = await play(MON, open, 99);
    const first = store.latestSections.get('u1')!;
    expect(first.date).toBe(MON);
    expect(first.sections.length).toBeGreaterThan(1);
    expect(first.sections.reduce((t, x) => t + x.points, 0)).toBe(fin.norm);
    expect(first.sections.reduce((t, x) => t + x.max, 0)).toBe(667);
    expect(first.sections.some((x) => x.failed > 0)).toBe(true);
    for (const x of first.sections) {
      expect(x.failed).toBeLessThanOrEqual(x.answered);
      expect(x.answered).toBeLessThanOrEqual(x.total);
    }
    expect(JSON.stringify(first.sections).length).toBeLessThan(2048);

    // a later quiz replaces it, even when ended after one block; unplayed sections stay listed at zero
    const fin2 = await play('2026-12-01', at('2026-12-01T14:35:00Z'), 1);
    expect(store.latestSections.size).toBe(1);
    const second = store.latestSections.get('u1')!;
    expect(second.date).toBe('2026-12-01');
    expect(second.sections.reduce((t, x) => t + x.points, 0)).toBe(fin2.norm);
    expect(second.sections.some((x) => x.acc === null && x.points === 0)).toBe(true);

    // an older quiz finished late never overwrites the newer one
    await store.replaceLatestSections('u1', MON, first.sections);
    expect(store.latestSections.get('u1')!.date).toBe('2026-12-01');
  });

  it('a failure saving section detail does not block finishing', async () => {
    await startQuiz(store, open, SECRET, 'u1', { mode: 20 });
    store.replaceLatestSections = async () => { throw new Error('no table'); };
    await finishQuiz(store, 'u1', { date: MON, endedEarly: true });
    expect(store.results.size).toBe(1);
    expect(store.attempts.size).toBe(0);
  });

  it('late blocks flag the session; after the deadline submits are refused', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 20 });
    await submitBlock(store, new Date(open.getTime() + 15 * 60_000), 'u1', { date: MON, blockIdx: 0, responses: blankResponses(s.session.blocks[0].items) });
    // the deadline is 20 min + grace + the how-to card allowance
    const allowance = Date.parse(s.deadline) - open.getTime() - 25 * 60_000;
    expect(allowance).toBeGreaterThan(0);
    expect(allowance).toBeLessThanOrEqual(6 * 60_000);
    await expectCode(submitBlock(store, new Date(Date.parse(s.deadline) + 60_000), 'u1', { date: MON, blockIdx: 1, responses: {} }), 'expired');
    const fin = await finishQuiz(store, 'u1', { date: MON, endedEarly: true });
    expect(fin.flagged).toBe(true);
    expect(fin.endedEarly).toBe(true);
  });

  it('ending early saves a partial result with no penalty beyond unanswered items', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 30 });
    await submitBlock(store, new Date(open.getTime() + 60_000), 'u1', { date: MON, blockIdx: 0, responses: blankResponses(s.session.blocks[0].items) });
    const fin = await finishQuiz(store, 'u1', { date: MON, endedEarly: true, strain: 4 });
    expect(fin.endedEarly).toBe(true);
    expect(store.results.get(`u1|${MON}`)!.strain).toBe(4);
  });

  it('problem sets: levels must follow the ladder; working levels carry to the next session', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 30 });
    const ignite = s.session.blocks[0];
    expect(ignite.kind).toBe('ignite');
    expect(ignite.sets!.length).toBeGreaterThan(0);
    expect(Object.values(s.ladderStart).every((d) => d === 4)).toBe(true); // no history: a solid start, not level 1
    // tampered: claim a higher level than the ladder allows
    const honest = playSets(ignite, s.ladderStart, s.ladderCap, true);
    const first = Object.keys(honest)[0];
    const forged = { ...honest, [first]: { ...honest[first], lv: 9 } };
    await submitBlock(store, new Date(open.getTime() + 2 * 60_000), 'u1', { date: MON, blockIdx: 0, responses: forged });
    const st = store.attempts.get(`u1|${MON}`)!.state;
    expect(st.summaries[0].tampered).toBe(true);
    expect(st.summaries[0].points).toBe(0);
  });

  it('honest perfect sets climb; the next session starts each game higher', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 30 });
    const ignite = s.session.blocks[0];
    const r = playSets(ignite, s.ladderStart, s.ladderCap, true);
    const levels = Object.values(r).map((x) => x.lv!);
    expect(Math.max(...levels)).toBeGreaterThan(4);
    await submitBlock(store, new Date(open.getTime() + 2 * 60_000), 'u1', { date: MON, blockIdx: 0, responses: r });
    const sum = store.attempts.get(`u1|${MON}`)!.state.summaries[0];
    expect(sum.tampered).toBeFalsy();
    expect(sum.points).toBeCloseTo(sum.max, 6);
    expect(sum.answered).toBe(Object.keys(r).length); // max counts only played items
    await finishQuiz(store, 'u1', { date: MON, endedEarly: true });
    const games = store.profiles.get('u1')!.levels.games!;
    for (const set of ignite.sets!) expect(games[set.game].work).toBeGreaterThan(4);
  });

  it('tired check-in skips the Ignite block', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 30, checkIn: { sleep: 1, energy: 2, mood: 2 } });
    expect(s.skipIgnite).toBe(true);
    expect(s.advice).toMatch(/Lighter day/);
  });

  it('missed items return as personal reviews in the due slot on a later day', async () => {
    // Monday: answer everything wrong so reviews get scheduled
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 30 });
    let t = open.getTime();
    for (const b of s.session.blocks) {
      if (b.kind === 'close') break;
      t += b.minutes * 60_000 * 0.5;
      await submitBlock(store, new Date(t), 'u1', { date: MON, blockIdx: b.idx, responses: blankBlock(b, s.ladderStart, s.ladderCap) });
    }
    await finishQuiz(store, 'u1', { date: MON });
    expect(store.reviews.length).toBeGreaterThan(0);
    const tue = '2026-12-01'; // C day, 30-min has a due slot
    const s2 = await startQuiz(store, at(`${tue}T14:40:00Z`), SECRET, 'u1', { mode: 30 });
    const due = s2.session.blocks.find((b) => b.kind === 'due')!;
    expect(due.items.some((it) => it.id.includes('.p'))).toBe(true);
    assertNoKeys(s2.session);
  });
});
