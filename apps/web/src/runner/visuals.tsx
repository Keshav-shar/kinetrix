// Small SVG visuals shared by parts and stages: invented faces, polyomino shapes, bar charts, grids.
import type { BarsSpec, FaceSpec, GridSpec, Shape } from '@engine/types.ts';

const SKIN = ['#F2D3B1', '#E0AC83', '#C68642', '#8D5524', '#5C3A21'];
const HAIR = ['#1F1A17', '#5A3825', '#B5651D', '#D9B26F', '#9E9E9E', '#7A1F1F'];

/** Invented, deliberately simple face (no real person). */
export function FaceSvg({ f, size = 120 }: { f: FaceSpec; size?: number }) {
  const hair = HAIR[f.hair];
  const eyeRy = [3, 1.6, 4][f.eyes];
  const browTilt = [0, -3, 3][f.brows];
  const mouth = ['M48 96 Q60 106 72 96', 'M50 99 L70 99', 'M48 100 Q60 92 72 100'][f.mouth];
  const nose = ['M60 70 L56 84 L62 84', 'M60 70 Q66 82 58 84', 'M58 72 L58 84 L64 84'][f.nose];
  return (
    <svg className="face" viewBox="0 0 120 140" width={size} height={size * 1.17} aria-hidden>
      {f.style === 1 && <rect x="22" y="40" width="76" height="80" rx="18" fill={hair} />}
      <ellipse cx="60" cy="74" rx="36" ry="44" fill={SKIN[f.skin]} />
      {f.style !== 3 && <path d={f.style === 2 ? 'M24 62 Q60 10 96 62 Q90 34 60 30 Q30 34 24 62Z' : 'M24 64 Q60 18 96 64 Q94 40 60 34 Q26 40 24 64Z'} fill={hair} />}
      {f.style === 2 && <circle cx="60" cy="22" r="13" fill={hair} />}
      <path d={`M40 ${58 + browTilt} L52 ${58 - browTilt}`} stroke="#2A1D16" strokeWidth="3" strokeLinecap="round" />
      <path d={`M68 ${58 - browTilt} L80 ${58 + browTilt}`} stroke="#2A1D16" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="46" cy="67" rx="4" ry={eyeRy} fill="#1B1B1B" />
      <ellipse cx="74" cy="67" rx="4" ry={eyeRy} fill="#1B1B1B" />
      <path d={nose} stroke="#6B4A36" strokeWidth="2" fill="none" />
      {f.beard && <path d="M30 86 Q60 132 90 86 Q86 112 60 118 Q34 112 30 86Z" fill={hair} opacity="0.92" />}
      <path d={mouth} stroke="#7A2E2E" strokeWidth="3" fill="none" strokeLinecap="round" />
      {f.glasses && (
        <g stroke="#111" strokeWidth="2.5" fill="none">
          <circle cx="46" cy="67" r="10" /><circle cx="74" cy="67" r="10" /><path d="M56 67 L64 67" />
        </g>
      )}
    </svg>
  );
}

export function ShapeSvg({ s, cell = 18 }: { s: Shape; cell?: number }) {
  const w = Math.max(...s.map((c) => c[0])) + 1, h = Math.max(...s.map((c) => c[1])) + 1;
  return (
    <svg className="shape" viewBox={`0 0 ${w * cell} ${h * cell}`} width={w * cell} height={h * cell} aria-hidden>
      {s.map(([x, y], i) => <rect key={i} x={x * cell + 1} y={y * cell + 1} width={cell - 2} height={cell - 2} />)}
    </svg>
  );
}

export function BarsChart({ b }: { b: BarsSpec }) {
  const max = Math.max(...b.values) * 1.1;
  const W = 320, H = 170, bw = W / b.values.length;
  return (
    <figure className="bars">
      <figcaption className="bars-title">{b.title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H + 34}`} role="img" aria-label={`${b.title}: ${b.labels.map((l, i) => `${l} ${b.values[i]} ${b.unit}`).join(', ')}`}>
        {b.values.map((v, i) => {
          const h = (v / max) * H;
          return (
            <g key={i}>
              <rect x={i * bw + bw * 0.18} y={H - h} width={bw * 0.64} height={h} className="bar" />
              <text x={i * bw + bw / 2} y={H - h - 5} textAnchor="middle" className="bar-val">{v.toLocaleString()}</text>
              <text x={i * bw + bw / 2} y={H + 20} textAnchor="middle" className="bar-label">{b.labels[i]}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function GridView({ g, onPick, disabled }: { g: GridSpec; onPick?: (i: number) => void; disabled?: boolean }) {
  return (
    <div className="gridview" style={{ gridTemplateColumns: `repeat(${g.cols}, minmax(0, 1fr))` }}>
      {g.cells.map((c, i) => onPick
        ? <button key={i} type="button" className="gcell" disabled={disabled} onClick={() => onPick(i)}>{c}</button>
        : <span key={i} className="gcell">{c}</span>)}
    </div>
  );
}
