// One component per answer type. Each reports (value, rtMs) exactly once via onDone.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { Part, PartKey, Token } from '@engine/types.ts';
import { FaceSvg } from './visuals.tsx';
import { DotsPart, EarEyePart, ExplainPart, GridPickPart, LanesPart, MarketPart, NBackPart, OSpanPart, PausePart, ShapesPart, SpanPart, StormPart, TimersPart, TrackPart } from './parts2.tsx';

export interface PartProps {
  part: Part;
  onDone: (v: unknown, rt: number | null) => void;
  /** Only provided where feedback is allowed (Ignite, silent rule). */
  feedbackKey?: PartKey;
  onFeedback?: (ok: boolean) => void;
}

const now = () => performance.now();

export function Tokens({ tokens }: { tokens?: Token[] }) {
  if (!tokens?.length) return null;
  return (
    <div className="tokens" aria-live="polite">
      {tokens.map((t, i) => <span key={i} className={`tok size-${t.size ?? 'm'} col-${t.color ?? 'ink'}`}>{t.t}</span>)}
    </div>
  );
}

/** Expires a timed part after windowMs with a null answer. */
function useWindow(windowMs: number | undefined, onExpire: () => void) {
  const fired = useRef(false);
  useEffect(() => {
    if (!windowMs) return;
    const t = setTimeout(() => { if (!fired.current) { fired.current = true; onExpire(); } }, windowMs + 200);
    return () => clearTimeout(t);
  }, [windowMs]); // eslint-disable-line react-hooks/exhaustive-deps
  return fired;
}

export function ChoicePart({ part, onDone, feedbackKey, onFeedback }: PartProps) {
  const t0 = useRef(now());
  const fired = useWindow(part.windowMs, () => onDone(null, null));
  const choose = (i: number) => {
    if (fired.current) return;
    const rt = Math.round(now() - t0.current);
    fired.current = true;
    if (feedbackKey?.t === 'one') onFeedback?.(feedbackKey.a === i || !!feedbackKey.alt?.includes(i));
    onDone(i, rt);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { const n = Number(e.key); if (n >= 1 && n <= (part.options?.length ?? 0)) choose(n - 1); };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  });
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <Tokens tokens={part.tokens} />
      {part.face && <div className="face-q"><FaceSvg f={part.face} size={140} /></div>}
      <div className={`options ${(part.options?.length ?? 0) > 4 ? 'grid' : ''}`}>
        {part.options?.map((o, i) => <button key={i} className="opt" onClick={() => choose(i)}><kbd>{i + 1}</kbd>{o}</button>)}
      </div>
      {part.windowMs ? <div className="window" style={{ animationDuration: `${part.windowMs}ms` }} /> : null}
    </div>
  );
}

export function MultiPart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const [sel, setSel] = useState<number[]>([]);
  const toggle = (i: number) => setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <div className="options">
        {part.options?.map((o, i) => (
          <button key={i} className={`opt chip ${sel.includes(i) ? 'on' : ''}`} aria-pressed={sel.includes(i)} onClick={() => toggle(i)}>{o}</button>
        ))}
      </div>
      <button className="primary" onClick={() => onDone(sel.slice().sort((a, b) => a - b), Math.round(now() - t0.current))}>Done</button>
    </div>
  );
}

export function NumericPart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <form className="part" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onDone(v.trim(), Math.round(now() - t0.current)); }}>
      <label className="q" htmlFor="num">{part.q}</label>
      <div className="numrow">
        <input id="num" ref={ref} inputMode="decimal" autoComplete="off" value={v} onChange={(e) => setV(e.target.value)} />
        {part.unit && <span className="unit">{part.unit}</span>}
      </div>
      <button className="primary" disabled={!v.trim()}>Submit</button>
    </form>
  );
}

export function OrderPart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const [order, setOrder] = useState<number[]>(() => (part.segments ?? []).map((_, i) => i));
  const move = (i: number, d: -1 | 1) => setOrder((o) => {
    const j = i + d; if (j < 0 || j >= o.length) return o;
    const n = o.slice(); [n[i], n[j]] = [n[j], n[i]]; return n;
  });
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <ol className="orderlist">
        {order.map((seg, i) => (
          <li key={seg}>
            <span>{part.segments![seg]}</span>
            <span className="movers">
              <button aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
              <button aria-label="Move down" onClick={() => move(i, 1)} disabled={i === order.length - 1}>↓</button>
            </span>
          </li>
        ))}
      </ol>
      <button className="primary" onClick={() => onDone(order, Math.round(now() - t0.current))}>Done</button>
    </div>
  );
}

