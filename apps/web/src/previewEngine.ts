// DEV ONLY helper for preview.tsx: brings in the full engine (generators) for local runs.
import {
  composeDaily as compose, fetchWikiPassage, GAME_BY_ID, Rng, type Level, type SessionPublic, type SessionKeys, makeBrief, replaySets, rewriteText, scoreBlock, scoredMaxOf, scoreRewrite, sessionTotals,
  type BlockKeys, type BlockPublic, type BlockSummary, type ItemResponse, type Mode, type WikiPassage,
} from '@engine/index.ts';

const cfg = { quizUtcTime: '14:30', startWindowMin: 60, graceMin: 5, launchDate: '2026-11-02' };
export const composeDaily = (date: string, wiki?: WikiPassage | null) =>
  compose({ date, seed: `preview/${date}/${Math.random()}`, cfg, curated: [], wiki });

/** Browser fetch of a random Wikipedia intro (CORS via origin=*; custom headers are dropped). */
export const previewWiki = () => fetchWikiPassage((url) => fetch(url), { origin: true });

/** Start level for every set in the preview (the server uses each player's working level). */
export const PREVIEW_START = 4;

export const finishLocal = {
  /** Same path as the server: rebuild set items from their seeds and check levels, then score. */
  score: (b: BlockPublic, k: BlockKeys, r: Record<string, ItemResponse>) => {
    const rep = replaySets(b, k, r, () => PREVIEW_START, 10);
    const s = scoreBlock(rep.block, rep.keys, r);
    if (rep.mismatch) { s.tampered = true; s.points = 0; }
    return s;
  },
  review: (b: BlockPublic, k: BlockKeys, r: Record<string, ItemResponse>) => b.items.flatMap((it) =>
    (k.keys[it.id]?.parts ?? []).flatMap((pk, i) => {
      if (pk.t !== 'rewrite') return [];
      const s = scoreRewrite(pk.text, rewriteText(r[it.id]?.v?.[i]));
      return [{ itemId: it.id, title: it.title, source: it.stage?.source ?? null, words: s.words, hit: s.hit, acc: Math.round(s.acc * 100) / 100 }];
    })),
  finish: async (mode: Mode, blocks: BlockPublic[], sums: BlockSummary[], _s: number | null, _m: number | null, endedEarly: boolean) => {
    const totals = sessionTotals(mode, scoredMaxOf(blocks, sums), sums);
    return { brief: makeBrief(totals, sums, [], {}), norm: totals.norm, flagged: totals.flagged, endedEarly };
  },
};

/**
 * ?game=<id>: one Engage block with that game at levels 1, 4, 7 and 10 (dev only), to check its screens.
 * ?game=<id>&ladder: one adaptive set of that game instead, to try the ladder.
 */
export function singleGame(id: string, ladder = false): { pub: SessionPublic; keys: SessionKeys } | null {
  const g = GAME_BY_ID[id];
  if (!g) return null;
  if (ladder) {
    const set = { id: '0.s0', game: g.id, seed: `single/${id}/${Math.random()}`, maxItems: 12, estSec: 60, timed: false, feedback: !!g.clientKey };
    return {
      pub: { mode: 20, type: 'A', blocks: [{ idx: 0, kind: 'engage', phase: 'S2', minutes: 20, scored: true, title: g.name, intro: `${g.name}: 12 items on the adaptive ladder from level ${PREVIEW_START}.`, items: [], sets: [set] }] },
      keys: { mode: 20, blocks: [{ idx: 0, keys: {}, refs: {} }] },
    };
  }
  const built = ([1, 4, 7, 10] as Level[]).map((level, i) => {
    const out = g.generate(new Rng(`single/${id}/${level}/${Math.random()}`), level);
    return { item: { id: `0.${i}`, game: g.id, system: g.system, level, title: g.name, stage: out.stage, parts: out.parts, interrupt: out.interrupt, interrupts: out.interrupts, estSec: out.estSec, ...(g.clientKey ? { clientKey: out.key } : {}) }, key: out.key };
  });
  return {
    pub: { mode: 20, type: 'A', blocks: [{ idx: 0, kind: 'engage', phase: 'S2', minutes: 20, scored: true, title: g.name, intro: `Preview of ${g.name} at levels 1, 4, 7 and 10.`, items: built.map((b) => b.item) }] },
    keys: { mode: 20, blocks: [{ idx: 0, keys: Object.fromEntries(built.map((b) => [b.item.id, b.key])), refs: {} }] },
  };
}
