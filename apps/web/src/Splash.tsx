// Opening animation, drawn on the background scene's own pixel grid. A hot pixel sun lights up in the
// middle, sends two waves through the halftone dots, then arcs to the spot where the scene's sun lives and
// cools into it. The rest of the scene develops outward from there in dithered cells, and the app fades in.
// The splash shows the same artwork as the page behind it, so nothing jumps when it goes.
// About 3.2 s. Skipped when the system asks for reduced motion; any click or key skips it.
import { useLayoutEffect, useRef, useState } from 'react';
import { LEAK, SCENE, SUN, sunCell } from './scene.ts';

const T = {
  grow: 600, waves: [260, 700],
  moveAt: 1150, moveDur: 950, // centre → the scene's sun
  developAt: 1880, developDur: 820, // scene appears outward from the sun
  coolAt: 2080, coolDur: 720, // hot sun → the scene's flat red
  wordOutAt: 2650, wordOutDur: 280, fadeAt: 2780, fadeDur: 450, skipFade: 280,
};

// 4×4 ordered-dither thresholds, the same pattern as the scene's dithered bands.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const COLS = SCENE.w / SCENE.cell, ROWS = SCENE.h / SCENE.cell;
const SUN_R = SUN.r / SCENE.cell, SUN_I = SUN.x / SCENE.cell, SUN_J = SUN.y / SCENE.cell;
const PARITY = (SUN_I + SUN_J) & 1; // keeps the travelling checker in step with the scene's

const DOT_STEPS = 12; // brightness steps for the lit halftone dots

type Rgb = readonly [number, number, number];
const RED: Rgb = [201, 75, 62]; // the scene's sun and light leak (--darkroom-red)
const THEMES = {
  dark: { bg: [15, 16, 14] as Rgb, ink: '#EDEAE1', shadow: 'rgba(201,75,62,0.4)', sub: '#C2A65D', leak: 0.3, bands: [[255, 241, 214], [226, 194, 122], [224, 112, 95]] as Rgb[] },
  light: { bg: [237, 234, 225] as Rgb, ink: '#0F100E', shadow: 'rgba(73,17,14,0.3)', sub: '#553A30', leak: 0.22, bands: [[226, 178, 92], [224, 112, 95], [201, 75, 62]] as Rgb[] },
};

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const inOut = (x: number) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2; };
const outBack = (x: number) => { x = clamp01(x); const c = 1.4; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)) as unknown as Rgb;

const media = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;

