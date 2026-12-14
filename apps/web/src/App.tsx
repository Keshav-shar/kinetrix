import { useEffect, useState } from 'react';
import type { Session as AuthSession } from '@supabase/supabase-js';
import { configured, loadProfile, saveSettings, supabase, type Profile, type Settings as S, type Start } from './api.ts';
import { ComfortProvider } from './comfort.tsx';
import { Auth, NewPassword, Onboard, Settings } from './screens/Account.tsx';
import { Home } from './screens/Home.tsx';
import { Session } from './screens/Session.tsx';
import { Board, Dashboard } from './screens/Progress.tsx';
import { About } from './screens/About.tsx';

type Tab = 'home' | 'dashboard' | 'board' | 'settings' | 'about';
const TABS: [Tab, string][] = [['home', 'Today'], ['dashboard', 'Progress'], ['board', 'Weekly board'], ['settings', 'Settings'], ['about', 'About']];

export function App() {
  const [auth, setAuth] = useState<AuthSession | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [quizTime, setQuizTime] = useState('14:30');
  const [allDay, setAllDay] = useState(false);
  const [tab, setTab] = useState<Tab>(() => (TABS.some(([t]) => `#/${t}` === location.hash) ? (location.hash.slice(2) as Tab) : 'home'));
  const [recovering, setRecovering] = useState(false);
  const [start, setStart] = useState<Start | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setAuth(data.session));
    const { data } = supabase.auth.onAuthStateChange((e, s) => { setAuth(s); if (e === 'PASSWORD_RECOVERY') setRecovering(true); });
    supabase.from('app_config').select('*').eq('id', 1).maybeSingle().then(({ data: c }) => { if (c) { setQuizTime(c.quiz_utc_time); setAllDay(c.access_mode === 'day'); } });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => { if (auth) loadProfile().then(setProfile); else if (auth === null) setProfile(undefined); }, [auth]);
  // Hash routing that never overwrites Supabase auth redirects (#access_token=..., #error=...) before they're handled.
  useEffect(() => {
    if (auth === undefined || /[=&]/.test(location.hash)) return;
    history.replaceState(null, '', `#/${tab}`);
  }, [tab, auth]);

  if (!configured) return <main className="narrow"><h1>Kinetrix</h1><p>Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/web/.env.local (see README).</p></main>;
  if (auth === undefined) return <main className="narrow"><p>Loading…</p></main>;
  if (!auth) return <ComfortProvider settings={{}}><Auth /></ComfortProvider>;
  if (recovering) return <ComfortProvider settings={{}}><NewPassword onDone={() => setRecovering(false)} /></ComfortProvider>;
  if (profile === undefined) return <main className="narrow"><p>Loading…</p></main>;
  if (profile === null) return <ComfortProvider settings={{}}><Onboard quizUtcTime={quizTime} allDay={allDay} onDone={() => loadProfile().then(setProfile)} /></ComfortProvider>;

  const onSaved = (s: S) => setProfile({ ...profile, settings: s });
  return (
    <ComfortProvider settings={profile.settings ?? {}}>
      {start ? (
        <Session start={start} onExit={() => { setStart(null); setTab('home'); }}
          onSaveSettings={(s) => { setProfile({ ...profile, settings: s }); saveSettings(profile.user_id, s); }} />
      ) : (
        <>
          <nav className="nav" aria-label="Main">
            <span className="brand">Kinetrix</span>
            {TABS.map(([t, l]) => <button key={t} className={tab === t ? 'on' : ''} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>{l}</button>)}
          </nav>
          {tab === 'home' && <Home profile={profile} onStart={setStart} />}
          {tab === 'dashboard' && <Dashboard profile={profile} />}
          {tab === 'board' && <Board profile={profile} />}
          {tab === 'settings' && <Settings profile={profile} quizUtcTime={quizTime} onSaved={onSaved} />}
          {tab === 'about' && <About />}
        </>
      )}
    </ComfortProvider>
  );
}
