// npm run validate:content — schema, key, uniqueness and phase checks for every curated item.
import { CURATED_BY_ID, LONG_TEXT_WORDS, PHASE_OF, stageWords, validateCurated } from '../supabase/functions/_shared/engine/index.ts';
import { loadContent } from './content.ts';

const items = loadContent();
const ids = new Map<string, string>();
let errors = 0;
const perGame: Record<string, number> = {};
for (const { file, item } of items) {
  const problems = validateCurated(item);
  if (ids.has(item.id)) problems.push(`duplicate id (also in ${ids.get(item.id)})`);
  ids.set(item.id, file);
  const meta = CURATED_BY_ID[item.game];
  if (meta && stageWords(item) > LONG_TEXT_WORDS && meta.fits.some((k) => PHASE_OF[k] !== 'S0')) {
    problems.push(`passage over ${LONG_TEXT_WORDS} words but game can run outside S0`);
  }
  // obvious answer-position patterns are fine (options are shuffled at compose time) but flag sloppy keys
  for (const p of item.parts ?? []) {
    if (p.ui === 'choice' && p.options?.some((o) => /all of the above|none of the above/i.test(o))) problems.push('avoid "all/none of the above" (options are shuffled)');
  }
  if (problems.length) { errors += problems.length; console.error(`✗ ${file} ${item.id}\n  - ${problems.join('\n  - ')}`); }
  perGame[item.game] = (perGame[item.game] ?? 0) + 1;
}
console.log(`\n${items.length} items, ${errors} problem(s).`);
console.table(perGame);
process.exit(errors ? 1 : 0);
