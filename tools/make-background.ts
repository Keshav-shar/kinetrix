// Generates the app backgrounds (light "expired paper" and dark "darkroom") as small SVGs.
//   npx tsx tools/make-background.ts   -> apps/web/public/bg-light.svg, bg-dark.svg
// Analog film motifs (strips, sprockets, light leaks, halftone, grain) + pixel/retro details
// (3×5 pixel-font edge markings, Bayer-dithered bands, registration marks). Deterministic.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEAK, SCENE, SUN, sunCell } from '../apps/web/src/scene.ts';

const W = SCENE.w, H = SCENE.h;

// 3×5 pixel font for film edge markings
const FONT: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'], '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'], K: ['101', '101', '110', '101', '101'], I: ['111', '010', '010', '010', '111'],
  N: ['101', '111', '111', '111', '101'], E: ['111', '100', '110', '100', '111'], T: ['111', '010', '010', '010', '010'],
  R: ['110', '101', '110', '101', '101'], X: ['101', '101', '010', '101', '101'], A: ['010', '101', '111', '101', '101'],
  S: ['111', '100', '111', '001', '111'], O: ['111', '101', '101', '101', '111'], '>': ['100', '010', '001', '010', '100'],
  ' ': ['000', '000', '000', '000', '000'],
};
function pixelText(s: string, x: number, y: number, px: number, fill: string): string {
  let out = '';
  [...s].forEach((ch, i) => {
    const g = FONT[ch] ?? FONT[' '];
    g.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '1') out += `<rect x="${x + (i * 4 + c) * px}" y="${y + r * px}" width="${px}" height="${px}"/>`;
    }));
  });
  return `<g fill="${fill}">${out}</g>`;
}

interface Theme {
  name: string; paper: string; strip: string; sprocket: string; frame: string; frameFill: string;
  mark: string; leakA: string; leakB: string; leakOpacity: number; ink: string; dither: string; halftone: number; grain: number;
}

const LIGHT: Theme = {
  name: 'light', paper: '#EDEAE1', strip: '#1A1512', sprocket: '#EDEAE1', frame: '#635448', frameFill: '#291B15',
  mark: '#C2A65D', leakA: '#C94B3E', leakB: '#C2A65D', leakOpacity: 0.22, ink: '#0F100E', dither: '#837060', halftone: 0.07, grain: 0.10,
};
const DARK: Theme = {
  name: 'dark', paper: '#0F100E', strip: '#241914', sprocket: '#0F100E', frame: '#553A30', frameFill: '#1A1210',
  mark: '#C2A65D', leakA: '#C94B3E', leakB: '#49110E', leakOpacity: 0.30, ink: '#EDEAE1', dither: '#553A30', halftone: 0.10, grain: 0.14,
};

/** A film strip along a line, as a group rotated about its start point. */
function filmStrip(t: Theme, x: number, y: number, len: number, angle: number, startFrame: number): string {
  const sw = 128; // strip width
  let g = `<rect x="0" y="0" width="${len}" height="${sw}" fill="${t.strip}"/>`;
  // sprocket holes, both edges
  for (let sx = 14; sx < len - 14; sx += 26) {
    g += `<rect x="${sx}" y="10" width="13" height="17" rx="2" fill="${t.sprocket}"/>`;
    g += `<rect x="${sx}" y="${sw - 27}" width="13" height="17" rx="2" fill="${t.sprocket}"/>`;
  }
  // frames with soft gradient fill
  const fw = 112;
  let n = startFrame;
  for (let fx = 22; fx + fw < len - 10; fx += fw + 14, n++) {
    g += `<rect x="${fx}" y="34" width="${fw}" height="${sw - 68}" fill="url(#frame-${t.name})" stroke="${t.frame}" stroke-width="2"/>`;
    // pixel frame numbers + edge code in the margin
    g += pixelText(String(n).padStart(2, '0'), fx + 4, sw - 8, 1.6, t.mark);
    if (n % 3 === 0) g += pixelText('KINETRIX 400', fx + 28, 1.5, 1.4, t.mark);
    if (n % 4 === 1) g += pixelText('>', fx + fw - 10, sw - 8, 1.6, t.leakA);
  }
  return `<g transform="translate(${x} ${y}) rotate(${angle})" opacity="0.92">${g}</g>`;
}

