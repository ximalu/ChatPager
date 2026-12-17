// 会话目录（左侧勾选）端到端测试：桌面常驻侧栏、手机抽屉、问题/回答分别勾选
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function build() {
  execFileSync('node', ['tools/build.mjs', 'chatgpt'], { stdio: 'ignore' });
}
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); };

build();
const url = pathToFileURL(path.resolve('out/chatgpt.html')).href;
const browser = await chromium.launch();

try {
  // ---- 桌面 ----
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(url);
  await page.waitForTimeout(200);

  assert(await page.locator('#toc').isVisible(), '桌面侧栏可见');
  assert(!(await page.locator('#toc-toggle').isVisible()), '桌面不显示目录按钮');
  assert((await page.locator('.toc-item').count()) === 4, '4 个目录条目');
  const tags = await page.locator('.toc-tag').allTextContents();
  assert(JSON.stringify(tags) === JSON.stringify(['问 1', '答 1', '问 2', '答 2']), '问/答分开编号: ' + tags.join(','));
  assert((await page.locator('#toc-count').textContent()) === '4/4', '计数 4/4');
  assert((await page.locator('#doc .msg').count()) === 4, '文档里 4 条消息');

  // 取消一条回答：只去掉那一条，问题还在
  await page.locator('.toc-item[data-idx="1"] input').click();
  await page.waitForTimeout(100);
  assert((await page.locator('#doc .msg').count()) === 3, '去掉回答后 3 条');
  assert((await page.locator('.toc-item[data-idx="1"]').getAttribute('class')).includes('off'), '目录条目置灰');
  const doc1 = await page.locator('#doc').innerText();
  assert(!doc1.includes('先看离散度'), '回答正文已移除');
  assert(doc1.includes('帮我看下这个轮圈'), '问题还在');
  assert((await page.locator('#toc-count').textContent()) === '3/4', '计数 3/4');

  // 点整行也能切换
  await page.locator('.toc-item[data-idx="0"] .toc-text').click();
  await page.waitForTimeout(100);
  assert((await page.locator('#doc .msg').count()) === 2, '再取消问题后 2 条');
  assert((await page.locator('#doc .pair').count()) === 1, '只剩 1 对');

  // 全选 / 全不选
  await page.locator('#toc-none').click();
  await page.waitForTimeout(100);
  assert((await page.locator('#doc .msg').count()) === 0, '全不选 → 0 条');
  assert((await page.locator('#toc-count').textContent()) === '0/4', '计数 0/4');
  await page.locator('#toc-all').click();
  await page.waitForTimeout(100);
  assert((await page.locator('#doc .msg').count()) === 4, '全选 → 4 条');
  assert((await page.locator('#doc .pair').count()) === 2, '全选 → 2 对');

  // 打印时侧栏隐藏
  await page.emulateMedia({ media: 'print' });
  const tocDisplay = await page.evaluate(() => getComputedStyle(document.getElementById('toc')).display);
  assert(tocDisplay === 'none', '打印时侧栏 display:none');
  await page.close();

  // ---- 手机 ----
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await m.goto(url);
  await m.waitForTimeout(200);
  assert(await m.locator('#toc-toggle').isVisible(), '手机显示目录按钮');
  const r0 = await m.evaluate(() => { const r = document.getElementById('toc').getBoundingClientRect(); return r.right; });
  assert(r0 <= 1, '手机侧栏默认藏在左边外面 (right=' + r0 + ')');
  await m.locator('#toc-toggle').click();
  await m.waitForTimeout(300);
  assert((await m.evaluate(() => document.getElementById('toc').className)).includes('open'), '点按钮后抽屉打开');
  const r1 = await m.evaluate(() => document.getElementById('toc').getBoundingClientRect().left);
  assert(Math.abs(r1) <= 1, '抽屉贴左 (left=' + r1 + ')');
  await m.locator('.toc-item[data-idx="3"] input').click();
  await m.waitForTimeout(100);
  assert((await m.locator('#doc .msg').count()) === 3, '抽屉里勾选也能过滤');
  await m.locator('#toc-backdrop').click({ position: { x: 360, y: 400 } });
  await m.waitForTimeout(300);
  assert(!(await m.evaluate(() => document.getElementById('toc').className)).includes('open'), '点遮罩收起抽屉');
  await m.close();

  console.log('PASS');
} catch (e) {
  console.log('FAIL', e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
