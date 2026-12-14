// Runs a session block by block. Fixed end, no "one more round", End session always available.
import { useEffect, useRef, useState } from 'react';
import type { BlockPublic, ItemResponse } from '@engine/types.ts';
import { HOW_TO } from '@engine/howto.ts';
import { api, type Finish, type RewriteReview, type Settings, type Start } from '../api.ts';
import { ItemView } from '../runner/ItemView.tsx';
import { HowToCard } from '../runner/HowToCard.tsx';
import { firstCur, hasPlay, nextCur, withLevel, type Cur } from '../runner/sets.ts';
import { AudioChip } from '../runner/AudioChip.tsx';
import { useComfort } from '../comfort.tsx';

type View =
  | { k: 'intro'; b: number }
  | { k: 'items'; b: number; cur: Cur }
  | { k: 'fade'; b: number }
  | { k: 'blockDone'; b: number; acc: number | null; lighten: boolean; review?: RewriteReview[]; peaks: [string, number][] }
  | { k: 'close' }
  | { k: 'brief'; res: Finish };

const fmtClock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Module scope: used by the initial-state function during the first render.
const isCloseLike = (b: BlockPublic) => b.kind === 'close' || b.kind === 'review';

/** Once the block time is up, the current item may still finish; after this much extra time the block ends anyway. */
const OVERRUN_MS = 60_000;

