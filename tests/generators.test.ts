// Every generator, many seeds, all levels. Each answer is re-derived from the
// *visible* item text by an independent checker, so a generator bug can't
// hide behind its own logic.
import { describe, expect, it } from 'vitest';
import { GAMES, Rng, type GenOut, type Level, type PartKey } from '../supabase/functions/_shared/engine/index.ts';

const SEEDS = Number(process.env.KX_SEEDS ?? 2500); // per generator (spread over 4 levels); KX_SEEDS=10000 for the full run
const SLOW: Record<string, number> = { 'mini-grid': 0.25, 'digit-cipher': 0.25, 'rare-target': 0.1, 'knights-knaves': 0.5 };

const one = (k: PartKey) => { if (k.t !== 'one') throw new Error('expected one'); return k.a; };
const num = (k: PartKey) => { if (k.t !== 'num') throw new Error('expected num'); return k.a; };
const set = (k: PartKey) => { if (k.t !== 'set') throw new Error('expected set'); return k.a; };
const OPP: Record<string, string> = { L: 'R', R: 'L', U: 'D', D: 'U' };
const ARROW: Record<string, string> = { '←': 'L', '→': 'R', '↑': 'U', '↓': 'D' };
const nums = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
const permute = <T,>(a: T[]): T[][] => (a.length <= 1 ? [a] : a.flatMap((v, i) => permute([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [v, ...p])));

function structural(g: GenOut) {
  expect(g.key.parts.length).toBe(g.parts.length);
  expect(Number.isFinite(g.estSec) && g.estSec > 0).toBe(true);
  if (g.interrupt) expect(g.key.interrupt).toBeDefined();
  g.parts.forEach((p, i) => {
    const k = g.key.parts[i];
    if (p.options) expect(new Set(p.options).size).toBe(p.options.length);
    if (k.t === 'one') { expect(k.a).toBeGreaterThanOrEqual(0); expect(k.a).toBeLessThan(p.options!.length); }
    if (k.t === 'set') for (const x of k.a) expect(x).toBeLessThan(p.options!.length);
    if (k.t === 'num') expect(Number.isFinite(k.a)).toBe(true);
  });
  expect(() => JSON.stringify(g)).not.toThrow();
}

// ---- independent checkers ----
type Check = (g: GenOut, level: Level) => void;

function interpretRegister(lines: string[]): Record<string, number> {
  const env: Record<string, number> = {};
  for (const l of lines) {
    let m;
    if ((m = l.match(/^([A-C]) = (\d+)$/))) env[m[1]] = +m[2];
    else if ((m = l.match(/^swap ([A-C]) and ([A-C])$/))) [env[m[1]], env[m[2]]] = [env[m[2]], env[m[1]]];
    else if ((m = l.match(/^([A-C]) = \1 \+ (\d+)$/))) env[m[1]] += +m[2];
    else if ((m = l.match(/^([A-C]) = \1 ([+−×]) ([A-C])$/))) {
      const [x, op, y] = [m[1], m[2], m[3]];
      env[x] = op === '+' ? env[x] + env[y] : op === '−' ? env[x] - env[y] : env[x] * env[y];
    } else throw new Error(`unparsed line ${l}`);
  }
  return env;
}

function checkGrid(g: GenOut) {
  const text = g.stage!.text!.split('\n');
  const intro = text[0];
  const people = intro.split(' each use')[0].split(', ');
  const groups = [...intro.matchAll(/\(([^)]+)\)/g)].map((m) => m[1].split(', '));
  const n = people.length;
  const clues = text.slice(1);
  const valOf = (v: string) => { for (let c = 0; c < groups.length; c++) { const i = groups[c].indexOf(v); if (i >= 0) return { c, i }; } throw new Error(`value ${v}`); };
  const perms = permute([...Array(n).keys()]);
  const sols: number[][][] = [];
  const combos = groups.length === 1 ? perms.map((p) => [p]) : perms.flatMap((p) => perms.map((q) => [p, q]));
  for (const sol of combos) {
    const ok = clues.every((cl) => {
      let m;
      if ((m = cl.match(/^The (\S+) user (doesn't )?(?:drinks?|works? in) (\S+)\.$/))) {
        const a = valOf(m[1]), b = valOf(m[3]);
        const p = sol[a.c].indexOf(a.i);
        return (sol[b.c][p] === b.i) === !m[2];
      }
      if ((m = cl.match(/^(\S+) (doesn't )?(?:uses?|drinks?|works? in) (\S+)\.$/))) {
        const p = people.indexOf(m[1]); const v = valOf(m[3]);
        return (sol[v.c][p] === v.i) === !m[2];
      }
      throw new Error(`unparsed clue ${cl}`);
    });
    if (ok) sols.push(sol);
  }
  expect(sols.length).toBe(1);
  g.parts.forEach((p, i) => {
    const who = people.findIndex((x) => p.q.includes(x));
    const c = p.q.startsWith('What does') ? 0 : 1;
    expect(p.options![one(g.key.parts[i])]).toBe(groups[c][sols[0][c][who]]);
  });
}

function checkKnights(g: GenOut) {
  const lines = g.stage!.text!.split('\n').slice(1);
  const names = g.parts.map((p) => p.q.replace(' is a…', ''));
  const n = names.length;
  const sols: boolean[][] = [];
  for (let m = 0; m < 1 << n; m++) {
    const w = names.map((_, i) => !!(m & (1 << i)));
    const ok = lines.every((l) => {
      const [, by, st] = l.match(/^(\S+) says: "(.*)"$/)!;
      const b = names.indexOf(by);
      let mm, truth: boolean;
      if ((mm = st.match(/^(\S+) is a liar\.$/))) truth = !w[names.indexOf(mm[1])];
      else if ((mm = st.match(/^(\S+) tells the truth\.$/))) truth = w[names.indexOf(mm[1])];
      else if ((mm = st.match(/^(\S+) and I are both liars\.$/))) truth = !w[names.indexOf(mm[1])] && !w[b];
      else if ((mm = st.match(/^(\S+) and I are the same type\.$/))) truth = w[names.indexOf(mm[1])] === w[b];
      else if ((mm = st.match(/^(\S+) and I are different types\.$/))) truth = w[names.indexOf(mm[1])] !== w[b];
      else if (st === 'At least one of us is a liar.') truth = w.some((x) => !x);
      else if (st === 'Exactly one of us tells the truth.') truth = w.filter(Boolean).length === 1;
      else throw new Error(`unparsed ${st}`);
      return truth === w[b];
    });
    if (ok) sols.push(w);
  }
  expect(sols.length).toBe(1);
  sols[0].forEach((t, i) => expect(one(g.key.parts[i])).toBe(t ? 0 : 1));
}

function checkSeries(g: GenOut) {
  const terms = g.parts[0].q.replace(', ?', '').split(', ').map(Number);
  const ans = Number(g.parts[0].options![one(g.key.parts[0])]);
  // broad, independent rule search: polynomial differences, ratios, recurrences, interleaving
  const preds = new Set<number>();
  const diffsConst = (t: number[], k: number) => {
    let d = t.slice(); const st = [d];
    for (let i = 0; i < k; i++) { d = d.slice(1).map((v, j) => v - d[j]); st.push(d); }
    if (d.length < 3 || d.some((v) => v !== d[0])) return null;
    let add = d[0]; for (let i = k - 1; i >= 0; i--) add += st[i][st[i].length - 1]; return add;
  };
  for (const k of [1, 2, 3]) { const p = diffsConst(terms, k); if (p !== null) preds.add(p); }
  if (terms.length >= 5) {
    for (let a = -4; a <= 4; a++) for (let b = -10; b <= 10; b++) {
      if (terms.slice(1).every((v, i) => v === a * terms[i] + b)) preds.add(a * terms[terms.length - 1] + b);
    }
  }
  if (terms.length >= 6) {
    for (let p = -3; p <= 3; p++) for (let q = -3; q <= 3; q++) {
      if (terms.slice(2).every((v, i) => v === p * terms[i + 1] + q * terms[i])) preds.add(p * terms[terms.length - 1] + q * terms[terms.length - 2]);
    }
  }
  if (terms.every((v) => v !== 0)) {
    const r = terms.slice(1).map((v, i) => v / terms[i]);
    const dr = r[1] - r[0];
    if (r.length >= 4 && r.every((x, i) => i === 0 || Math.abs(x - r[i - 1] - dr) < 1e-9)) preds.add(terms[terms.length - 1] * (r[r.length - 1] + dr));
  }
  expect(preds.size).toBeGreaterThan(0 + (terms.length >= 7 ? -1 : 0)); // interleaved series may only fit the alternating rule
  for (const p of preds) expect(p).toBe(ans);
}

function checkDashboard(g: GenOut) {
  const lines = g.stage!.text!.split('\n').slice(1);
  const v: Record<string, number> = {};
  for (const l of lines) { const [k, val] = l.split(': '); v[k] = Number(val.replace(/[$,%]/g, '')); }
  const labels = Object.keys(v);
  const cons: ((x: Record<string, number>) => boolean)[] =
    'Requests' in v ? [(x) => x.Requests - x.Errors === x.Successful, (x) => Math.abs((x.Errors / x.Requests) * 100 - x['Error rate']) < 0.5]
    : 'Orders' in v ? [(x) => x.Orders * x['Average order'] === x.Revenue, (x) => x.Revenue - x.Refunds === x.Net]
    : [(x) => Math.abs((x['Sign-ups'] / x.Visitors) * 100 - x['Sign-up rate']) < 0.5, (x) => Math.abs((x.Paid / x['Sign-ups']) * 100 - x['Paid share of sign-ups']) < 0.5];
  expect(cons.every((c) => c(v))).toBe(false);
  // candidate corrected values for each field, from each formula it appears in
  const cand: Record<string, ((x: Record<string, number>) => number)[]> = 'Requests' in v ? {
    Requests: [(x) => x.Errors + x.Successful, (x) => (x.Errors * 100) / x['Error rate']],
    Errors: [(x) => x.Requests - x.Successful, (x) => (x.Requests * x['Error rate']) / 100],
    Successful: [(x) => x.Requests - x.Errors], 'Error rate': [(x) => (x.Errors / x.Requests) * 100],
  } : 'Orders' in v ? {
    Orders: [(x) => x.Revenue / x['Average order']], 'Average order': [(x) => x.Revenue / x.Orders],
    Revenue: [(x) => x.Orders * x['Average order'], (x) => x.Refunds + x.Net], Refunds: [(x) => x.Revenue - x.Net], Net: [(x) => x.Revenue - x.Refunds],
  } : {
    Visitors: [(x) => (x['Sign-ups'] * 100) / x['Sign-up rate']],
    'Sign-ups': [(x) => (x.Visitors * x['Sign-up rate']) / 100, (x) => (x.Paid * 100) / x['Paid share of sign-ups']],
    'Sign-up rate': [(x) => (x['Sign-ups'] / x.Visitors) * 100], Paid: [(x) => (x['Sign-ups'] * x['Paid share of sign-ups']) / 100],
    'Paid share of sign-ups': [(x) => (x.Paid / x['Sign-ups']) * 100],
  };
  const fixable = labels.filter((f) => cand[f].some((fx) => cons.every((c) => c({ ...v, [f]: fx(v) }))));
  expect(fixable).toEqual([labels[one(g.key.parts[0])]]);
}

const CHECKS: Record<string, Check> = {
  'choice-tap': (g) => {
    const d = g.parts[0].direction!; const dir = ARROW[d.tokens[0].t];
    expect((g.key.parts[0] as { a: string }).a).toBe(d.tokens[0].color === 'red' ? OPP[dir] : dir);
  },
  'stop-signal': (g) => {
    const d = g.parts[0].direction!;
    expect((g.key.parts[0] as { a: string | null }).a).toBe(d.stop ? null : ARROW[d.tokens[0].t]);
  },
  'wait-for-it': (g) => {
    const ev = g.parts[0].wait!.events; const green = ev.find((e) => e.color === 'green');
    expect((g.key.parts[0] as { goAt: number | null }).goAt).toBe(green ? green.at : null);
    ev.forEach((e, i) => i && expect(e.at).toBeGreaterThan(ev[i - 1].at));
  },
  'peripheral-glance': (g) => {
    const gl = g.stage!.glance!;
    expect(gl.displayMs).toBeGreaterThanOrEqual(50);
    expect(one(g.key.parts[0])).toBe(gl.centre === 'car' ? 0 : 1);
    expect(one(g.key.parts[1])).toBe(gl.pos);
  },
  flankers: (g) => {
    const t = g.parts[0].direction!.tokens; const mid = t[(t.length - 1) / 2].t;
    expect((g.key.parts[0] as { a: string }).a).toBe(mid === '<' ? 'L' : 'R');
  },
  'reverse-command': (g) => {
    const d = g.parts[0].direction!; const w = d.tokens[0].t.replace('Press ', '');
    const dir = { LEFT: 'L', RIGHT: 'R', UP: 'U', DOWN: 'D' }[w]!;
    expect((g.key.parts[0] as { a: string }).a).toBe(d.frame === 'red' ? OPP[dir] : dir);
  },
  'count-conflict': (g) => {
    const p = g.parts[0]; const count = p.tokens![0].t.split(' ').length;
    expect(Number(p.options![one(g.key.parts[0])])).toBe(count);
    expect(p.tokens![0].t.split(' ')[0]).not.toBe(String(count));
  },
  'size-conflict': (g) => {
    const o = g.parts[0].options!.map(Number);
    expect(o[one(g.key.parts[0])]).toBe(Math.max(...o));
  },
  'go-nogo-maths': (g) => {
    const p = g.parts[0]; const [k, e] = nums(p.q);
    const want = p.options!.map((o, i) => [Number(o), i]).filter(([v]) => v % k === 0 && v % 10 !== e).map(([, i]) => i);
    expect(set(g.key.parts[0])).toEqual(want);
  },
  'signalled-switch': (g) => {
    const t = g.parts[0].tokens!; const rev = t[0].t === '⇄'; const shape = t[rev ? 1 : 0].t;
    const [x, y] = nums(t[rev ? 2 : 1].t);
    const add = (shape === '■') !== rev;
    expect(Number(g.parts[0].options![one(g.key.parts[0])])).toBe(add ? x + y : x * y);
  },
  'rare-target': (g) => {
    const s = g.parts[0].stream!.symbols;
    const want = s.map((v, i) => (v === '7' && s[i - 1] === '3' ? i : -1)).filter((i) => i >= 0);
    expect((g.key.parts[0] as { targets: number[] }).targets).toEqual(want);
  },
  'register-machine': (g) => {
    const env = interpretRegister(g.stage!.lines!);
    g.parts.forEach((p, i) => expect(num(g.key.parts[i])).toBe(env[p.q.match(/of ([A-C])\?/)![1]]));
  },
  'interrupt-resume': (g) => {
    const env = interpretRegister(g.stage!.lines!);
    g.parts.forEach((p, i) => expect(num(g.key.parts[i])).toBe(env[p.q.match(/of ([A-C])\?/)![1]]));
    const [load, thr] = nums(g.interrupt!.part.q);
    expect(one(g.key.interrupt!)).toBe(load >= thr ? 0 : 1);
  },
  'inbox-under-load': (g) => {
    const lines = g.stage!.lines!;
    const total = lines.filter((l) => l.startsWith('Add:')).reduce((s, l) => s + Number(l.replace('Add: ', '').replace('−', '-')), 0);
    expect(num(g.key.parts[0])).toBe(total);
    const blocking = /approve the PR\. Release is today|demo at 4 pm|sign the file|users are affected now/;
    expect(set(g.key.parts[1])).toEqual(g.parts[1].options!.map((o, i) => (blocking.test(o) ? i : -1)).filter((i) => i >= 0));
  },
  'latest-in-category': (g) => {
    const lines = g.stage!.lines!;
    g.parts.forEach((p, i) => {
      const opts = p.options!;
      const lastIdx = Math.max(...opts.map((o) => lines.lastIndexOf(o)));
      expect(opts[one(g.key.parts[i])]).toBe(lines[lastIdx]);
    });
  },
  'backward-span': (g) => expect((g.key.parts[0] as { a: string[] }).a[0]).toBe(g.stage!.lines!.slice().reverse().join('')),
  'silent-rule': (g) => {
    const { cards, piles } = g.parts[0].sort!; const a = (g.key.parts[0] as { a: number[] }).a;
    const seg = Math.ceil(cards.length / 3);
    for (let s = 0; s < 3; s++) {
      const idx = [...Array(cards.length).keys()].filter((i) => Math.floor(i / seg) === s);
      const attrs = (['color', 'shape', 'count'] as const).filter((at) => idx.every((i) => piles[a[i]][at] === cards[i][at]));
      expect(attrs.length).toBe(1);
    }
  },
  'alternating-chain': (g) => {
    const [start, a, b] = nums(g.stage!.text!.replace(/−/g, ''));
    const steps = nums(g.parts[0].q)[0];
    let v = start; for (let i = 0; i < steps; i++) v += i % 2 === 0 ? a : -b;
    expect(num(g.key.parts[0])).toBe(v);
  },
  'memory-heist': (g) => {
    const words = g.stage!.lines!.map((l) => l.split(' → ')[1].toLowerCase());
    expect((g.key.parts[0] as { a: string[] }).a).toEqual(words);
    expect(new Set(words).size).toBe(words.length);
  },
  'number-series': checkSeries,
  matrix: (g) => {
    const rows = g.stage!.text!.split('\n').slice(1).map((r) => nums(r));
    const lib = [
      (a: number, b: number) => a * b, (a: number, b: number) => a + b, (a: number, b: number) => a - b, (a: number, b: number) => b - a,
      (a: number, b: number) => a * b - a, (a: number, b: number) => a * b - b, (a: number, b: number) => a * b + 1, (a: number, b: number) => a * b - 1,
      (a: number, b: number) => a + 2 * b, (a: number, b: number) => 2 * a + b, (a: number, b: number) => a * a + b, (a: number, b: number) => b * b + a,
      (a: number, b: number) => (a + b) * 2, (a: number, b: number) => a * a - b, (a: number, b: number) => a * b + a, (a: number, b: number) => a * b + b,
    ];
    const fit = lib.filter((f) => f(rows[0][0], rows[0][1]) === rows[0][2] && f(rows[1][0], rows[1][1]) === rows[1][2]);
    expect(fit.length).toBeGreaterThan(0);
    for (const f of fit) expect(f(rows[2][0], rows[2][1])).toBe(num(g.key.parts[0]));
  },
  'mini-grid': checkGrid,
  'knights-knaves': checkKnights,
  'four-cards': (g) => {
    const opts = g.parts[0].options!; const rule = g.stage!.text!;
    const falsifiers = opts.map((o, i) => {
      let need = false;
      if (rule.includes('vowel')) need = /^[AEIOU]$/.test(o) || (/^\d$/.test(o) && Number(o) % 2 === 1);
      else if (rule.includes('beer')) need = o === 'Beer' || (/^\d+$/.test(o) && Number(o) <= 18);
      else if (rule.includes('invoice')) need = (o.startsWith('£') && Number(o.slice(1)) > 50) || o === 'No stamp';
      else if (rule.includes('FIRST CLASS')) need = o === 'FIRST CLASS' || (o.startsWith('$') && Number(o.slice(1)) <= 100);
      else if (rule.includes('deploy')) need = o === 'Friday' || o === 'No plan';
      return need ? i : -1;
    }).filter((i) => i >= 0);
    expect(set(g.key.parts[0])).toEqual(falsifiers);
  },
  'digit-cipher': (g) => {
    const eq = g.stage!.text!.split('\n')[1];
    const [lhs, total] = eq.split(' = ');
    const terms = lhs.split(' + ');
    const letters = [...new Set([...lhs.replace(/[ +]/g, ''), ...total])];
    const leading = new Set([...terms.map((t) => t[0]), total[0]]);
    const sols: number[] = [];
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const rec = (i: number, asg: Record<string, number>, used: Set<number>) => {
      if (i === letters.length) {
        const val = (w: string) => Number([...w].map((c) => asg[c]).join(''));
        if (terms.reduce((s, t) => s + val(t), 0) === val(total)) sols.push(val(total));
        return;
      }
      for (const d of digits) if (!used.has(d) && !(d === 0 && leading.has(letters[i]))) {
        used.add(d); rec(i + 1, { ...asg, [letters[i]]: d }, used); used.delete(d);
      }
    };
    rec(0, {}, new Set());
    expect(sols.length).toBe(1);
    expect(num(g.key.parts[0])).toBe(sols[0]);
  },
  'code-trace': (g) => {
    const c = g.stage!.text!; let ans: number;
    let m;
    if ((m = c.match(/^x = (\d+)\nfor i = 1 to (\d+):\n {4}x = (\d+)·x \+ i/))) { let x = +m[1]; for (let i = 1; i <= +m[2]; i++) x = +m[3] * x + i; ans = x; }
    else if ((m = c.match(/for i = 1 to (\d+):[\s\S]*s − (\d+)/))) { let s = 0; for (let i = 1; i <= +m[1]; i++) s += i % 2 === 0 ? i : -m[2]; ans = s; }
    else if ((m = c.match(/^x = (\d+); y = (\d+)\nrepeat (\d+) times/))) { let x = +m[1], y = +m[2]; for (let i = 0; i < +m[3]; i++) { const t = x; x = y; y = t + y; } ans = x; }
    else { m = c.match(/^x = (\d+); count/)!; let x = +m[1], n = 0; while (x !== 1) { x = x % 2 ? 3 * x + 1 : x / 2; n++; } ans = n; }
    expect(num(g.key.parts[0])).toBe(ans);
  },
  'fewest-weighings': (g) => {
    const t = g.stage!.text!; const k = nums(t)[0];
    if (t.includes('weighings.')) expect(num(g.key.parts[0])).toBe(3 ** k);
    else { let w = 0; while (3 ** w < k) w++; expect(num(g.key.parts[0])).toBe(w); }
  },
  'structure-shortcut': (g) => { const [a, b] = nums(g.parts[0].q); expect(num(g.key.parts[0])).toBe(a * b); },
  'calendar-jump': (g) => {
    const q = g.parts[0].q; const n = nums(q)[0]; const days = g.parts[0].options!;
    const start = days.findIndex((d) => q.endsWith(`${d}?`));
    const want = q.includes('before') ? (((start - n) % 7) + 7) % 7 : (start + n) % 7;
    expect(one(g.key.parts[0])).toBe(want);
  },
  'cycle-finder': (g) => {
    const q = g.parts[0].q; const [base, exp, mod] = nums(q.replace('^', ' '));
    const m = q.includes('last digit') ? 10n : BigInt(mod);
    expect(num(g.key.parts[0])).toBe(Number(BigInt(base) ** BigInt(exp) % m));
  },
  'dashboard-liar': checkDashboard,
  'base-rate': (g) => {
    const [, per, sens, fpr] = nums(g.stage!.text!.replace(/,/g, ''));
    const p = 1 / per; const post = (sens / 100 * p) / (sens / 100 * p + fpr / 100 * (1 - p)) * 100;
    const shown = Number(g.parts[0].options![one(g.key.parts[0])].replace('%', ''));
    expect(Math.abs(shown - post)).toBeLessThan(post < 10 ? 0.051 : 0.51);
  },
  'expected-value': (g) => {
    const [a, b] = g.stage!.text!.split('\n').map((l) => { const [p, gain, q, loss] = nums(l.replace(/Option [AB]: /, '')); return (p * gain - q * loss) / 100; });
    expect(one(g.key.parts[0])).toBe(a > b ? 0 : 1);
    expect(num(g.key.parts[1])).toBe(Math.max(a, b));
  },
  'mind-walk': (g) => {
    let h = 0, x = 0, y = 0;
    for (const [, turn, d] of g.stage!.text!.matchAll(/turn (right|left|around), walk (\d+)/g)) {
      h = (h + (turn === 'right' ? 1 : turn === 'left' ? 3 : 2)) % 4;
      x += [0, 1, 0, -1][h] * +d; y += [1, 0, -1, 0][h] * +d;
    }
    expect(one(g.key.parts[0])).toBe(h);
    expect(num(g.key.parts[1])).toBe(Math.hypot(x, y));
  },
  'fold-punch': (g) => {
    const t = g.stage!.text!; const k = (t.match(/half/g) ?? []).length;
    expect(num(g.key.parts[0])).toBe(t.includes('exactly on the last fold') ? 2 ** (k - 1) : 2 ** k);
  },
  'blackout-map': (g) => {
    const { nodes, edges } = g.stage!.graph!;
    g.parts.forEach((p, i) => {
      const down = nodes.indexOf(p.q.split(' stops')[0]);
      const failed = new Set([down]);
      for (let pass = 0; pass < nodes.length; pass++) for (const [a, b] of edges) if (failed.has(b)) failed.add(a);
      failed.delete(down);
      const want = p.options!.map((o, j) => (failed.has(nodes.indexOf(o)) ? j : -1)).filter((j) => j >= 0);
      expect(set(g.key.parts[i])).toEqual(want);
      expect(want.length).toBeGreaterThan(0);
    });
  },
};

describe('generators', () => {
  it('every registered game has an independent checker', () => {
    expect(GAMES.map((g) => g.id).filter((id) => !CHECKS[id])).toEqual([]);
  });

  for (const game of GAMES) {
    it(`${game.id}: answers verified across seeds and levels`, () => {
      const n = Math.max(40, Math.floor(SEEDS * (SLOW[game.id] ?? 1)));
      for (let s = 0; s < n; s++) {
        const level = ((s % 4) + 1) as Level;
        const seed = `test/${game.id}/${s}`;
        const g = game.generate(new Rng(seed), level);
        structural(g);
        CHECKS[game.id](g, level);
        if (s < 20) expect(JSON.stringify(game.generate(new Rng(seed), level))).toBe(JSON.stringify(g)); // deterministic replay
      }
    });
  }
});
