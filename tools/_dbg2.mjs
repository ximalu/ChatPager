import { chromium } from 'playwright';
const b = await chromium.launch({ proxy: { server: 'http://127.0.0.1:7890' } });
const p = await b.newPage();
await p.goto('https://chatgpt.com/share/6b102445-ab48-83ec-90ce-2cfce0f3179c', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(9000);
const r = await p.evaluate(async () => {
  const scripts = Array.from(document.scripts);
  const withEnq = scripts.filter(s => (s.textContent||'').includes('streamController.enqueue'));
  const out = { scripts: scripts.length, withEnq: withEnq.length, types: scripts.map(s=>s.type||'js').slice(0,10) };
  try {
    const t = await (await fetch(location.href, { credentials: 'include' })).text();
    out.fetchLen = t.length;
    out.fetchHasEnq = t.includes('streamController.enqueue');
    out.fetchHead = t.slice(0, 120);
  } catch (e) { out.fetchErr = String(e); }
  return out;
});
console.log(JSON.stringify(r, null, 1));
await b.close();
