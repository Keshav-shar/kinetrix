// Fast games for S3 Ignite and S2 Engage: reflex, perception, snap control.
// Score accuracy first; speed only via fixed response windows.
import type { GenOut, Level, Token } from '../types.ts';
import { Rng, shuffleOptions } from '../rng.ts';
import { at, lerp } from '../scale.ts';

type Dir = 'L' | 'R' | 'U' | 'D';
const ARROW: Record<Dir, string> = { L: '←', R: '→', U: '↑', D: '↓' };
const OPP: Record<Dir, Dir> = { L: 'R', R: 'L', U: 'D', D: 'U' };
/** Response window: base at level 1 down to 60% of base at level 10. */
const pace = (level: Level, base = 1500) => lerp(level, base, base * 0.6);

/** Blue arrow: press its direction. Red arrow: press the opposite. */
export function choiceTap(rng: Rng, level: Level): GenOut {
  const dirs: Dir[] = level >= 4 ? ['L', 'R', 'U', 'D'] : ['L', 'R'];
  const d = rng.pick(dirs);
  const red = rng.chance(lerp(level, 0.3, 0.5, { round: false }));
  const windowMs = pace(level);
  return {
    parts: [{
      ui: 'direction', q: 'Blue: same way. Red: opposite.', windowMs,
      direction: { tokens: [{ t: ARROW[d], size: 'l', color: red ? 'red' : 'blue' }], dirs },
    }],
    estSec: 2, key: { parts: [{ t: 'dir', a: red ? OPP[d] : d }] },
  };
}

/** Press the arrow's direction; if a border appears, withhold. Delay adapts on the client (~50% stops). */
export function stopSignal(rng: Rng, level: Level): GenOut {
  const d = rng.pick<Dir>(['L', 'R']);
  const stop = rng.chance(0.25);
  return {
    parts: [{
      ui: 'direction', q: 'Press the arrow. If a border appears, hold back.', windowMs: pace(level),
      direction: { tokens: [{ t: ARROW[d], size: 'l', color: 'grey' }], dirs: ['L', 'R'], stop },
    }],
    estSec: 2, key: { parts: [{ t: 'dir', a: stop ? null : d }] },
  };
}

/** Tap on green only. Amber fakes appear first; early taps are errors. */
export function waitForIt(rng: Rng, level: Level): GenOut {
  const fakes = rng.int(Math.min(2, Math.floor(level / 4)), Math.min(4, Math.ceil(level / 2)));
  const events: { at: number; color: 'amber' | 'green' }[] = [];
  let t = rng.int(600, 1200);
  for (let i = 0; i < fakes; i++) { events.push({ at: t, color: 'amber' }); t += rng.int(500, 900); }
  const catchTrial = rng.chance(0.15);
  const goAt = catchTrial ? null : Math.min(t, 4000);
  if (goAt !== null) events.push({ at: goAt, color: 'green' });
  const windowMs = lerp(level, 900, 480);
  const durationMs = (goAt ?? t) + windowMs + 200;
  return {
    parts: [{ ui: 'wait', q: 'Tap only when the light turns green.', wait: { events, durationMs } }],
    estSec: Math.ceil(durationMs / 1000) + 1, key: { parts: [{ t: 'wait', goAt, windowMs }] },
  };
}

/** Name the centre vehicle and locate the dot at the edge. Display shortens with level (never under 50 ms). */
export function peripheralGlance(rng: Rng, level: Level): GenOut {
  const centre = rng.pick<'car' | 'truck'>(['car', 'truck']);
  const pos = rng.int(0, 7);
  const displayMs = Math.max(50, at(level, [500, 400, 320, 260, 200, 160, 120, 95, 75, 60]));
  return {
    stage: { glance: { centre, pos, displayMs } },
    parts: [
      { ui: 'choice', q: 'Centre: which vehicle?', options: ['Car', 'Truck'] },
      { ui: 'choice', q: 'Where was the dot?', options: ['↖', '↑', '↗', '→', '↘', '↓', '↙', '←'] },
    ],
    estSec: 6, key: { parts: [{ t: 'one', a: centre === 'car' ? 0 : 1 }, { t: 'one', a: pos }] },
  };
}

