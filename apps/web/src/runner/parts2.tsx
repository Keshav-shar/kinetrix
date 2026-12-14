// Interactive parts for the Stage 3 games. Each reports (value, rtMs) exactly once via onDone.
import { useEffect, useRef, useState } from 'react';
import type { PartProps } from './parts.tsx';
import { GridView, ShapeSvg } from './visuals.tsx';
import { useComfort } from '../comfort.tsx';

const now = () => performance.now();

/** Calls onDone once; later calls are ignored. */
function useOnce(onDone: PartProps['onDone']) {
  const done = useRef(false);
  return (v: unknown, rt: number | null) => { if (done.current) return; done.current = true; onDone(v, rt); };
}
function useExpire(ms: number | undefined, fn: () => void) {
  useEffect(() => { if (!ms) return; const t = setTimeout(fn, ms + 200); return () => clearTimeout(t); }, [ms]); // eslint-disable-line react-hooks/exhaustive-deps
}
const lerp = (a: [number, number], b: [number, number], k: number): [number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
/** Position along keyframes at time t (ms); stepped once per second when motion is reduced. */
function framePos<T extends [number, number]>(frames: T[], frameMs: number, t: number, smooth: boolean): [number, number] {
  const tt = smooth ? t : Math.floor(t / 1000) * 1000;
  const f = Math.min(frames.length - 1, tt / frameMs);
  const i = Math.floor(f);
  return i >= frames.length - 1 ? frames[frames.length - 1] : lerp(frames[i], frames[i + 1], f - i);
}

// ---------- grid pick (needle search, change hunt) ----------
export function GridPickPart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const done = useOnce(onDone);
  useExpire(part.windowMs, () => done(null, null));
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <GridView g={part.grid!} onPick={(i) => done(i, Math.round(now() - t0.current))} />
      {part.windowMs ? <div className="window" style={{ animationDuration: `${part.windowMs}ms` }} /> : null}
    </div>
  );
}

