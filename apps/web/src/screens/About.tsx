// About, safety rules and the honest evidence summary (from the plan, CLAUDE.md §8).
export function About() {
  return (
    <main className="narrow prose">
      <h1>About Kinetrix</h1>
      <p>Kinetrix runs one scheduled session a day, at the same time for everyone. Sessions start lively, turn the stimulation down in steps, and end with quiet focused work and a short summary. Every session has a fixed end.</p>
      <h2>What it can and can't do</h2>
      <p>The app controls colour, motion, sound, pace and feedback. It can't measure or change your dopamine or any brain chemistry, and it makes no promise of effects on your reward system. It is practice, not medical treatment.</p>
      <h2>Safety rules built in</h2>
      <ul>
        <li>One session a day, no retakes, no "one more round", no streaks, no loot boxes, no near-miss effects.</li>
        <li>A check-in before each session. If you're tired, the warm-up is skipped and the 20-minute mode is suggested.</li>
        <li>End any time; progress is saved without penalty messages.</li>
        <li>If a block goes well below your usual level, Kinetrix offers to stop.</li>
        <li>If several sessions in a row feel heavy, it suggests lighter days or a break.</li>
        <li>No flashing above 3 times a second. Sound is optional; reduced motion is respected.</li>
        <li>Background audio is off unless you choose it, per section. Focus sounds and binaural beats have no proven effect on focus.</li>
        <li>Each problem style runs as one set that gets harder item by item. Two misses in a row step back to where the first miss happened, and never lower. Levels are tuning rules, not brain measurements.</li>
        <li>Stop for headache, eye strain, rising frustration or a sharp unusual drop. If dread or sleep trouble persists, take a break. These rules can't guarantee that burnout won't happen.</li>
      </ul>
      <h2>Evidence, honestly</h2>
      <p>None of these studies tests Kinetrix. They limit what each kind of game can claim.</p>
      <ul>
        <li><strong>Speed training with divided attention:</strong> a 20-year follow-up of adults 65+ linked speed training with booster sessions to lower dementia risk (hazard ratio 0.75); without boosters there was no benefit. Older adults, insurance-claim diagnoses, possible selection bias. Peripheral glance isn't that programme and has no such claim.</li>
        <li><strong>Multitask game:</strong> a small study reported older trainees improved, with multitasking gains lasting six months. Small sample, possible expectation effects, no everyday-life measure.</li>
        <li><strong>Action video games:</strong> a 2017 meta-analysis found a small average benefit in young adults (g = 0.34); multitasking wasn't significant; results varied by lab; publication bias likely.</li>
        <li><strong>Stop and go/no-go training:</strong> mixed evidence; pooled long-term effects weren't significant.</li>
        <li><strong>Memory route method:</strong> 40 half-hour sessions improved word-list recall with gains lasting four months, in a small sample of men. It doesn't show better memory for everything.</li>
      </ul>
      <p>Number patterns and logic items are pattern practice, not an IQ booster. Skill areas are broad labels, not brain regions that scores can measure.</p>
      <h2>Your data</h2>
      <p>Kept: your email (for sign-in, held by the auth provider), a public handle, settings, and one short summary per session (points, accuracy per skill area, strain and mood ratings) for 180 days, then monthly averages. Section scores are kept for your latest quiz only and replaced by the next one. Not kept: raw answers. They're scored and discarded when you finish. You can delete everything from Settings.</p>
      <h2>Body support</h2>
      <p>Regular sleep matters more than any session; don't trade sleep for training. If it's safe for you, comfortable physical activity separately from sessions is a good idea.</p>
    </main>
  );
}
