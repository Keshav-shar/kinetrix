// Background audio per section, generated in the browser with Web Audio (no audio files).
// Off unless the player picks a mode. None of these sounds has a proven effect on focus;
// "disturb" exists to practise working through interruptions.
import type { AudioMode } from './api.ts';

export const AUDIO_MODES: { id: AudioMode; label: string; note: string }[] = [
  { id: 'none', label: 'None', note: 'Silence.' },
  { id: 'brown', label: 'Brown noise', note: 'Soft, deep rumble that masks room noise.' },
  { id: 'focus', label: 'Focus pad', note: 'A slow, quiet drone.' },
  { id: 'alpha', label: 'Binaural 10 Hz (alpha)', note: 'Needs headphones. No proven effect.' },
  { id: 'beta', label: 'Binaural 16 Hz (beta)', note: 'Needs headphones. No proven effect.' },
  { id: 'gamma', label: 'Binaural 40 Hz (gamma)', note: 'Needs headphones. No proven effect.' },
  { id: 'disturb', label: 'Disturb', note: 'Random beeps, noise bursts and spoken numbers, to practise holding focus.' },
];

const CARRIER_HZ = 200;
const BEAT_HZ: Partial<Record<AudioMode, number>> = { alpha: 10, beta: 16, gamma: 40 };
const FADE_S = 1.5;

interface Voice { stop: (at: number) => void }

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let current: { mode: AudioMode; gain: GainNode; voice: Voice } | null = null;
let level = 1; // fade multiplier 0..1 (driven by the Fade block)
let volume = 0.5;

function ensure(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = volume * level;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

function noiseBuffer(c: AudioContext, brown: boolean): AudioBuffer {
  const len = c.sampleRate * 4;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
  }
  return buf;
}

function brownVoice(c: AudioContext, out: AudioNode): Voice {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, true); src.loop = true;
  const g = c.createGain(); g.gain.value = 0.6;
  src.connect(g).connect(out); src.start();
  return { stop: (at) => src.stop(at) };
}

function focusVoice(c: AudioContext, out: AudioNode): Voice {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
  const g = c.createGain(); g.gain.value = 0.12;
  lp.connect(g).connect(out);
  const oscs = [110, 110.6, 164.8, 220.3].map((f, i) => {
    const o = c.createOscillator(); o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = f;
    o.connect(lp); o.start(); return o;
  });
  const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
  const lfoGain = c.createGain(); lfoGain.gain.value = 250;
  lfo.connect(lfoGain).connect(lp.frequency); lfo.start();
  return { stop: (at) => { oscs.forEach((o) => o.stop(at)); lfo.stop(at); } };
}

function binauralVoice(c: AudioContext, out: AudioNode, beat: number): Voice {
  const merger = c.createChannelMerger(2);
  const g = c.createGain(); g.gain.value = 0.15;
  merger.connect(g).connect(out);
  const mk = (f: number, ch: number) => {
    const o = c.createOscillator(); o.frequency.value = f; o.connect(merger, 0, ch); o.start(); return o;
  };
  const l = mk(CARRIER_HZ, 0), r = mk(CARRIER_HZ + beat, 1);
  // a little brown noise underneath makes the tone less tiring
  const bed = brownVoice(c, out);
  return { stop: (at) => { l.stop(at); r.stop(at); bed.stop(at); } };
}

const SPOKEN = ['seven', 'forty-two', 'nineteen', 'eight', 'sixty-three', 'twelve', 'three', 'ninety-one', 'apple', 'river', 'blue', 'Tuesday'];
function disturbVoice(c: AudioContext, out: AudioNode): Voice {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const beep = () => {
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 500 + Math.random() * 900;
    const t = c.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.2);
  };
  const burst = () => {
    const src = c.createBufferSource(); src.buffer = noiseBuffer(c, false);
    const g = c.createGain(); const t = c.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    src.connect(g).connect(out); src.start(t); src.stop(t + 0.45);
  };
  const speak = () => {
    if (typeof speechSynthesis === 'undefined') { beep(); return; }
    const u = new SpeechSynthesisUtterance(SPOKEN[Math.floor(Math.random() * SPOKEN.length)]);
    u.volume = Math.min(1, volume * level); u.rate = 1.1;
    speechSynthesis.speak(u);
  };
  const loop = () => {
    if (stopped) return;
    const r = Math.random();
    (r < 0.4 ? beep : r < 0.7 ? burst : speak)();
    timer = setTimeout(loop, 3000 + Math.random() * 6000);
  };
  timer = setTimeout(loop, 1500);
  return { stop: () => { stopped = true; clearTimeout(timer); if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } };
}

/** Crossfade to `mode` (no-op if already playing it). Needs a prior user gesture in most browsers. */
export function playMode(mode: AudioMode) {
  if (current?.mode === mode) return;
  if (current) {
    const old = current; current = null;
    if (ctx) {
      const t = ctx.currentTime;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(old.gain.gain.value, t);
      old.gain.gain.linearRampToValueAtTime(0, t + FADE_S);
      old.voice.stop(t + FADE_S + 0.05);
    } else old.voice.stop(0);
  }
  if (mode === 'none') return;
  const c = ensure();
  if (!c || !master) return;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, c.currentTime);
  gain.gain.linearRampToValueAtTime(1, c.currentTime + FADE_S);
  gain.connect(master);
  const beat = BEAT_HZ[mode];
  const voice = mode === 'brown' ? brownVoice(c, gain)
    : mode === 'focus' ? focusVoice(c, gain)
    : beat ? binauralVoice(c, gain, beat)
    : disturbVoice(c, gain);
  current = { mode, gain, voice };
}

function applyMaster() {
  if (ctx && master) master.gain.setTargetAtTime(volume * level, ctx.currentTime, 0.3);
}
/** 0..1 overall volume from settings. */
export function setVolume(v: number) { volume = Math.max(0, Math.min(1, v)); applyMaster(); }
/** 0..1 multiplier, used to fade sound out across the Fade block. */
export function setLevel(v: number) { level = Math.max(0, Math.min(1, v)); applyMaster(); }
export const stopAudio = () => playMode('none');
