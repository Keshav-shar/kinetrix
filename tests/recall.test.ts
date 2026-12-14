// Wiki recall (word-for-word rewrite), how-to coverage, item timers and block variety.
import { describe, expect, it } from 'vitest';
import {
  composeDaily, CURATED_GAMES, fetchWikiPassage, GAME_BY_ID, GAMES, personalWikiItem, HOW_TO, passageFromExtract, PHASE_OF, REWRITE_TOP_BIAS,
  scorePart, scoreRewrite, splitSentences, type AppConfig, type WikiPassage,
} from '../supabase/functions/_shared/engine/index.ts';
import { loadContent } from '../tools/content.ts';

const PASSAGE = 'The kiwi is a flightless bird native to New Zealand. It lays very large eggs relative to its body size. '
  + 'Kiwi are mostly active at night and use their long beaks to find worms. Their feathers look more like hair than those of most birds.';

describe('rewrite scoring', () => {
  it('a perfect rewrite scores 1, an empty one 0', () => {
    expect(scoreRewrite(PASSAGE, PASSAGE).acc).toBeCloseTo(1, 6);
    expect(scoreRewrite(PASSAGE, '').acc).toBe(0);
  });

  it('ignores case and punctuation', () => {
    expect(scoreRewrite(PASSAGE, PASSAGE.toUpperCase().replace(/[.,]/g, '')).acc).toBeCloseTo(1, 6);
  });

  it('a garbled middle sentence does not cost the sentences after it', () => {
    const s = splitSentences(PASSAGE);
    const garbled = [s[0], 'something about eggs I forget', s[2], s[3]].join(' ');
    const r = scoreRewrite(PASSAGE, garbled);
    const tail = r.words.length - s[3].split(' ').length;
    expect(r.hit.slice(tail).every(Boolean)).toBe(true); // the last sentence fully credited
    expect(r.acc).toBeGreaterThan(0.6);
    expect(r.acc).toBeLessThan(1);
  });

  it('words near the top count slightly more', () => {
    const s = splitSentences(PASSAGE);
    const onlyFirst = scoreRewrite(PASSAGE, s[0]).recall;
    const onlyLast = scoreRewrite(PASSAGE, s[3]).recall;
    expect(onlyFirst).toBeGreaterThan(onlyLast * (s[0].split(' ').length / s[3].split(' ').length));
    expect(REWRITE_TOP_BIAS).toBeGreaterThan(0);
  });

  it('padding with filler words is capped', () => {
    const spam = Array(400).fill('the a is and to of').join(' ');
    expect(scoreRewrite(PASSAGE, spam).acc).toBeLessThan(0.15);
  });

  it('wired into scorePart via a rewrite key (answer as sentence boxes)', () => {
    const acc = scorePart({ t: 'rewrite', text: PASSAGE }, { ui: 'rewrite', q: 'Rewrite' }, splitSentences(PASSAGE));
    expect(acc).toBeCloseTo(1, 6);
  });

  it('splits sentences without breaking abbreviations or initials', () => {
    expect(splitSentences('The U.S. Army was founded in 1775. Dr. Smith led it. It grew.')).toEqual([
      'The U.S. Army was founded in 1775.', 'Dr. Smith led it.', 'It grew.',
    ]);
  });
});

