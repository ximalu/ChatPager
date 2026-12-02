// node tools/render.mjs out/chatgpt.html  → out/pdf/*.pdf + 页数报告
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';

const input = process.argv[2] || 'out/chatgpt.html';
const base = path.basename(input, '.html');
const cases = [
  { name: 'normal', preset: 'normal', paper: 'A4' },
  { name: 'large-smart', preset: 'large', paper: 'A4', mode: 'smart' },
  { name: 'large-always', preset: 'large', paper: 'A4', mode: 'always' },
  { name: 'a3', preset: 'a3', paper: 'A3' },
];

const outDir = path.resolve('out/pdf');
fs.mkdirSync(outDir, { recursive: true });
const url = 'file://' + path.resolve(input);
const browser = await chromium.launch();

for (const c of cases) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const qs = [`preset=${c.preset}`, `paper=${c.paper}`];
  if (c.mode) qs.push(`mode=${c.mode}`);
  await page.goto(`${url}?${qs.join('&')}`);
  await page.waitForTimeout(350);
  const info = await page.evaluate(() => {
    if (window.__CE) { window.__CE.markTall(); window.__CE.applyPagination(); }
    return {
      pairs: document.querySelectorAll('.pair').length,
      breaks: document.querySelectorAll('.pair.breakpage').length,
      tall: document.querySelectorAll('.tall').length,
      blocks: document.querySelectorAll('.blk').length,
    };
  });
  await page.pdf({ path: path.join(outDir, `${base}-${c.name}.pdf`), printBackground: true, preferCSSPageSize: true });
  console.log('ok', c.name, JSON.stringify(info));
  await page.close();
}
await browser.close();
