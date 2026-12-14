// DEV ONLY: /?preview=A|B|C&mode=20|30[&date=YYYY-MM-DD] runs a locally composed session with local scoring
// and no backend. Mondays fetch a real random Wikipedia passage for wiki recall (curated fallback offline).
// Loaded with a dynamic import behind import.meta.env.DEV, so it never ships in production builds.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { composeDaily, finishLocal, PREVIEW_START, previewWiki, singleGame } from './previewEngine.ts';
import { api, type Settings } from './api.ts';
import { ComfortProvider } from './comfort.tsx';
import { Session } from './screens/Session.tsx';
import './styles.css';
import { ErrorBoundary } from './ErrorBoundary.tsx';

const p = new URLSearchParams(location.search);
const type = (p.get('preview') ?? 'A').toUpperCase();
const mode = (Number(p.get('mode')) === 30 ? 30 : 20) as 20 | 30;
const date = p.get('date') ?? ({ A: '2026-11-30', B: '2026-12-02', C: '2026-12-01' }[type] ?? '2026-11-30');
const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
const wiki = monday && p.get('wiki') !== 'off' ? await previewWiki().catch(() => null) : null;
const single = p.get('game') ? singleGame(p.get('game')!, p.has('ladder')) : null;
const quiz = single ? { public: { 20: single.pub, 30: single.pub }, keys: { 20: single.keys, 30: single.keys } } : composeDaily(date, wiki);
const pub = quiz.public[mode];
const summaries: ReturnType<typeof finishLocal.score>[] = [];

api.submit = async (_d, idx, responses) => {
  const s = finishLocal.score(pub.blocks[idx], quiz.keys[mode].blocks[idx], responses);
  summaries.push(s);
  console.log('[preview] block', idx, pub.blocks[idx].kind, s);
  const review = finishLocal.review(pub.blocks[idx], quiz.keys[mode].blocks[idx], responses);
  return { blockIdx: idx, acc: s.max ? s.points / s.max : null, answered: s.answered, total: s.total, nextIdx: idx + 1, suggestLighten: false, ...(review.length ? { review } : {}) };
};
api.finish = async (_d, strain, mood, endedEarly) => finishLocal.finish(mode, pub.blocks, summaries, strain, mood, endedEarly);

function Preview() {
  const [settings, setSettings] = useState<Settings>({ sound: false, audio: { ignite: 'none', engage: 'none', quiet: 'none' } });
  return (
    <ComfortProvider settings={settings}>
      <Session start={{ date, session: pub, blockIdx: 0, startedAt: new Date().toISOString(), deadline: new Date(Date.now() + 3600_000).toISOString(), skipIgnite: false, advice: null, resumed: false,
        ladderStart: Object.fromEntries(pub.blocks.flatMap((b) => b.sets ?? []).map((s) => [s.id, PREVIEW_START])), ladderCap: 10 }}
        onExit={() => location.reload()} onSaveSettings={setSettings} />
    </ComfortProvider>
  );
}

createRoot(document.getElementById('root')!).render(<ErrorBoundary><Preview /></ErrorBoundary>);
