// Sign in / sign up (Supabase Auth), onboarding and settings.
import { useState } from 'react';
import { supabase, type AudioMode, type Profile, type Settings as S } from '../api.ts';
import { AUDIO_MODES } from '../audio.ts';
import { downloadIcs, localTime } from '../comfort.tsx';

type AuthMode = 'in' | 'up' | 'forgot';

/** Reads Supabase's redirect errors (e.g. an expired confirmation link) from the URL hash. */
function linkError(): string | null {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  const code = h.get('error_code');
  if (!code) return null;
  return code === 'otp_expired'
    ? 'That email link has expired or was already used. Request a new one below.'
    : (h.get('error_description') ?? 'That link could not be used.').replace(/\+/g, ' ');
}

export function Auth() {
  const [mode, setMode] = useState<AuthMode>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(() => linkError());
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const redirectTo = location.origin;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null); setUnconfirmed(false);
    if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      setBusy(false);
      // Same message whether or not the account exists, so the form doesn't reveal who has one.
      if (error && /rate|limit|seconds/i.test(error.message)) setMsg('Too many emails requested. Please wait a few minutes and try again.');
      else if (error) setMsg(error.message);
      else setSentTo(email);
      return;
    }
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) {
        if (/not confirmed/i.test(error.message)) { setUnconfirmed(true); setMsg('Please confirm your email first. Check your inbox (and spam).'); }
        else setMsg(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);
      }
      return;
    }
    const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
    setBusy(false);
    if (error) setMsg(error.message);
    else if (!data.session) setSentTo(email); // email confirmation required
  };

  const resend = async (to: string) => {
    setBusy(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email: to, options: { emailRedirectTo: redirectTo } });
    setBusy(false);
    setMsg(error ? (/rate|limit|seconds/i.test(error.message) ? 'Please wait a minute before requesting another email.' : error.message) : 'Sent again. Use the newest link.');
  };

  return (
    <main className="narrow landing">
      <p className="eyebrow">Daily brain training · one session · fixed end</p>
      <h1>Kinetrix</h1>
      <p className="lede">Lively start, quiet finish. Everyone gets the same session at the same time each day.</p>
      <div className="filmstrip-rule" aria-hidden="true" />
      {sentTo ? (
        <section className="auth-card">
          <span className="tag">Check your inbox</span>
          <p>{mode === 'forgot' ? 'If an account exists for' : 'We sent a confirmation link to'} <strong>{sentTo}</strong>.{' '}
            {mode === 'forgot' ? 'Open it to set a new password.' : 'Open it to activate your account, then sign in.'}</p>
          <p className="hint small">Nothing after a few minutes? Check spam, or send it again.</p>
          {mode === 'up' && <button onClick={() => resend(sentTo)} disabled={busy}>Resend confirmation</button>}
          <button className="link" onClick={() => { setSentTo(null); setMode('in'); setMsg(null); }}>Back to sign in</button>
          {msg && <p className="notice" role="status">{msg}</p>}
        </section>
      ) : (
        <section className="auth-card">
          <span className="tag">{mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Reset password'}</span>
          <form onSubmit={submit} className="stack">
            <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            {mode !== 'forgot' && (
              <label>Password<input type="password" required minLength={10} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
                {mode === 'up' && <span className="hint small">At least 10 characters.</span>}
              </label>
            )}
            <button className="primary" disabled={busy}>{mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Email me a reset link'}</button>
          </form>
          {import.meta.env.VITE_GOOGLE_AUTH === 'true' && mode !== 'forgot' && (
            <button className="ghost" onClick={() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })}>Continue with Google</button>
          )}
          {msg && <p className="notice" role="status">{msg}</p>}
          {unconfirmed && <button onClick={() => resend(email)} disabled={busy}>Resend confirmation email</button>}
          <p className="hint">
            {mode === 'in'
              ? <>New here? <button className="link" onClick={() => { setMode('up'); setMsg(null); }}>Create an account</button> · <button className="link" onClick={() => { setMode('forgot'); setMsg(null); }}>Forgot password?</button></>
              : <>Have an account? <button className="link" onClick={() => { setMode('in'); setMsg(null); }}>Sign in</button></>}
          </p>
        </section>
      )}
      <p className="hint small">Kinetrix stores your email (for sign-in), a public handle and short session summaries. No raw answers are kept. Not medical advice.</p>
    </main>
  );
}

/** Shown after opening a password-reset link (Supabase PASSWORD_RECOVERY event). */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <main className="narrow landing">
      <h1>New password</h1>
      <section className="auth-card">
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true);
          const { error } = await supabase.auth.updateUser({ password });
          setBusy(false);
          if (error) setMsg(error.message); else onDone();
        }}>
          <label>New password<input type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="primary" disabled={busy}>Save password</button>
        </form>
        {msg && <p className="error">{msg}</p>}
      </section>
    </main>
  );
}

