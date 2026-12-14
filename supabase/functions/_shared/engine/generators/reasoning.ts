// Reasoning: number series, matrices, logic grids, truth-tellers, four cards,
// digit ciphers, code traces, weighings. Every item is checked by a solver.
import type { GenOut, Level, Part, PartKey } from '../types.ts';
import { Rng, shuffleOptions } from '../rng.ts';
import {
  cryptSolutions, fitSeries, gridSolutions, knightSolutions, minWeighings, seriesUnambiguous,
  type GridClue, type KStatement,
} from '../solvers.ts';
import { CITIES_WORK, DRINKS, LANGS, PEOPLE } from '../data/words.ts';
import { at } from '../scale.ts';

// ---------- Number series ----------
const RULE_TEXT: Record<string, string> = {
  arithmetic: 'Add the same amount each time',
  quadratic: 'The gaps grow by a fixed amount',
  cubic: 'The gaps between gaps grow steadily',
  geometric: 'Multiply by the same number each time',
  affine: 'Multiply, then add or subtract a fixed amount',
  'ratio-arith': 'The multiplier grows by one each step',
  interleaved: 'Two series alternate',
  'second-order': 'Each term comes from the two before it',
};

function seriesFamily(rng: Rng, level: Level): { family: string; terms: number[] } {
  const tiers = [
    ['arithmetic', 'quadratic'],
    ['quadratic', 'affine', 'geometric'],
    ['affine', 'ratio-arith', 'interleaved', 'second-order'],
    ['cubic', 'ratio-arith', 'interleaved', 'second-order', 'affine'],
  ] as const;
  const fam = rng.pick(at(level, [tiers[0], tiers[0], tiers[1], tiers[1], tiers[2], tiers[2], tiers[3], tiers[3], tiers[3], tiers[3]]));
  const big = level >= 9; // wider constants at the top of the scale
  const n = fam === 'interleaved' ? 8 : fam === 'cubic' || fam === 'second-order' ? 7 : 6;
  const t: number[] = [];
  switch (fam) {
    case 'arithmetic': { const a = rng.int(1, 40), d = rng.int(2, 12) * (rng.chance(0.2) ? -1 : 1); for (let i = 0; i < n; i++) t.push(a + d * i); break; }
    case 'quadratic': { let v = rng.int(1, 20), g = rng.int(1, 6); const s = rng.int(1, big ? 9 : 4); for (let i = 0; i < n; i++) { t.push(v); v += g; g += s; } break; }
    case 'cubic': { const c = rng.int(-5, 10); for (let i = 1; i <= n; i++) t.push(i * i * i + c); break; }
    case 'geometric': { let v = rng.int(1, 5); const r = rng.int(2, 3); for (let i = 0; i < n; i++) { t.push(v); v *= r; } break; }
    case 'affine': { let v = rng.int(2, 6); const m = rng.int(2, big ? 4 : 3), c = rng.pick(big ? [-7, -5, -4, 4, 5, 7] : [-3, -2, -1, 1, 2, 3]); for (let i = 0; i < n; i++) { t.push(v); v = v * m + c; } break; }
    case 'ratio-arith': { let v = rng.int(1, 3); let m = 1; for (let i = 0; i < n; i++) { t.push(v); v *= m; m++; } break; }
    case 'interleaved': {
      const a = rng.int(2, 10), d1 = rng.int(2, 6), b = rng.int(30, 60), d2 = rng.int(2, 6);
      for (let i = 0; i < n; i++) t.push(i % 2 === 0 ? a + d1 * (i / 2) : b - d2 * ((i - 1) / 2));
      break;
    }
    case 'second-order': { let x = rng.int(1, big ? 12 : 5), y = rng.int(1, big ? 15 : 6); for (let i = 0; i < n; i++) { t.push(x); [x, y] = [y, x + y]; } break; }
  }
  return { family: fam, terms: t };
}

