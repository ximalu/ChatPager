import { chromium } from 'playwright';
import fs from 'node:fs';
const URL_ = 'https://chatgpt.com/share/6b102445-ab48-83ec-90ce-2cfce0f3179c';
const bundle = fs.readFileSync('out/chatexport.user.js', 'utf8');
const b = await chromium.launch({ proxy: { server: 'http://127.0.0.1:7890' } });
const ctx = await b.newContext({ viewport: { width: 430, height: 900 } });
const p = await ctx.newPage();
p.on('console', m => console.log('[console]', m.type(), m.text().slice(0,200)));
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0,200)));
await p.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForTimeout(9000);
await p.addScriptTag({ content: bundle });
await p.waitForTimeout(500);
await p.evaluate(() => {
  const sr = document.getElementById('ce-fab-host').shadowRoot;
  sr.getElementById('fab').click();
  sr.querySelector('.item[data-act="workbench"]').click();
});
for (let i = 0; i < 6; i++) {
  await p.waitForTimeout(2000);
  const st = await p.evaluate(() => {
    const h = document.getElementById('ce-fab-host'); const sr = h && h.shadowRoot;
    const el = sr && sr.getElementById('status'); return el ? el.textContent : 'NO STATUS';
  });
  console.log('t+' + (i+1)*2 + 's status:', JSON.stringify(st));
  const pages = ctx.pages().length;
  console.log('   pages:', pages);
  if (pages > 1) break;
}
await b.close();
