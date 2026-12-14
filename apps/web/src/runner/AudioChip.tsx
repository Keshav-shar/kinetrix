// Small in-session control: change this section's background audio without leaving the session.
import { useState } from 'react';
import type { AudioMode, Settings } from '../api.ts';
import { AUDIO_MODES } from '../audio.ts';
import { audioSection, useComfort } from '../comfort.tsx';

export function AudioChip({ onSave }: { onSave?: (s: Settings) => void }) {
  const { settings, blockKind } = useComfort();
  const [open, setOpen] = useState(false);
  const sec = audioSection(blockKind);
  if (!sec || !onSave) return null;
  const mode = settings.audio?.[sec] ?? 'none';
  const label = AUDIO_MODES.find((m) => m.id === mode)?.label ?? 'None';
  return (
    <span className="audio-chip">
      <button className="ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)}>♪ {label}</button>
      {open && (
        <span className="audio-pop" role="group" aria-label="Background audio for this section">
          {AUDIO_MODES.map((m) => (
            <button key={m.id} className={`opt chip ${m.id === mode ? 'on' : ''}`} aria-pressed={m.id === mode} title={m.note}
              onClick={() => { onSave({ ...settings, audio: { ...settings.audio, [sec]: m.id as AudioMode } }); setOpen(false); }}>
              {m.label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