// ---------- shapes (rotation and nets) ----------
export function ShapesPart({ part, onDone }: PartProps) {
  const t0 = useRef(now());
  const done = useOnce(onDone);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { const n = Number(e.key); if (n >= 1 && n <= (part.shapes?.length ?? 0)) done(n - 1, Math.round(now() - t0.current)); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      {part.target && <div className="shape-target"><ShapeSvg s={part.target} cell={24} /></div>}
      <div className="shape-options">
        {part.shapes!.map((s, i) => (
          <button key={i} type="button" className="opt shape-opt" onClick={() => done(i, Math.round(now() - t0.current))}>
            <kbd>{i + 1}</kbd><ShapeSvg s={s} /><span className="sr-only">Option {part.options?.[i]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- maths n-back ----------
export function NBackPart({ part, onDone }: PartProps) {
  const nb = part.nback!;
  const t0 = useRef(now());
  const [i, setI] = useState(0);
  const [v, setV] = useState('');
  const answers = useRef<(number | null)[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), [i]);
  const advance = () => {
    if (i >= nb.back) { const n = Number(v.trim().replace('−', '-')); answers.current[i - nb.back] = v.trim() && isFinite(n) ? n : null; }
    setV('');
    if (i + 1 >= nb.items.length) onDone(answers.current, Math.round(now() - t0.current));
    else setI(i + 1);
  };
  return (
    <form className="part" onSubmit={(e) => { e.preventDefault(); advance(); }}>
      <p className="q">{part.q}</p>
      <p className="hint small">Step {i + 1} of {nb.items.length}</p>
      <div className="big-item">{nb.items[i]}</div>
      {i < nb.back ? (
        <button className="primary" autoFocus>Memorised, next</button>
      ) : (
        <>
          <label className="hint" htmlFor="nb">Answer to the sum {nb.back} step{nb.back > 1 ? 's' : ''} back</label>
          <div className="numrow"><input id="nb" ref={ref} inputMode="numeric" autoComplete="off" value={v} onChange={(e) => setV(e.target.value)} /></div>
          <button className="primary">Next</button>
        </>
      )}
    </form>
  );
}

// ---------- spatial span ----------
export function SpanPart({ part, onDone }: PartProps) {
  const sp = part.span!;
  const t0 = useRef(0);
  const [lit, setLit] = useState<number | null>(null);
  const [phase, setPhase] = useState<'show' | 'input'>('show');
  const [taps, setTaps] = useState<number[]>([]);
  useEffect(() => {
    const timers = sp.seq.map((c, i) => setTimeout(() => setLit(c), 500 + i * sp.stepMs));
    timers.push(...sp.seq.map((_, i) => setTimeout(() => setLit(null), 500 + i * sp.stepMs + sp.stepMs * 0.7)));
    timers.push(setTimeout(() => { setPhase('input'); t0.current = now(); }, 500 + sp.seq.length * sp.stepMs));
    return () => timers.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tap = (i: number) => {
    if (phase !== 'input') return;
    const next = [...taps, i];
    setTaps(next);
    if (next.length >= sp.seq.length) onDone(next, Math.round(now() - t0.current));
  };
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <p className="hint">{phase === 'show' ? 'Watch…' : `Your turn: ${taps.length} of ${sp.seq.length}`}</p>
      <div className="span-grid" style={{ gridTemplateColumns: `repeat(${sp.size}, 1fr)` }}>
        {[...Array(sp.size * sp.size)].map((_, i) => (
          <button key={i} type="button" aria-label={`Square ${i + 1}`} className={`span-cell ${lit === i ? 'lit' : ''} ${taps.includes(i) ? 'tapped' : ''}`} onClick={() => tap(i)} />
        ))}
      </div>
      {phase === 'input' && taps.length > 0 && <button type="button" className="ghost" onClick={() => setTaps([])}>Clear and start again</button>}
    </div>
  );
}

// ---------- operation span ----------
export function OSpanPart({ part, onDone }: PartProps) {
  const o = part.ospan!;
  const t0 = useRef(now());
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<'eq' | 'letter' | 'recall'>('eq');
  const eqAns = useRef<(boolean | null)[]>([]);
  const [text, setText] = useState('');
  const judge = (b: boolean) => {
    if (phase !== 'eq') return;
    eqAns.current[i] = b;
    setPhase('letter');
    setTimeout(() => { if (i + 1 >= o.eqs.length) setPhase('recall'); else { setI(i + 1); setPhase('eq'); } }, o.letterMs);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (phase === 'eq' && (e.key === 't' || e.key === 'T')) judge(true); if (phase === 'eq' && (e.key === 'f' || e.key === 'F')) judge(false); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  if (phase === 'recall') {
    return (
      <form className="part" onSubmit={(e) => { e.preventDefault(); onDone({ eq: eqAns.current, letters: text.toUpperCase().replace(/[^A-Z]/g, '') }, Math.round(now() - t0.current)); }}>
        <label className="q" htmlFor="os">Type the {o.letters.length} letters in the order you saw them.</label>
        <input id="os" autoFocus autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="primary">Submit</button>
      </form>
    );
  }
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <p className="hint small">{i + 1} of {o.eqs.length}</p>
      {phase === 'eq' ? (
        <>
          <div className="big-item">{o.eqs[i]}</div>
          <div className="options row">
            <button className="opt" onClick={() => judge(true)}><kbd>T</kbd>True</button>
            <button className="opt" onClick={() => judge(false)}><kbd>F</kbd>False</button>
          </div>
        </>
      ) : <div className="big-item letter">{o.letters[i]}</div>}
    </div>
  );
}

// ---------- dot tracker ----------
export function DotsPart({ part, onDone }: PartProps) {
  const d = part.dots!;
  const { motionOn } = useComfort();
  const k = d.targets.length;
  const durMs = (d.frames.length - 1) * d.frameMs;
  const [phase, setPhase] = useState<'flash' | 'move' | 'pick'>('flash');
  const [t, setT] = useState(0);
  const [sel, setSel] = useState<number[]>([]);
  const t0 = useRef(0);
  useEffect(() => {
    if (phase === 'flash') { const x = setTimeout(() => { setPhase('move'); t0.current = now(); }, d.flashMs); return () => clearTimeout(x); }
    if (phase === 'move') {
      let raf = 0;
      const tick = () => { const e = now() - t0.current; setT(e); if (e >= durMs) { setPhase('pick'); t0.current = now(); } else raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = d.frames[0].length;
  const pos = (i: number): [number, number] => (phase === 'flash' ? d.frames[0][i] : phase === 'pick' ? d.frames[d.frames.length - 1][i] : framePos(d.frames.map((f) => f[i]), d.frameMs, t, motionOn));
  const toggle = (i: number) => { if (phase !== 'pick') return; setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : s.length < k ? [...s, i] : s)); };
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <p className="hint">{phase === 'flash' ? `Remember the ${k} flashing dots.` : phase === 'move' ? 'Follow them…' : `Tap the ${k} you followed (${sel.length} chosen).`}</p>
      <div className="arena">
        {[...Array(n)].map((_, i) => {
          const [x, y] = pos(i);
          return <button key={i} type="button" aria-label={`Dot ${i + 1}`} className={`dot ${phase === 'flash' && d.targets.includes(i) ? 'flash' : ''} ${sel.includes(i) ? 'chosen' : ''}`}
            style={{ left: `${x * 100}%`, top: `${y * 100}%` }} onClick={() => toggle(i)} />;
        })}
      </div>
      {phase === 'pick' && <button className="primary" disabled={sel.length !== k} onClick={() => onDone(sel.slice().sort((a, b) => a - b), Math.round(now() - t0.current))}>Done</button>}
    </div>
  );
}

// ---------- track and judge ----------
export function TrackPart({ part, onDone }: PartProps) {
  const tr = part.track!;
  const { motionOn } = useComfort();
  const durMs = (tr.frames.length - 1) * tr.frameMs;
  const area = useRef<HTMLDivElement>(null);
  const pointer = useRef<[number, number] | null>(null);
  const errs = useRef<number[]>([]);
  const ans = useRef<(boolean | null)[]>(tr.eqs.map(() => null));
  const [t, setT] = useState(0);
  const done = useOnce(onDone);
  const t0 = useRef(now());
  useEffect(() => {
    let raf = 0, lastSample = 0;
    const tick = () => {
      const e = now() - t0.current;
      setT(e);
      if (e - lastSample >= 100) {
        lastSample = e;
        const [x, y] = framePos(tr.frames, tr.frameMs, e, motionOn);
        const p = pointer.current;
        errs.current.push(p ? Math.min(1, Math.hypot(p[0] - x, p[1] - y)) : 0.5);
      }
      if (e >= durMs) done({ err: errs.current.reduce((s, v) => s + v, 0) / Math.max(1, errs.current.length), ans: ans.current }, null);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const eqIdx = Math.min(tr.eqs.length - 1, Math.floor(t / tr.eqMs));
  const answer = (b: boolean) => { if (ans.current[eqIdx] === null) ans.current[eqIdx] = b; };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 't' || e.key === 'T') answer(true); if (e.key === 'f' || e.key === 'F') answer(false); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  const move = (e: React.PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    pointer.current = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const [x, y] = framePos(tr.frames, tr.frameMs, t, motionOn);
  const answered = ans.current[eqIdx];
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <div className="arena track" ref={area} onPointerMove={move} onPointerDown={move}>
        <span className="dot target" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
      </div>
      <div className="eq-row">
        <span className="big-item small">{tr.eqs[eqIdx]}</span>
        <button className={`opt ${answered === true ? 'on' : ''}`} disabled={answered !== null} onClick={() => answer(true)}><kbd>T</kbd>True</button>
        <button className={`opt ${answered === false ? 'on' : ''}`} disabled={answered !== null} onClick={() => answer(false)}><kbd>F</kbd>False</button>
      </div>
    </div>
  );
}

// ---------- target storm ----------
export function StormPart({ part, onDone, feedbackKey, onFeedback }: PartProps) {
  const st = part.storm!;
  const [t, setT] = useState(0);
  const taps = useRef<number[]>([]);
  const [, force] = useState(0);
  const done = useOnce(onDone);
  useEffect(() => {
    const t0 = now();
    let raf = 0;
    const tick = () => { const e = now() - t0; setT(e); if (e >= st.durMs) done(taps.current.slice(), null); else raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tap = (i: number) => {
    if (taps.current.includes(i)) return;
    taps.current.push(i); force((x) => x + 1);
    if (feedbackKey?.t === 'storm') onFeedback?.(feedbackKey.targets.includes(i));
  };
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <p className="hint small">{Math.max(0, Math.ceil((st.durMs - t) / 1000))} s left</p>
      <div className="arena">
        {st.events.map((e, i) => (t >= e.at && t < e.at + e.ttl && !taps.current.includes(i)
          ? <button key={i} type="button" className={`storm-dot col-${e.color}`} style={{ left: `${e.x * 100}%`, top: `${e.y * 100}%` }} onClick={() => tap(i)}>{e.n}</button>
          : null))}
      </div>
    </div>
  );
}

// ---------- three timers ----------
export function TimersPart({ part, onDone }: PartProps) {
  const tm = part.timers!;
  const t0 = useRef(now());
  const [t, setT] = useState(0);
  const restarts = useRef<number[][]>(tm.durs.map(() => []));
  const [last, setLast] = useState<number[]>(tm.durs.map(() => 0));
  const [peek, setPeek] = useState(false);
  const [p, setP] = useState(0);
  const answers = useRef<(number | null)[]>([]);
  const done = useOnce(onDone);
  useEffect(() => {
    const iv = setInterval(() => {
      const e = now() - t0.current;
      setT(e);
      if (e >= tm.totalMs) { clearInterval(iv); done({ restarts: restarts.current, answers: answers.current }, null); }
    }, 200);
    return () => clearInterval(iv);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const restart = (i: number) => {
    const e = Math.round(now() - t0.current);
    restarts.current[i].push(e);
    setLast((l) => l.map((x, j) => (j === i ? e : x)));
  };
  const pz = tm.puzzles[p % tm.puzzles.length];
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <div className="timer-row">
        {tm.durs.map((d, i) => {
          const left = d - (t - last[i]);
          return (
            <button key={i} type="button" className={`timer-btn ${left < 0 ? 'expired' : ''}`} onClick={() => restart(i)}>
              Timer {i + 1} <span className="hint small">({d / 1000} s)</span>
              <span className="timer-left">{left < 0 ? 'ran out — restart' : peek ? `${Math.ceil(left / 1000)} s` : 'restart'}</span>
            </button>
          );
        })}
        <button type="button" className="ghost" onClick={() => { setPeek(true); setTimeout(() => setPeek(false), 1200); }}>Peek</button>
      </div>
      {p < tm.puzzles.length ? (
        <div className="eq-row">
          <span className="big-item small">{pz.q}</span>
          {pz.options.map((o, i) => <button key={i} className="opt" onClick={() => { answers.current[p] = i; setP(p + 1); }}>{o}</button>)}
        </div>
      ) : <p className="hint">All sums done. Keep the timers alive until the end.</p>}
      <p className="hint small">{Math.max(0, Math.ceil((tm.totalMs - t) / 1000))} s left in this round</p>
    </div>
  );
}

// ---------- evidence market ----------
export function MarketPart({ part, onDone }: PartProps) {
  const m = part.market!;
  const t0 = useRef(now());
  const [bought, setBought] = useState<number[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const spent = bought.reduce((s, i) => s + m.clues[i].cost, 0);
  return (
    <div className="part market">
      <p className="q">{part.q}</p>
      <p className="points">Points: <strong>{m.budget - spent}</strong> / {m.budget}</p>
      <ul className="clues">
        {m.clues.map((c, i) => (
          <li key={i}>
            {bought.includes(i) ? <p><strong>{c.label}:</strong> {c.text}</p> : (
              <button type="button" className="ghost" disabled={m.budget - spent < c.cost} onClick={() => setBought((b) => [...b, i])}>Buy “{c.label}” for {c.cost}</button>
            )}
          </li>
        ))}
      </ul>
      <fieldset className="scale"><legend>Accuse a cause</legend>
        <div className="options">{m.causes.map((c, i) => <button key={i} type="button" className={`opt chip ${pick === i ? 'on' : ''}`} aria-pressed={pick === i} onClick={() => setPick(i)}>{c}</button>)}</div>
      </fieldset>
      <button className="primary" disabled={pick === null} onClick={() => onDone({ bought, pick }, Math.round(now() - t0.current))}>Accuse</button>
    </div>
  );
}

// ---------- spoken recall ----------
type SR = { start(): void; stop(): void; continuous: boolean; interimResults: boolean; lang: string; onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null; onend: (() => void) | null };
export function ExplainPart({ part, onDone }: PartProps) {
  const secs = part.explain?.seconds ?? 120;
  const t0 = useRef(now());
  const [text, setText] = useState('');
  const [left, setLeft] = useState(secs);
  const [listening, setListening] = useState(false);
  const rec = useRef<SR | null>(null);
  const done = useOnce(onDone);
  const textRef = useRef(text); textRef.current = text;
  const Ctor = (globalThis as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
    ?? (globalThis as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;
  useEffect(() => {
    const iv = setInterval(() => {
      const l = secs - (now() - t0.current) / 1000;
      setLeft(l);
      if (l <= 0) { clearInterval(iv); rec.current?.stop(); done(textRef.current, Math.round(now() - t0.current)); }
    }, 500);
    return () => { clearInterval(iv); rec.current?.stop(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleMic = () => {
    if (!Ctor) return;
    if (listening) { rec.current?.stop(); setListening(false); return; }
    const r = new Ctor();
    r.continuous = true; r.interimResults = false; r.lang = 'en-GB';
    r.onresult = (e) => {
      let add = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add += e.results[i][0].transcript;
      if (add) setText((x) => `${x}${x && !x.endsWith(' ') ? ' ' : ''}${add.trim()}`);
    };
    r.onend = () => setListening(false);
    rec.current = r; r.start(); setListening(true);
  };
  return (
    <form className="part" onSubmit={(e) => { e.preventDefault(); rec.current?.stop(); done(text, Math.round(now() - t0.current)); }}>
      <p className="q">{part.q}</p>
      <p className="hint small">{Math.max(0, Math.ceil(left))} s left</p>
      {Ctor ? <button type="button" className={listening ? 'primary' : 'ghost'} onClick={toggleMic}>{listening ? '● Listening… tap to stop' : '🎤 Speak'}</button>
        : <p className="hint small">Speech input isn't available in this browser, so type your explanation.</p>}
      <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your explanation" />
      <button className="primary">Done</button>
    </form>
  );
}

// ---------- ear and eye ----------
export function EarEyePart({ part, onDone }: PartProps) {
  const ee = part.eareye!;
  const { soundOn, settings } = useComfort();
  const speak = typeof speechSynthesis !== 'undefined' && (soundOn || settings.sound);
  const t0 = useRef(now());
  const [i, setI] = useState(0);
  const [showNum, setShowNum] = useState(true);
  const sorts = useRef<(number | null)[]>([]);
  const [count, setCount] = useState('');
  const finished = i >= ee.numbers.length;
  useEffect(() => {
    if (finished) return;
    setShowNum(true);
    if (speak) { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(String(ee.numbers[i]))); } catch { /* ignore */ } }
    const h = setTimeout(() => setShowNum(false), 1200);
    const n = setTimeout(() => setI((x) => x + 1), ee.stepMs);
    return () => { clearTimeout(h); clearTimeout(n); };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const sort = (side: number) => { if (!finished && sorts.current[i] == null) sorts.current[i] = side; };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') sort(0); if (e.key === 'ArrowRight') sort(1); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  if (finished) {
    return (
      <form className="part" onSubmit={(e) => { e.preventDefault(); onDone({ count: Number(count), sorts: sorts.current }, Math.round(now() - t0.current)); }}>
        <label className="q" htmlFor="ee">How many numbers above 50 did you {speak ? 'hear' : 'see'}?</label>
        <div className="numrow"><input id="ee" autoFocus inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} /></div>
        <button className="primary" disabled={!count.trim()}>Submit</button>
      </form>
    );
  }
  const corner = ['tl', 'tr', 'bl', 'br'][i % 4];
  return (
    <div className="part">
      <p className="q">{part.q}</p>
      <div className="arena eareye">
        {!speak && showNum && <span className={`edge-num ${corner}`}>{ee.numbers[i]}</span>}
        <span className={`ee-shape ${ee.shapes[i]}`} aria-label={ee.shapes[i]} />
      </div>
      <div className="options row">
        <button className="opt" onClick={() => sort(0)}><kbd>←</kbd>Circle</button>
        <button className="opt" onClick={() => sort(1)}><kbd>→</kbd>Square</button>
      </div>
      <p className="hint small">{i + 1} of {ee.numbers.length}{speak ? ' · listen for the numbers' : ' · numbers flash at the corners'}</p>
    </div>
  );
}

// ---------- paced reset ----------
export function PausePart({ part, onDone }: PartProps) {
  const secs = part.pauseSec ?? 15;
  const t0 = useRef(now());
  const [e, setE] = useState(0);
  useEffect(() => { const iv = setInterval(() => setE((now() - t0.current) / 1000), 250); return () => clearInterval(iv); }, []);
  const cyc = e % 10;
  return (
    <div className="part pause">
      <p className="q">{part.q}</p>
      <p className="breath">{cyc < 4 ? 'Breathe in…' : 'Breathe out…'}</p>
      <button className="primary" disabled={e < secs} onClick={() => onDone(null, null)}>{e < secs ? `Continue in ${Math.ceil(secs - e)} s` : 'Continue'}</button>
    </div>
  );
}

// ---------- parallel lanes ----------
// Updates show one at a time and vanish; lane values are never shown after the start.
// A probe pauses the stream for a self-paced typed answer, then the stream resumes.
type LanePhase = { k: 'starts' } | { k: 'step'; i: number } | { k: 'probe'; j: number } | { k: 'finals' } | { k: 'order' };
export function LanesPart({ part, onDone }: PartProps) {
  const L = part.lanes!;
  const t0 = useRef(now());
  const [ph, setPh] = useState<LanePhase>({ k: 'starts' });
  const probes = useRef<string[]>([]);
  const finals = useRef<string[]>(L.lanes.map(() => ''));
  const [probeVal, setProbeVal] = useState('');
  const [finalVals, setFinalVals] = useState<string[]>(() => L.lanes.map(() => ''));
  const [order, setOrder] = useState<number[]>(() => L.orderSegs.map((_, i) => i));
  const once = useOnce(onDone);

  const afterStep = (i: number) => {
    const j = L.probes.findIndex((p, idx) => p.after === i && probes.current[idx] === undefined);
    if (j >= 0) { setProbeVal(''); setPh({ k: 'probe', j }); return; }
    setPh(i + 1 < L.steps.length ? { k: 'step', i: i + 1 } : { k: 'finals' });
  };
  useEffect(() => {
    if (ph.k !== 'step') return;
    const t = setTimeout(() => afterStep(ph.i), L.stepMs);
    return () => clearTimeout(t);
  }, [ph]); // eslint-disable-line react-hooks/exhaustive-deps

  const laneTag = (i: number) => <span className={`lane-tag lane-${i}`}>{L.lanes[i].name}</span>;
  const kindHint = (k: 'num' | 'str' | 'seq') => (k === 'num' ? 'number' : k === 'str' ? 'word' : 'letters in order');
  const move = (i: number, d: -1 | 1) => setOrder((o) => {
    const j = i + d; if (j < 0 || j >= o.length) return o;
    const n = o.slice(); [n[i], n[j]] = [n[j], n[i]]; return n;
  });

  return (
    <div className="part lanes">
      {ph.k === 'starts' && (
        <>
          <p className="q">{part.q}</p>
          <ul className="lane-starts">
            {L.lanes.map((l, i) => <li key={i}>{laneTag(i)} starts at <strong className="mono">{l.start}</strong> <span className="hint small">({kindHint(l.kind)})</span></li>)}
          </ul>
          <p className="hint small">{L.steps.length} updates, {(L.stepMs / 1000).toFixed(1)} s each. These starting values won't be shown again.</p>
          <button className="primary" onClick={() => setPh({ k: 'step', i: 0 })}>Start the stream</button>
        </>
      )}
      {ph.k === 'step' && (
        <div className="lane-step" key={ph.i} aria-live="polite">
          {laneTag(L.steps[ph.i].lane)}<span className="mono">{L.steps[ph.i].text}</span>
          <p className="hint small">Update {ph.i + 1} of {L.steps.length}</p>
        </div>
      )}
      {ph.k === 'probe' && (
        <form className="lane-probe" onSubmit={(e) => {
          e.preventDefault();
          probes.current[ph.j] = probeVal;
          afterStep(L.probes[ph.j].after);
        }}>
          <p className="q">Paused. What is {laneTag(L.probes[ph.j].lane)} right now?</p>
          <input autoFocus className="mono" value={probeVal} onChange={(e) => setProbeVal(e.target.value)} aria-label={`Current value of lane ${L.lanes[L.probes[ph.j].lane].name}`} />
          <button className="primary">Answer and resume</button>
        </form>
      )}
      {ph.k === 'finals' && (
        <form className="lane-finals" onSubmit={(e) => { e.preventDefault(); finals.current = finalVals; setPh({ k: 'order' }); }}>
          <p className="q">The stream is over. Give every lane's final value.</p>
          {L.lanes.map((l, i) => (
            <label key={i} className="lane-final">{laneTag(i)}
              <input autoFocus={i === 0} className="mono" value={finalVals[i]} placeholder={kindHint(l.kind)}
                onChange={(e) => setFinalVals((v) => v.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          ))}
          <button className="primary">Next: order of updates</button>
        </form>
      )}
      {ph.k === 'order' && (
        <>
          <p className="q">Put these updates in the order they happened, earliest first.</p>
          <ol className="orderlist">
            {order.map((seg, i) => (
              <li key={seg}>
                <span className="mono">{L.orderSegs[seg]}</span>
                <span className="movers">
                  <button aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                  <button aria-label="Move down" onClick={() => move(i, 1)} disabled={i === order.length - 1}>↓</button>
                </span>
              </li>
            ))}
          </ol>
          <button className="primary" onClick={() => once({ probes: L.probes.map((_, j) => probes.current[j] ?? ''), finals: finals.current, order }, Math.round(now() - t0.current))}>Done</button>
        </>
      )}
    </div>
  );
}
