/* 打印/预览页运行时。
 * 输入：window.__CE_IR__（IR 对象）
 * 职责：渲染文档、参数面板、分页策略、打印前量高。
 * 注意：@page 里不能用 CSS 变量，纸张/页码靠注入 <style> 字面量。
 */
(function () {
  'use strict';
  var IR = window.__CE_IR__ || { meta: {}, messages: [] };
  var PRESETS = {
    phone:  { fs: 17, lh: 1.75, mg: 12, imgmax: 150, mode: 'none',  pnum: false, cols: false, paper: 'A4' },
    normal: { fs: 15, lh: 1.65, mg: 18, imgmax: 200, mode: 'none',  pnum: true,  cols: false, paper: 'A4' },
    large:  { fs: 19, lh: 1.80, mg: 20, imgmax: 180, mode: 'smart', pnum: true,  cols: false, paper: 'A4' },
    a3:     { fs: 15, lh: 1.70, mg: 15, imgmax: 230, mode: 'none',  pnum: true,  cols: true,  paper: 'A3' }
  };
  var PAGEW = { A4: 210, A3: 297, Letter: 215.9 };
  var PAGEH = { A4: 297, A3: 420, Letter: 279.4 };
  var st = { preset: 'normal', paper: 'A4', fs: 15, lh: 1.65, mg: 18, imgmax: 200, mode: 'none', pnum: true, cols: false };

  function $(id) { return document.getElementById(id); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function md(s) {
    var t = esc(s), out = '', i = 0, BT = 96, NLX = 10, STAR = 42, LB = 91;
    while (i < t.length) {
      var c = t.charAt(i), code = t.charCodeAt(i);
      if (code === BT) {
        var j = t.indexOf(String.fromCharCode(BT), i + 1);
        if (j > i) { out += '<code class="inline">' + t.slice(i + 1, j) + '</code>'; i = j + 1; continue; }
      }
      if (code === STAR && t.slice(i, i + 2) === '**') {
        var k = t.indexOf('**', i + 2);
        if (k > i) { out += '<strong>' + t.slice(i + 2, k) + '</strong>'; i = k + 2; continue; }
      }
      if (code === LB) {
        var rb = t.indexOf(']', i), lp = t.indexOf('(', rb), rp = t.indexOf(')', lp);
        if (rb > i && lp === rb + 1 && rp > lp) {
          var href = t.slice(lp + 1, rp);
          if (href.slice(0, 4) === 'http') { out += '<a href="' + href + '">' + t.slice(i + 1, rb) + '</a>'; i = rp + 1; continue; }
        }
      }
      out += code === NLX ? '<br>' : c;
      i += 1;
    }
    return out;
  }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  function blockNode(b) {
    switch (b.type) {
      case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
        var lv = b.type === 'h2' ? 'h2' : b.type === 'h3' ? 'h3' : 'h4';
        return el('div', 'blk blk-' + b.type, '<' + lv + '>' + md(b.text) + '</' + lv + '>');
      }
      case 'p': return el('div', 'blk blk-p', '<p>' + md(b.text) + '</p>');
      case 'ul': return el('div', 'blk blk-list', '<ul>' + b.items.map(function (i) { return '<li>' + md(i) + '</li>'; }).join('') + '</ul>');
      case 'ol': return el('div', 'blk blk-list', '<ol>' + b.items.map(function (i) { return '<li>' + md(i) + '</li>'; }).join('') + '</ol>');
      case 'code': return el('div', 'blk blk-code', '<pre>' + (b.lang ? '<span class="lang">' + esc(b.lang) + '</span>' : '') + esc(b.code) + '</pre>');
      case 'quote': return el('div', 'blk blk-quote', '<blockquote>' + md(b.text) + '</blockquote>');
      case 'math': return el('div', 'blk blk-math', '<div class="math">' + esc(b.text) + '</div>');
      case 'hr': return el('div', 'blk', '<hr>');
      case 'thinking': return el('div', 'blk blk-thinking', '<div class="thinking"><span class="lbl">思考过程</span>' + md(b.text) + '</div>');
      case 'note': return el('div', 'blk blk-note', '<div class="note">' + md(b.text) + '</div>');
      case 'image': return el('div', 'blk blk-img', '<img src="' + esc(b.src) + '" alt="' + esc(b.alt || '') + '">' + (b.caption ? '<figcaption>' + md(b.caption) + '</figcaption>' : ''));
      case 'table': {
        var head = '<thead><tr>' + (b.headers || []).map(function (h) { return '<th>' + md(h) + '</th>'; }).join('') + '</tr></thead>';
        var body = '<tbody>' + (b.rows || []).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + md(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody>';
        return el('div', 'blk blk-table', '<table>' + head + body + '</table>');
      }
      default: return el('div', 'blk blk-p', '<p>' + md(b.text || '') + '</p>');
    }
  }

  function render() {
    var doc = $('doc');
    doc.innerHTML = '';
    doc.appendChild(el('h1', 'doc-title', esc(IR.meta.title || '对话')));
    var metaLine = [IR.meta.platform, IR.meta.model, IR.meta.exportedAt].filter(Boolean).join(' · ');
    doc.appendChild(el('div', 'meta', esc(metaLine)));
    var bodyWrap = el('div', 'doc-body');
    doc.appendChild(bodyWrap);

    var pairs = [], cur = null;
    (IR.messages || []).forEach(function (m) {
      if (!cur || m.role === 'user') { cur = { msgs: [] }; pairs.push(cur); }
      cur.msgs.push(m);
    });

    pairs.forEach(function (p) {
      var pw = el('div', 'pair');
      p.msgs.forEach(function (m) {
        var mw = el('div', 'msg ' + m.role);
        var roleLine = (m.role === 'user' ? '你' : '助手') + (m.ts ? ' · ' + m.ts : '') + (m.model ? ' · ' + m.model : '');
        mw.appendChild(el('div', 'role', esc(roleLine)));
        var blocks = m.blocks || [];
        var i = 0;
        while (i < blocks.length) {
          var b = blocks[i], next = blocks[i + 1];
          var pairOK = next && ['p', 'ul', 'ol', 'quote'].indexOf(next.type) >= 0;
          if (/^h[2-6]$/.test(b.type) && pairOK) {
            var keep = el('div', 'keep');
            keep.appendChild(blockNode(b)); keep.appendChild(blockNode(next));
            mw.appendChild(keep); i += 2;
          } else {
            mw.appendChild(blockNode(b)); i += 1;
          }
        }
        pw.appendChild(mw);
      });
      bodyWrap.appendChild(pw);
    });
    apply();
  }

  function pageCSS() {
    var css = '@page{size:' + st.paper + ';margin:' + st.mg + 'mm;';
    if (st.pnum) {
      var foot = String(IR.meta.title || '').replace(/"/g, '') + ' · ' + String(IR.meta.exportedAt || '').slice(0, 10);
      css += '@bottom-center{content:counter(page) " / " counter(pages);font-size:9pt;color:#777;}';
      css += '@bottom-left{content:"' + foot + '";font-size:8pt;color:#999;}';
    }
    return css + '}';
  }

  function usablePx() { return (PAGEH[st.paper] - 2 * st.mg) * 96 / 25.4; }

  /* 智能分页：只有当一对问答真的放不下（而且本页已有内容）才断。
   * 硬分页（always）会把 5 对问答铺成 13 页；智能模式实测能省一半纸。 */
  function applyPagination() {
    var pairs = $$('.pair');
    pairs.forEach(function (p) { p.classList.remove('breakpage'); });
    if (st.mode === 'none') return;
    if (st.mode === 'always') { pairs.forEach(function (p, i) { if (i) p.classList.add('breakpage'); }); return; }
    var doc = $('doc');
    var base = doc.getBoundingClientRect().top + window.scrollY;
    var limit = usablePx() * 0.95;
    var pageStart = 0;
    pairs.forEach(function (p) {
      var r = p.getBoundingClientRect();
      var top = r.top + window.scrollY - base;
      var used = top - pageStart;
      if (used > limit * 0.25 && used + r.height > limit) {
        p.classList.add('breakpage');
        pageStart = top;
      }
    });
  }

  function markTall() {
    var limit = usablePx() * 0.92;
    $$('.blk-code, .blk-table, .blk-quote, .blk-img').forEach(function (e) {
      e.classList.toggle('tall', e.getBoundingClientRect().height > limit);
    });
  }

  function apply() {
    var r = document.documentElement.style;
    r.setProperty('--fs', st.fs + 'px');
    r.setProperty('--lh', st.lh);
    r.setProperty('--margin', st.mg + 'mm');
    r.setProperty('--imgmax', st.imgmax + 'mm');
    r.setProperty('--paperw', PAGEW[st.paper] + 'mm');
    document.body.style.fontSize = 'var(--fs)';
    document.body.style.lineHeight = 'var(--lh)';
    document.body.classList.toggle('two-col', !!st.cols);
    $('pagerule').textContent = pageCSS();
    var map = { fs: 'fs', lh: 'lh', mg: 'mg', imgmax: 'imgmax' };
    Object.keys(map).forEach(function (k) {
      var c = $('c-' + k), v = $('v-' + k);
      if (c) c.value = st[k];
      if (v) v.textContent = st[k] + (k === 'lh' ? '' : (k === 'fs' ? 'px' : 'mm'));
    });
    var ps = $('c-preset'); if (ps) ps.value = st.preset;
    var pp = $('c-paper'); if (pp) pp.value = st.paper;
    var pm = $('c-mode'); if (pm) pm.value = st.mode;
    var pn = $('c-pnum'); if (pn) pn.checked = st.pnum;
    var pc = $('c-cols'); if (pc) pc.checked = st.cols;
    applyPagination();
  }

  function bindControls() {
    var ps = $('c-preset');
    if (ps) ps.addEventListener('change', function (e) {
      var p = PRESETS[e.target.value]; if (!p) return;
      st.preset = e.target.value;
      Object.keys(p).forEach(function (k) { st[k] = p[k]; });
      render();
    });
    [['c-fs', 'fs', parseFloat], ['c-lh', 'lh', parseFloat], ['c-mg', 'mg', parseFloat], ['c-imgmax', 'imgmax', parseFloat]].forEach(function (t) {
      var e = $(t[0]); if (!e) return;
      e.addEventListener('input', function (ev) { st[t[1]] = t[2](ev.target.value); st.preset = 'custom'; apply(); });
    });
    var pp = $('c-paper'); if (pp) pp.addEventListener('change', function (e) { st.paper = e.target.value; apply(); });
    var pm = $('c-mode'); if (pm) pm.addEventListener('change', function (e) { st.mode = e.target.value; apply(); });
    var pn = $('c-pnum'); if (pn) pn.addEventListener('change', function (e) { st.pnum = e.target.checked; apply(); });
    var pc = $('c-cols'); if (pc) pc.addEventListener('change', function (e) { st.cols = e.target.checked; apply(); });
    var pb = $('print'); if (pb) pb.addEventListener('click', function () { markTall(); setTimeout(function () { window.print(); }, 60); });
  }

  window.addEventListener('beforeprint', function () { applyPagination(); markTall(); });
  window.__CE = {
    state: st, apply: apply, render: render, applyPagination: applyPagination, markTall: markTall,
    set: function (patch) { Object.keys(patch).forEach(function (k) { st[k] = patch[k]; }); apply(); }
  };

  var q = new URLSearchParams(location.search);
  var preset = q.get('preset');
  if (preset && PRESETS[preset]) { st.preset = preset; Object.keys(PRESETS[preset]).forEach(function (k) { st[k] = PRESETS[preset][k]; }); }
  ['paper', 'fs', 'lh', 'mg', 'imgmax', 'mode'].forEach(function (k) { if (q.get(k)) st[k] = k === 'paper' || k === 'mode' ? q.get(k) : parseFloat(q.get(k)); });
  ['pnum', 'cols'].forEach(function (k) { if (q.get(k) != null) st[k] = q.get(k) === '1'; });

  render();
  bindControls();
  if (q.get('autoprint') === '1' || window.__CE_AUTOPRINT__) setTimeout(function () { markTall(); window.print(); }, 700);
})();
