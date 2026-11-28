// Working memory, long-term memory, control/flexibility and multitasking games.
import type { GenOut, Level, Part } from '../types.ts';
import { Rng, shuffleOptions } from '../rng.ts';
import { ANIMALS, CITIES, COLOURS, CONCRETE_NOUNS, PEOPLE, ROUTE } from '../data/words.ts';

// ---------- Register machine ----------
interface Program { lines: string[]; vars: string[]; final: Record<string, number> }

function makeProgram(rng: Rng, level: Level, nLines: number): Program {
  const vars = level >= 3 ? ['A', 'B', 'C'] : ['A', 'B'];
  for (;;) {
    const env: Record<string, number> = {};
    const lines: string[] = [];
    for (const v of vars) { env[v] = rng.int(1, 9); lines.push(`${v} = ${env[v]}`); }
    let ok = true;
    for (let i = 0; i < nLines; i++) {
      const x = rng.pick(vars);
      let y = rng.pick(vars);
      while (y === x) y = rng.pick(vars);
      const op = rng.weighted<string>([['+', 3], ['−', 3], ['×', level >= 2 ? 1.5 : 0.6], ['swap', level >= 2 ? 1 : 0], ['+k', 1]]);
      if (op === 'swap') { [env[x], env[y]] = [env[y], env[x]]; lines.push(`swap ${x} and ${y}`); }
      else if (op === '+k') { const k = rng.int(2, 9); env[x] += k; lines.push(`${x} = ${x} + ${k}`); }
      else {
        env[x] = op === '+' ? env[x] + env[y] : op === '−' ? env[x] - env[y] : env[x] * env[y];
        lines.push(`${x} = ${x} ${op} ${y}`);
      }
      if (Math.abs(env[x]) > 150) { ok = false; break; }
    }
    if (ok) return { lines, vars, final: { ...env } };
  }
}

/** A=3, B=5. Then A=A+B; B=A−B; … shown one line at a time. */
export function registerMachine(rng: Rng, level: Level): GenOut {
  const p = makeProgram(rng, level, [3, 4, 5, 6][level - 1]);
  const stepMs = [3500, 3000, 3000, 2600][level - 1];
  return {
    stage: { lines: p.lines, stepMs },
    parts: p.vars.map((v) => ({ ui: 'numeric', q: `Final value of ${v}?` } as Part)),
    estSec: Math.ceil((p.lines.length * stepMs) / 1000) + 8 * p.vars.length,
    key: { parts: p.vars.map((v) => ({ t: 'num' as const, a: p.final[v] })) },
  };
}

/** Midway through a register trace, a 20-second alert appears. Return to the exact step. */
export function interruptResume(rng: Rng, level: Level): GenOut {
  const p = makeProgram(rng, level, [4, 5, 6, 6][level - 1]);
  const stepMs = 3000;
  const at = Math.floor(p.lines.length / 2) + 1;
  const threshold = rng.pick([80, 85, 90]);
  const load = rng.int(threshold - 12, threshold + 12);
  const svc = rng.pick(['checkout', 'search', 'login', 'payments']);
  const urgent = load >= threshold;
  return {
    stage: { lines: p.lines, stepMs },
    interrupt: {
      at,
      part: {
        ui: 'choice', windowMs: 20000,
        q: `ALERT: ${svc} CPU at ${load}%. Escalate only at or above ${threshold}%.`,
        options: ['Escalate', 'No action'],
      },
    },
    parts: p.vars.map((v) => ({ ui: 'numeric', q: `Resume: final value of ${v}?` } as Part)),
    estSec: Math.ceil((p.lines.length * stepMs) / 1000) + 15 + 8 * p.vars.length,
    key: { interrupt: { t: 'one', a: urgent ? 0 : 1 }, parts: p.vars.map((v) => ({ t: 'num' as const, a: p.final[v] })) },
  };
}

