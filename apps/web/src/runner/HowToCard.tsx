// "How to play" card shown before the first item of each game in a block.
// The block clock is paused while it is open; players can hide a game's card for good.
import { useState } from 'react';
import type { HowTo } from '@engine/howto.ts';

export function HowToCard({ title, howto, onDone }: { title: string; howto: HowTo; onDone: (hideForGood: boolean) => void }) {
  const [hide, setHide] = useState(false);
  return (
    <section className="howto" aria-labelledby="howto-title">
      <p className="eyebrow">How to play · clock paused</p>
      <h2 id="howto-title">{title}</h2>
      <p>{howto.rule}</p>
      <div className="howto-example">
        <p className="hint small">Example</p>
        <p className="howto-prompt">{howto.example.prompt}</p>
        <p><strong>Answer:</strong> {howto.example.answer}</p>
        {howto.example.why && <p className="hint">{howto.example.why}</p>}
      </div>
      <label className="check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Don't show this card again</label>
      <button className="primary" autoFocus onClick={() => onDone(hide)}>Got it, start</button>
    </section>
  );
}
