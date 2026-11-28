// Safety rules. Dependency-free so the web client can import them without the generators.
export interface CheckIn { sleep: 1 | 2 | 3; energy: 1 | 2 | 3; mood: 1 | 2 | 3 }

/** Stop rule: skip Ignite when tired, and suggest the shorter mode. */
export function checkInAdvice(c: CheckIn): { skipIgnite: boolean; suggest20: boolean; message: string | null } {
  const tired = c.sleep === 1 || c.energy === 1;
  const low = c.mood === 1;
  if (tired || low) {
    return {
      skipIgnite: true, suggest20: true,
      message: 'Lighter day suggested: the warm-up is skipped (it isn\'t scored) and the 20-minute mode is a good fit. You can also take today off. Nothing is lost.',
    };
  }
  return { skipIgnite: false, suggest20: false, message: null };
}

/** Sharp unusual drop: block accuracy 25 points under the personal median and under 50%. */
export function sharpDrop(blockAcc: number, personalMedian: number | null): boolean {
  if (personalMedian === null) return blockAcc < 0.3;
  return blockAcc < 0.5 && personalMedian - blockAcc >= 0.25;
}

export interface StrainPoint { strain: number | null; mood: number | null }
/** Gentle load advice from recent sessions (most recent first). */
export function loadAdvice(recent: StrainPoint[]): 'none' | 'lighten' | 'break' {
  const heavy = (p: StrainPoint) => (p.strain ?? 0) >= 4 || (p.mood ?? 5) <= 2;
  let run = 0;
  for (const p of recent) { if (heavy(p)) run++; else break; }
  if (run >= 7) return 'break';
  if (run >= 3) return 'lighten';
  return 'none';
}
