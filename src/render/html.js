// IR → 自包含打印页面。CSS/JS 由调用方传（Node 读文件，扩展里 fetch 资产）。
import { escapeHtml } from '../core/text.js';

const APP_NAME = 'ChatPager';

export function toolbarHtml() {
  return `
<div class="toolbar" id="toolbar">
  <strong>${APP_NAME}</strong>
  <label>预设
    <select id="c-preset">
      <option value="phone">手机阅读</option>
      <option value="normal" selected>A4 常规</option>
      <option value="large">A4 大字</option>
      <option value="a3">A3 双栏</option>
    </select>
  </label>
  <label>纸张
    <select id="c-paper"><option>A4</option><option>A3</option><option>Letter</option></select>
  </label>
  <label>字号 <input id="c-fs" type="range" min="13" max="22" step="0.5"><span class="val" id="v-fs"></span></label>
  <label>行距 <input id="c-lh" type="range" min="1.4" max="2" step="0.05"><span class="val" id="v-lh"></span></label>
  <label>边距 <input id="c-mg" type="range" min="8" max="30" step="1"><span class="val" id="v-mg"></span></label>
  <label>图高 <input id="c-imgmax" type="range" min="60" max="260" step="10"><span class="val" id="v-imgmax"></span></label>
  <label>分页
    <select id="c-mode">
      <option value="none">连续</option>
      <option value="smart">智能（每问答不拆分）</option>
      <option value="always">每题新页</option>
    </select>
  </label>
  <label><input id="c-pnum" type="checkbox" checked> 页码</label>
  <label><input id="c-cols" type="checkbox"> 双栏</label>
  <button id="print">打印 / 存 PDF</button>
  <div class="hint">屏幕上是连续文档，真正的分页由浏览器在打印时算；页码只在 Chrome/Edge 131+ 生效。</div>
</div>`;
}

export function buildHtmlDoc(ir, { css = '', js = '', title = null, autoprint = false } = {}) {
  const t = title || (ir.meta && ir.meta.title) || '对话导出';
  const irJson = JSON.stringify(ir, null, 0).replace(/</g, String.fromCharCode(92) + 'u003c');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(t)}</title>
<style>${css}</style>
<style id="pagerule"></style>
</head>
<body>
${toolbarHtml()}
<div class="doc" id="doc"></div>
<script>window.__CE_AUTOPRINT__ = ${autoprint ? 'true' : 'false'};window.__CE_IR__ = ${irJson};</script>
<script>${js}</script>
</body>
</html>`;
}
