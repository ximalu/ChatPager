// 页内悬浮入口。Shadow DOM 隔离：平台样式进来不坏，我们的样式出不去。
// 不锚定任何平台 DOM（“Export ChatGPT” 就死在锚点改版上）。
// 状态/报错文字放在菜单面板外面：面板点一下就收起，画在里面等于没提示。

export function mountFab({ name = 'ChatPager', onOpen }) {
  if (document.getElementById('ce-fab-host')) return null;

  const host = document.createElement('div');
  host.id = 'ce-fab-host';
  host.style.cssText = 'position:fixed;z-index:2147483000;right:14px;bottom:88px;';
  const root = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host{all:initial}
    .wrap{position:relative;display:flex;flex-direction:column;align-items:flex-end;gap:6px;
      font:500 13px/1.4 -apple-system,"Noto Sans CJK SC",sans-serif;color:#111}
    .fab{display:flex;align-items:center;gap:6px;padding:9px 13px;border-radius:999px;
      background:rgba(17,24,39,.88);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.25);
      cursor:pointer;user-select:none;backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.14)}
    .fab:active{transform:scale(.97)}
    .dot{width:7px;height:7px;border-radius:50%;background:#4ade80}
    .panel{position:absolute;right:0;bottom:52px;width:210px;background:#fff;border-radius:12px;
      box-shadow:0 12px 40px rgba(0,0,0,.22);overflow:hidden;display:none;z-index:3}
    .panel.open{display:block}
    .item{padding:11px 14px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px}
    .item:hover{background:#f3f4f6}
    .item small{color:#6b7280;font-weight:400}
    .hd{padding:9px 14px;font-size:11px;color:#6b7280;border-bottom:1px solid #eef0f3;background:#fafbfc}
    .status{display:none;max-width:280px;padding:8px 10px;border-radius:10px;font-size:11px;font-weight:400;line-height:1.5;
      background:rgba(17,24,39,.92);color:#fff;white-space:pre-wrap;word-break:break-word;
      box-shadow:0 6px 20px rgba(0,0,0,.25)}
    .status.show{display:block}
    .status.err{background:#991b1b}
  `;

  const wrap = document.createElement('div');
  wrap.className = 'wrap';
  wrap.innerHTML = `
    <div class="panel" id="panel">
      <div class="hd">${name} · 导出当前对话</div>
      <div class="item" data-act="workbench">打开工作台 <small>可调字号/纸张</small></div>
      <div class="item" data-act="print">直接打印 <small>存 PDF</small></div>
      <div class="item" data-act="diag">诊断 <small>复制页面信息</small></div>
    </div>
    <div class="status" id="status"></div>
    <div class="fab" id="fab"><span class="dot"></span>导出</div>
  `;
  root.append(style, wrap);
  document.documentElement.appendChild(host);

  const panel = root.getElementById('panel');
  const status = root.getElementById('status');
  const fab = root.getElementById('fab');

  const setStatus = (text, isErr) => {
    status.textContent = text || '';
    status.className = 'status' + (text ? ' show' : '') + (isErr ? ' err' : '');
  };

  fab.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.toggle('open');
  });
  document.addEventListener('click', () => panel.classList.remove('open'), true);

  panel.addEventListener('click', async (e) => {
    const item = e.target.closest('.item');
    if (!item) return;
    panel.classList.remove('open');
    setStatus('提取中…');
    try {
      await onOpen(item.dataset.act, { setStatus });
    } catch (err) {
      setStatus('失败：' + (err && err.message ? err.message : err), true);
    }
  });

  return { setStatus, destroy: () => host.remove() };
}
