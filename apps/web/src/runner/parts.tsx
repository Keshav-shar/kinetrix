// One component per answer type. Each reports (value, rtMs, confidence?) exactly once via onDone.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { Part, PartKey, Token } from '@engine/types.ts';

export interface PartProps {
  part: Part;
  onDone: (v: unknown, rt: number | null, conf?: number | null) => void;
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

const CONF = [{ v: 0.25, l: 'Guessing' }, { v: 0.5, l: 'Unsure' }, { v: 0.75, l: 'Fairly sure' }, { v: 0.95, l: 'Certain' }];

export function ChoicePart({ part, onDone, feedbackKey, onFeedback }: PartProps) {
  const t0 = useRef(now());
  const [picked, setPicked] = useState<{ i: number; rt: number } | null>(null);
  const fired = useWindow(part.windowMs, () => onDone(null, null, null));
  const choose = (i: number) => {
    if (fired.current || picked) return;
    const rt = Math.round(now() - t0.current);
    if (part.confidence) { setPicked({ i, rt }); return; }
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
      {!picked ? (
        <div className={`options ${(part.options?.length ?? 0) > 4 ? 'grid' : ''}`}>
          {part.options?.map((o, i) => <button key={i} className="opt" onClick={() => choose(i)}><kbd>{i + 1}</kbd>{o}</button>)}
        </div>
      ) : (
        <div className="confidence">
          <p className="hint">How sure are you about “{part.options?.[picked.i]}”? Honest confidence scores best.</p>
          <div className="options row">
            {CONF.map((c) => <button key={c.v} className="opt" onClick={() => { fired.current = true; onDone(picked.i, picked.rt, c.v); }}>{c.l}</button>)}
          </div>
        </div>
      )}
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

export function PartView(props: PartProps) {
  const C = useMemo(() => ({
    choice: ChoicePart, multi: MultiPart, numeric: NumericPart, order: OrderPart, tag: TagPart, recall: RecallPart,
    direction: DirectionPart, wait: WaitPart, stream: StreamPart, sort: SortPart,
  })[props.part.ui], [props.part.ui]);
  return <C {...props} />;
}
