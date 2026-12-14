// Problem sets: building a set's items (browser and server build the same item from the
// same seed, position and level) and replaying a played set on the server.
import type { BlockKeys, BlockPublic, ItemKey, ItemRef, ItemResponse, Level, PublicItem, SetSpec } from './types.ts';
import { Rng } from './rng.ts';
import { GAME_BY_ID } from './registry.ts';
import { itemLimitSec } from './composer.ts';
import { scoreItem } from './scoring.ts';
import { measuredLevel, OK_ACC, startLadder, stepLadder, type LadderState } from './ladder.ts';
import { clampLevel } from './scale.ts';

export const setItemId = (set: SetSpec, pos: number) => `${set.id}.${pos}`;
export const setItemSeed = (set: SetSpec, pos: number, level: Level) => `${set.seed}/${pos}/${level}`;

/** The item at `pos` of a set, built at `level`. Deterministic: the server rebuilds it to score. */
export function buildSetItem(set: SetSpec, pos: number, level: Level): { item: PublicItem; key: ItemKey; ref: ItemRef } {
  const g = GAME_BY_ID[set.game];
  const d = clampLevel(level);
  const seed = setItemSeed(set, pos, d);
  const out = g.generate(new Rng(seed), d);
  const item: PublicItem = {
    id: setItemId(set, pos), game: g.id, system: g.system, level: d, title: g.name,
    stage: out.stage, parts: out.parts, interrupt: out.interrupt, interrupts: out.interrupts, estSec: out.estSec,
  };
  if (set.timed) { const l = itemLimitSec(item); if (l) item.limitSec = l; }
  if (set.feedback || g.clientKey) item.clientKey = out.key;
  return { item, key: out.key, ref: { game: g.id, level: d, seed, scale: 10 } };
}

/** Whether an answer counts as solved for the ladder. */
export function itemOk(item: PublicItem, key: ItemKey, resp: ItemResponse | undefined): boolean {
  return scoreItem(item, key, resp).acc >= OK_ACC;
}

export interface SetOutcome {
  setId: string;
  game: string;
  start: number;
  /** Highest level reached (played). */
  peak: number;
  /** Level the next set of this game should start near (null: nothing solved). */
  measured: number | null;
  played: number;
}

export interface ReplayResult {
  /** The block with the played set items appended to its fixed items, and matching keys. */
  block: BlockPublic;
  keys: BlockKeys;
  outcomes: SetOutcome[];
  /** A submitted level didn't follow the ladder. */
  mismatch: boolean;
}

/**
 * Rebuilds every played set item from the responses, in order, checking each submitted level
 * against the ladder (from the set's start level). Stops a set at its first missing position.
 */
export function replaySets(
  block: BlockPublic, keys: BlockKeys, responses: Record<string, ItemResponse>,
  startOf: (set: SetSpec) => number, cap: number,
): ReplayResult {
  const items = block.items.slice();
  const k: BlockKeys = { idx: keys.idx, keys: { ...keys.keys }, refs: { ...keys.refs } };
  const outcomes: SetOutcome[] = [];
  let mismatch = false;
  for (const set of block.sets ?? []) {
    if (!GAME_BY_ID[set.game]) continue;
    let st: LadderState = startLadder(startOf(set), cap);
    const start = st.d;
    let peak = 0, played = 0;
    for (let pos = 0; pos < set.maxItems; pos++) {
      const resp = responses[setItemId(set, pos)];
      if (!resp) break;
      if (resp.lv !== st.d) { mismatch = true; break; }
      const b = buildSetItem(set, pos, st.d);
      items.push(b.item); k.keys[b.item.id] = b.key; k.refs[b.item.id] = b.ref;
      peak = Math.max(peak, st.d); played++;
      st = stepLadder(st, itemOk(b.item, b.key, resp));
    }
    if (played) outcomes.push({ setId: set.id, game: set.game, start, peak, measured: measuredLevel(st), played });
  }
  return { block: { ...block, items }, keys: k, outcomes, mismatch };
}

/** Ids a block accepts responses for: fixed items and every possible set position. */
export function responseIds(block: BlockPublic): string[] {
  return [...block.items.map((it) => it.id), ...(block.sets ?? []).flatMap((s) => [...Array(s.maxItems).keys()].map((p) => setItemId(s, p)))];
}
