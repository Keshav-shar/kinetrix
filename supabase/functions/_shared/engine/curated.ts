// Curated (authored) items: validation and conversion into public item + key.
import type { CuratedItem, GenOut, Part, PartKey } from './types.ts';
import { CURATED_BY_ID } from './registry.ts';
import type { Rng } from './rng.ts';

export const LONG_TEXT_WORDS = 150;
export const wordCount = (s?: string) => (s ? s.trim().split(/\s+/).filter(Boolean).length : 0);
export const stageWords = (it: { stage?: { text?: string; lines?: string[] } }) =>
  wordCount(it.stage?.text) + (it.stage?.lines ?? []).reduce((n, l) => n + wordCount(l), 0);

/** Split keys out; with an rng, shuffle options and segments (remapping keys) so position never gives the answer away. */
export function curatedToGen(c: CuratedItem, rng?: Rng): GenOut {
  const parts: Part[] = [];
  const keys: PartKey[] = [];
  for (const { key, ...p } of c.parts) {
    const part: Part = { ...p };
    let k: PartKey = key;
    if (rng && part.options && (k.t === 'one' || k.t === 'set')) {
      const perm = rng.shuffle([...part.options.keys()]); // perm[new] = old
      const inv = new Map(perm.map((old, nw) => [old, nw]));
      part.options = perm.map((i) => p.options![i]);
      k = k.t === 'one'
        ? { ...k, a: inv.get(k.a)!, ...(k.alt ? { alt: k.alt.map((x) => inv.get(x)!) } : {}) }
        : { t: 'set', a: k.a.map((x) => inv.get(x)!).sort((x, y) => x - y) };
    }
    if (rng && part.segments && (k.t === 'order' || k.t === 'tags')) {
      const perm = rng.shuffle([...part.segments.keys()]);
      const inv = new Map(perm.map((old, nw) => [old, nw]));
      part.segments = perm.map((i) => p.segments![i]);
      k = k.t === 'order' ? { t: 'order', a: k.a.map((x) => inv.get(x)!) } : { t: 'tags', a: perm.map((old) => (key as { a: number[] }).a[old]) };
    }
    parts.push(part); keys.push(k);
  }
  return { stage: c.stage, parts, estSec: c.estSec, key: { parts: keys } };
}

const isIdx = (n: unknown, len: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < len;

/** Returns a list of problems; empty means valid. */
export function validateCurated(c: CuratedItem): string[] {
  const e: string[] = [];
  const meta = CURATED_BY_ID[c.game];
  if (!c.id || !/^[a-z0-9-]+$/.test(c.id)) e.push('id must be kebab-case');
  if (!meta) e.push(`unknown game ${c.game}`);
  else {
    if (meta.system !== c.system) e.push(`system should be ${meta.system}`);
  }
  if (![1, 2, 3, 4].includes(c.level)) e.push('level must be 1-4');
  if (!c.title) e.push('title missing');
  if (!c.source) e.push('source missing');
  if (!c.licence) e.push('licence missing');
  if (!(c.estSec >= 30 && c.estSec <= 900)) e.push('estSec must be 30-900');
  if (!c.parts?.length) e.push('no parts');
  c.parts?.forEach((p, i) => {
    const at = `part ${i}`;
    if (!p.q) e.push(`${at}: question missing`);
    const k = p.key;
    if (!k) { e.push(`${at}: key missing`); return; }
    const opts = p.options ?? [];
    if (opts.length && new Set(opts.map((o) => o.trim().toLowerCase())).size !== opts.length) e.push(`${at}: duplicate options`);
    switch (p.ui) {
      case 'choice':
        if (k.t !== 'one') e.push(`${at}: choice needs key one`);
        else if (!isIdx(k.a, opts.length)) e.push(`${at}: answer index out of range`);
        if (opts.length < 2) e.push(`${at}: needs >= 2 options`);
        break;
      case 'multi':
        if (k.t !== 'set') e.push(`${at}: multi needs key set`);
        else if (!k.a.every((x) => isIdx(x, opts.length))) e.push(`${at}: set index out of range`);
        if (opts.length < 3) e.push(`${at}: needs >= 3 options`);
        break;
      case 'numeric':
        if (k.t !== 'num') e.push(`${at}: numeric needs key num`);
        else if ((k.lo === undefined) !== (k.hi === undefined) || (k.lo !== undefined && k.lo > k.hi!)) e.push(`${at}: bad range`);
        break;
      case 'order': {
        const n = p.segments?.length ?? 0;
        if (k.t !== 'order') e.push(`${at}: order needs key order`);
        else if (k.a.length !== n || new Set(k.a).size !== n || !k.a.every((x) => isIdx(x, n))) e.push(`${at}: order key must be a permutation of segments`);
        if (n < 3) e.push(`${at}: needs >= 3 segments`);
        break;
      }
      case 'tag': {
        const n = p.segments?.length ?? 0, nt = p.tags?.length ?? 0;
        if (k.t !== 'tags') e.push(`${at}: tag needs key tags`);
        else if (k.a.length !== n || !k.a.every((x) => isIdx(x, nt))) e.push(`${at}: tags key must give a tag per segment`);
        if (nt < 2) e.push(`${at}: needs >= 2 tags`);
        break;
      }
      case 'recall':
        if (k.t !== 'words' || !k.a.length) e.push(`${at}: recall needs key words`);
        break;
      default:
        e.push(`${at}: ui ${p.ui} not allowed in curated items`);
    }
  });
  return e;
}
