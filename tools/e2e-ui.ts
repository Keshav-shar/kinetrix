// Browser end-to-end check of the real app against the LOCAL stack (Vite dev + supabase start + functions serve).
//   npm run e2e:ui                 (KX_DATE=YYYY-MM-DD picks the session day; default Monday = type A)
// Signs up a throwaway *.kinetrix.test user through the UI, onboards, starts the scheduled quiz via the dev
// test clock, plays the warm-up and some rounds, ends early, checks the summary, then deletes the user.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import puppeteer, { type Page } from 'puppeteer-core';

const APP = process.env.KX_APP ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const API = status.API_URL as string, SERVICE = status.SERVICE_ROLE_KEY as string, ANON = status.ANON_KEY as string;
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(API) || !/^http:\/\/localhost/.test(APP)) throw new Error('local only');

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = (p: Page) => p.evaluate(() => document.body.textContent!);

async function clickText(p: Page, label: RegExp): Promise<boolean> {
  return p.evaluate((src) => {
    const re = new RegExp(src);
    const b = [...document.querySelectorAll('button')].find((x) => re.test(x.textContent ?? '') && !(x as HTMLButtonElement).disabled);
    if (b) { (b as HTMLButtonElement).click(); return true; }
    return false;
  }, label.source);
}

/** One generic move for whatever the runner is showing. Returns a short label of what it did. */
async function step(p: Page): Promise<string> {
  return p.evaluate(() => {
    const q = (s: string) => document.querySelector(s) as HTMLElement | null;
    const btn = (re: RegExp) => [...document.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '') && !(b as HTMLButtonElement).disabled) as HTMLButtonElement | undefined;
    const setVal = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const intro = btn(/^(Begin|Continue|Ready|I've read it, hide it|I'm settled, continue)$/);
    if (intro) { intro.click(); return `click:${intro.textContent}`; }
    const dir = q('.dirpad button');
    if (dir) { dir.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 'direction'; }
    const lamp = q('.lamp');
    if (lamp) { if (lamp.classList.contains('lamp-green')) lamp.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 'wait'; }
    if (q('.stream-digit')) return 'stream';
    const laneStart = btn(/^Start the stream$/);
    if (laneStart) { laneStart.click(); return 'lanes'; }
    if (q('.lane-step')) return 'lanes-stream';
    const laneForm = q('.lane-probe, .lane-finals') as HTMLFormElement | null;
    if (laneForm) { laneForm.querySelectorAll('input').forEach((i) => setVal(i as HTMLInputElement, '1')); laneForm.requestSubmit(); return 'lanes-answer'; }
    const pile = q('.piles .pile');
    if (pile) { pile.click(); return 'sort'; }
    const num = q('input#num') as HTMLInputElement | null;
    if (num) { setVal(num, '1'); (num.form as HTMLFormElement).requestSubmit(); return 'numeric'; }
    const recall = (q('textarea#recall') ?? q('input#recall')) as HTMLInputElement | null;
    if (recall) { setVal(recall, 'apple'); (recall.form as HTMLFormElement).requestSubmit(); return 'recall'; }
    const tagRows = [...document.querySelectorAll('.tagrow')];
    if (tagRows.length) { tagRows.forEach((r) => (r.querySelector('button') as HTMLButtonElement).click()); setTimeout(() => btn(/^Done$/)?.click(), 50); return 'tag'; }
    if (q('.orderlist')) { btn(/^Done$/)?.click(); return 'order'; }
    const chip = q('.part .options .chip');
    if (chip && btn(/^Done$/)) { chip.click(); setTimeout(() => btn(/^Done$/)?.click(), 50); return 'multi'; }
    const opt = q('.part .options .opt');
    if (opt) { opt.click(); return 'choice'; }
    return 'idle';
  });
}