/** 3, 6, 11, 18, 27, ? — answer plus the rule; ambiguous items are rejected. */
export function numberSeries(rng: Rng, level: Level): GenOut {
  for (;;) {
    const { family, terms } = seriesFamily(rng, level);
    const shown = terms.slice(0, -1);
    const answer = terms[terms.length - 1];
    if (Math.abs(answer) > 5000 || !seriesUnambiguous(shown, answer)) continue;
    // no degenerate (repeating) series, except the deliberate 1, 1, 2, 6… start
    if (new Set(terms).size < terms.length - (family === 'ratio-arith' ? 1 : 0)) continue;
    const fitting = new Set(fitSeries(shown).map((f) => RULE_TEXT[f.rule]));
    if (!fitting.has(RULE_TEXT[family])) continue;
    const last = shown[shown.length - 1], gap = last - shown[shown.length - 2];
    const cands = [...new Set([answer + 1, answer - 1, last + gap, answer + gap, answer - gap, answer * 2, last + 2 * gap])]
      .filter((v) => v !== answer && v > 0);
    if (cands.length < 3) continue;
    const { options, answer: ai } = shuffleOptions(rng, String(answer), rng.sample(cands, 3).map(String));
    const correctRule = RULE_TEXT[family];
    const wrongRules = rng.sample(Object.values(RULE_TEXT).filter((r) => !fitting.has(r)), 3);
    const ruleOpts = rng.shuffle([correctRule, ...wrongRules]);
    const alt = ruleOpts.map((r, i) => (fitting.has(r) && r !== correctRule ? i : -1)).filter((i) => i >= 0);
    return {
      parts: [
        { ui: 'choice', q: `${shown.join(', ')}, ?`, options },
        { ui: 'choice', q: 'Which rule did you use?', options: ruleOpts },
      ],
      estSec: 30 + level * 4,
      key: { parts: [{ t: 'one', a: ai }, { t: 'one', a: ruleOpts.indexOf(correctRule), alt }] },
    };
  }
}

// ---------- Matrix ----------
/** Wider library of simple row rules used only for the ambiguity check. */
const MATRIX_CHECK: ((a: number, b: number) => number)[] = [
  (a, b) => a * b, (a, b) => a + b, (a, b) => a - b, (a, b) => b - a, (a, b) => a * b - a, (a, b) => a * b - b,
  (a, b) => a * b + 1, (a, b) => a * b - 1, (a, b) => a + 2 * b, (a, b) => 2 * a + b, (a, b) => a * a + b,
  (a, b) => b * b + a, (a, b) => (a + b) * 2, (a, b) => a * a - b, (a, b) => a * b + a, (a, b) => a * b + b,
  (a, b) => 2 * a * b, (a, b) => a * a, (a, b) => b * b, (a, b) => a + b + 1, (a, b) => 3 * a + b, (a, b) => a + 3 * b,
  (a, b) => (a + b) * a, (a, b) => (a + b) * b, (a, b) => a * a + b * b, (a, b) => (a - b) * (a + b),
];

const MATRIX_OPS: { name: string; f: (a: number, b: number) => number }[] = [
  { name: 'a×b', f: (a, b) => a * b },
  { name: 'a+b', f: (a, b) => a + b },
  { name: 'a×b−a', f: (a, b) => a * b - a },
  { name: 'a+2b', f: (a, b) => a + 2 * b },
  { name: 'a²+b', f: (a, b) => a * a + b },
  { name: '2a+b', f: (a, b) => 2 * a + b },
  { name: 'a×b+1', f: (a, b) => a * b + 1 },
  { name: '(a+b)×2', f: (a, b) => (a + b) * 2 },
];

