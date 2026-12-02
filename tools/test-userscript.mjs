// node tools/test-userscript.mjs —— 在真实浏览器里模拟“用户在 chatgpt.com 点导出”
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const bundle = fs.readFileSync('out/chatexport.user.js', 'utf8');
const fixture = fs.readFileSync('fixtures/chatgpt.html', 'utf8');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 } }); // 手机尺寸
const page = await ctx.newPage();

await page.route('https://chatgpt.com/**', (route) => {
  if (route.request().resourceType() === 'document') {
    return route.fulfill({ status: 200, contentType: 'text/html', body: fixture });
  }
  return route.abort();
});

await page.goto('https://chatgpt.com/c/fixture');
// 用户脚本管理器会在 document-idle 时注入，这里手动等价注入
await page.addScriptTag({ content: bundle });
await page.waitForTimeout(300);

const mounted = await page.evaluate(() => !!document.getElementById('ce-fab-host'));
console.log('fab mounted:', mounted);
if (!mounted) { await browser.close(); process.exit(1); }

await page.screenshot({ path: 'out/fab-mobile.png' });

// 点 FAB → 点“打开工作台”，同时等新标签
const [popup] = await Promise.all([
  ctx.waitForEvent('page', { timeout: 8000 }),
  page.evaluate(() => {
    const sr = document.getElementById('ce-fab-host').shadowRoot;
    sr.getElementById('fab').click();
    const item = sr.querySelector('.item[data-act="workbench"]');
    item.click();
  }),
]);

await popup.waitForLoadState('domcontentloaded');
await popup.waitForTimeout(500);
const info = await popup.evaluate(() => ({
  url: location.href.slice(0, 40),
  title: document.title,
  pairs: document.querySelectorAll('.pair').length,
  blocks: document.querySelectorAll('.blk').length,
  codes: document.querySelectorAll('.blk-code').length,
  tables: document.querySelectorAll('.blk-table').length,
  imgs: document.querySelectorAll('.blk-img').length,
  hasToolbar: !!document.getElementById('c-preset'),
  links: document.querySelectorAll('.doc a[href^="https"]').length,
  strongs: document.querySelectorAll('.doc strong').length,
  rawMdLeak: document.getElementById('doc').innerText.indexOf('](http') >= 0,
}));
console.log('popup:', JSON.stringify(info));
await popup.screenshot({ path: 'out/workbench-mobile.png', fullPage: false });

const status = await page.evaluate(() => {
  const host = document.getElementById('ce-fab-host');
  const sr = host && host.shadowRoot;
  const el = sr && sr.getElementById('status');
  return el ? el.textContent : '';
});
console.log('status:', JSON.stringify(status));

const ok = info.hasToolbar && info.pairs === 2 && info.codes === 1 && info.tables === 1
  && info.links >= 1 && info.strongs >= 1 && !info.rawMdLeak;
console.log(ok ? 'PASS' : 'FAIL');
await browser.close();
process.exit(ok ? 0 : 1);
