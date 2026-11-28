// Dev tool: screenshots of key screens in light and dark (needs npm run dev). npx tsx tools/screenshots.ts <outDir>
// @ts-nocheck  (small dev script)
import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const shot = async (name, url, scheme, act) => {
  const p = await b.newPage();
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f;');
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await p.setViewport({ width: 1200, height: 820 });
  await p.goto(url, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 800));
  if (act) await act(p);
  await p.screenshot({ path: `${out}/${name}-${scheme}.png` });
  await p.close();
};
const click = (re) => async (p) => {
  await p.evaluate((src) => { const b = [...document.querySelectorAll('button')].find((x) => new RegExp(src).test(x.textContent)); b?.click(); }, re);
  await new Promise((r) => setTimeout(r, 700));
};
for (const s of ['light', 'dark']) {
  await shot('auth', 'http://localhost:5173/', s);
  await shot('ignite', 'http://localhost:5173/?preview=A&mode=20', s, click('^Begin$'));
  await shot('deepS0', 'http://localhost:5173/?preview=C&mode=20', s, async (p) => { await click('^Begin$')(p); await click('^Begin$')(p); });
}
await b.close();
console.log('ok');