/** Rows (2,3,6), (4,5,20), (3,7,?) */
export function matrix(rng: Rng, level: Level): GenOut {
  const ops = MATRIX_OPS.slice(0, at(level, [2, 3, 4, 5, 6, 7, 8]));
  const hi = level >= 8 ? 14 : 9;
  for (;;) {
    const op = rng.pick(ops);
    const rows = [0, 1, 2].map(() => [rng.int(2, hi), rng.int(2, hi)]);
    const answer = op.f(rows[2][0], rows[2][1]);
    // every op in the full library that fits rows 1-2 must agree on row 3
    const fits = [...MATRIX_CHECK, ...MATRIX_OPS.map((o) => o.f)].filter((f) => rows.slice(0, 2).every(([a, b]) => f(a, b) === op.f(a, b)));
    if (!fits.every((f) => f(rows[2][0], rows[2][1]) === answer)) continue;
    const cells = rows.map(([a, b], i) => [String(a), String(b), i < 2 ? String(op.f(a, b)) : '?']);
    return {
      stage: {
        text: 'In every row, the 3rd number is made from the 1st and 2nd by the same rule. Find the rule from rows 1 and 2, then apply it to row 3.',
        table: { head: ['1st', '2nd', '3rd'], rows: cells },
      },
      parts: [{ ui: 'numeric', q: 'What number replaces the ? in row 3?' }],
      estSec: 30 + level * 4, key: { parts: [{ t: 'num', a: answer }] },
    };
  }
}

// ---------- Logic grid ----------
/** A, B, C each use a different language… Who uses what? (exactly one solution, proven by brute force) */
export function miniGrid(rng: Rng, level: Level): GenOut {
  const n = level <= 4 ? 3 : 4;
  const nCats = level <= 2 || level === 5 || level === 6 ? 1 : 2;
  const people = rng.sample(PEOPLE, n);
  const catVals = [rng.sample(LANGS, n), rng.sample(rng.pick([DRINKS, CITIES_WORK]), n)].slice(0, nCats);
  const catVerb = (c: number, v: string) => (c === 0 ? `uses ${v}` : DRINKS.includes(v) ? `drinks ${v}` : `works in ${v}`);
  const sol = catVals.map(() => rng.shuffle([...Array(n).keys()]));
  // candidate true clues
  const cands: GridClue[] = [];
  for (let c = 0; c < nCats; c++) for (let p = 0; p < n; p++) for (let v = 0; v < n; v++) {
    if (sol[c][p] === v) cands.push({ k: 'is', p, c, v }); else cands.push({ k: 'not', p, c, v });
  }
  if (nCats === 2) for (let v1 = 0; v1 < n; v1++) for (let v2 = 0; v2 < n; v2++) {
    const p = sol[0].indexOf(v1);
    cands.push(sol[1][p] === v2 ? { k: 'link', c1: 0, v1, c2: 1, v2 } : { k: 'notlink', c1: 0, v1, c2: 1, v2 });
  }
  const weight = (c: GridClue) => (c.k === 'is' ? 0.4 : c.k === 'link' ? 0.8 : 1.2);
  // prefer harder clue types, with seeded jitter (decorate-sort keeps the comparator consistent)
  const pool = cands.map((c) => ({ c, w: weight(c) + rng.next() * 0.9 })).sort((x, y) => y.w - x.w).map((x) => x.c);
  let clues: GridClue[] = [];
  for (const c of pool) {
    clues.push(c);
    if (gridSolutions(n, nCats, clues).length === 1) break;
  }
  // drop redundant clues
  for (let i = clues.length - 1; i >= 0; i--) {
    const trial = clues.filter((_, j) => j !== i);
    if (gridSolutions(n, nCats, trial).length === 1) clues = trial;
  }
  const text = (c: GridClue) => {
    switch (c.k) {
      case 'is': return `${people[c.p]} ${catVerb(c.c, catVals[c.c][c.v])}.`;
      case 'not': return `${people[c.p]} doesn't ${catVerb(c.c, catVals[c.c][c.v]).replace(/^(\w+)s /, '$1 ')}.`;
      case 'link': return `The ${catVals[0][c.v1]} user ${catVerb(1, catVals[1][c.v2])}.`;
      case 'notlink': return `The ${catVals[0][c.v1]} user doesn't ${catVerb(1, catVals[1][c.v2]).replace(/^(\w+)s /, '$1 ')}.`;
    }
  };
  const intro = `${people.join(', ')} each use a different language (${catVals[0].join(', ')})` +
    (nCats === 2 ? ` and each ${DRINKS.includes(catVals[1][0]) ? 'drinks something different' : 'works in a different city'} (${catVals[1].join(', ')}).` : '.');
  const parts: Part[] = [];
  const keys: PartKey[] = [];
  const askPeople = rng.sample([...Array(n).keys()], nCats === 2 ? 2 : 2);
  askPeople.forEach((p, i) => {
    const c = nCats === 2 ? i : 0;
    parts.push({ ui: 'choice', q: c === 0 ? `What does ${people[p]} use?` : `${people[p]}: which ${DRINKS.includes(catVals[1][0]) ? 'drink' : 'city'}?`, options: catVals[c].slice() });
    keys.push({ t: 'one', a: sol[c][p] });
  });
  return {
    stage: { text: `${intro}\n${clues.map(text).join('\n')}` },
    parts, estSec: 45 + level * 10, key: { parts: keys },
  };
}

