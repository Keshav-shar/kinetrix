// Shows an item's stage (study material), then its parts one at a time, and returns one ItemResponse.
import { useEffect, useRef, useState } from 'react';
import type { GlanceSpec, GraphSpec, ItemResponse, PublicItem } from '@engine/types.ts';
import { PartView } from './parts.tsx';
import { tone, useComfort } from '../comfort.tsx';

type Step = { k: 'lines'; i: number } | { k: 'interrupt' } | { k: 'study' } | { k: 'glance' } | { k: 'mask' } | { k: 'part'; i: number };

function GraphView({ g }: { g: GraphSpec }) {
  const n = g.nodes.length, R = 120, cx = 160, cy = 150;
  const pos = g.nodes.map((_, i) => [cx + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)]);
  return (
    <figure className="graph">
      <svg viewBox="0 0 320 300" role="img" aria-label={`Service graph: ${g.edges.map(([a, b]) => `${g.nodes[a]} depends on ${g.nodes[b]}`).join('; ')}`}>
        <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" fill="currentColor" /></marker></defs>
        {g.edges.map(([a, b], i) => {
          const [x1, y1] = pos[a], [x2, y2] = pos[b];
          const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
          return <line key={i} x1={x1 + ux * 24} y1={y1 + uy * 24} x2={x2 - ux * 26} y2={y2 - uy * 26} stroke="currentColor" strokeWidth="1.5" markerEnd="url(#arr)" opacity="0.75" />;
        })}
        {g.nodes.map((nm, i) => (
          <g key={nm}><circle cx={pos[i][0]} cy={pos[i][1]} r="22" className="node" /><text x={pos[i][0]} y={pos[i][1] + 4} textAnchor="middle" className="nodelabel">{nm}</text></g>
        ))}
      </svg>
      <figcaption className="hint small">{g.note}</figcaption>
    </figure>
  );
}

const DOT_POS = [[10, 10], [50, 4], [90, 10], [96, 50], [90, 90], [50, 96], [10, 90], [4, 50]];
function Glance({ g }: { g: GlanceSpec }) {
  return (
    <div className="glance" aria-hidden>
      <span className="vehicle">{g.centre === 'car' ? '🚗' : '🚚'}</span>
      <span className="edge-dot" style={{ left: `${DOT_POS[g.pos][0]}%`, top: `${DOT_POS[g.pos][1]}%` }} />
    </div>
  );
}

function initialStep(item: PublicItem): Step {
  const s = item.stage;
  if (s?.glance) return { k: 'glance' };
  if (s?.lines?.length) return { k: 'lines', i: 0 };
  if (s?.graph || s?.hideOnContinue || s?.studyMs) return { k: 'study' };
  return { k: 'part', i: 0 };
}

export function ItemView({ item, feedback, onDone }: { item: PublicItem; feedback: boolean; onDone: (r: ItemResponse) => void }) {
  const { soundOn } = useComfort();
  const [step, setStep] = useState<Step>(() => initialStep(item));
  const resp = useRef<ItemResponse>({ v: [], rt: [], conf: [] });
  const [flash, setFlash] = useState<null | boolean>(null);
  const s = item.stage;

  // timed stage steps
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    if (step.k === 'lines') {
      t = setTimeout(() => {
        const next = step.i + 1;
        if (item.interrupt && next === item.interrupt.at && !('iv' in resp.current)) setStep({ k: 'interrupt' });
        else if (next < s!.lines!.length) setStep({ k: 'lines', i: next });
        else setStep({ k: 'part', i: 0 });
      }, s!.stepMs ?? 2500);
    } else if (step.k === 'glance') t = setTimeout(() => setStep({ k: 'mask' }), s!.glance!.displayMs);
    else if (step.k === 'mask') t = setTimeout(() => setStep({ k: 'part', i: 0 }), 300);
    else if (step.k === 'study' && s?.studyMs) t = setTimeout(() => setStep({ k: 'part', i: 0 }), s.studyMs);
    return () => clearTimeout(t);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const fb = (ok: boolean) => {
    if (!feedback) return;
    setFlash(ok);
    if (soundOn) tone(ok ? 'ok' : 'miss');
    setTimeout(() => setFlash(null), 300);
  };

  const partDone = (i: number) => (v: unknown, rt: number | null, conf?: number | null) => {
    resp.current.v[i] = v; resp.current.rt![i] = rt; resp.current.conf![i] = conf ?? null;
    if (i + 1 < item.parts.length) setStep({ k: 'part', i: i + 1 });
    else setTimeout(() => onDone(resp.current), feedback ? 250 : 0);
  };

  const keepStageVisible = !!s?.text && !s.hideOnContinue && !s.studyMs;
  return (
    <div className={`item ${flash === null ? '' : flash ? 'fb-ok' : 'fb-miss'}`}>
      <header className="item-head"><span className="game">{item.title}</span><span className="lvl">Level {item.level}</span></header>
      {step.k === 'lines' && <div className="line-show" key={step.i}>{s!.lines![step.i]}</div>}
      {step.k === 'interrupt' && item.interrupt && (
        <div className="interrupt" role="alert">
          <PartView part={item.interrupt.part} onDone={(v, rt) => {
            resp.current.iv = v; resp.current.irt = rt;
            const next = item.interrupt!.at;
            setStep(next < s!.lines!.length ? { k: 'lines', i: next } : { k: 'part', i: 0 });
          }} />
        </div>
      )}
      {step.k === 'glance' && <Glance g={s!.glance!} />}
      {step.k === 'mask' && <div className="glance mask" />}
      {step.k === 'study' && (
        <div className="study">
          {s?.text && <div className={`stage-text ${item.game === 'code-trace' ? 'mono' : ''}`}>{s.text}</div>}
          {s?.graph && <GraphView g={s.graph} />}
          {s?.studyMs ? <p className="hint">It will disappear soon. Study it.</p> : null}
          <button className="primary" onClick={() => setStep({ k: 'part', i: 0 })}>{s?.hideOnContinue ? "I've read it, hide it" : 'Ready'}</button>
        </div>
      )}
      {step.k === 'part' && (
        <>
          {keepStageVisible && <div className={`stage-text ${item.game === 'code-trace' ? 'mono' : ''}`}>{s!.text}</div>}
          <PartView key={step.i} part={item.parts[step.i]} onDone={partDone(step.i)}
            feedbackKey={item.clientKey?.parts[step.i]} onFeedback={fb} />
        </>
      )}
      {s?.source && <p className="hint small">Source: {s.source}</p>}
    </div>
  );
}
