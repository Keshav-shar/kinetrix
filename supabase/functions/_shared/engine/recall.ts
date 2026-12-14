// Word-for-word rewrite scoring for wiki recall.
// A weighted longest-common-subsequence alignment matches the attempt to the original in order,
// so a wrong or missing stretch in the middle only loses those words: later correct words
// still line up and score. Words near the top of the passage count slightly more.

/** Extra weight for the first word, falling linearly to 0 at the last word. */
export const REWRITE_TOP_BIAS = 0.25;
/** How much precision (attempt words that matched) matters; stops padding with filler words. */
export const REWRITE_PRECISION_WEIGHT = 0.15;

/** Lowercase and strip punctuation so "Earth's," matches "earths". Digits are kept as written. */
export function normWord(w: string): string {
  return w
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '') // é → e
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[^a-z0-9]/g, '');
}

/** Display tokens (split on whitespace) paired with their normalised form; empty forms dropped. */
export function tokens(text: string): { raw: string; n: string }[] {
  return text.split(/\s+/).filter(Boolean).map((raw) => ({ raw, n: normWord(raw) })).filter((t) => t.n);
}

export interface RewriteResult {
  /** Accuracy 0..1 used as the part score. */
  acc: number;
  /** Weighted share of the original recalled. */
  recall: number;
  /** Share of attempt words that matched the original. */
  precision: number;
  /** Per original token: matched or not (display order). */
  hit: boolean[];
  words: string[];
}

export function scoreRewrite(original: string, attempt: string): RewriteResult {
  const o = tokens(original);
  const a = tokens(attempt);
  const n = o.length, m = a.length;
  const words = o.map((t) => t.raw);
  if (!n) return { acc: 1, recall: 1, precision: 1, hit: [], words };
  if (!m) return { acc: 0, recall: 0, precision: 0, hit: o.map(() => false), words };

  const w = o.map((_, i) => 1 + REWRITE_TOP_BIAS * (n === 1 ? 1 : 1 - i / (n - 1)));
  // dp[i][j]: best weighted match of o[0..i) against a[0..j)
  const W = m + 1;
  const dp = new Float64Array((n + 1) * W);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let best = Math.max(dp[(i - 1) * W + j], dp[i * W + j - 1]);
      if (o[i - 1].n === a[j - 1].n) best = Math.max(best, dp[(i - 1) * W + j - 1] + w[i - 1]);
      dp[i * W + j] = best;
    }
  }
  // trace back which original words matched
  const hit = o.map(() => false);
  let matched = 0;
  for (let i = n, j = m; i > 0 && j > 0;) {
    const here = dp[i * W + j];
    if (o[i - 1].n === a[j - 1].n && Math.abs(here - (dp[(i - 1) * W + j - 1] + w[i - 1])) < 1e-9) {
      hit[i - 1] = true; matched++; i--; j--;
    } else if (dp[(i - 1) * W + j] >= dp[i * W + j - 1]) i--;
    else j--;
  }
  const total = w.reduce((s, x) => s + x, 0);
  const recall = dp[n * W + m] / total;
  const precision = matched / m;
  // attempts far longer than the passage can't earn by spraying common words
  const lengthPenalty = m > 1.5 * n ? (1.5 * n) / m : 1;
  const acc = recall * (1 - REWRITE_PRECISION_WEIGHT + REWRITE_PRECISION_WEIGHT * precision) * lengthPenalty;
  return { acc: Math.max(0, Math.min(1, acc)), recall, precision, hit, words };
}

// ---------- sentence splitting ----------
const ABBREV = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'inc', 'ltd', 'co', 'vs', 'etc', 'eg', 'ie', 'ca', 'c', 'no', 'vol', 'mt', 'ft', 'approx', 'gen', 'col', 'lt', 'sgt', 'prof', 'rev', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec']);

/** Split prose into sentences, keeping common abbreviations and initials ("U.S.", "J. R.") intact. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n+/)) {
    const words = para.split(/\s+/).filter(Boolean);
    let cur: string[] = [];
    words.forEach((wd, i) => {
      cur.push(wd);
      const next = words[i + 1];
      if (!next || !/[.!?]["')\]]?$/.test(wd)) return;
      const bare = wd.replace(/["')\]]$/, '').replace(/[.!?]$/, '');
      const lastSeg = bare.split('.').pop() ?? '';
      const isAbbrev = ABBREV.has(bare.toLowerCase().replace(/\./g, '')) || /^[A-Z]$/.test(lastSeg) || /\.[A-Za-z]$/.test(bare);
      if (!isAbbrev && /^["'(\[]?[A-Z0-9]/.test(next)) { out.push(cur.join(' ')); cur = []; }
    });
    if (cur.length) out.push(cur.join(' '));
  }
  return out.filter((s) => s.trim());
}