// ---------- Truth-tellers and liars ----------
export function knightsKnaves(rng: Rng, level: Level): GenOut {
  const n = level <= 3 ? 2 : level <= 8 ? 3 : 4;
  const names = rng.sample(PEOPLE, n);
  const others = (i: number) => [...Array(n).keys()].filter((j) => j !== i);
  const make = (by: number): KStatement => {
    const o = rng.pick(others(by));
    return rng.pick<KStatement>([
      { k: 'liar', who: o }, { k: 'truthful', who: o }, { k: 'bothLiars', a: by, b: o },
      { k: 'same', a: by, b: o }, { k: 'different', a: by, b: o },
      { k: 'atLeastOneLiar', among: [...Array(n).keys()] },
      { k: 'exactlyOneTruthful', among: [...Array(n).keys()] },
    ]);
  };
  const say = (s: KStatement) => {
    switch (s.k) {
      case 'liar': return `"${names[s.who]} is a liar."`;
      case 'truthful': return `"${names[s.who]} tells the truth."`;
      case 'bothLiars': return `"${names[s.b]} and I are both liars."`;
      case 'same': return `"${names[s.b]} and I are the same type."`;
      case 'different': return `"${names[s.b]} and I are different types."`;
      case 'atLeastOneLiar': return `"At least one of us is a liar."`;
      case 'exactlyOneTruthful': return `"Exactly one of us tells the truth."`;
    }
  };
  for (;;) {
    const speakers = level <= 2 ? [0] : level <= 3 ? [0, 1] : rng.sample([...Array(n).keys()], Math.min(n, level <= 6 ? 2 : level <= 8 ? 3 : 4));
    const said = speakers.map((by) => ({ by, s: make(by) }));
    const sols = knightSolutions(n, said);
    if (sols.length !== 1) continue;
    const w = sols[0];
    const lines = said.map(({ by, s }) => `${names[by]} says: ${say(s)}`);
    return {
      stage: { text: `Each person always tells the truth or always lies.\n${lines.join('\n')}` },
      parts: names.map((nm) => ({ ui: 'choice', q: `${nm} is a…`, options: ['Truth-teller', 'Liar'] } as Part)),
      estSec: 40 + level * 9, key: { parts: w.map((t) => ({ t: 'one' as const, a: t ? 0 : 1 })) },
    };
  }
}

