// Core types shared by the engine, the server functions and the web client.
// The engine is pure TypeScript with no runtime dependencies so it runs in
// Deno (Edge Functions), Node (tests, tools) and the browser (types only).

export type SystemId =
  | 'reflex' | 'attention' | 'multitask' | 'wm' | 'control' | 'reasoning'
  | 'number' | 'ltm' | 'spatial' | 'language' | 'judgment';

export const SYSTEMS: { id: SystemId; name: string }[] = [
  { id: 'reflex', name: 'Reflex and perception' },
  { id: 'attention', name: 'Attention and focus' },
  { id: 'multitask', name: 'Multitasking' },
  { id: 'wm', name: 'Working memory' },
  { id: 'control', name: 'Control and flexibility' },
  { id: 'reasoning', name: 'Reasoning' },
  { id: 'number', name: 'Number sense' },
  { id: 'ltm', name: 'Long-term memory' },
  { id: 'spatial', name: 'Spatial' },
  { id: 'language', name: 'Language' },
  { id: 'judgment', name: 'Judgment' },
];

export type Level = 1 | 2 | 3 | 4;
export type Tier = 'A' | 'B' | 'C';
export type Phase = 'S3' | 'S2' | 'S1' | 'S0' | 'close';
export type Mode = 20 | 30;
export type SessionType = 'A' | 'B' | 'C';

export type BlockKind =
  | 'ignite' | 'engage' | 'dual' | 'fade' | 'deep' | 'planning' | 'calibration'
  | 'endurance' | 'due' | 'setup' | 'review' | 'close';

/** Styled token for conflict displays (size conflict, coloured arrows…). */
export interface Token { t: string; size?: 's' | 'm' | 'l'; color?: 'blue' | 'red' | 'green' | 'amber' | 'grey' }

export type PartUI =
  | 'choice' | 'multi' | 'numeric' | 'order' | 'tag'
  | 'direction' | 'wait' | 'stream' | 'recall' | 'sort';

export interface DirectionStim {
  tokens: Token[];
  frame?: 'red' | 'none';
  /** Stop-signal trial: a border appears after a client-adapted delay; withhold. */
  stop?: boolean;
  dirs: ('L' | 'R' | 'U' | 'D')[];
}

export interface WaitStim {
  /** Colour events in ms from trial start. Respond only on green. */
  events: { at: number; color: 'amber' | 'green' }[];
  durationMs: number;
}

export interface StreamStim { symbols: string[]; stepMs: number; rule: string }

export interface SortStim {
  /** Cards described as attribute tuples; piles are reference cards. */
  cards: { color: string; shape: string; count: number }[];
  piles: { color: string; shape: string; count: number }[];
}

export interface Part {
  ui: PartUI;
  q: string;
  tokens?: Token[];
  options?: string[];
  segments?: string[];
  tags?: string[];
  unit?: string;
  inputs?: number;
  confidence?: boolean;
  windowMs?: number;
  direction?: DirectionStim;
  wait?: WaitStim;
  stream?: StreamStim;
  sort?: SortStim;
}

export interface GraphSpec { nodes: string[]; edges: [number, number][]; note: string }
export interface GlanceSpec { centre: 'car' | 'truck'; pos: number; displayMs: number }

export interface Stage {
  text?: string;
  /** Lines revealed one at a time, each for stepMs, then hidden. */
  lines?: string[];
  stepMs?: number;
  /** Study content hidden after this many ms (or on "continue" if hideOnContinue). */
  studyMs?: number;
  hideOnContinue?: boolean;
  graph?: GraphSpec;
  glance?: GlanceSpec;
  source?: string;
}

export interface PublicItem {
  id: string;
  game: GameId;
  system: SystemId;
  level: Level;
  title: string;
  stage?: Stage;
  parts: Part[];
  /** Interrupt task shown after `at` stage lines (interrupt and resume). */
  interrupt?: { at: number; part: Part };
  estSec: number;
  /** Only present in unscored or feedback-driven blocks (Ignite, silent rule). */
  clientKey?: ItemKey;
}

export type PartKey =
  | { t: 'one'; a: number; alt?: number[] }
  | { t: 'set'; a: number[] }
  | { t: 'num'; a: number; tol?: number; lo?: number; hi?: number }
  | { t: 'order'; a: number[] }
  | { t: 'tags'; a: number[] }
  | { t: 'dir'; a: 'L' | 'R' | 'U' | 'D' | null }
  | { t: 'wait'; goAt: number | null; windowMs: number }
  | { t: 'stream'; targets: number[] }
  | { t: 'words'; a: string[] }
  | { t: 'sort'; a: number[] };

export interface ItemKey { parts: PartKey[]; interrupt?: PartKey }

/** Reference used to schedule a new version of an item later (error vault, delayed recall). */
export interface ItemRef { game: GameId; level: Level; seed?: string; curatedId?: string }

export interface GeneratedItem { item: PublicItem; key: ItemKey; ref: ItemRef }

export interface ItemResponse {
  /** One value per part. choice: index; multi: index[]; numeric: number; order: index[];
   *  tag: tag index per segment; direction: 'L'|'R'|'U'|'D'|null; wait: rt ms | null;
   *  stream: press indices; recall: string[]; sort: pile index per card. */
  v: unknown[];
  iv?: unknown;
  /** Response time for the interrupt part. */
  irt?: number | null;
  rt?: (number | null)[];
  conf?: (number | null)[];
}

export interface BlockPublic {
  idx: number;
  kind: BlockKind;
  phase: Phase;
  minutes: number;
  scored: boolean;
  title: string;
  intro: string;
  items: PublicItem[];
}

export interface BlockKeys { idx: number; keys: Record<string, ItemKey>; refs: Record<string, ItemRef> }

export interface SessionPublic { mode: Mode; type: SessionType; blocks: BlockPublic[] }
export interface SessionKeys { mode: Mode; blocks: BlockKeys[] }

export interface DailyQuiz {
  date: string;
  type: SessionType;
  rotationWeek: 0 | 1 | 2 | 3 | 4; // 0 = global calm baseline weeks
  public: Record<Mode, SessionPublic>;
  keys: Record<Mode, SessionKeys>;
  curatedUsed: string[];
  systems: SystemId[];
}

export type GameId = string;

export interface GameDef {
  id: GameId;
  name: string;
  system: SystemId;
  tier: Tier;
  type: 'iso' | 'comp';
  /** Block kinds this game may appear in. */
  fits: BlockKind[];
  /** Signature (surprise) compound game. */
  signature?: boolean;
  /** Feedback needs the key on the client (unscored or per-move feedback). */
  clientKey?: boolean;
  /** Trials per round when used as a fast game run. */
  run?: number;
  /** Requires sound; excluded from scored sets. */
  needsSound?: boolean;
  generate: (rng: import('./rng.ts').Rng, level: Level) => GenOut;
}

/** What a generator returns; the composer adds id, game, system, title and ref. */
export interface GenOut {
  stage?: Stage;
  parts: Part[];
  interrupt?: { at: number; part: Part };
  estSec: number;
  key: ItemKey;
}

/** Curated content as authored in /content (keys inline). */
export interface CuratedPart extends Part { key: PartKey }
export interface CuratedItem {
  id: string;
  game: GameId;
  system: SystemId;
  tier: Tier;
  level: Level;
  title: string;
  stage?: Stage;
  parts: CuratedPart[];
  estSec: number;
  source: string;
  licence: string;
}

export interface AppConfig {
  quizUtcTime: string; // "HH:MM"
  startWindowMin: number;
  graceMin: number;
  launchDate: string; // YYYY-MM-DD
}