export function TagPart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const [tags, setTags] = useState<number[]>(() => (part.segments ?? []).map(() => -1));
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <div className="taglist">
        {part.segments?.map((s, i) => (
          <div key={i} className="tagrow">
            <p>{s}</p>
            <div className="options row">
              {part.tags?.map((t, j) => (
                <button key={j} className={`opt chip small ${tags[i] === j ? 'on' : ''}`} aria-pressed={tags[i] === j}
                  onClick={() => setTags((x) => x.map((v, k) => (k === i ? j : v)))}>{t}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button className="primary" disabled={tags.includes(-1)} onClick={() => onDone(tags, Math.round(now() - t0.current))}>Done</button>
    </div>
  );
}

export function RecallPart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const [text, setText] = useState('');
  const single = (part.inputs ?? 1) === 1;
  const words = text.split(/[\n,]+/).map((w) => w.trim()).filter(Boolean);
  return (
    <form className="part" onSubmit={(e) => { e.preventDefault(); onDone(single ? [text.trim()] : words, Math.round(now() - t0.current)); }}>
      <label className="q" htmlFor="recall">{part.q}</label>
      {single
        ? <input id="recall" autoFocus autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        : <textarea id="recall" autoFocus rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="One word per line, or separate with commas" />}
      {!single && <p className="hint">{words.length} of {part.inputs} words</p>}
      <button className="primary">Submit</button>
    </form>
  );
}

// ---------- Fast interactive parts ----------
const DIR_LABEL: Record<string, string> = { L: '←', R: '→', U: '↑', D: '↓' };
const KEY_DIR: Record<string, string> = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D' };

/** Stop-signal delay staircase, kept for the session (aims for about 50% successful stops). */
const ssd = { ms: 250 };

export function DirectionPart({ part, onDone, feedbackKey, onFeedback }: PartProps) {
  const d = part.direction!;
  const t0 = useRef(now());
  const [border, setBorder] = useState(false);
  const fired = useWindow(part.windowMs, () => {
    if (d.stop) ssd.ms = Math.min(900, ssd.ms + 50); // successful stop: make it harder
    finish(null, null);
  });
  const finish = (v: string | null, rt: number | null) => {
    if (feedbackKey?.t === 'dir') onFeedback?.(feedbackKey.a === v);
    onDone(v, rt);
  };
  useEffect(() => {
    if (!d.stop) return;
    const t = setTimeout(() => setBorder(true), ssd.ms);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const press = (dir: string) => {
    if (fired.current) return;
    fired.current = true;
    if (d.stop) ssd.ms = Math.max(50, ssd.ms - 50); // failed stop: give more time next time
    finish(dir, Math.round(now() - t0.current));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { const k = KEY_DIR[e.key]; if (k && d.dirs.includes(k as 'L')) { e.preventDefault(); press(k); } };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  });
  return (
    <div className="part fast">
      <p className="hint">{part.q}</p>
      <div className={`stim ${d.frame === 'red' ? 'frame-red' : ''} ${border ? 'stop-border' : ''}`}><Tokens tokens={d.tokens} /></div>
      <div className={`dirpad n${d.dirs.length}`}>
        {d.dirs.map((x) => <button key={x} className={`dir dir-${x}`} aria-label={x} onPointerDown={() => press(x)}>{DIR_LABEL[x]}</button>)}
      </div>
    </div>
  );
}

export function WaitPart({ part, onDone, feedbackKey, onFeedback }: PartProps) {
  const w = part.wait!;
  const t0 = useRef(now());
  const [color, setColor] = useState<'grey' | 'amber' | 'green'>('grey');
  const done = useRef(false);
  const end = (v: number | null) => {
    if (done.current) return; done.current = true;
    if (feedbackKey?.t === 'wait') {
      const ok = feedbackKey.goAt === null ? v === null : v !== null && v >= feedbackKey.goAt && v <= feedbackKey.goAt + feedbackKey.windowMs + 150;
      onFeedback?.(ok);
    }
    onDone(v, v);
  };
  useEffect(() => {
    const timers = w.events.map((e) => setTimeout(() => setColor(e.color), e.at));
    timers.push(setTimeout(() => end(null), w.durationMs));
    return () => timers.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tap = () => end(Math.round(now() - t0.current));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.code === 'Space') { e.preventDefault(); tap(); } };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  });
  return (
    <div className="part fast">
      <p className="hint">{part.q} (Space or tap)</p>
      <button className={`lamp lamp-${color}`} onPointerDown={tap} aria-label={`Light is ${color}`}>{color === 'green' ? 'GO' : ''}</button>
    </div>
  );
}

export function StreamPart({ part, onDone }: PartProps) {
  const s = part.stream!;
  const [i, setI] = useState(0);
  const presses = useRef<number[]>([]);
  const idx = useRef(0);
  useEffect(() => {
    const t = setInterval(() => {
      idx.current++;
      if (idx.current >= s.symbols.length) { clearInterval(t); onDone(presses.current, null); return; }
      setI(idx.current);
    }, s.stepMs);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const press = () => { if (!presses.current.includes(idx.current)) presses.current.push(idx.current); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.code === 'Space') { e.preventDefault(); press(); } };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  });
  return (
    <div className="part">
      <p className="hint">{part.q} Press Space or the button.</p>
      <div className="stream-digit" aria-live="off">{s.symbols[i]}</div>
      <button className="primary wide" onPointerDown={press}>Target</button>
      <p className="hint small">{Math.round((i / s.symbols.length) * 100)}% through</p>
    </div>
  );
}

const SHAPE: Record<string, (c: string) => ReactElement> = {
  circle: (c) => <circle cx="12" cy="12" r="8" fill={c} />,
  square: (c) => <rect x="4" y="4" width="16" height="16" rx="2" fill={c} />,
  triangle: (c) => <path d="M12 3 21 20H3Z" fill={c} />,
  star: (c) => <path d="m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6Z" fill={c} />,
};
const COLOR: Record<string, string> = { red: 'var(--c-red)', blue: 'var(--c-blue)', green: 'var(--c-green)', amber: 'var(--c-amber)' };

function Card({ c }: { c: { color: string; shape: string; count: number } }) {
  return (
    <span className="card" aria-label={`${c.count} ${c.color} ${c.shape}${c.count > 1 ? 's' : ''}`}>
      {Array.from({ length: c.count }, (_, i) => <svg key={i} viewBox="0 0 24 24" width="22" height="22">{SHAPE[c.shape](COLOR[c.color])}</svg>)}
    </span>
  );
}

export function SortPart({ part, onDone, feedbackKey }: PartProps) {
  const { cards, piles } = part.sort!;
  const t0 = useRef(now());
  const [i, setI] = useState(0);
  const [fb, setFb] = useState<null | boolean>(null);
  const chosen = useRef<number[]>([]);
  const key = feedbackKey?.t === 'sort' ? feedbackKey.a : null;
  const pick = (p: number) => {
    if (fb !== null) return;
    chosen.current.push(p);
    setFb(key ? key[i] === p : null);
    setTimeout(() => {
      setFb(null);
      if (i + 1 >= cards.length) onDone(chosen.current, Math.round(now() - t0.current));
      else setI(i + 1);
    }, 650);
  };
  return (
    <div className="part">
      <p className="hint">{part.q}</p>
      <div className="sort-current"><Card c={cards[i]} /> <span className="hint small">Card {i + 1} of {cards.length}</span></div>
      <div className="piles">{piles.map((p, j) => <button key={j} className="pile" onClick={() => pick(j)}><Card c={p} /></button>)}</div>
      <p className={`feedback ${fb === null ? '' : fb ? 'ok' : 'miss'}`} aria-live="assertive">{fb === null ? ' ' : fb ? 'Right' : 'Wrong'}</p>
    </div>
  );
}

/** Word-for-word rewrite of a hidden passage: one box per original sentence. Pasting is blocked. */
export function RewritePart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const n = Math.max(1, part.lines ?? 1);
  const [lines, setLines] = useState<string[]>(() => Array(n).fill(''));
  const words = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const block = (e: { preventDefault: () => void }) => e.preventDefault();
  return (
    <form className="part rewrite" onSubmit={(e) => { e.preventDefault(); onDone(lines.map((l) => l.trim()), Math.round(now() - t0.current)); }}>
      <p className="q">{part.q}</p>
      <ol className="rewrite-lines">
        {lines.map((l, i) => (
          <li key={i}>
            <label className="sr-only" htmlFor={`rw${i}`}>Sentence {i + 1}</label>
            <textarea id={`rw${i}`} rows={2} value={l} autoFocus={i === 0} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off"
              onPaste={block} onDrop={block}
              onChange={(e) => setLines((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))} />
          </li>
        ))}
      </ol>
      <p className="hint small">{words} words typed. Unsure of a sentence? Write what you remember and keep going.</p>
      <button className="primary">Submit rewrite</button>
    </form>
  );
}

export function PartView(props: PartProps) {
  const C = useMemo(() => ({
    choice: ChoicePart, multi: MultiPart, numeric: NumericPart, order: OrderPart, tag: TagPart, recall: RecallPart,
    direction: DirectionPart, wait: WaitPart, stream: StreamPart, sort: SortPart, rewrite: RewritePart,
    gridpick: GridPickPart, nback: NBackPart, span: SpanPart, ospan: OSpanPart, shapes: ShapesPart, dots: DotsPart, track: TrackPart,
    storm: StormPart, timers: TimersPart, market: MarketPart, explain: ExplainPart, eareye: EarEyePart, pause: PausePart, lanes: LanesPart,
  })[props.part.ui], [props.part.ui]);
  return <C {...props} />;
}
