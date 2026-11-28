// Game catalogue: metadata from CLAUDE.md (system, tier, iso/comp) plus where each game may run.
import type { BlockKind, GameDef, GameId, SystemId, Tier } from './types.ts';
import * as F from './generators/fast.ts';
import * as M from './generators/memory.ts';
import * as R from './generators/reasoning.ts';
import * as N from './generators/numeric.ts';

const S0_THINK: BlockKind[] = ['deep', 'planning', 'endurance', 'due'];

export const GAMES: GameDef[] = [
  // Reflex and perception
  { id: 'choice-tap', name: 'Choice tap', system: 'reflex', tier: 'A', type: 'iso', fits: ['ignite'], clientKey: true, run: 30, generate: F.choiceTap },
  { id: 'stop-signal', name: 'Stop signal', system: 'control', tier: 'B', type: 'iso', fits: ['ignite'], clientKey: true, run: 30, generate: F.stopSignal },
  { id: 'wait-for-it', name: 'Wait for it', system: 'reflex', tier: 'B', type: 'iso', fits: ['ignite'], clientKey: true, run: 14, generate: F.waitForIt },
  { id: 'peripheral-glance', name: 'Peripheral glance', system: 'reflex', tier: 'A', type: 'comp', fits: ['ignite', 'engage'], run: 10, generate: F.peripheralGlance },
  // Snap control
  { id: 'flankers', name: 'Flankers', system: 'control', tier: 'B', type: 'iso', fits: ['ignite', 'engage'], run: 24, generate: F.flankers },
  { id: 'reverse-command', name: 'Reverse command', system: 'control', tier: 'B', type: 'iso', fits: ['ignite', 'engage'], run: 24, generate: F.reverseCommand },
  { id: 'count-conflict', name: 'Count conflict', system: 'control', tier: 'B', type: 'iso', fits: ['ignite', 'engage'], run: 16, generate: F.countConflict },
  { id: 'size-conflict', name: 'Size conflict', system: 'control', tier: 'C', type: 'iso', fits: ['ignite', 'engage'], run: 16, generate: F.sizeConflict },
  { id: 'go-nogo-maths', name: 'Go / no-go maths', system: 'control', tier: 'B', type: 'comp', fits: ['engage', 'calibration'], run: 3, generate: F.goNoGoMaths },
  { id: 'signalled-switch', name: 'Signalled switch', system: 'control', tier: 'A', type: 'iso', fits: ['ignite', 'engage'], run: 16, generate: F.signalledSwitch },
  // Attention
  { id: 'rare-target', name: 'Rare target', system: 'attention', tier: 'B', type: 'iso', fits: ['endurance'], run: 1, generate: F.rareTarget },
  // Multitasking
  { id: 'interrupt-resume', name: 'Interrupt and resume', system: 'multitask', tier: 'A', type: 'comp', fits: ['dual', 'engage'], signature: true, run: 2, generate: M.interruptResume },
  { id: 'inbox-under-load', name: 'Inbox under load', system: 'multitask', tier: 'A', type: 'comp', fits: ['dual', 'engage'], run: 2, generate: M.inboxUnderLoad },
  // Working memory
  { id: 'register-machine', name: 'Register machine', system: 'wm', tier: 'A', type: 'comp', fits: ['engage', 'dual', 'due'], run: 2, generate: M.registerMachine },
  { id: 'latest-in-category', name: 'Latest in category', system: 'wm', tier: 'B', type: 'comp', fits: ['engage', 'due'], run: 2, generate: M.latestInCategory },
  { id: 'backward-span', name: 'Backward span', system: 'wm', tier: 'C', type: 'iso', fits: ['engage', 'due'], run: 3, generate: M.backwardSpan },
  // Control and flexibility
  { id: 'silent-rule', name: 'Silent detective', system: 'control', tier: 'A', type: 'comp', fits: ['engage'], signature: true, clientKey: true, run: 1, generate: M.silentRule },
  { id: 'alternating-chain', name: 'Alternating chain', system: 'control', tier: 'C', type: 'iso', fits: ['engage', 'due', 'endurance'], run: 2, generate: M.alternatingChain },
  // Long-term memory
  { id: 'memory-heist', name: 'Memory heist', system: 'ltm', tier: 'A', type: 'comp', fits: ['deep'], signature: true, run: 1, generate: M.memoryHeist },
  // Reasoning
  { id: 'number-series', name: 'Number series', system: 'reasoning', tier: 'B', type: 'iso', fits: ['engage', 'calibration', ...S0_THINK], run: 2, generate: R.numberSeries },
  { id: 'matrix', name: 'Matrix', system: 'reasoning', tier: 'B', type: 'iso', fits: ['engage', ...S0_THINK], run: 2, generate: R.matrix },
  { id: 'mini-grid', name: 'Mini grid', system: 'reasoning', tier: 'A', type: 'comp', fits: ['engage', 'planning', 'endurance', 'deep'], run: 1, generate: R.miniGrid },
  { id: 'knights-knaves', name: 'Truth-tellers and liars', system: 'reasoning', tier: 'B', type: 'comp', fits: ['engage', 'calibration', 'endurance', 'deep'], run: 1, generate: R.knightsKnaves },
  { id: 'four-cards', name: 'Four cards', system: 'reasoning', tier: 'A', type: 'iso', fits: ['engage', 'calibration', 'endurance'], run: 1, generate: R.fourCards },
  { id: 'digit-cipher', name: 'Digit cipher', system: 'reasoning', tier: 'B', type: 'comp', fits: ['endurance', 'deep', 'planning'], run: 1, generate: R.digitCipher },
  { id: 'code-trace', name: 'Code trace', system: 'reasoning', tier: 'A', type: 'comp', fits: ['engage', 'planning', 'endurance', 'deep'], run: 1, generate: R.codeTrace },
  { id: 'fewest-weighings', name: 'Fewest weighings', system: 'reasoning', tier: 'B', type: 'iso', fits: ['engage', 'planning', 'endurance'], run: 1, generate: R.fewestWeighings },
  // Number sense
  { id: 'structure-shortcut', name: 'Structure shortcut', system: 'number', tier: 'B', type: 'iso', fits: ['engage', 'due', 'endurance'], run: 2, generate: N.structureShortcut },
  { id: 'calendar-jump', name: 'Calendar jump', system: 'number', tier: 'C', type: 'iso', fits: ['engage', 'due', 'endurance'], run: 2, generate: N.calendarJump },
  { id: 'cycle-finder', name: 'Cycle finder', system: 'number', tier: 'B', type: 'iso', fits: ['engage', 'endurance'], run: 1, generate: N.cycleFinder },
  { id: 'dashboard-liar', name: 'Dashboard liar', system: 'number', tier: 'A', type: 'comp', fits: ['engage', 'calibration', 'planning', 'endurance'], signature: true, run: 2, generate: N.dashboardLiar },
  { id: 'base-rate', name: 'Base-rate trap', system: 'number', tier: 'A', type: 'comp', fits: ['engage', 'calibration', 'endurance'], run: 1, generate: N.baseRate },
  // Judgment
  { id: 'expected-value', name: 'Expected value', system: 'judgment', tier: 'A', type: 'comp', fits: ['engage', 'planning', 'calibration'], run: 1, generate: N.expectedValue },
  // Spatial
  { id: 'mind-walk', name: 'Mind walk', system: 'spatial', tier: 'B', type: 'comp', fits: ['engage', 'planning', 'endurance', 'due'], run: 2, generate: N.mindWalk },
  { id: 'fold-punch', name: 'Fold and punch', system: 'spatial', tier: 'C', type: 'iso', fits: ['engage', 'endurance'], run: 2, generate: N.foldAndPunch },
  { id: 'blackout-map', name: 'Blackout engineer', system: 'spatial', tier: 'A', type: 'comp', fits: ['engage', 'deep'], signature: true, run: 1, generate: N.blackoutMap },
];

