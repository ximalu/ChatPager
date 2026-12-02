import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const printJs = fs.readFileSync('src/assets/print.js', 'utf8');
const printCss = fs.readFileSync('src/assets/print.css', 'utf8');

function renderDoc(ir) {
  const html = `<!DOCTYPE html><html><head><style>${printCss}</style><style id="pagerule"></style></head>`
    + `<body><div class="doc" id="doc"></div></body></html>`;
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
  dom.window.__CE_IR__ = ir;
  dom.window.__CE_AUTOPRINT__ = false;
  const s = dom.window.document.createElement('script');
  s.textContent = printJs;
  dom.window.document.body.appendChild(s);
  return dom.window.document;
}

const IR = {
  meta: { version: 1, platform: 'Fixture', title: '排版测试', model: 'x', exportedAt: '2026-12-02 10:00:00' },
  messages: [
    { role: 'user', blocks: [{ type: 'p', text: '问题 **加粗** 和 `code` 和 [链接](https://example.com/a)' }] },
    { role: 'assistant', blocks: [
      { type: 'h2', text: '标题' },
      { type: 'p', text: '正文第一段' },
      { type: 'code', lang: 'python', code: 'x = `tick`\ny = 2' },
      { type: 'table', headers: ['A', 'B'], rows: [['1', '2']] },
      { type: 'math', text: 'E = mc^2' },
      { type: 'image', src: 'data:image/svg+xml,%3Csvg/%3E', alt: '图' },
    ] },
  ],
};

test('打印页：行内加粗/行内代码/链接都真渲染，不留 markdown 原文', () => {
  const doc = renderDoc(IR);
  const p = doc.querySelector('.blk-p p');
  assert.ok(p, '段落存在');
  assert.equal(doc.querySelectorAll('.doc strong').length, 1, 'strong');
  assert.equal(doc.querySelectorAll('code.inline').length, 1, '行内代码');
  const a = doc.querySelector('.doc a');
  assert.ok(a, '链接存在');
  assert.equal(a.getAttribute('href'), 'https://example.com/a');
  assert.equal(a.textContent, '链接');
  assert.ok(p.innerHTML.indexOf('**') === -1, '不留 markdown 加粗标记');
  assert.ok(p.innerHTML.indexOf('](http') === -1, '不留 markdown 链接语法');
});

test('打印页：结构块齐全（标题/代码/表格/公式/图片）', () => {
  const doc = renderDoc(IR);
  assert.equal(doc.querySelectorAll('.pair').length, 1);
  assert.equal(doc.querySelectorAll('.blk-h2 h2').length, 1);
  const pre = doc.querySelector('.blk-code pre');
  assert.match(pre.textContent, /x = `tick`/);
  assert.ok(doc.querySelector('.blk-code .lang'), '语言标签');
  assert.equal(doc.querySelectorAll('.blk-table thead th').length, 2);
  assert.ok(doc.querySelector('.blk-math .math'));
  assert.ok(doc.querySelector('.blk-img img'));
});

test('打印页：@page 规则与页脚页码注入', () => {
  const doc = renderDoc(IR);
  const rule = doc.getElementById('pagerule').textContent;
  assert.match(rule, /@page\{size:A4;margin:18mm/);
  assert.ok(rule.indexOf('counter(page)') > 0, '页码计数器');
});