export function Onboard({ quizUtcTime, allDay = false, onDone }: { quizUtcTime: string; allDay?: boolean; onDone: () => void }) {
  const [handle, setHandle] = useState('');
  const [age, setAge] = useState(false);
  const [sound, setSound] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    const { data: u } = await supabase.auth.getUser();
    const settings: S = { sound, reducedMotion: reduced, defaultMode: 20 };
    const { error } = await supabase.from('profiles').insert({ user_id: u.user!.id, handle, age_confirmed: age, settings });
    if (error) setErr(error.code === '23505' ? 'That handle is taken.' : error.message);
    else onDone();
  };
  return (
    <main className="narrow landing">
      <p className="eyebrow">Account ready</p>
      <h1>Welcome</h1>
      <form onSubmit={save} className="stack auth-card">
        <label>Public handle (shown on the weekly board)
          <input required pattern="[A-Za-z0-9_]{3,20}" title="3-20 letters, numbers or _" value={handle} onChange={(e) => setHandle(e.target.value)} />
        </label>
        <label className="check"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Short sounds in lively phases (off in quiet phases)</label>
        <label className="check"><input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} /> Reduce motion</label>
        <label className="check"><input type="checkbox" required checked={age} onChange={(e) => setAge(e.target.checked)} /> I am 13 or older and understand Kinetrix is practice, not medical treatment</label>
        <div className="notice">
          {allDay
            ? <p>There's one new session each day. You can start it <strong>any time during the day</strong>, once.</p>
            : <p>The daily session opens for everyone at <strong>{localTime(quizUtcTime)}</strong> your time, and you can start any time in the next 60 minutes.</p>}
          <p>Your first 14 days are calm baseline weeks: you play normally but aren't ranked yet.</p>
          <button type="button" className="ghost" onClick={() => downloadIcs(quizUtcTime)}>Add daily time to my calendar</button>
        </div>
        {err && <p className="error">{err}</p>}
        <button className="primary">Start</button>
      </form>
    </main>
  );
}

export function Settings({ profile, quizUtcTime, onSaved }: { profile: Profile; quizUtcTime: string; onSaved: (s: S) => void }) {
  const [s, setS] = useState<S>(profile.settings ?? {});
  const [saved, setSaved] = useState(false);
  const [del, setDel] = useState('');
  const set = <K extends keyof S>(k: K, v: S[K]) => { setS({ ...s, [k]: v }); setSaved(false); };
  const save = async () => {
    const { error } = await supabase.from('profiles').update({ settings: s }).eq('user_id', profile.user_id);
    if (!error) { setSaved(true); onSaved(s); }
  };
  return (
    <main className="narrow">
      <h1>Settings</h1>
      <div className="stack">
        <label className="check"><input type="checkbox" checked={!!s.sound} onChange={(e) => set('sound', e.target.checked)} /> Short sounds in lively phases</label>
        <label className="check"><input type="checkbox" checked={!!s.reducedMotion} onChange={(e) => set('reducedMotion', e.target.checked)} /> Reduce motion</label>
        <label className="check"><input type="checkbox" checked={!!s.highContrast} onChange={(e) => set('highContrast', e.target.checked)} /> High contrast</label>
        <label>Text size
          <select value={s.fontScale ?? 1} onChange={(e) => set('fontScale', Number(e.target.value) as 1)}>
            <option value={1}>Normal</option><option value={1.15}>Large</option><option value={1.3}>Larger</option>
          </select>
        </label>
        <label>Default session length
          <select value={s.defaultMode ?? 20} onChange={(e) => set('defaultMode', Number(e.target.value) as 20)}>
            <option value={20}>20 minutes</option><option value={30}>30 minutes</option>
          </select>
        </label>
        <fieldset className="stack">
          <legend>Background audio by section</legend>
          <p className="hint small">Generated in the browser. Off by default. Focus sounds and binaural beats have no proven effect; pick what you like. Disturb practises working through noise.</p>
          {([['ignite', 'Ignite'], ['engage', 'Engage and dual task'], ['quiet', 'Quiet blocks (deep, planning, compute)']] as const).map(([sec, label]) => (
            <label key={sec}>{label}
              <select value={s.audio?.[sec] ?? 'none'} onChange={(e) => set('audio', { ...s.audio, [sec]: e.target.value as AudioMode })}>
                {AUDIO_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
          ))}
          <label>Volume
            <input type="range" min={0} max={1} step={0.05} value={s.audio?.volume ?? 0.5} onChange={(e) => set('audio', { ...s.audio, volume: Number(e.target.value) })} />
          </label>
        </fieldset>
        <label className="check"><input type="checkbox" checked={!!s.board_opt_out} onChange={(e) => set('board_opt_out', e.target.checked)} /> Hide me from the leaderboard and hide the board</label>
        {!!s.hideHowTo?.length && (
          <button type="button" className="ghost" onClick={() => set('hideHowTo', [])}>Show all {s.hideHowTo.length} hidden how-to cards again</button>
        )}
        <button className="primary" onClick={save}>{saved ? 'Saved' : 'Save'}</button>
        <button className="ghost" onClick={() => downloadIcs(quizUtcTime)}>Download calendar reminder (.ics)</button>
        <button className="ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
      <section className="danger">
        <h2>Delete account</h2>
        <p className="hint">Permanently deletes your profile, results and reviews. Type DELETE to confirm.</p>
        <input value={del} onChange={(e) => setDel(e.target.value)} aria-label="Type DELETE to confirm" />
        <button disabled={del !== 'DELETE'} onClick={async () => { await supabase.rpc('delete_my_account'); await supabase.auth.signOut(); }}>Delete permanently</button>
      </section>
    </main>
  );
}
