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

/** Difficulty 1–10 (see scale.ts). */
export type Level = number;
export type Tier = 'A' | 'B' | 'C';
export type Phase = 'S3' | 'S2' | 'S1' | 'S0' | 'close';
export type Mode = 20 | 30;
export type SessionType = 'A' | 'B' | 'C';

export type BlockKind =
  | 'ignite' | 'engage' | 'dual' | 'fade' | 'deep' | 'planning' | 'compute'
  | 'endurance' | 'due' | 'setup' | 'review' | 'close';

/** Styled token for conflict displays (size conflict, coloured arrows…). */
export interface Token { t: string; size?: 's' | 'm' | 'l'; color?: 'blue' | 'red' | 'green' | 'amber' | 'grey' }

export type PartUI =
  | 'choice' | 'multi' | 'numeric' | 'order' | 'tag'
  | 'direction' | 'wait' | 'stream' | 'recall' | 'sort'
  | 'rewrite'
  | 'gridpick' | 'nback' | 'span' | 'ospan' | 'shapes' | 'dots' | 'track' | 'storm' | 'timers'
  | 'market' | 'explain' | 'eareye' | 'pause' | 'lanes';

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

/** Grid of short strings (needle search, change hunt). */
export interface GridSpec { cols: number; cells: string[] }
/** Polyomino as [col, row] cells. */
export type Shape = [number, number][];
/** Invented face for face-and-name (all features are small integers picked by the generator). */
export interface FaceSpec { skin: number; hair: number; style: number; eyes: number; brows: number; mouth: number; nose: number; glasses: boolean; beard: boolean }
export interface BarsSpec { title: string; labels: string[]; values: number[]; unit: string }