export function Session({ start, onExit, onSaveSettings }: { start: Start; onExit: () => void; onSaveSettings?: (s: Settings) => void }) {
  const { setPhase, setBlockKind, setFade, liveScore, settings } = useComfort();
  const blocks = start.session.blocks;
  const [view, setView] = useState<View>(() => firstView(start.blockIdx));
  const [err, setErr] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const responses = useRef<Record<string, ItemResponse>>({});
  const blockStart = useRef(0);
  const submitting = useRef(false);
  const endedEarly = useRef(false);
  const [tick, setTick] = useState(0);
  // how-to cards: shown once per game per block; the block clock pauses while one is open
  const seenHowTo = useRef(new Set<string>());
  const pausedMs = useRef(0);
  const pauseStart = useRef<number | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(settings.hideHowTo ?? []));
  /** Highest level reached per set in the current block (shown when the block ends). */
  const peaks = useRef<Map<string, number>>(new Map());
  /** Time a finishing item ran past its block, taken back from later blocks so the session keeps its fixed end. */
  const debtMs = useRef(0);
  const blockBudget = useRef(0);

  function firstView(idx: number): View {
    if (idx >= blocks.length || isCloseLike(blocks[idx])) return { k: 'close' };
    return { k: 'intro', b: idx };
  }
  const block = 'b' in view ? blocks[view.b] : null;
  const current = view.k === 'items' ? view.cur.item : null;
  const howTo = current && !hidden.has(current.game) && !seenHowTo.current.has(`${block!.idx}/${current.game}`) ? HOW_TO[current.game] : undefined;
  if (howTo && pauseStart.current === null) pauseStart.current = performance.now();

  useEffect(() => {
    if (view.k === 'close' || view.k === 'brief') { setPhase('close'); setBlockKind(null); }
    else if (block) { setPhase(block.phase); setBlockKind(block.kind); }
  }, [view.k, block?.idx]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { setPhase('home'); setBlockKind(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // block timer (time caps are enforced; only lively phases show it)
  useEffect(() => {
    if (view.k !== 'items' && view.k !== 'fade') return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [view.k]);
  const budgetMs = block ? (blockBudget.current || block.minutes * 60_000) : 0;
  const pausedNow = pauseStart.current !== null ? performance.now() - pauseStart.current : 0;
  const elapsed = view.k === 'items' || view.k === 'fade' ? performance.now() - blockStart.current - pausedMs.current - pausedNow : 0;
  // once per second: stepwise fade progress and the block time cap. When time is up the
  // current item still finishes (it isn't thrown away), unless it runs far over.
  const timeUp = view.k === 'items' && elapsed > budgetMs;
  useEffect(() => {
    if (view.k === 'items' && !howTo && elapsed > budgetMs + OVERRUN_MS) submit(view.b);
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
      if (blk.kind !== 'fade') {
        const used = performance.now() - blockStart.current - pausedMs.current;
        debtMs.current += Math.max(0, used - blockBudget.current);
      }
      const r = await api.submit(start.date, b, skipped ? {} : responses.current);
      responses.current = {};
      const pk = [...peaks.current.entries()];
      peaks.current = new Map();
      if (!hasPlay(blk)) next(b);
      else setView({ k: 'blockDone', b, acc: r.acc, lighten: r.suggestLighten, review: r.review, peaks: pk });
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
    pausedMs.current = 0; pauseStart.current = null;
    peaks.current = new Map();
    const full = blk.minutes * 60_000;
    blockBudget.current = blk.kind === 'fade' ? full : Math.max(full * 0.5, full - debtMs.current);
    debtMs.current -= full - blockBudget.current;
    const cur = firstCur(blk, start);
    if (blk.kind === 'fade') { setFade(0); setView({ k: 'fade', b }); }
    else if (!cur || (start.skipIgnite && blk.kind === 'ignite')) submit(b);
    else setView({ k: 'items', b, cur });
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
      {(view.k === 'items' || view.k === 'fade') && liveScore && <span className="timer" aria-label="Block time left">{timeUp ? 'last item' : fmtClock(budgetMs - elapsed)}</span>}
      <AudioChip onSave={onSaveSettings} />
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
          {start.skipIgnite && block.kind === 'ignite' && <p className="hint">Skipped today after your check-in. A skipped Ignite doesn't count, so nothing is lost.</p>}
          <button className="primary" onClick={() => begin(block.idx)}>{start.skipIgnite && block.kind === 'ignite' ? 'Continue' : 'Begin'}</button>
        </section>
      )}

      {view.k === 'fade' && block && <FadeView seconds={block.minutes * 60} elapsedMs={elapsed} onSkip={() => submit(block.idx)} />}

      {view.k === 'items' && block && current && howTo && (
        <HowToCard title={current.title.replace(/ \(review\)$/, '')} howto={howTo} onDone={(hide) => {
          seenHowTo.current.add(`${block.idx}/${current.game}`);
          if (pauseStart.current !== null) { pausedMs.current += performance.now() - pauseStart.current; pauseStart.current = null; }
          if (hide) {
            const next = new Set(hidden).add(current.game);
            setHidden(next);
            onSaveSettings?.({ ...settings, hideHowTo: [...next] });
          } else setTick((x) => x + 1);
        }} />
      )}

      {view.k === 'items' && block && !howTo && (
        <ItemView key={view.cur.item.id} item={view.cur.item} feedback={block.kind === 'ignite'}
          showLevel={liveScore} trend={view.cur.set?.trend ?? null}
          onDone={(r) => {
            const cur = view.cur;
            const sent = withLevel(cur, r);
            responses.current[cur.item.id] = sent;
            if (cur.set) peaks.current.set(cur.item.title, Math.max(peaks.current.get(cur.item.title) ?? 0, cur.item.level));
            if (Date.now() > deadline || timeUp) { submit(block.idx); return; }
            const nxt = nextCur(block, start, cur, sent);
            if (nxt) setView({ k: 'items', b: view.b, cur: nxt });
            else submit(block.idx);
          }} />
      )}

      {view.k === 'blockDone' && block && (
        <section className="block-intro">
          <h2>{block.title}: done</h2>
          {(block.phase === 'S3' || block.phase === 'S2') && view.acc !== null && <p>Accuracy: {Math.round(view.acc * 100)}%</p>}
          {(block.phase === 'S3' || block.phase === 'S2') && view.peaks.length > 0 && (
            <p className="hint">Highest level reached: {view.peaks.map(([g, l]) => `${g} L${l}`).join(' · ')}</p>
          )}
          {block.phase === 'S0' && !view.review?.length && <p>Saved. Feedback comes at the end.</p>}
          {view.review?.map((r) => <RewriteReviewView key={r.itemId} r={r} />)}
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

/** The original passage with recalled words marked; missed words are underlined. */
function RewriteReviewView({ r }: { r: RewriteReview }) {
  const got = r.hit.filter(Boolean).length;
  return (
    <div className="rewrite-review">
      <p><strong>{Math.round(r.acc * 100)}%</strong> · you recalled {got} of {r.words.length} words in order.</p>
      <p className="hint small">Marked words matched. <span className="miss-word">Underlined</span> words were missed.</p>
      <p className="rw-text">{r.words.map((w, i) => <span key={i} className={r.hit[i] ? 'hit-word' : 'miss-word'}>{w} </span>)}</p>
      {r.source && <p className="hint small">Source: {r.source}</p>}
    </div>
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
