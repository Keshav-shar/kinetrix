// Stimulation phases, comfort settings and optional sound.
// The app controls colour, motion, sound and pacing; it can't measure or set anyone's brain chemistry.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Phase } from '@engine/types.ts';
import type { Settings } from './api.ts';

interface ComfortCtx {
  settings: Settings;
  phase: Phase | 'home';
  setPhase: (p: Phase | 'home') => void;
  /** Fade progress 0..1 inside S1; drives the stepwise removal of sound, motion, colour, live score. */
  fade: number;
  setFade: (f: number) => void;
  soundOn: boolean;
  motionOn: boolean;
  liveScore: boolean;
}

const Ctx = createContext<ComfortCtx | null>(null);
export const useComfort = () => useContext(Ctx)!;

export function ComfortProvider({ settings, children }: { settings: Settings; children: ReactNode }) {
  const [phase, setPhase] = useState<Phase | 'home'>('home');
  const [fade, setFade] = useState(0);
  const prefersReduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Fade in steps: sounds first, then motion, then colour, then live score.
  const soundOn = !!settings.sound && (phase === 'S3' || phase === 'S2') ;
  const motionOn = !settings.reducedMotion && !prefersReduced && (phase === 'S3' || phase === 'S2' || phase === 'home' || (phase === 'S1' && fade < 0.25));
  const sat = phase === 'S3' ? 1 : phase === 'S2' ? 0.7 : phase === 'S1' ? Math.max(0, 0.7 - Math.floor(fade * 4) / 4 * 0.7) : phase === 'home' ? 0.7 : 0;
  const liveScore = phase === 'S3' || phase === 'S2' || (phase === 'S1' && fade < 0.75);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.phase = phase;
    root.dataset.motion = motionOn ? 'on' : 'off';
    root.dataset.contrast = settings.highContrast ? 'high' : 'normal';
    root.style.setProperty('--sat', String(sat));
    root.style.setProperty('--font-scale', String(settings.fontScale ?? 1));
  }, [phase, motionOn, sat, settings.highContrast, settings.fontScale]);

  const value = useMemo(() => ({ settings, phase, setPhase, fade, setFade, soundOn, motionOn, liveScore }), [settings, phase, fade, soundOn, motionOn, liveScore]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Short, quiet tones only. No near-miss or loss sounds.
let audio: AudioContext | null = null;
export function tone(kind: 'ok' | 'miss') {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = kind === 'ok' ? 660 : 330;
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.05, audio.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.12);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.13);
  } catch { /* audio unavailable */ }
}

/** Recurring daily calendar event at the global quiz time (UTC), shown in the user's own time by their calendar app. */
export function icsFor(quizUtcTime: string, minutes = 30): string {
  const [h, m] = quizUtcTime.split(':').map(Number);
  const d = new Date();
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, h, m));
  const fmt = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kinetrix//Daily quiz//EN', 'BEGIN:VEVENT',
    `UID:kinetrix-daily-${quizUtcTime.replace(':', '')}@kinetrix.app`, `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`, `DTEND:${fmt(new Date(start.getTime() + minutes * 60_000))}`, 'RRULE:FREQ=DAILY',
    'SUMMARY:Kinetrix daily session',
    'DESCRIPTION:Your daily Kinetrix session opens now (start within 60 minutes). Skip it if you are tired - nothing is lost.',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadIcs(quizUtcTime: string) {
  const blob = new Blob([icsFor(quizUtcTime)], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'kinetrix-daily.ics'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const localTime = (quizUtcTime: string) => {
  const [h, m] = quizUtcTime.split(':').map(Number);
  const d = new Date(); d.setUTCHours(h, m, 0, 0);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