export function Splash() {
  const [gone, setGone] = useState(() => media('(prefers-reduced-motion: reduce)'));
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    if (gone) return;
    const el = box.current, cv = ref.current;
    const ctx = cv?.getContext('2d');
    // One pixel per scene cell: what still covers the artwork.
    const mask = document.createElement('canvas');
    mask.width = COLS; mask.height = ROWS;
    const mctx = mask.getContext('2d');
    if (!el || !cv || !ctx || !mctx) { setGone(true); return; }

    const th = THEMES[media('(prefers-color-scheme: dark)') ? 'dark' : 'light'];
    const cover = mctx.createImageData(COLS, ROWS);
    for (let k = 0; k < COLS * ROWS; k++) cover.data.set([...th.bg, 255], k * 4);
    const heat = new Float32Array(COLS * ROWS); // afterglow the sun leaves on cells it has crossed

    let w = 0, h = 0, s = 1, ox = 0, oy = 0, raf = 0, last = 0;
    let skipAt: number | null = null;
    const t0 = performance.now();
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = el.clientWidth; h = el.clientHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Same maths as `background: center / cover`.
      s = Math.max(w / SCENE.w, h / SCENE.h);
      ox = (w - SCENE.w * s) / 2; oy = (h - SCENE.h * s) / 2;
    };
    const skip = () => { if (skipAt === null) skipAt = performance.now() - t0; };

    const draw = (t: number) => {
      const dt = t - last; last = t;
      const grow = outBack(t / T.grow);
      const move = inOut((t - T.moveAt) / T.moveDur);
      const cool = clamp01((t - T.coolAt) / T.coolDur);
      const u = SCENE.cell * s; // one cell on screen

      // Sun's centre in cells: screen centre → the scene's sun, along a rising arc.
      const ci0 = COLS / 2 - 0.5, cj0 = ROWS / 2 - 0.5;
      const bi = ci0 + (SUN_I - ci0) * 0.4, bj = SUN_J - 4;
      const q = 1 - move;
      const ci = q * q * ci0 + 2 * q * move * bi + move * move * SUN_I;
      const cj = q * q * cj0 + 2 * q * move * bj + move * move * SUN_J;
      const R = SUN_R * grow * (0.8 + 0.2 * move);

      // Visible cells only.
      const i0 = Math.max(0, Math.floor(-ox / u)), i1 = Math.min(COLS - 1, Math.floor((w - ox) / u));
      const j0 = Math.max(0, Math.floor(-oy / u)), j1 = Math.min(ROWS - 1, Math.floor((h - oy) / u));

      // The development front runs from the landed sun to the farthest visible corner.
      const far = Math.hypot(Math.max(SUN_I - i0, i1 - SUN_I), Math.max(SUN_J - j0, j1 - SUN_J));
      const soft = 22;
      const dev = clamp01((t - T.developAt) / T.developDur);
      const front = dev * (2 - dev) * (far + soft);

      const decay = Math.exp(-dt / 170);
      const body = [new Path2D(), new Path2D(), new Path2D()];
      const trail = [new Path2D(), new Path2D(), new Path2D()];
      const dots = Array.from({ length: DOT_STEPS }, () => new Path2D());

      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * COLS + i;
          const dx = i - ci, dy = j - cj;
          const r = Math.hypot(dx, dy);
          const even = ((i + j) & 1) === PARITY;
          const th4 = BAYER[(i & 3) + ((j & 3) << 2)];
          const x = ox + i * u, y = oy + j * u;

          // What the artwork still hides. The scene's own sun stays hidden until the moving one covers it.
          const fr = front - Math.hypot(i - SUN_I, j - SUN_J);
          const held = move < 1 && sunCell(i - SUN_I, j - SUN_J, even);
          const p = clamp01(fr / soft);
          cover.data[k * 4 + 3] = held ? 255 : Math.round(255 * (1 - clamp01((p - th4 * 0.8) / 0.2)));

          if (R > 0.5 && sunCell(dx, dy, even, R)) {
            heat[k] = 1;
            const d = r / R;
            body[d < 0.3 ? 0 : d < SUN.solid ? 1 : 2].rect(x, y, u * 0.9, u * 0.9);
            continue;
          }
          heat[k] *= decay;
          if (heat[k] > 0.08 && heat[k] > th4 * 0.8) trail[heat[k] > 0.66 ? 2 : heat[k] > 0.33 ? 1 : 0].rect(x, y, u * 0.9, u * 0.9);

          // Halftone dots, on the scene's lattice: a halo near the sun, plus the travelling waves.
          let I = 0.6 * Math.exp(-Math.max(0, r - R) / 9) * clamp01(grow) * (1 - cool);
          for (const ws of T.waves) {
            const age = t - ws;
            const d = (r - age * 0.075) / 2.6;
            if (age <= 0 || d > 2 || d < -2) continue;
            I += 0.6 * Math.exp(-d * d) * Math.exp(-age / 800);
          }
          if (dev > 0 && dev < 1) { const d = (fr - 3) / 3; I += 0.4 * Math.exp(-d * d) * (1 - dev); }
          if (I < 0.04) continue;
          const rad = u * (0.22 + 0.14 * Math.min(1, I));
          const path = dots[Math.min(DOT_STEPS - 1, Math.floor((I / 0.8) * DOT_STEPS))];
          path.moveTo(x + u / 2 + rad, y + u / 2);
          path.arc(x + u / 2, y + u / 2, rad, 0, Math.PI * 2);
        }
      }

      ctx.clearRect(0, 0, w, h);
      mctx.putImageData(cover, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(mask, ox, oy, SCENE.w * s, SCENE.h * s);

      // Light leak travels with the sun and ends as the scene's own, so developed cells match their neighbours.
      const lx = ox + s * ((ci + 0.5) * SCENE.cell * (1 - move) + LEAK.x * SCENE.w * move);
      const ly = oy + s * ((cj + 0.5) * SCENE.cell * (1 - move) + LEAK.y * SCENE.h * move);
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop'; // only where the cover is still there
      ctx.translate(lx, ly);
      ctx.scale(SCENE.w * LEAK.r * s, SCENE.h * LEAK.r * s);
      const leak = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      leak.addColorStop(0, rgba(RED, th.leak * clamp01(grow))); leak.addColorStop(1, rgba(RED, 0));
      ctx.fillStyle = leak; ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();

      dots.forEach((path, n) => { const k = (n + 0.5) / DOT_STEPS; ctx.fillStyle = rgba(mix(RED, th.bands[2], k), 0.06 + 0.6 * k); ctx.fill(path); });
      trail.forEach((path, n) => { ctx.fillStyle = rgba(RED, [0.16, 0.3, 0.5][n] * (1 - cool)); ctx.fill(path); });
      // Cooling: each band turns the scene's red, then clears to leave the scene's own sun in the same cells.
      const a = 1 - inOut((cool - 0.2) / 0.8);
      body.forEach((path, n) => { ctx.fillStyle = rgba(mix(th.bands[n], RED, clamp01(cool * 1.8)), a); ctx.fill(path); });

      // Wordmark appears in the space the sun leaves, styled like the app's headings.
      const word = clamp01((move - 0.45) / 0.5) * (1 - clamp01((t - T.wordOutAt) / T.wordOutDur));
      if (word > 0) {
        const fs = Math.min(w * 0.14, 112);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.globalAlpha = word;
        ctx.font = `${fs}px "Metal Mania", "Chivo", system-ui, sans-serif`;
        ctx.fillStyle = th.shadow; ctx.fillText('KINETRIX', w / 2 + fs * 0.05, h / 2 + fs * 0.05);
        ctx.fillStyle = th.ink; ctx.fillText('KINETRIX', w / 2, h / 2);
        ctx.fillStyle = th.sub;
        ctx.font = `${Math.max(11, fs * 0.16)}px "Silkscreen", ui-monospace, monospace`;
        ctx.fillText('ONE CALM SESSION A DAY', w / 2, h / 2 + fs * 0.74);
        ctx.globalAlpha = 1;
      }
    };

    const frame = (now: number) => {
      const t = Math.max(0, now - t0);
      const fade = Math.max(clamp01((t - T.fadeAt) / T.fadeDur), skipAt === null ? 0 : clamp01((t - skipAt) / T.skipFade));
      if (fade >= 1) { setGone(true); return; }
      el.style.opacity = String(1 - inOut(fade));
      draw(t);
      raf = requestAnimationFrame(frame);
    };

    size();
    draw(0); // cover the artwork before the first paint
    // The scrollbar can appear while the app loads and shift the background, so follow the box, not the window.
    const ro = new ResizeObserver(() => { size(); draw(last); });
    ro.observe(el);
    window.addEventListener('keydown', skip);
    window.addEventListener('pointerdown', skip);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', skip);
      window.removeEventListener('pointerdown', skip);
    };
  }, [gone]);

  if (gone) return null;
  return <div ref={box} className="splash" aria-hidden="true" title="Click to skip"><canvas ref={ref} /></div>;
}