/** > > < > > : middle direction? */
export function flankers(rng: Rng, level: Level): GenOut {
  const n = level >= 8 ? 9 : level >= 5 ? 7 : 5;
  const mid = rng.pick<Dir>(['L', 'R']);
  const congruent = rng.chance(0.4);
  const side: Dir = congruent ? mid : OPP[mid];
  const sym = (d: Dir) => (d === 'L' ? '<' : '>');
  const tokens: Token[] = [...Array(n).keys()].map((i) => ({ t: sym(i === (n - 1) / 2 ? mid : side), size: 'l' }));
  return {
    parts: [{ ui: 'direction', q: 'Which way does the middle one point?', windowMs: pace(level), direction: { tokens, dirs: ['L', 'R'] } }],
    estSec: 2, key: { parts: [{ t: 'dir', a: mid }] },
  };
}

/** "Press LEFT" in a red frame means press the opposite. */
export function reverseCommand(rng: Rng, level: Level): GenOut {
  const dirs: Dir[] = level >= 4 ? ['L', 'R', 'U', 'D'] : ['L', 'R'];
  const d = rng.pick(dirs);
  const red = rng.chance(0.45);
  const word = { L: 'LEFT', R: 'RIGHT', U: 'UP', D: 'DOWN' }[d];
  return {
    parts: [{
      ui: 'direction', q: 'Red frame means do the opposite.', windowMs: pace(level),
      direction: { tokens: [{ t: `Press ${word}`, size: 'm' }], frame: red ? 'red' : 'none', dirs },
    }],
    estSec: 2, key: { parts: [{ t: 'dir', a: red ? OPP[d] : d }] },
  };
}

/** "4 4 4": how many symbols? (count conflicts with the digit) */
export function countConflict(rng: Rng, level: Level): GenOut {
  const max = level >= 5 ? 7 : 5;
  const n = rng.int(1, max);
  let d = rng.int(1, max);
  while (d === n) d = rng.int(1, max);
  const correct = String(n);
  const pool = [...Array(max).keys()].map((i) => String(i + 1)).filter((x) => x !== correct);
  const distractors = [String(d), ...rng.sample(pool.filter((x) => x !== String(d)), 2)];
  const { options, answer } = shuffleOptions(rng, correct, distractors);
  return {
    parts: [{ ui: 'choice', q: 'How many symbols?', tokens: [{ t: Array(n).fill(String(d)).join(' '), size: 'l' }], options, windowMs: pace(level, 2500) }],
    estSec: 3, key: { parts: [{ t: 'one', a: answer }] },
  };
}

/** A large 3 and a small 8: which value is greater? */
export function sizeConflict(rng: Rng, level: Level): GenOut {
  const a = rng.int(1, 9);
  let b = rng.int(1, 9);
  while (b === a) b = rng.int(1, 9);
  const big = Math.max(a, b), small = Math.min(a, b);
  const incongruent = rng.chance(level <= 2 ? 0.5 : 0.7);
  const left = rng.chance(0.5) ? big : small;
  const right = left === big ? small : big;
  const sizeOf = (v: number): 's' | 'l' => (incongruent ? (v === big ? 's' : 'l') : v === big ? 'l' : 's');
  return {
    parts: [{
      ui: 'choice', q: 'Which value is greater?',
      tokens: [{ t: String(left), size: sizeOf(left) }, { t: '   ' }, { t: String(right), size: sizeOf(right) }],
      options: [String(left), String(right)], windowMs: pace(level, 2000),
    }],
    estSec: 3, key: { parts: [{ t: 'one', a: left === big ? 0 : 1 }] },
  };
}