// ---------- Four cards (Wason selection) ----------
export function fourCards(rng: Rng, level: Level): GenOut {
  const templates = [
    () => {
      const vowel = rng.pick(['A', 'E', 'I', 'O', 'U']), cons = rng.pick(['K', 'T', 'M', 'R', 'S']);
      const even = String(rng.pick([2, 4, 6, 8])), odd = String(rng.pick([3, 5, 7, 9]));
      return { rule: 'If a card has a vowel on one side, it has an even number on the other.', p: vowel, notP: cons, q: even, notQ: odd, side: 'Each card has a letter on one side and a number on the other.' };
    },
    () => ({ rule: 'If a person is drinking beer, they must be over 18.', p: 'Beer', notP: 'Cola', q: String(rng.int(25, 60)), notQ: String(rng.int(13, 16)), side: 'Each card shows a drink on one side and an age on the other.' }),
    () => {
      const hi = String(rng.int(51, 99)), lo = String(rng.int(10, 49));
      return { rule: 'If an invoice is over £50, it has a manager stamp on the back.', p: `£${hi}`, notP: `£${lo}`, q: 'Stamped', notQ: 'No stamp', side: 'Each card shows an invoice amount on one side and stamp status on the other.' };
    },
    () => ({ rule: 'If a ticket is marked FIRST CLASS, it costs more than $100.', p: 'FIRST CLASS', notP: 'ECONOMY', q: `$${rng.int(120, 300)}`, notQ: `$${rng.int(20, 90)}`, side: 'Each card shows the class on one side and the price on the other.' }),
    () => ({ rule: 'If a deploy happens on Friday, it has a rollback plan.', p: 'Friday', notP: 'Tuesday', q: 'Has plan', notQ: 'No plan', side: 'Each card shows the deploy day on one side and the rollback status on the other.' }),
  ];
  const t = rng.pick(templates.slice(0, level <= 2 ? 1 : templates.length))();
  const cards = rng.shuffle([t.p, t.notP, t.q, t.notQ]);
  return {
    stage: { text: `${t.side}\nRule: "${t.rule}"` },
    parts: [{ ui: 'multi', q: 'Which cards must you turn over to test the rule? Turn only those needed.', options: cards }],
    estSec: 40, key: { parts: [{ t: 'set', a: [cards.indexOf(t.p), cards.indexOf(t.notQ)].sort((a, b) => a - b) }] },
  };
}

// ---------- Digit cipher ----------
export function digitCipher(rng: Rng, level: Level): GenOut {
  // Build from a digit assignment so a solution always exists; then prove it is the only one.
  const maxLetters = level <= 4 ? 4 : level <= 7 ? 5 : 6;
  for (let attempt = 0; attempt < 200; attempt++) {
    const pool = rng.shuffle(['A', 'B', 'C', 'D', 'E', 'F']);
    const digits = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const nTermLetters = level <= 4 ? 2 : 3;
    const asg = new Map<string, number>(pool.slice(0, nTermLetters).map((l, i) => [l, digits[i]]));
    const termLetters = [...asg.keys()];
    const nTerms = level >= 8 ? 3 : rng.int(2, 3);
    const terms: string[] = [];
    for (let i = 0; i < nTerms; i++) {
      const w = rng.pick(termLetters.filter((l) => asg.get(l) !== 0)) + rng.pick(termLetters);
      terms.push(w);
    }
    const val = (w: string) => [...w].reduce((v, ch) => v * 10 + asg.get(ch)!, 0);
    const sum = terms.reduce((t, w) => t + val(w), 0);
    if (sum < 100 || sum > 999) continue;
    // spell the total, adding new letters for unused digits
    let ok = true, total = '';
    let next = nTermLetters;
    for (const d of String(sum)) {
      let letter = [...asg.entries()].find(([, v]) => v === Number(d))?.[0];
      if (!letter) {
        if (next >= Math.min(pool.length, maxLetters)) { ok = false; break; }
        letter = pool[next++]; asg.set(letter, Number(d));
      }
      total += letter;
    }
    if (!ok) continue;
    const sols = cryptSolutions(terms, total, 2);
    if (sols.length !== 1) continue;
    return {
      stage: { text: `Each letter stands for a different digit (no leading zeros).\n${terms.join(' + ')} = ${total}` },
      parts: [{ ui: 'numeric', q: `What number is ${total}?` }],
      estSec: 60 + level * 8, key: { parts: [{ t: 'num', a: sum }] },
    };
  }
  // fallback known puzzle (unique: 11 + 99 + 88 = 198)
  return {
    stage: { text: 'Each letter stands for a different digit (no leading zeros).\nAA + BB + CC = ABC' },
    parts: [{ ui: 'numeric', q: 'What number is ABC?' }], estSec: 75, key: { parts: [{ t: 'num', a: 198 }] },
  };
}

