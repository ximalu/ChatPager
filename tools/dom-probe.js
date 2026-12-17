// 粘到 DevTools Console 运行：输出页面 DOM 指纹（属性直方图 + 关键词 class + main 子树），并尝试写入剪贴板
(() => {
  const main = document.querySelector('main') || document.body;
  const attrHist = {};
  for (const el of document.querySelectorAll('*')) {
    for (const a of el.attributes) {
      if (a.name === 'class' || a.name === 'style' || a.name === 'id') continue;
      attrHist[a.name] = (attrHist[a.name] || 0) + 1;
    }
  }
  const kw = /message|turn|markdown|prose|author|conversation|assistant|user/gi;
  const clsHits = {};
  for (const el of document.querySelectorAll('*')) {
    const c = typeof el.className === 'string' ? el.className : '';
    if (!c) continue;
    let m; const re = new RegExp(kw.source, 'gi');
    while ((m = re.exec(c))) {
      const k = m[0].toLowerCase();
      if (!clsHits[k]) clsHits[k] = { n: 0, samples: [] };
      clsHits[k].n++;
      if (clsHits[k].samples.length < 3) {
        const p = el.parentElement;
        clsHits[k].samples.push(
          el.tagName.toLowerCase() + '.' + c.replace(/\s+/g, ' ').slice(0, 120)
          + ' | parent ' + (p ? p.tagName.toLowerCase() + '.' + String(p.className || '').slice(0, 60) : ''));
      }
    }
  }
  const LIMIT = 240, CHAR_LIMIT = 26000;
  const out = []; let total = 0;
  const walk = (el, d) => {
    if (out.length >= LIMIT || total > CHAR_LIMIT || d > 18) return;
    const cls = typeof el.className === 'string' ? el.className.replace(/\s+/g, ' ').trim() : '';
    const at = Array.from(el.attributes)
      .filter(a => a.name !== 'class' && a.name !== 'style')
      .map(a => a.name + '=' + JSON.stringify(a.value.slice(0, 48)) + (a.value.length > 48 ? '+' : ''));
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const leaf = el.children.length === 0;
    const line = ' '.repeat(d) + el.tagName.toLowerCase()
      + (cls ? ' [' + cls.slice(0, 150) + (cls.length > 150 ? '+' : '') + ']' : '')
      + (at.length ? ' {' + at.join(' ') + '}' : '')
      + ' t=' + txt.length + ' k=' + el.children.length
      + (leaf && txt ? ' :: ' + txt.slice(0, 40) : '');
    out.push(line); total += line.length + 1;
    if (!leaf) for (const c of el.children) walk(c, d + 1);
  };
  walk(main, 0);
  const res = { attrHist, clsHits, tree: out };
  const text = JSON.stringify(res);
  let copied = false;
  try { copy(text); copied = true; } catch (e) {}
  console.log('nodes', out.length, 'chars', text.length, 'copied', copied);
  if (!copied) console.log(text);
})()
