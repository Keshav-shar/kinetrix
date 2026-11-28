// Dashboard (own data only) and weekly leaderboard.
import { useEffect, useState } from 'react';
import { SYSTEMS, type SystemId } from '@engine/types.ts';
import { weekStart, addDays } from '@engine/time.ts';
import { recentResults, supabase, type Profile, type ResultRow } from '../api.ts';

export function Dashboard({ profile }: { profile: Profile }) {
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  useEffect(() => { recentResults(28).then(setRows).catch(() => setRows([])); }, []);
  if (!rows) return <main className="narrow"><p>Loading…</p></main>;

  const agg: Partial<Record<SystemId, { c: number; n: number }>> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.systems) as [SystemId, { acc: number; n: number }][]) {
    const a = (agg[k] ??= { c: 0, n: 0 }); a.c += v.acc * v.n; a.n += v.n;
  }
  return (
    <main className="narrow">
      <h1>Your last 4 weeks</h1>
      <p className="hint">{rows.length} session{rows.length === 1 ? '' : 's'}. Accuracy by skill area. These are practice scores, not measures of brain regions.</p>
      <figure className="bars" aria-label="Accuracy by skill area, last 28 days">
        {SYSTEMS.map((s) => {
          const a = agg[s.id];
          const pct = a ? Math.round((a.c / a.n) * 100) : null;
          const lvl = profile.levels?.[s.id]?.level ?? 1;
          return (
            <div className="bar-row" key={s.id} title={pct === null ? `${s.name}: no items yet` : `${s.name}: ${pct}% over ${a!.n} items · level ${lvl}`}>
              <span className="bar-label">{s.name}</span>
              <span className="bar-track">{pct !== null && <span className="bar-fill" style={{ width: `${Math.max(pct, 1)}%` }} />}</span>
              <span className="bar-value">{pct === null ? '–' : `${pct}%`} <span className="hint small">L{lvl}</span></span>
            </div>
          );
        })}
      </figure>
      <h2>Sessions</h2>
      <table className="table">
        <thead><tr><th>Date</th><th>Mode</th><th>Points</th><th>Strain</th><th>Mood</th><th>Note</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.quiz_date}>
              <td>{r.quiz_date}</td><td>{r.mode} min</td><td>{r.norm}</td><td>{r.strain ?? '–'}</td><td>{r.mood ?? '–'}</td>
              <td>{[r.ended_early && 'ended early', r.flagged && 'not ranked'].filter(Boolean).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint small">Kept for 180 days, then rolled into monthly averages.</p>
    </main>
  );
}

interface BoardRow { rank: number; handle: string; total: number; counted: number; is_me: boolean }

export function Board({ profile }: { profile: Profile }) {
  const thisWeek = weekStart(new Date().toISOString().slice(0, 10));
  const [week, setWeek] = useState(thisWeek);
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  useEffect(() => {
    setRows(null);
    supabase.rpc('weekly_leaderboard', { p_week: week }).then(({ data }) => setRows((data ?? []) as BoardRow[]));
  }, [week]);
  if (profile.settings.board_opt_out) return <main className="narrow"><h1>Weekly board</h1><p>You've hidden the board. You can turn it back on in Settings.</p></main>;
  return (
    <main className="narrow">
      <h1>Weekly board</h1>
      <p className="hint">Each person's best 4 sessions this week (max 4,000). Missing days costs nothing. First-14-day baselines and timing-flagged sessions aren't ranked.</p>
      <div className="options row">
        <button className={`opt chip ${week === thisWeek ? 'on' : ''}`} onClick={() => setWeek(thisWeek)}>This week</button>
        <button className={`opt chip ${week !== thisWeek ? 'on' : ''}`} onClick={() => setWeek(addDays(thisWeek, -7))}>Last week</button>
      </div>
      {!rows ? <p>Loading…</p> : rows.length === 0 ? <p>No ranked sessions yet this week.</p> : (
        <table className="table">
          <thead><tr><th>#</th><th>Handle</th><th>Points</th><th>Sessions counted</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.handle} className={r.is_me ? 'me' : ''}><td>{r.rank}</td><td>{r.handle}{r.is_me ? ' (you)' : ''}</td><td>{r.total}</td><td>{r.counted}/4</td></tr>)}</tbody>
        </table>
      )}
    </main>
  );
}