/** While adding a running total, flag only messages that block someone today. */
export function inboxUnderLoad(rng: Rng, level: Level): GenOut {
  const nNums = [5, 6, 7, 8][level - 1];
  const nMsgs = [3, 4, 4, 5][level - 1];
  const who = rng.sample(PEOPLE, nMsgs);
  const blockToday = [
    (p: string) => `${p}: I can't deploy until you approve the PR. Release is today.`,
    (p: string) => `${p}: Customer demo at 4 pm needs your login fix first.`,
    (p: string) => `${p}: Payroll can't run today until you sign the file.`,
    (p: string) => `${p}: The hotfix is waiting on your review, users are affected now.`,
  ];
  const notToday = [
    (p: string) => `${p}: When you get a chance next week, can you review my doc?`,
    (p: string) => `${p}: Lunch on Friday?`,
    (p: string) => `${p}: FYI, the office closes early tomorrow.`,
    (p: string) => `${p}: I'm blocked on the Q3 plan, but it's due next month.`,
    (p: string) => `${p}: Nice work on yesterday's release!`,
  ];
  const msgs: { text: string; block: boolean }[] = [];
  const nBlock = rng.int(1, Math.min(2, nMsgs - 1));
  const bt = rng.sample(blockToday, nBlock), nt = rng.sample(notToday, nMsgs - nBlock);
  who.forEach((p, i) => msgs.push(i < nBlock ? { text: bt[i](p), block: true } : { text: nt[i - nBlock](p), block: false }));
  const shuffled = rng.shuffle(msgs);
  let total = 0;
  const nums: string[] = [];
  for (let i = 0; i < nNums; i++) {
    const v = rng.int(2, 9) * (i > 0 && rng.chance(0.35) ? -1 : 1);
    total += v;
    nums.push(v >= 0 ? `+${v}` : `−${-v}`);
  }
  // interleave numbers and messages
  const lines: string[] = [];
  const order = rng.shuffle([...nums.map((n) => ({ n })), ...shuffled.map((m) => ({ m }))]);
  for (const o of order) lines.push('n' in o ? `Add: ${o.n}` : `Message — ${o.m.text}`);
  return {
    stage: { lines, stepMs: [4200, 3800, 3400, 3000][level - 1] },
    parts: [
      { ui: 'numeric', q: 'Running total (start at 0)?' },
      { ui: 'multi', q: 'Which messages block someone today?', options: shuffled.map((m) => m.text) },
    ],
    estSec: Math.ceil(lines.length * 3.8) + 25,
    key: { parts: [{ t: 'num', a: total }, { t: 'set', a: shuffled.map((m, i) => (m.block ? i : -1)).filter((i) => i >= 0) }] },
  };
}

/** Track only the newest city, animal and colour from a mixed word stream. */
export function latestInCategory(rng: Rng, level: Level): GenOut {
  const n = [8, 10, 12, 14][level - 1];
  const cats = [
    { name: 'city', pool: CITIES },
    { name: 'animal', pool: ANIMALS },
    { name: 'colour', pool: COLOURS },
  ];
  for (;;) {
    const words: { w: string; c: number }[] = [];
    const used = new Set<string>();
    while (words.length < n) {
      const c = rng.int(0, 2);
      const w = rng.pick(cats[c].pool);
      if (used.has(w)) continue;
      used.add(w); words.push({ w, c });
    }
    const perCat = cats.map((_, c) => words.filter((x) => x.c === c).map((x) => x.w));
    if (perCat.some((l) => l.length < 2)) continue;
    const parts: Part[] = [];
    const keys = perCat.map((list, c) => {
      const latest = list[list.length - 1];
      const others = list.slice(0, -1).slice(-3);
      const { options, answer } = shuffleOptions(rng, latest, others);
      parts.push({ ui: 'choice', q: `Most recent ${cats[c].name}?`, options });
      return { t: 'one' as const, a: answer };
    });
    return {
      stage: { lines: words.map((x) => x.w), stepMs: [1800, 1600, 1400, 1200][level - 1] },
      parts, estSec: Math.ceil(n * 1.6) + 15, key: { parts: keys },
    };
  }
}