describe('wikipedia passages', () => {
  const long = Array.from({ length: 12 }, (_, i) => `Sentence number ${['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][i]} describes the river valley and its old stone bridges in some detail.`).join(' ');

  it('keeps opening prose within the word limits and strips parentheticals', () => {
    const t = passageFromExtract('Some River', `Some River (Welsh: Afon; pronounced [ˈa.von]) is a river.\n${long}`)!;
    expect(t).not.toBeNull();
    expect(t).not.toMatch(/\(|pronounced/);
    const words = t.split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(70);
    expect(words).toBeLessThanOrEqual(340);
  });

  it('rejects stubs, lists and disambiguation pages', () => {
    expect(passageFromExtract('Tiny', 'Tiny is a village.')).toBeNull();
    expect(passageFromExtract('List of rivers', long)).toBeNull();
    expect(passageFromExtract('Mercury', `Mercury may refer to: ${long}`)).toBeNull();
  });

  it('falls back to null when Wikipedia cannot be reached', async () => {
    const down = async () => { throw new Error('offline'); };
    expect(await fetchWikiPassage(down, { batches: 2 })).toBeNull();
  });

  it('picks a suitable page from a batch', async () => {
    const stub = async () => ({ ok: true, json: async () => ({ query: { pages: [
      { title: 'Stub', extract: 'Too short.' },
      { title: 'Valley', extract: long, fullurl: 'https://en.wikipedia.org/wiki/Valley' },
    ] } }) });
    const p = await fetchWikiPassage(stub);
    expect(p?.title).toBe('Valley');
  });
});

const cfg: AppConfig = { quizUtcTime: '14:30', startWindowMin: 60, graceMin: 5, launchDate: '2026-11-02' };
const curated = loadContent().map((x) => x.item);

describe('sessions', () => {
  it('every game has a how-to card', () => {
    const ids = [...GAMES.map((g) => g.id), ...CURATED_GAMES.map((g) => g.id)];
    expect(ids.filter((id) => !HOW_TO[id])).toEqual([]);
  });

  it('item time limits appear only in lively S2 blocks', () => {
    for (const date of ['2026-11-30', '2026-12-02', '2026-12-03']) {
      const q = composeDaily({ date, seed: `lim/${date}`, cfg, curated });
      for (const b of [...q.public[20].blocks, ...q.public[30].blocks]) {
        for (const it of b.items) {
          if (it.limitSec) expect(PHASE_OF[b.kind]).toBe('S2');
        }
        for (const s of b.sets ?? []) if (s.timed) expect(PHASE_OF[b.kind]).toBe('S2');
        if (b.kind === 'engage') expect(b.sets!.every((s) => s.timed)).toBe(true);
      }
    }
  });

  it('30-min Engage blocks grill 2 to 4 different styles, each a long set', () => {
    for (let i = 0; i < 200; i++) {
      const q = composeDaily({ date: '2026-12-03', seed: `var/${i}`, cfg, curated });
      const engage = q.public[30].blocks.find((b) => b.kind === 'engage')!;
      const sets = engage.sets!;
      expect(sets.length).toBeGreaterThanOrEqual(2);
      expect(sets.length).toBeLessThanOrEqual(4);
      expect(new Set(sets.map((s) => s.game)).size).toBe(sets.length);
      for (const s of sets) expect(s.maxItems).toBeGreaterThanOrEqual(2);
      expect(sets.reduce((n, s) => n + s.maxItems, 0) / sets.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('wiki recall grows with the reader level: longer passages, same opening', () => {
    const text = Array.from({ length: 16 }, (_, i) => `Sentence ${i + 1} tells a little more about the kiwi and the forests where it lives.`).join(' ');
    const q = composeDaily({ date: '2026-11-30', seed: 'wl', cfg, curated, wiki: { title: 'Kiwi', url: 'https://en.wikipedia.org/wiki/Kiwi', text } });
    const b = q.public[20].blocks.find((x) => x.title.includes('wiki'))!;
    const k = q.keys[20].blocks[b.idx].keys[b.items[0].id];
    const lo = personalWikiItem(b.items[0], k, 2)!, hi = personalWikiItem(b.items[0], k, 9)!;
    const words = (s?: string) => (s ?? '').split(/\s+/).length;
    expect(words(hi.item.stage?.text)).toBeGreaterThan(words(lo.item.stage?.text));
    expect(hi.item.stage!.text!.startsWith(lo.item.stage!.text!.split('\n')[0])).toBe(true);
    expect((hi.key.parts[0] as { text: string }).text.split(' ').length).toBe(words(hi.item.stage?.text));
  });

  it('Monday wiki recall uses the fetched Wikipedia passage when there is one', () => {
    const wiki: WikiPassage = { title: 'Kiwi', url: 'https://en.wikipedia.org/wiki/Kiwi', text: PASSAGE };
    const q = composeDaily({ date: '2026-11-30', seed: 'wiki', cfg, curated, wiki });
    for (const mode of [20, 30] as const) {
      const b = q.public[mode].blocks.find((x) => x.title.includes('wiki'))!;
      expect(b.items[0].parts[0].ui).toBe('rewrite');
      expect(b.items[0].stage?.source).toMatch(/Wikipedia: “Kiwi”/);
      expect(JSON.stringify(q.public[mode])).not.toContain('"t":"rewrite"'); // key stays server-side
    }
    const fallback = composeDaily({ date: '2026-11-30', seed: 'wiki', cfg, curated });
    expect(fallback.public[20].blocks.find((x) => x.title.includes('wiki'))!.items[0].parts[0].ui).not.toBe('rewrite');
  });
});
