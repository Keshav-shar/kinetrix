// Runs a session block by block. Fixed end, no "one more round", End session always available.
import { useEffect, useRef, useState } from 'react';
import type { BlockPublic, ItemResponse } from '@engine/types.ts';
import { api, type Finish, type Start } from '../api.ts';
import { ItemView } from '../runner/ItemView.tsx';
import { useComfort } from '../comfort.tsx';

type View =
  | { k: 'intro'; b: number }
  | { k: 'items'; b: number; i: number }
  | { k: 'fade'; b: number }
  | { k: 'blockDone'; b: number; acc: number | null; lighten: boolean }
  | { k: 'close' }
  | { k: 'brief'; res: Finish };

const fmtClock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Module scope: used by the initial-state function during the first render.
const isCloseLike = (b: BlockPublic) => b.kind === 'close' || b.kind === 'review';

export function Session({ start, onExit }: { start: Start; onExit: () => void }) {
  const { setPhase, setFade, liveScore } = useComfort();
  const blocks = start.session.blocks;
  const [view, setView] = useState<View>(() => firstView(start.blockIdx));
  const [err, setErr] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const responses = useRef<Record<string, ItemResponse>>({});
  const blockStart = useRef(0);
  const submitting = useRef(false);
  const endedEarly = useRef(false);
  const [tick, setTick] = useState(0);

  function firstView(idx: number): View {
    if (idx >= blocks.length || isCloseLike(blocks[idx])) return { k: 'close' };
    return { k: 'intro', b: idx };
  }
  const block = 'b' in view ? blocks[view.b] : null;

  useEffect(() => {
    if (view.k === 'close' || view.k === 'brief') setPhase('close');
    else if (block) setPhase(block.phase);
  }, [view.k, block?.idx]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setPhase('home'), []); // eslint-disable-line react-hooks/exhaustive-deps

  // block timer (time caps are enforced; only lively phases show it)
  useEffect(() => {
    if (view.k !== 'items' && view.k !== 'fade') return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [view.k]);
  const budgetMs = block ? block.minutes * 60_000 : 0;
  const elapsed = view.k === 'items' || view.k === 'fade' ? performance.now() - blockStart.current : 0;
  // once per second: stepwise fade progress and the block time cap
  useEffect(() => {
    if (view.k === 'items' && elapsed > budgetMs) submit(view.b);
    if (view.k === 'fade') {
      setFade(Math.min(1, elapsed / budgetMs));
      if (elapsed > budgetMs) submit(view.b);
    }
  }, [tick, view.k]); // eslint-disable-line react-hooks/exhaustive-deps

  const deadline = Date.parse(start.deadline);

  async function submit(b: number) {
    if (submitting.current) return;
    submitting.current = true;
    try {
      const blk = blocks[b];
      const skipped = start.skipIgnite && blk.kind === 'ignite';
      const r = await api.submit(start.date, b, skipped ? {} : responses.current);
      responses.current = {};
      if (!blk.items.length) next(b);
      else setView({ k: 'blockDone', b, acc: r.acc, lighten: r.suggestLighten });
    } catch (e) {
      setErr((e as Error).message);
    } finally { submitting.current = false; }
  }

  function next(b: number) {
    const n = b + 1;
    if (n >= blocks.length || isCloseLike(blocks[n])) setView({ k: 'close' });
    else setView({ k: 'intro', b: n });
  }

  function begin(b: number) {
    const blk = blocks[b];
    blockStart.current = performance.now();
    if (blk.kind === 'fade') { setFade(0); setView({ k: 'fade', b }); }
    else if (!blk.items.length || (start.skipIgnite && blk.kind === 'ignite')) submit(b);
    else setView({ k: 'items', b, i: 0 });
  }

  /** End now: save what was answered in the current block, then go to Close. */
  async function endNow() {
    endedEarly.current = true;
    setConfirmEnd(false);
    if (view.k === 'items' && !submitting.current) {
      submitting.current = true;
      try { await api.submit(start.date, view.b, responses.current); } catch { /* partial save is best effort */ }
      submitting.current = false;
    }
    setView({ k: 'close' });
  }

  async function finish(endedEarly: boolean, strain: number | null, mood: number | null) {
    try {
      const res = await api.finish(start.date, strain, mood, endedEarly);
      setView({ k: 'brief', res });
    } catch (e) { setErr((e as Error).message); }
  }

  const header = (
    <div className="session-bar">
      <span>{view.k === 'brief' ? 'Done' : block ? block.title : 'Close'}</span>
      {(view.k === 'items' || view.k === 'fade') && liveScore && <span className="timer" aria-label="Block time left">{fmtClock(budgetMs - elapsed)}</span>}
      {view.k !== 'brief' && view.k !== 'close' && (
        confirmEnd
          ? <span className="end-confirm">End now? Your progress is saved. <button onClick={endNow}>Yes, end</button> <button onClick={() => setConfirmEnd(false)}>Keep going</button></span>
          : <button className="ghost" onClick={() => setConfirmEnd(true)}>End session</button>
      )}
    </div>
  );

  return (
    <main className="session">
      {header}
      {err && <p className="error" role="alert">{err} <button onClick={() => setErr(null)}>Dismiss</button></p>}

      {view.k === 'intro' && block && (
        <section className="block-intro">
          <h2>{block.title}</h2>
          <p>{block.intro}</p>
          <p className="hint">{block.minutes} min{block.scored ? '' : ' · not scored'}</p>
          {start.skipIgnite && block.kind === 'ignite' && <p className="hint">Skipped today after your check-in. It isn't scored, so nothing is lost.</p>}
          <button className="primary" onClick={() => begin(block.idx)}>{start.skipIgnite && block.kind === 'ignite' ? 'Continue' : 'Begin'}</button>
        </section>
      )}

      {view.k === 'fade' && block && <FadeView seconds={block.minutes * 60} elapsedMs={elapsed} onSkip={() => submit(block.idx)} />}

      {view.k === 'items' && block && (
        <ItemView key={block.items[view.i].id} item={block.items[view.i]} feedback={block.kind === 'ignite'}
          onDone={(r) => {
            responses.current[block.items[view.i].id] = r;
            if (Date.now() > deadline) { submit(block.idx); return; }
            if (view.i + 1 < block.items.length) setView({ k: 'items', b: view.b, i: view.i + 1 });
            else submit(block.idx);
          }} />
      )}

      {view.k === 'blockDone' && block && (
        <section className="block-intro">
          <h2>{block.title}: done</h2>
          {block.phase === 'S3' && <p>Warm-up complete.</p>}
          {block.phase === 'S2' && view.acc !== null && <p>Round accuracy: {Math.round(view.acc * 100)}%</p>}
          {block.phase === 'S0' && <p>Saved. Feedback comes at the end.</p>}
          {view.lighten ? (
            <div className="notice">
              <p>That block was well below your usual level. That's normal on some days. Would you like to stop here?</p>
              <button onClick={() => { endedEarly.current = true; setView({ k: 'close' }); }}>End here (result saved)</button> <button className="primary" onClick={() => next(view.b)}>Continue</button>
            </div>
          ) : <button className="primary" onClick={() => next(view.b)}>Continue</button>}
        </section>
      )}

      {view.k === 'close' && <CloseForm onSubmit={(s, m) => finish(endedEarly.current, s, m)} />}
      {view.k === 'brief' && <BriefView res={view.res} onExit={onExit} />}
    </main>
  );
}

function FadeView({ seconds, elapsedMs, onSkip }: { seconds: number; elapsedMs: number; onSkip: () => void }) {
  const cycle = (elapsedMs / 1000) % 10;
  return (
    <section className="fade">
      <p className="breath">{cycle < 4 ? 'Breathe in slowly…' : 'Breathe out slowly…'}</p>
      <label className="hint" htmlFor="predict">What might the next topic explain? (Just for you; not saved.)</label>
      <textarea id="predict" rows={3} />
      <p className="hint small">Quiet phase begins in {Math.max(0, Math.ceil(seconds - elapsedMs / 1000))} s</p>
      {elapsedMs > 20_000 && <button className="ghost" onClick={onSkip}>I'm settled, continue</button>}
    </section>
  );
}

function Scale({ label, low, high, value, onChange }: { label: string; low: string; high: string; value: number | null; onChange: (v: number) => void }) {
  return (
    <fieldset className="scale">
      <legend>{label}</legend>
      <div className="options row">
        {[1, 2, 3, 4, 5].map((v) => <button key={v} type="button" className={`opt chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>{v}</button>)}
      </div>
      <p className="hint small">1 = {low} · 5 = {high}</p>
    </fieldset>
  );
}

function CloseForm({ onSubmit }: { onSubmit: (strain: number | null, mood: number | null) => void }) {
  const [strain, setStrain] = useState<number | null>(null);
  const [mood, setMood] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="close">
      <h2>Close</h2>
      <p>Two quick questions. They help Kinetrix spot overload early.</p>
      <Scale label="How much strain did that feel like?" low="easy" high="very straining" value={strain} onChange={setStrain} />
      <Scale label="How is your mood now?" low="low" high="good" value={mood} onChange={setMood} />
      <button className="primary" disabled={busy} onClick={() => { setBusy(true); onSubmit(strain, mood); }}>See today's summary</button>
    </section>
  );
}

function BriefView({ res, onExit }: { res: Finish; onExit: () => void }) {
  const b = res.brief;
  return (
    <section className="close">
      <h2>Today's summary</h2>
      <dl className="brief">
        <dt>One gain</dt><dd>{b.gain}</dd>
        <dt>One error</dt><dd>{b.error ? <>{b.error}<br /><span className="hint">Answer: {b.errorAnswer}</span></> : 'No errors in the scored blocks.'}</dd>
        <dt>Next review</dt><dd>{b.nextReview ? new Date(`${b.nextReview}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'Nothing scheduled'}</dd>
        <dt>Points</dt><dd>{res.norm}{res.flagged ? ' · not ranked this time (timing check)' : ''}{res.endedEarly ? ' · ended early, saved' : ''}</dd>
      </dl>
      <p className="hint">That's all for today. A few quiet minutes away from screens is a nice way to finish.</p>
      <button className="primary" onClick={onExit}>Back to home</button>
    </section>
  );
}
