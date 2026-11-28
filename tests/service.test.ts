import { beforeEach, describe, expect, it } from 'vitest';
import type { AppConfig, ItemResponse, PublicItem, SessionPublic } from '../supabase/functions/_shared/engine/index.ts';
import { finishQuiz, QuizError, quizStatus, startQuiz, submitBlock } from '../supabase/functions/_shared/service/quiz.ts';
import { MemoryStore } from './memoryStore.ts';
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
      const r = await submitBlock(store, new Date(t), 'u1', { date: MON, blockIdx: b.idx, responses: blankResponses(b.items) });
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
          v: k.parts.map((p) => (p.t === 'wait' ? (p.goAt === null ? null : p.goAt + 50) : p.t === 'stream' ? p.targets : p.a)),
          iv: k.interrupt && k.interrupt.t === 'one' ? k.interrupt.a : undefined, irt: 2000,
          rt: it.parts.map(() => 500), conf: it.parts.map(() => 1),
        }];
      }));
      t += b.minutes * 60_000 * 0.5;
      await submitBlock(store, new Date(t), 'u1', { date: MON, blockIdx: b.idx, responses });
    }
    const fin = await finishQuiz(store, 'u1', { date: MON, strain: 1, mood: 5 });
    expect(fin.norm).toBe(1000);
    expect(fin.flagged).toBe(false);
  });

  it('late blocks flag the session; after the deadline submits are refused', async () => {
    const s = await startQuiz(store, open, SECRET, 'u1', { mode: 20 });
    await submitBlock(store, new Date(open.getTime() + 15 * 60_000), 'u1', { date: MON, blockIdx: 0, responses: blankResponses(s.session.blocks[0].items) });
    await expectCode(submitBlock(store, new Date(open.getTime() + 26 * 60_000), 'u1', { date: MON, blockIdx: 1, responses: {} }), 'expired');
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

  it('tired check-in skips the unscored Ignite block', async () => {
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
      await submitBlock(store, new Date(t), 'u1', { date: MON, blockIdx: b.idx, responses: blankResponses(b.items) });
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