// ---------- Code trace ----------
export function codeTrace(rng: Rng, level: Level): GenOut {
  const kind = rng.int(0, level >= 8 ? 4 : level >= 5 ? 3 : 1);
  let code = '', answer = 0;
  if (kind === 0) {
    const x0 = rng.int(0, 3), p = rng.int(2, 3), n = at(level, [3, 3, 4, 4, 4, 5, 5, 6, 6, 7]);
    let x = x0; for (let i = 1; i <= n; i++) x = p * x + i;
    code = `x = ${x0}\nfor i = 1 to ${n}:\n    x = ${p}·x + i\nprint x`; answer = x;
  } else if (kind === 1) {
    const n = rng.int(5, 8 + Math.ceil(level / 2)), k = rng.int(1, level >= 6 ? 7 : 4);
    let s = 0; for (let i = 1; i <= n; i++) { if (i % 2 === 0) s += i; else s -= k; }
    code = `s = 0\nfor i = 1 to ${n}:\n    if i is even: s = s + i\n    else: s = s − ${k}\nprint s`; answer = s;
  } else if (kind === 2) {
    let x = rng.int(1, 3), y = rng.int(1, 4); const n = rng.int(4, 6);
    const x0 = x, y0 = y;
    for (let i = 0; i < n; i++) [x, y] = [y, x + y];
    code = `x = ${x0}; y = ${y0}\nrepeat ${n} times:\n    x, y = y, x + y\nprint x`; answer = x;
  } else if (kind === 3) {
    const x0 = rng.pick(level >= 8 ? [9, 12, 14, 15, 18, 22, 25] : [6, 7, 9, 12, 14, 18]);
    let x = x0, c = 0; while (x !== 1) { x = x % 2 === 0 ? x / 2 : 3 * x + 1; c++; }
    code = `x = ${x0}; count = 0\nwhile x ≠ 1:\n    if x is even: x = x / 2\n    else: x = 3·x + 1\n    count = count + 1\nprint count`; answer = c;
  } else {
    // nested loop: only some (i, j) pairs count
    const n = rng.int(4, 6), m = rng.pick([2, 3]);
    let s = 0;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= i; j++) if ((i + j) % m === 0) s += j;
    code = `s = 0\nfor i = 1 to ${n}:\n    for j = 1 to i:\n        if (i + j) is a multiple of ${m}: s = s + j\nprint s`; answer = s;
  }
  return {
    stage: { text: code },
    parts: [{ ui: 'numeric', q: 'What is printed?' }],
    estSec: 40 + level * 8, key: { parts: [{ t: 'num', a: answer }] },
  };
}

// ---------- Fewest weighings ----------
export function fewestWeighings(rng: Rng, level: Level): GenOut {
  if (level >= 5 && rng.chance(0.5)) {
    const k = rng.int(2, 4);
    return {
      stage: { text: `Coins look identical; exactly one is heavier. You have a two-pan balance and ${k} weighings.` },
      parts: [{ ui: 'numeric', q: 'What is the largest number of coins you can always solve?' }],
      estSec: 45, key: { parts: [{ t: 'num', a: 3 ** k }] },
    };
  }
  const coins = rng.int(4, at(level, [12, 12, 27, 27, 60, 60, 90, 90, 200, 250]));
  return {
    stage: { text: `${coins} coins look identical; exactly one is heavier. You have a two-pan balance.` },
    parts: [{ ui: 'numeric', q: 'Minimum weighings that guarantee finding it?' }],
    estSec: 40, key: { parts: [{ t: 'num', a: minWeighings(coins) }] },
  };
}