/** Select multiples of k, except those ending in 5. */
export function goNoGoMaths(rng: Rng, level: Level): GenOut {
  const k = level <= 3 ? 3 : level <= 7 ? rng.pick([3, 4, 6, 7]) : rng.pick([6, 7, 8, 9, 12, 13]);
  const exceptDigit = level <= 3 ? 5 : rng.pick([5, 2, 8]);
  const count = 7 + Math.floor((level - 1) / 2);
  const hi = level >= 8 ? 40 : 25;
  const nums = new Set<number>();
  while (nums.size < count) {
    const v = rng.chance(0.55) ? k * rng.int(2, hi) : rng.int(10, level >= 8 ? 199 : 99);
    nums.add(v);
  }
  const options = rng.shuffle([...nums]).map(String);
  const a = options.map((o, i) => [Number(o), i] as const)
    .filter(([v]) => v % k === 0 && v % 10 !== exceptDigit).map(([, i]) => i);
  return {
    parts: [{ ui: 'multi', q: `Select every multiple of ${k}, except those ending in ${exceptDigit}.`, options }],
    estSec: 10 + Math.round(count * 1.4), key: { parts: [{ t: 'set', a }] },
  };
}

/** Square adds, circle multiplies; a visible ⇄ signal reverses the mapping. */
export function signalledSwitch(rng: Rng, level: Level): GenOut {
  const shape = rng.pick(['■', '●']);
  const reversed = rng.chance(level <= 2 ? 0.2 : 0.4);
  const top = lerp(level, 9, 19);
  const x = rng.int(3, top), y = rng.int(2, top); // x>=3 so x+y != x*y
  const add = (shape === '■') !== reversed;
  const ans = add ? x + y : x * y;
  const wrong = add ? x * y : x + y;
  const near = [ans + 1, ans - 1, wrong + (rng.chance(0.5) ? 1 : -1), ans + 2].filter((v) => v !== ans && v !== wrong && v > 0);
  const distractors = [wrong, ...rng.sample([...new Set(near)], 2)];
  const { options, answer } = shuffleOptions(rng, String(ans), distractors.map(String));
  const tokens: Token[] = [{ t: shape, size: 'l', color: 'blue' }, { t: ` ${x}  ${y} `, size: 'l' }];
  if (reversed) tokens.unshift({ t: '⇄', size: 'm', color: 'amber' });
  return {
    parts: [{ ui: 'choice', q: '■ adds, ● multiplies. ⇄ swaps the rule.', tokens, options, windowMs: lerp(level, 6000, 3000) }],
    estSec: 5, key: { parts: [{ t: 'one', a: answer }] },
  };
}

/** Slow digit stream: press only when 7 follows 3. Quiet-phase vigilance. */
export function rareTarget(rng: Rng, level: Level): GenOut {
  const stepMs = lerp(level, 1500, 1000);
  const length = Math.round((level >= 5 ? 210 : 180) * 1000 / stepMs);
  for (;;) {
    const symbols: string[] = [];
    for (let i = 0; i < length; i++) {
      const prev = symbols[i - 1];
      let s: string;
      if (prev === '3' && rng.chance(0.45)) s = '7';
      else if (rng.chance(0.12)) s = '3';
      else if (rng.chance(0.08)) s = '7'; // lure: 7 not after 3
      else s = String(rng.pick([0, 1, 2, 4, 5, 6, 8, 9]));
      symbols.push(s);
    }
    const targets = symbols.map((s, i) => (s === '7' && symbols[i - 1] === '3' ? i : -1)).filter((i) => i >= 0);
    if (targets.length >= 5 && targets.length <= 14) {
      return {
        parts: [{ ui: 'stream', q: 'Press only when a 7 comes right after a 3.', stream: { symbols, stepMs, rule: '3 then 7' } }],
        estSec: Math.ceil((length * stepMs) / 1000) + 10,
        key: { parts: [{ t: 'stream', targets }] },
      };
    }
  }
}