/** Bayer 4×4 ordered dither: 4 density tiles. */
function ditherDefs(t: Theme): string {
  const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  const levels = [3, 6, 9, 12];
  return levels.map((lv, i) => {
    let cells = '';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (bayer[r][c] < lv) cells += `<rect x="${c * 4}" y="${r * 4}" width="4" height="4"/>`;
    return `<pattern id="d${i}-${t.name}" width="16" height="16" patternUnits="userSpaceOnUse"><g fill="${t.dither}">${cells}</g></pattern>`;
  }).join('');
}

function regMark(x: number, y: number, color: string): string {
  return `<g stroke="${color}" stroke-width="2" fill="none" opacity="0.55"><circle cx="${x}" cy="${y}" r="11"/><path d="M${x - 18} ${y}H${x + 18}M${x} ${y - 18}V${y + 18}"/></g>`;
}

function cropMarks(color: string): string {
  const m = 56, l = 34;
  return `<g stroke="${color}" stroke-width="2" fill="none" opacity="0.45">` +
    `<path d="M${m} ${m - l}V${m}H${m - l}"/><path d="M${W - m} ${m - l}V${m}H${W - m + l}"/>` +
    `<path d="M${m} ${H - m + l}V${H - m}H${m - l}"/><path d="M${W - m} ${H - m + l}V${H - m}H${W - m + l}"/></g>`;
}

function build(t: Theme): string {
  // stepped dither band along the bottom: four density steps, pixel-retro horizon
  const bandY = H - 112;
  const band = [0, 1, 2, 3].map((i) => `<rect x="0" y="${bandY + i * 28}" width="${W}" height="28" fill="url(#d${i}-${t.name})" opacity="0.55"/>`).join('');
  // pixel "safelight" sun: a dithered circle top-right, made of squares
  let sun = '';
  const { x: cx, y: cy, r: R } = SUN, px = SCENE.cell;
  for (let y = -R; y <= R; y += px) for (let x = -R; x <= R; x += px) {
    if (sunCell(x / px, y / px, ((x / px + y / px) & 1) === 0)) sun += `<rect x="${cx + x}" y="${cy + y}" width="${px - 1}" height="${px - 1}"/>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" width="${W}" height="${H}">
<title>Kinetrix ${t.name} background: film strips, light leaks and pixel dither</title>
<defs>
  <radialGradient id="leakA-${t.name}" cx="${LEAK.x}" cy="${LEAK.y}" r="${LEAK.r}"><stop offset="0" stop-color="${t.leakA}" stop-opacity="${t.leakOpacity}"/><stop offset="1" stop-color="${t.leakA}" stop-opacity="0"/></radialGradient>
  <radialGradient id="leakB-${t.name}" cx="0.05" cy="0.95" r="0.55"><stop offset="0" stop-color="${t.leakB}" stop-opacity="${t.leakOpacity}"/><stop offset="1" stop-color="${t.leakB}" stop-opacity="0"/></radialGradient>
  <linearGradient id="frame-${t.name}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.frameFill}"/><stop offset="0.55" stop-color="${t.frame}" stop-opacity="0.65"/><stop offset="1" stop-color="${t.frameFill}"/></linearGradient>
  <pattern id="halftone-${t.name}" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="2.2" fill="${t.ink}"/></pattern>
  ${ditherDefs(t)}
  <filter id="grain-${t.name}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="table" tableValues="0 ${t.grain}"/></feComponentTransfer></filter>
</defs>
<rect width="${W}" height="${H}" fill="${t.paper}"/>
<rect width="${W}" height="${H}" fill="url(#leakA-${t.name})"/>
<rect width="${W}" height="${H}" fill="url(#leakB-${t.name})"/>
<g fill="${t.leakA}" opacity="${t.name === 'light' ? 0.16 : 0.28}">${sun}</g>
<rect width="${W}" height="${H}" fill="url(#halftone-${t.name})" opacity="${t.halftone}"/>
${filmStrip(t, -120, 70, 600, -9, 1)}
${filmStrip(t, 1120, 905, 640, -9, 7)}
${band}
${regMark(120, 520, t.ink)}${regMark(W - 120, 560, t.ink)}
${cropMarks(t.ink)}
<rect width="${W}" height="${H}" filter="url(#grain-${t.name})"/>
</svg>
`;
}

const out = join(import.meta.dirname, '..', 'apps', 'web', 'public');
for (const t of [LIGHT, DARK]) {
  const svg = build(t);
  writeFileSync(join(out, `bg-${t.name}.svg`), svg);
  console.log(`bg-${t.name}.svg ${(svg.length / 1024).toFixed(1)} KB`);
}
