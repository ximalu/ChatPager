// 真站点端到端：未登录状态下打开真实分享页 → 点导出 → 工作台出内容
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL_ = 'https://chatgpt.com/share/6b102445-ab48-83ec-90ce-2cfce0f3179c';
const bundle = fs.readFileSync('out/chatexport.user.js', 'utf8');
const b = await chromium.launch({ proxy: { server: 'http://127.0.0.1:7890' } });
const ctx = await b.newContext({ viewport: { width: 430, height: 900 } });
const p = await ctx.newPage();
await p.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForTimeout(9000);
await p.addScriptTag({ content: bundle });
await p.waitForTimeout(500);

const mounted = await p.evaluate(() => !!document.getElementById('ce-fab-host'));
console.log('fab:', mounted);
if (!mounted) { await b.close(); process.exit(1); }

const [popup] = await Promise.all([
  ctx.waitForEvent('page', { timeout: 15000 }),
  p.evaluate(() => {
    const sr = document.getElementById('ce-fab-host').shadowRoot;
    sr.getElementById('fab').click();
    sr.querySelector('.item[data-act="workbench"]').click();
  }),
]);
await popup.waitForLoadState('domcontentloaded');
await popup.waitForTimeout(800);
const info = await popup.evaluate(() => ({
  title: document.title,
  pairs: document.querySelectorAll('.pair').length,
  blocks: document.querySelectorAll('.blk').length,
  codes: document.querySelectorAll('.blk-code').length,
  tables: document.querySelectorAll('.blk-table').length,
  imgs: document.querySelectorAll('.blk-img').length,
  chars: (document.getElementById('doc') || {}).innerText ? document.getElementById('doc').innerText.length : 0,
}));
console.log('workbench:', JSON.stringify(info));
const status = await p.evaluate(() => {
  const h = document.getElementById('ce-fab-host'); const sr = h && h.shadowRoot;
  const el = sr && sr.getElementById('status'); return el ? el.textContent : '';
});
console.log('status:', JSON.stringify(status));
await popup.screenshot({ path: 'out/live-share.png' });
const ok = info.pairs >= 2 && info.chars > 200;
console.log(ok ? 'PASS' : 'FAIL');
await b.close();
process.exit(ok ? 0 : 1);
