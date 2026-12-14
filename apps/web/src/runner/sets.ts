// Walks a block in the browser: fixed items first, then each problem set on the adaptive ladder.
// The next set item is built here from the set's seed at the ladder's level, so there is no
// network wait between items. The server rebuilds and rescores every item and checks the levels.
import type { BlockPublic, ItemKey, ItemResponse, PublicItem } from '@engine/types.ts';
import { buildSetItem, itemOk } from '@engine/sets.ts';
import { startLadder, stepLadder, type LadderState } from '@engine/ladder.ts';
import type { Start } from '../api.ts';

export type Trend = 'up' | 'down' | 'same' | null;

export interface Cur {
  item: PublicItem;
  /** Index into block.items for fixed items. */
  fixed?: number;
  /** Problem-set position, the ladder before this item, and the item's key (kept in memory only). */
  set?: { idx: number; pos: number; ladder: LadderState; key: ItemKey; trend: Trend };
}

const DEFAULT_START = 4;

function setCur(block: BlockPublic, idx: number, pos: number, ladder: LadderState, trend: Trend): Cur {
  const spec = block.sets![idx];
  const b = buildSetItem(spec, pos, ladder.d);
  return { item: b.item, set: { idx, pos, ladder, key: b.key, trend } };
}

function firstSet(block: BlockPublic, start: Start): Cur | null {
  const spec = block.sets?.[0];
  if (!spec) return null;
  return setCur(block, 0, 0, startLadder(start.ladderStart?.[spec.id] ?? DEFAULT_START, start.ladderCap ?? 10), null);
}

/** Whether a block has anything to play. */
export const hasPlay = (block: BlockPublic) => block.items.length > 0 || (block.sets?.length ?? 0) > 0;

export function firstCur(block: BlockPublic, start: Start): Cur | null {
  if (block.items.length) return { item: block.items[0], fixed: 0 };
  return firstSet(block, start);
}

/** The item after `cur`, given its response; null when the block is finished. */
export function nextCur(block: BlockPublic, start: Start, cur: Cur, resp: ItemResponse): Cur | null {
  if (cur.fixed !== undefined) {
    if (cur.fixed + 1 < block.items.length) return { item: block.items[cur.fixed + 1], fixed: cur.fixed + 1 };
    return firstSet(block, start);
  }
  const s = cur.set!;
  const after = stepLadder(s.ladder, itemOk(cur.item, s.key, resp));
  const spec = block.sets![s.idx];
  if (s.pos + 1 < spec.maxItems) {
    const trend: Trend = after.d > s.ladder.d ? 'up' : after.d < s.ladder.d ? 'down' : 'same';
    return setCur(block, s.idx, s.pos + 1, after, trend);
  }
  const nextSpec = block.sets![s.idx + 1];
  if (!nextSpec) return null;
  return setCur(block, s.idx + 1, 0, startLadder(start.ladderStart?.[nextSpec.id] ?? DEFAULT_START, start.ladderCap ?? 10), null);
}

/** The response as sent: set items carry the level they were played at. */
export const withLevel = (cur: Cur, r: ItemResponse): ItemResponse => (cur.set ? { ...r, lv: cur.item.level } : r);
