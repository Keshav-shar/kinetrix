// DEV ONLY: /?preview=A|B|C&mode=20|30 runs a locally composed session with local scoring and no backend.
// Loaded with a dynamic import behind import.meta.env.DEV, so it never ships in production builds.
import { createRoot } from 'react-dom/client';
import { composeDaily, finishLocal } from './previewEngine.ts';
import { api } from './api.ts';
import { ComfortProvider } from './comfort.tsx';
import { Session } from './screens/Session.tsx';
import './styles.css';
import { ErrorBoundary } from './ErrorBoundary.tsx';

const p = new URLSearchParams(location.search);
const type = (p.get('preview') ?? 'A').toUpperCase();
const mode = (Number(p.get('mode')) === 30 ? 30 : 20) as 20 | 30;
const date = { A: '2026-11-30', B: '2026-12-02', C: '2026-12-01' }[type] ?? '2026-11-30';
const quiz = composeDaily(date);
const pub = quiz.public[mode];
const summaries: ReturnType<typeof finishLocal.score>[] = [];

api.submit = async (_d, idx, responses) => {
  const s = finishLocal.score(pub.blocks[idx], quiz.keys[mode].blocks[idx], responses);
  summaries.push(s);
  console.log('[preview] block', idx, pub.blocks[idx].kind, s);
  return { blockIdx: idx, acc: s.max ? s.points / s.max : null, answered: s.answered, total: s.total, nextIdx: idx + 1, suggestLighten: false };
};
api.finish = async (_d, strain, mood, endedEarly) => finishLocal.finish(mode, pub.blocks, summaries, strain, mood, endedEarly);

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary><ComfortProvider settings={{ sound: false }}>
    <Session start={{ date, session: pub, blockIdx: 0, startedAt: new Date().toISOString(), deadline: new Date(Date.now() + 3600_000).toISOString(), skipIgnite: false, advice: null, resumed: false }}
      onExit={() => location.reload()} />
  </ComfortProvider></ErrorBoundary>,
);