export const GAME_BY_ID: Record<GameId, GameDef> = Object.fromEntries(GAMES.map((g) => [g.id, g]));

/** Curated (authored) game types. Content lives in /content and the `items` table. */
export interface CuratedGameMeta { id: GameId; name: string; system: SystemId; tier: Tier; fits: BlockKind[] }
export const CURATED_GAMES: CuratedGameMeta[] = [
  { id: 'wiki-recall', name: 'Wiki recall', system: 'ltm', tier: 'A', fits: ['deep'] },
  { id: 'teach-back', name: 'Teach-back', system: 'language', tier: 'A', fits: ['deep'] },
  { id: 'argument-map', name: 'Argument map', system: 'language', tier: 'A', fits: ['deep', 'endurance'] },
  { id: 'incident-detective', name: 'Incident detective', system: 'reasoning', tier: 'A', fits: ['deep', 'endurance'] },
  { id: 'study-judge', name: 'Study judge', system: 'judgment', tier: 'A', fits: ['deep', 'planning', 'endurance'] },
  { id: 'proof-rebuild', name: 'Proof rebuild', system: 'reasoning', tier: 'B', fits: ['deep', 'endurance'] },
  { id: 'design-limits', name: 'Design under limits', system: 'judgment', tier: 'B', fits: ['deep', 'planning'] },
  { id: 'question-maker', name: 'Question maker', system: 'language', tier: 'B', fits: ['deep'] },
  { id: 'fermi-dossier', name: 'Fermi dossier', system: 'number', tier: 'B', fits: ['deep', 'planning', 'endurance'] },
  { id: 'precise-compression', name: 'Precise compression', system: 'language', tier: 'C', fits: ['deep', 'endurance'] },
  { id: 'sunk-cost', name: 'Sunk-cost trap', system: 'judgment', tier: 'B', fits: ['planning', 'deep'] },
  { id: 'pre-mortem', name: 'Pre-mortem', system: 'judgment', tier: 'A', fits: ['planning', 'deep'] },
  { id: 'buy-the-clue', name: 'Buy the clue', system: 'judgment', tier: 'A', fits: ['planning', 'calibration'] },
  { id: 'invariant', name: 'Invariant', system: 'reasoning', tier: 'A', fits: ['deep', 'planning', 'endurance'] },
];
export const CURATED_BY_ID: Record<GameId, CuratedGameMeta> = Object.fromEntries(CURATED_GAMES.map((g) => [g.id, g]));

export const TIER_WEIGHT: Record<Tier, number> = { A: 3, B: 2, C: 1 };

/** Four-week rotation focus (CLAUDE.md §7). Focus games get extra turns; core skills stay. */
export const ROTATION: Record<1 | 2 | 3 | 4, { fast: GameId[]; engage: GameId[]; deep: GameId[] }> = {
  1: { fast: ['choice-tap', 'wait-for-it'], engage: ['interrupt-resume', 'register-machine'], deep: ['teach-back', 'memory-heist'] },
  2: { fast: ['flankers', 'count-conflict'], engage: ['silent-rule', 'blackout-map'], deep: ['argument-map', 'study-judge'] },
  3: { fast: ['peripheral-glance', 'stop-signal'], engage: ['inbox-under-load', 'dashboard-liar'], deep: ['incident-detective', 'proof-rebuild'] },
  4: { fast: [], engage: ['expected-value', 'base-rate'], deep: ['design-limits', 'fermi-dossier'] },
};