export interface NBackStim { items: string[]; back: number; stepMs: number }
export interface SpanStim { size: number; seq: number[]; stepMs: number; backward: boolean }
export interface OSpanStim { eqs: string[]; letters: string[]; letterMs: number }
/** Dot tracker: positions (0..1) of each dot at each keyframe; targets flash first. */
export interface DotsStim { frames: [number, number][][]; frameMs: number; targets: number[]; flashMs: number }
/** Track and judge: dot keyframes to follow, plus equations to judge while tracking. */
export interface TrackStim { frames: [number, number][]; frameMs: number; eqs: string[]; eqMs: number }
export interface StormStim { events: { at: number; x: number; y: number; color: 'blue' | 'red' | 'green'; n: number; ttl: number }[]; durMs: number }
export interface TimersStim { durs: number[]; totalMs: number; puzzles: { q: string; options: string[] }[] }
export interface MarketStim { budget: number; causes: string[]; clues: { label: string; cost: number; text: string }[] }
export interface ExplainStim { seconds: number }
export interface EarEyeStim { numbers: number[]; stepMs: number; shapes: ('circle' | 'square')[] }
/** Parallel lanes: updates to several hidden values arrive one at a time; probes pause the stream. */
export interface LanesStim {
  lanes: { name: string; kind: 'num' | 'str' | 'seq'; start: string }[];
  steps: { lane: number; text: string }[];
  stepMs: number;
  /** After step index `after` is shown, ask for the current value of `lane`. */
  probes: { after: number; lane: number }[];
  /** Earlier updates to put back in order (shuffled). */
  orderSegs: string[];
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
  windowMs?: number;
  direction?: DirectionStim;
  wait?: WaitStim;
  stream?: StreamStim;
  sort?: SortStim;
  /** rewrite: one input box per original sentence. */
  lines?: number;
  grid?: GridSpec;
  shapes?: Shape[];
  /** Reference shape shown above shape options (rotation). */
  target?: Shape;
  face?: FaceSpec;
  nback?: NBackStim;
  span?: SpanStim;
  ospan?: OSpanStim;
  dots?: DotsStim;
  track?: TrackStim;
  storm?: StormStim;
  timers?: TimersStim;
  market?: MarketStim;
  explain?: ExplainStim;
  eareye?: EarEyeStim;
  lanes?: LanesStim;
  /** pause: a paced reset of this many seconds (not scored). */
  pauseSec?: number;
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
  /** Small grid shown with the question (e.g. matrix rows); "?" cells are highlighted. */
  table?: { head: string[]; rows: string[][] };
  /** Grid shown during study (change hunt panel A), then a blank gap of gapMs. */
  grid?: GridSpec;
  gapMs?: number;
  faces?: { face: FaceSpec; name: string }[];
  bars?: BarsSpec;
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
  /** Several interrupts (mission control); each shown after `at` stage lines. */
  interrupts?: { at: number; part: Part }[];
  estSec: number;
  /** Per-item time limit (lively blocks only). On expiry unanswered parts count as misses. */
  limitSec?: number;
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
  | { t: 'sort'; a: number[] }
  /** Word-for-word rewrite of a hidden passage; scored by weighted word alignment. */
  | { t: 'rewrite'; text: string; /** Whole fetched passage (wiki recall), for rebuilding at another length. */ full?: string }
  /** Ordered answers (n-back answers, span cells); positional match. */
  | { t: 'seq'; a: (number | string)[] }
  | { t: 'ospan'; eq: boolean[]; letters: string[] }
  | { t: 'track'; truths: boolean[] }
  | { t: 'storm'; targets: number[] }
  | { t: 'timers'; answers: number[]; durs: number[]; totalMs: number }
  | { t: 'market'; a: number; useless: number }
  /** Idea checklist: each idea is a list of acceptable phrases. */
  | { t: 'ideas'; a: string[][] }
  | { t: 'eareye'; count: number; sorts: number[] }
  /** Parallel lanes: probe answers, final lane values (strings), chronological order of orderSegs. */
  | { t: 'lanes'; probes: string[]; finals: string[]; order: number[] }
  /** Not scored (paced reset, self-report). */
  | { t: 'none' };

export interface ItemKey { parts: PartKey[]; interrupt?: PartKey; interrupts?: PartKey[] }

/** Reference used to schedule a new version of an item later (error vault, delayed recall). */
export interface ItemRef { game: GameId; level: Level; seed?: string; curatedId?: string; /** 10 = level is on the 1–10 scale; absent = old 1–4 scale. */ scale?: 10 }

export interface GeneratedItem { item: PublicItem; key: ItemKey; ref: ItemRef }

export interface ItemResponse {
  /** One value per part. choice: index; multi: index[]; numeric: number; order: index[];
   *  tag: tag index per segment; direction: 'L'|'R'|'U'|'D'|null; wait: rt ms | null;
   *  stream: press indices; recall: string[]; sort: pile index per card. */
  v: unknown[];
  iv?: unknown;
  /** Answers to each of several interrupts. */
  ivs?: unknown[];
  irts?: (number | null)[];
  /** Response time for the interrupt part. */
  irt?: number | null;
  rt?: (number | null)[];
  /** Set items: the level the browser played this item at (replayed and checked on the server). */
  lv?: number;
}

export interface BlockPublic {
  idx: number;
  kind: BlockKind;
  phase: Phase;
  minutes: number;
  scored: boolean;
  title: string;
  intro: string;
  /** Fixed items (deep, curated, due). */
  items: PublicItem[];
  /** Adaptive problem sets: the browser builds each item from the set's seed at the ladder's level. */
  sets?: SetSpec[];
}

/** One problem set: a single game played item by item on the adaptive ladder. */
export interface SetSpec {
  /** Item ids are `${id}.${pos}`. */
  id: string;
  game: GameId;
  seed: string;
  maxItems: number;
  /** Estimated seconds per item at a mid level (for time budgets). */
  estSec: number;
  /** Per-item time limits apply (lively blocks). */
  timed?: boolean;
  /** Instant feedback after each item (Ignite). */
  feedback?: boolean;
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
  /** Calculation-heavy; weighted up in the rotation. */
  compute?: boolean;
  /** Kept for old review refs and preview, but no longer picked for sessions. */
  retired?: boolean;
  generate: (rng: import('./rng.ts').Rng, level: Level) => GenOut;
}

/** What a generator returns; the composer adds id, game, system, title and ref. */
export interface GenOut {
  stage?: Stage;
  parts: Part[];
  interrupt?: { at: number; part: Part };
  interrupts?: { at: number; part: Part }[];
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

/** A passage taken from Wikipedia for wiki recall (fetched once per quiz date). */
export interface WikiPassage { title: string; url: string; text: string }

export interface AppConfig {
  quizUtcTime: string; // "HH:MM"
  startWindowMin: number;
  graceMin: number;
  launchDate: string; // YYYY-MM-DD
  /** 'window' (default): start within startWindowMin after quizUtcTime. 'day': start any time during the quiz day. */
  accessMode?: 'window' | 'day';
  /** All-day mode: the quiz day runs midnight to midnight at this UTC offset in minutes (330 = IST). */
  dayOffsetMin?: number;
}