/** From 20, alternate +3 and −1: 23, 22, 25, 24 … */
export function alternatingChain(rng: Rng, level: Level): GenOut {
  const start = rng.int(10, 60);
  const a = rng.int(2, 9), b = rng.int(1, 8);
  const steps = [6, 8, 10, 12][level - 1];
  let v = start;
  for (let i = 0; i < steps; i++) v += i % 2 === 0 ? a : -b;
  return {
    stage: { text: `Start at ${start}. Alternate: +${a}, then −${b}, then +${a}, and so on.` },
    parts: [{ ui: 'numeric', q: `What is the number after ${steps} steps?` }],
    estSec: 20 + level * 4, key: { parts: [{ t: 'num', a: v }] },
  };
}

/** Reverse span: digits shown one by one, type them backwards. */
export function backwardSpan(rng: Rng, level: Level): GenOut {
  const n = [4, 5, 6, 7][level - 1];
  const digits = [...Array(n)].map(() => String(rng.int(0, 9)));
  return {
    stage: { lines: digits, stepMs: 1000 },
    parts: [{ ui: 'recall', q: 'Type the digits in reverse order (no spaces).', inputs: 1 }],
    estSec: n + 12, key: { parts: [{ t: 'words', a: [digits.slice().reverse().join('')] }] },
  };
}

/** Memory heist: place words along a familiar route, then recall. Seed-replayable for delayed recall. */
export function memoryHeist(rng: Rng, level: Level): GenOut {
  const n = [6, 8, 10, 12][level - 1];
  const words = rng.sample(CONCRETE_NOUNS, n);
  const stepMs = 5000;
  return {
    stage: { lines: words.map((w, i) => `${ROUTE[i]} → ${w.toUpperCase()}`), stepMs },
    parts: [{ ui: 'recall', q: 'Walk your route and type every word you placed (any order).', inputs: n }],
    estSec: Math.ceil((n * stepMs) / 1000) + n * 5 + 15, key: { parts: [{ t: 'words', a: words }] },
  };
}

/** Delayed recall version of a stored memory route (same seed, no study stage). */
export function memoryHeistDelayed(rng: Rng, level: Level, studiedOn: string): GenOut {
  const base = memoryHeist(rng, level);
  const n = base.key.parts[0].t === 'words' ? base.key.parts[0].a.length : 0;
  return {
    parts: [{ ui: 'recall', q: `Delayed test: recall the words from your memory route on ${studiedOn}.`, inputs: n }],
    estSec: n * 6 + 10, key: base.key,
  };
}

// ---------- Silent rule (card sort) ----------
const COLORS4 = ['red', 'blue', 'green', 'amber'];
const SHAPES4 = ['circle', 'square', 'triangle', 'star'];

/** Sort cards by feedback; the rule changes unannounced at fixed trials. */
export function silentRule(rng: Rng, level: Level): GenOut {
  const nCards = [10, 12, 14, 16][level - 1];
  const piles = [0, 1, 2, 3].map((i) => ({ color: COLORS4[i], shape: SHAPES4[(i + 1) % 4], count: i + 1 }));
  const rules = rng.shuffle(['color', 'shape', 'count'] as const);
  const segLen = Math.ceil(nCards / 3);
  const cards: { color: string; shape: string; count: number }[] = [];
  const a: number[] = [];
  while (cards.length < nCards) {
    const c = { color: rng.pick(COLORS4), shape: rng.pick(SHAPES4), count: rng.int(1, 4) };
    // each attribute points to a different pile, so every move is informative
    const pc = piles.findIndex((p) => p.color === c.color);
    const ps = piles.findIndex((p) => p.shape === c.shape);
    const pn = piles.findIndex((p) => p.count === c.count);
    if (new Set([pc, ps, pn]).size < 3) continue;
    const rule = rules[Math.min(2, Math.floor(cards.length / segLen))];
    cards.push(c);
    a.push(rule === 'color' ? pc : rule === 'shape' ? ps : pn);
  }
  return {
    parts: [{ ui: 'sort', q: 'Sort each card onto a pile. Feedback tells you if you were right. The rule may change without warning.', sort: { cards, piles } }],
    estSec: nCards * 4 + 15, key: { parts: [{ t: 'sort', a }] },
  };
}
