(async () => {
  const out = { api: null, valHist: {}, chains: [], roleEls: [], tree: [] };
  // 1) 接口这条路到底怎么了
  try {
    const parts = location.pathname.split('/').filter(Boolean);
    const cid = parts[parts.indexOf('c') + 1];
    out.cid = cid;
    const r = await fetch('/backend-api/conversation/' + encodeURIComponent(cid || ''), {
      credentials: 'include', headers: { accept: '*/*' },
    });
    const t = await r.text();
    let keys = null, n = null, err = null;
    try {
      const j = JSON.parse(t);
      keys = Object.keys(j).slice(0, 30);
      n = j.mapping ? Object.keys(j.mapping).length : null;
      if (j.detail || j.error) err = j.detail || j.error;
    } catch (e) { err = 'not-json:' + t.slice(0, 80); }
    out.api = { status: r.status, len: t.length, keys, mappingNodes: n, err };
  } catch (e) { out.api = { error: String(e && e.message || e) }; }

  // 2) 新 DOM 的属性取值分布
  const names = ['data-conversation-role', 'data-transcript-key', 'data-turn-key', 'data-turn-transcript',
    'data-virtualized-turn', 'data-markdown-text-style', 'data-markdown-copy', 'data-d-component',
    'data-d-text-flow', 'data-d-direction', 'data-dil-response', 'data-turn-response',
    'data-chatgpt-assistant-response', 'data-response-body', 'data-user-message-bubble',
    'data-chatgpt-search-unit-key', 'data-content-search-unit-key'];
  for (const name of names) {
    const h = {};
    for (const el of document.querySelectorAll('[' + name + ']')) {
      const v = String(el.getAttribute(name) || '').slice(0, 40) || '(empty)';
      h[v] = (h[v] || 0) + 1;
    }
    out.valHist[name] = h;
  }

  // 3) 角色元素 + 祖先链 + 公共父节点子树
  const roles = [...document.querySelectorAll('[data-conversation-role]')];
  const desc = (el) => {
    const cls = typeof el.className === 'string' ? el.className.replace(/\s+/g, ' ').trim() : '';
    const at = [...el.attributes].filter(a => a.name !== 'class' && a.name !== 'style')
      .map(a => a.name + '=' + JSON.stringify(a.value.slice(0, 40)));
    return el.tagName.toLowerCase() + (cls ? ' [' + cls.slice(0, 100) + ']' : '') + (at.length ? ' {' + at.join(' ') + '}' : '');
  };
  for (const el of roles.slice(0, 6)) {
    const chain = [];
    for (let p = el; p && p !== document.body && chain.length < 10; p = p.parentElement) chain.push(desc(p));
    out.chains.push(chain);
    const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
    out.roleEls.push({ html: el.outerHTML.slice(0, 700), text: txt.slice(0, 120), tlen: txt.length });
  }
  let root = roles[0] || null;
  while (root && !roles.every(e => root.contains(e))) root = root.parentElement;
  const SKIP = new Set(['svg', 'path', 'use', 'script', 'style', 'noscript', 'link', 'meta']);
  let total = 0;
  const walk = (el, d) => {
    if (!el || out.tree.length >= 420 || total > 42000 || d > 22) return;
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag)) { out.tree.push(' '.repeat(d) + tag + '…'); return; }
    const cls = typeof el.className === 'string' ? el.className.replace(/\s+/g, ' ').trim() : '';
    const at = [...el.attributes].filter(a => a.name !== 'class' && a.name !== 'style' && a.name !== 'd' && a.name !== 'viewBox' && a.name !== 'xmlns')
      .map(a => a.name + '=' + JSON.stringify(a.value.slice(0, 36)));
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const line = ' '.repeat(d) + tag + (cls ? ' [' + cls.slice(0, 90) + ']' : '')
      + (at.length ? ' {' + at.join(' ') + '}' : '') + ' t=' + txt.length + ' k=' + el.children.length
      + (el.children.length === 0 && txt ? ' :: ' + txt.slice(0, 60) : '');
    out.tree.push(line); total += line.length + 1;
    for (const c of el.children) walk(c, d + 1);
  };
  if (root) walk(root, 0);
  const text = JSON.stringify(out);
  let copied = false;
  try { copy(text); copied = true; } catch (e) {}
  console.log('len', text.length, 'copied', copied, 'roles', roles.length, 'tree', out.tree.length);
  if (!copied) console.log(text);
})()
