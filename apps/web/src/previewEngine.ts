// DEV ONLY helper for preview.tsx: brings in the full engine (generators) for local runs.
import {
  composeDaily as compose, makeBrief, scoreBlock, scoredMaxOf, sessionTotals,
  type BlockKeys, type BlockPublic, type BlockSummary, type ItemResponse, type Mode,
} from '@engine/index.ts';

const cfg = { quizUtcTime: '14:30', startWindowMin: 60, graceMin: 5, launchDate: '2026-11-02' };
export const composeDaily = (date: string) => compose({ date, seed: `preview/${date}/${Math.random()}`, cfg, curated: [] });

export const finishLocal = {
  score: (b: BlockPublic, k: BlockKeys, r: Record<string, ItemResponse>) => scoreBlock(b, k, r),
  finish: async (mode: Mode, blocks: BlockPublic[], sums: BlockSummary[], _s: number | null, _m: number | null, endedEarly: boolean) => {
    const totals = sessionTotals(mode, scoredMaxOf(blocks), sums);
    return { brief: makeBrief(totals, sums, [], {}), norm: totals.norm, flagged: totals.flagged, endedEarly };
  },
};