async function main() {
  const date = process.env.KX_DATE ?? '2026-11-30';
  const cfg = await (await fetch(`${API}/rest/v1/app_config?select=*`, { headers: { apikey: ANON } })).json();
  const now = new Date(Date.parse(`${date}T${cfg[0].quiz_utc_time}:00Z`) + 3 * 60_000).toISOString();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-first-run'] });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f;'); // tsx keepNames helper used inside evaluated functions
  await page.setViewport({ width: 1100, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const email = `ui-${Date.now()}@kinetrix.test`;
  const password = randomBytes(18).toString('base64url');
  let userId: string | null = null;
  try {
    console.log(`App ${APP}, session day ${date} (test clock ${now})`);
    await page.goto(`${APP}/?now=${encodeURIComponent(now)}`, { waitUntil: 'networkidle0' });
    check('sign-in page renders', /Sign in/.test(await text(page)));
    await clickText(page, /^Create an account$/);
    await page.type('input[type=email]', email);
    await page.type('input[type=password]', password);
    await clickText(page, /^Create account$/);
    await page.waitForFunction(() => /Check your inbox/.test(document.body.textContent!), { timeout: 15000 });
    check('sign-up asks the user to confirm their email', true);
    // unconfirmed sign-in is refused with a resend option
    await clickText(page, /^Back to sign in$/); // email and password stay filled in
    await clickText(page, /^Sign in$/);
    await page.waitForFunction(() => /confirm your email first/i.test(document.body.textContent!), { timeout: 10000 });
    check('unconfirmed sign-in is refused with a resend option', /Resend confirmation email/.test(await text(page)));
    // fetch the confirmation email from the local mail catcher and open the link
    const MAILPIT = status.MAILPIT_URL ?? 'http://127.0.0.1:54324';
    let link: string | null = null;
    for (let i = 0; i < 20 && !link; i++) {
      const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
      const id = list.messages?.[0]?.ID;
      if (id) {
        const msg = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
        check('confirmation email uses the Kinetrix template', /Confirm your Kinetrix account/.test(msg.Subject) && /CONFIRM EMAIL/.test(msg.HTML));
        link = /href="([^"]+)"/.exec(msg.HTML)?.[1]?.replace(/&amp;/g, '&') ?? null;
      } else await sleep(500);
    }
    check('confirmation email arrives', !!link);
    await page.goto(link!, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => /Welcome/.test(document.body.textContent!), { timeout: 15000 });
    check('confirmation link signs the user in and opens onboarding', true);
    await page.goto(`${APP}/?now=${encodeURIComponent(now)}`, { waitUntil: 'networkidle0' }); // keep the test clock
    await page.waitForFunction(() => /Welcome/.test(document.body.textContent!), { timeout: 15000 });
    userId = await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.includes('auth-token'));
      return k ? JSON.parse(localStorage.getItem(k)!).user.id : null;
    });
    await page.type('input[pattern]', `ui_${Date.now() % 1e8}`);
    await page.evaluate(() => { const boxes = [...document.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[]; boxes[boxes.length - 1].click(); });
    await clickText(page, /^Start$/);
    await page.waitForFunction(() => /Quick check-in|in progress|Done for today/.test(document.body.textContent!), { timeout: 20000 });
    check('home shows the open quiz with a check-in', /Quick check-in/.test(await text(page)), (await text(page)).slice(0, 200));
    await clickText(page, /^20 min/);
    await clickText(page, /^Good$/); await clickText(page, /^High$/);
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.textContent === 'Good'); (b[b.length - 1] as HTMLButtonElement)?.click(); });
    await clickText(page, /^Start$/);
    await page.waitForFunction(() => /End session/.test(document.body.textContent!), { timeout: 20000 });
    check('quiz is served and the runner opens', /Ignite|Begin/.test(await text(page)));

    // play: warm-up and into Engage, answering everything generically
    const seen = new Map<string, number>();
    const t0 = Date.now();
    let engageDone = false;
    while (Date.now() - t0 < 150_000) {
      const body = await text(page);
      if (/Engage: done/.test(body)) { engageDone = true; break; }
      if (/Something went wrong/.test(body)) break;
      const s = await step(page);
      seen.set(s.split(':')[0], (seen.get(s.split(':')[0]) ?? 0) + 1);
      await sleep(s === 'direction' ? 120 : s === 'idle' || s === 'stream' || s === 'wait' ? 400 : 250);
    }
    console.log(`    moves: ${[...seen].map(([k, v]) => `${k}×${v}`).join(', ')}`);
    check('warm-up and Engage play through to the round summary', engageDone, (await text(page)).slice(0, 300));
    check('round accuracy is reported', /Round accuracy: \d+%/.test(await text(page)));

    // end early -> close -> summary
    await clickText(page, /^End session$/);
    await clickText(page, /^Yes, end$/);
    await page.waitForFunction(() => /Two quick questions/.test(document.body.textContent!), { timeout: 15000 });
    await page.evaluate(() => {
      const sets = [...document.querySelectorAll('fieldset.scale')];
      (sets[0].querySelectorAll('button')[1] as HTMLButtonElement).click();
      (sets[1].querySelectorAll('button')[3] as HTMLButtonElement).click();
    });
    await clickText(page, /^See today's summary$/);
    await page.waitForFunction(() => /Today's summary/.test(document.body.textContent!), { timeout: 15000 });
    const brief = await text(page);
    check('summary shows gain, error, next review and points', /One gain[\s\S]*One error[\s\S]*Next review[\s\S]*Points/.test(brief));
    check('no "play again" prompt', !/play again|one more/i.test(brief));
    await clickText(page, /^Back to home$/);
    await page.waitForFunction(() => /Done for today/.test(document.body.textContent!), { timeout: 15000 });
    check('home shows done for today (one session a day)', true);
    await clickText(page, /^Progress$/);
    await page.waitForFunction(() => /Your last 4 weeks/.test(document.body.textContent!), { timeout: 10000 });
    await sleep(1000);
    check('dashboard lists the session', new RegExp(date).test(await text(page)));
    await clickText(page, /^Weekly board$/);
    await page.waitForFunction(() => /Weekly board/.test(document.body.textContent!), { timeout: 10000 });
    check('weekly board renders', /best 4 sessions/.test(await text(page)));
    check('no uncaught errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    if (userId) await fetch(`${API}/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } });
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
