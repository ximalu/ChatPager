// 仿 ChatGPT 页面 CSP（script-src nonce）下的端到端回归：
// about:blank 新标签继承 CSP，内联 <script> 会被拦 → 工作台曾因此只剩空壳。
// 这里用 page.evaluate 注入 bundle（等同 DevTools/内容脚本世界，不受页面 CSP 限制）。
import { chromium } from 'playwright';
import fs from 'node:fs';

const bundle = fs.readFileSync(process.argv[2] || 'out/chatexport.user.js', 'utf8');
const fixture = fs.readFileSync('fixtures/chatgpt.html', 'utf8');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 } });
const page = await ctx.newPage();

await page.route('https://chatgpt.com/**', (route) => {
  if (route.request().resourceType() === 'document') {
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: fixture,
      headers: { 'content-security-policy': "script-src 'nonce-blocked'" },
    });
  }
  return route.abort();
});

await page.goto('https://chatgpt.com/c/fixture');
await page.evaluate(bundle);
await page.waitForTimeout(300);

const mounted = await page.evaluate(() => !!document.getElementById('ce-fab-host'));
console.log('fab mounted:', mounted);
if (!mounted) { await browser.close(); process.exit(1); }

const [popup] = await Promise.all([
  ctx.waitForEvent('page', { timeout: 8000 }),
  page.evaluate(() => {
    const sr = document.getElementById('ce-fab-host').shadowRoot;
    sr.getElementById('fab').click();
    sr.querySelector('.item[data-act="workbench"]').click();
  }),
]);

await popup.waitForLoadState('domcontentloaded');
await popup.waitForTimeout(700);
const info = await popup.evaluate(() => ({
  title: document.title,
  pairs: document.querySelectorAll('.pair').length,
  blocks: document.querySelectorAll('.blk').length,
  codes: document.querySelectorAll('.blk-code').length,
  tables: document.querySelectorAll('.blk-table').length,
  hasToolbar: !!document.getElementById('c-preset'),
}));
console.log('popup:', JSON.stringify(info));
const status = await page.evaluate(() => {
  const sr = document.getElementById('ce-fab-host').shadowRoot;
  return sr.getElementById('status').textContent;
});
console.log('status:', JSON.stringify(status));
await browser.close();

const ok = info.pairs === 2 && info.blocks >= 8 && info.codes >= 1 && info.tables >= 1;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
