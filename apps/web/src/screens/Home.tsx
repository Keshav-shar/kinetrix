// Home: countdown to the global time, today's session, 20/30 choice, check-in.
import { useEffect, useState } from 'react';
import { loadAdvice, type CheckIn } from '@engine/safety.ts';
import type { Mode } from '@engine/types.ts';
import { api, ApiError, recentResults, type Profile, type Start, type Status } from '../api.ts';
import { localTime } from '../comfort.tsx';

const TYPE_TEXT: Record<string, string> = {
  A: 'Spark to Deep: lively warm-up, short rounds, a fade, then quiet deep work.',
  B: 'Control and decisions: switching, parallel lanes, planning, then quiet heavy computation.',
  C: 'Quiet endurance: calm from the start, steady attention, no sound.',
};

const until = (iso: string, now: number) => {
  const s = Math.max(0, Math.round((Date.parse(iso) - now) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h} h ${m} min` : `${m}:${String(sec).padStart(2, '0')}`;
};

/** Large H:M:S countdown. Screen readers get the short text form via the label, not every tick. */
function Countdown({ to, now, label }: { to: string; now: number; label: string }) {
  const s = Math.max(0, Math.round((Date.parse(to) - now) / 1000));
  const cells: [string, number][] = [['hrs', Math.floor(s / 3600)], ['min', Math.floor((s % 3600) / 60)], ['sec', s % 60]];
  return (
    <div className="countdown" role="timer" aria-label={`${label} ${until(to, now)}`}>
      <p className="hint small cd-label">{label}</p>
      <div className="cd-digits" aria-hidden="true">
        {cells.map(([u, v], i) => (
          <span key={u} className="cd-group">
            {i > 0 && <span className="cd-sep">:</span>}
            <span className="cd-cell"><b>{String(v).padStart(2, '0')}</b><i>{u}</i></span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Pick<T extends number>({ label, value, onChange, opts }: { label: string; value: T | null; onChange: (v: T) => void; opts: [T, string][] }) {
  return (
    <fieldset className="scale">
      <legend>{label}</legend>
      <div className="options row">{opts.map(([v, l]) => <button key={v} type="button" className={`opt chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>
    </fieldset>
  );
}

export function Home({ profile, onStart }: { profile: Profile; onStart: (s: Start) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState<Mode>(profile.settings.defaultMode ?? 20);
  const [sleep, setSleep] = useState<1 | 2 | 3 | null>(null);
  const [energy, setEnergy] = useState<1 | 2 | 3 | null>(null);
  const [mood, setMood] = useState<1 | 2 | 3 | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [load, setLoad] = useState<'none' | 'lighten' | 'break'>('none');
  const [busy, setBusy] = useState(false);

  const refresh = () => api.status().then(setStatus).catch((e) => setErr(e.message));
  useEffect(() => { refresh(); recentResults(14).then((r) => setLoad(loadAdvice(r))).catch(() => {}); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (status && status.state === 'closed' && Date.parse(status.nextOpening) <= now) refresh(); }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  const tired = sleep === 1 || energy === 1 || mood === 1;
  useEffect(() => { if (tired) setMode(20); }, [tired]);

  const start = async () => {
    setBusy(true); setErr(null);
    try {
      const checkIn: CheckIn | undefined = sleep && energy && mood ? { sleep, energy, mood } : undefined;
      onStart(await api.start(status?.state === 'in_progress' && status.mode ? status.mode : mode, checkIn));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not start. Check your connection.');
      refresh();
    } finally { setBusy(false); }
  };

  if (!status) return (
    <main className="narrow">
      <h1>Hi, {profile.handle}</h1>
      {err ? (
        <>
          <p className="error">Couldn't load today's session: {err}</p>
          <button className="primary" onClick={() => { setErr(null); refresh(); }}>Try again</button>
        </>
      ) : <p>Loading…</p>}
    </main>
  );
  const t = status.config.quizUtcTime;
  const inBaseline = new Date().toISOString().slice(0, 10) < profile.baseline_until;
  const allDay = status.config.accessMode === 'day';
  const startCloses = status.closesAt
    ?? (status.openDate ? new Date(Date.parse(`${status.openDate}T${t}:00Z`) + status.config.startWindowMin * 60_000).toISOString() : null);
  const nextAt = new Date(status.nextOpening).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <main className="narrow">
      <h1>Hi, {profile.handle}</h1>
      {load !== 'none' && (
        <div className="notice" role="status">
          {load === 'lighten'
            ? <p>Your last few sessions felt heavy. Consider the 20-minute mode or a day off. Skipping costs nothing on the weekly board (it counts your best 4 days).</p>
            : <p>Sessions have felt heavy for over a week. Take a few days' break and review your load. If dread, low mood or poor sleep continue, consider talking to someone you trust or a health professional.</p>}
        </div>
      )}

      {status.state === 'closed' && (
        <section className="card-panel">
          <p className="hint">Next session · {status.type ? TYPE_TEXT[status.type] : ''}</p>
          <p className="big">{localTime(t)}</p>
          <Countdown to={status.nextOpening} now={now} label="Opens in" />
          <p>{allDay ? 'Start any time during the day.' : 'Everyone starts in the same window.'}</p>
        </section>
      )}

      {status.state === 'done' && (
        <section className="card-panel">
          <p className="big">Done for today</p>
          <p>{allDay ? `Tomorrow's quiz opens at ${nextAt}.` : `Next session at ${localTime(t)}.`}</p>
          <Countdown to={status.nextOpening} now={now} label="Next session in" />
        </section>
      )}

      {(status.state === 'open' || status.state === 'in_progress') && (
        <section className="card-panel">
          <p className="hint">Today · {status.type ? TYPE_TEXT[status.type] : ''}</p>
          {startCloses && status.state === 'open' && <Countdown to={startCloses} now={now} label={allDay ? "Today's quiz closes in" : 'Start window closes in'} />}
          {status.state === 'in_progress' ? (
            <p>You have a session in progress ({status.mode} min).</p>
          ) : (
            <>
              <Pick label="Session length" value={mode} onChange={setMode} opts={[[20, '20 min (max 667)'], [30, '30 min (max 1000)']]} />
              <p className="hint small">Points per minute are the same in both. The weekly board counts your best 4 sessions.</p>
              <h2>Quick check-in</h2>
              <Pick label="Sleep last night" value={sleep} onChange={setSleep} opts={[[1, 'Poor'], [2, 'OK'], [3, 'Good']]} />
              <Pick label="Energy now" value={energy} onChange={setEnergy} opts={[[1, 'Low'], [2, 'OK'], [3, 'High']]} />
              <Pick label="Mood now" value={mood} onChange={setMood} opts={[[1, 'Low'], [2, 'OK'], [3, 'Good']]} />
              {tired && <p className="notice">Lighter day: the warm-up will be skipped (it isn't scored) and 20 minutes is selected. Taking today off is fine too.</p>}
            </>
          )}
          <button className="primary" disabled={busy} onClick={start}>{status.state === 'in_progress' ? 'Resume' : 'Start'}</button>
          <p className="hint small">Stop if you notice a headache, eye strain or rising frustration. You can end any time and your progress is saved.</p>
        </section>
      )}
      {inBaseline && <p className="hint">Calm baseline until {profile.baseline_until}: you're not ranked yet.</p>}
      {err && <p className="error">{err}</p>}
    </main>
  );
}
