import { chromium } from 'playwright';
const b = await chromium.launch({ proxy: { server: 'http://127.0.0.1:7890' } });
const p = await b.newPage();
await p.goto('https://chatgpt.com/share/6b102445-ab48-83ec-90ce-2cfce0f3179c', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(8000);
const r = await p.evaluate(async () => {
  const id = '6b102445-ab48-83ec-90ce-2cfce0f3179c';
  const urls = [
    '/share/' + id + '?_data=routes%2Fshare.%24shareId.%28%24action%29',
    '/share/' + id + '?_data=routes/share.$shareId.($action)',
    '/share/' + id + '?_data=root',
    '/backend-api/share/' + id,
    '/share/' + id + '?_data=routes%2Fshare.%24shareId.%28%24action%29&_routes=routes%2Fshare.%24shareId.%28%24action%29',
  ];
  const out = [];
  for (const u of urls) {
    try {
      const res = await fetch(u, { credentials: 'include', headers: { accept: 'text/x-script, text/html' } });
      const t = await res.text();
      out.push({ u: u.slice(0, 70), status: res.status, ct: res.headers.get('content-type'), len: t.length, hasEnq: t.includes('enqueue'), hasMap: t.includes('mapping'), head: t.slice(0, 100) });
    } catch (e) { out.push({ u: u.slice(0, 70), err: String(e).slice(0, 100) }); }
  }
  const globals = Object.keys(window).filter(k => /router|remix|react|__ct/i.test(k)).slice(0, 20);
  return { out, globals };
});
console.log(JSON.stringify(r, null, 1).slice(0, 3000));
await b.close();
