import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import * as chatgpt from '../src/adapters/chatgpt.js';
import * as gemini from '../src/adapters/gemini.js';
import * as grok from '../src/adapters/grok.js';
import { findAdapter } from '../src/adapters/index.js';
import { irStats } from '../src/core/ir.js';
import { toMarkdown } from '../src/render/markdown.js';
import { buildHtmlDoc } from '../src/render/html.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(HERE, '..', 'fixtures');

function load(name, url) {
  const html = fs.readFileSync(path.join(fixtures, name), 'utf8');
  return new JSDOM(html, { url }).window.document;
}

const types = (msg) => msg.blocks.map((b) => b.type);

// ---------------- ChatGPT ----------------
test('chatgpt: 提取四轮、去重、角色交替', () => {
  const doc = load('chatgpt.html', 'https://chatgpt.com/c/fixture');
  const { ir, probe } = chatgpt.extract(doc);

  assert.equal(ir.messages.length, 4, '重复的虚拟列表重渲染应被去掉');
  assert.deepEqual(ir.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(ir.meta.model, 'GPT-5.1');
  assert.equal(ir.meta.title, '辐条张力排查');
  assert.ok(probe.roleAttr >= 4);
});

test('chatgpt: 代码/表格/公式/图片/引用都进了 IR', () => {
  const doc = load('chatgpt.html', 'https://chatgpt.com/c/fixture');
  const { ir } = chatgpt.extract(doc);
  const a = ir.messages[1];
  const t = types(a);

  assert.ok(t.includes('code'), '代码块');
  assert.ok(t.includes('table'), '表格');
  assert.ok(t.includes('math'), 'KaTeX 公式');
  assert.ok(t.includes('quote'), '引用');
  assert.ok(t.filter((x) => x === 'image').length >= 1, '正文图');

  const code = a.blocks.find((b) => b.type === 'code');
  assert.equal(code.lang, 'python');
  assert.match(code.code, /def closeness/);

  const table = a.blocks.find((b) => b.type === 'table');
  assert.deepEqual(table.headers, ['辐条', '张力', '判断']);
  assert.equal(table.rows.length, 3);

  const math = a.blocks.find((b) => b.type === 'math');
  assert.match(math.text, /sigma/);

  const img = a.blocks.find((b) => b.type === 'image');
  assert.match(img.src, /chart-2\.png/);
  assert.match(img.caption, /径向跳动/);

  // 代码块头的 “python” 标签不能被当成一段正文
  assert.ok(!a.blocks.some((b) => b.type === 'p' && b.text.trim() === 'python'));
});

test('chatgpt: 用户上传的图也跟着用户消息走', () => {
  const doc = load('chatgpt.html', 'https://chatgpt.com/c/fixture');
  const { ir } = chatgpt.extract(doc);
  const img = ir.messages[0].blocks.find((b) => b.type === 'image');
  assert.ok(img, '用户消息里的图');
  assert.match(img.src, /upload-1\.png/);
});

// ---------------- Gemini ----------------
test('gemini: 自定义元素结构能完整提取', () => {
  const doc = load('gemini.html', 'https://gemini.google.com/app/fixture');
  const { ir, probe } = gemini.extract(doc);

  assert.equal(ir.messages.length, 4);
  assert.deepEqual(ir.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(ir.meta.title, '排程表怎么核对');
  assert.ok(probe.customEls === 4);

  const a = ir.messages[1];
  assert.ok(types(a).includes('table'));
  const code = a.blocks.find((b) => b.type === 'code');
  assert.equal(code.lang, 'sql');
  const table = a.blocks.find((b) => b.type === 'table');
  assert.deepEqual(table.headers, ['字段', '工艺卡', '排程表']);
  assert.equal(table.rows.length, 2);
});

// ---------------- Grok ----------------
test('grok: data-testid 层优先，图片与代码都在', () => {
  const doc = load('grok.html', 'https://grok.com/chat/fixture');
  const { ir, probe } = grok.extract(doc);

  assert.equal(ir.messages.length, 4);
  assert.deepEqual(ir.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.ok(probe.userTestId === 2 && probe.assistantTestId === 2);

  const a = ir.messages[1];
  assert.ok(types(a).includes('code'));
  assert.ok(types(a).includes('image'));
  const code = a.blocks.find((b) => b.type === 'code');
  assert.equal(code.lang, 'js');
});

// ---------------- 适配器选择 ----------------
test('findAdapter: host 匹配，x.com 只接管 /i/grok', () => {
  const url = (h, p = '/') => ({ hostname: h, pathname: p });
  const id = (u) => findAdapter(u)?.meta.id ?? null;
  assert.equal(id(url('chatgpt.com')), 'chatgpt');
  assert.equal(id(url('www.gemini.google.com')), 'gemini'); // 子域也算
  assert.equal(id(url('grok.com')), 'grok');
  assert.equal(id(url('x.com', '/home')), null);
  assert.equal(id(url('x.com', '/i/grok')), 'grok');
  assert.equal(id(url('example.com')), null);
});

// ---------------- 输出器 ----------------
test('markdown: 表格/代码/图片链接都在，且没有 base64', () => {
  const doc = load('chatgpt.html', 'https://chatgpt.com/c/fixture');
  const { ir } = chatgpt.extract(doc);
  const md = toMarkdown(ir);

  assert.match(md, /^---\n/);
  assert.match(md, /## 你/);
  assert.match(md, /```python/);
  assert.match(md, /\| 辐条 \| 张力 \| 判断 \|/);
  assert.match(md, /!\[跳动曲线\]\(https:\/\/files\.oaiusercontent\.com\/chart-2\.png\)/);
  assert.ok(!md.includes('base64'), 'MD 不做 base64 内嵌');
});

test('html: 自包含页面里能拿到 IR 和工具栏', () => {
  const doc = load('chatgpt.html', 'https://chatgpt.com/c/fixture');
  const { ir } = chatgpt.extract(doc);
  const html = buildHtmlDoc(ir, { css: 'body{}', js: 'console.log(1)' });

  assert.match(html, /window\.__CE_IR__/);
  assert.match(html, /id="c-preset"/);
  assert.match(html, /辐条张力排查/);
  assert.ok(html.includes(JSON.stringify(ir.messages[0].role)));
});

test('irStats: 统计口径对得上', () => {
  const doc = load('chatgpt.html', 'https://chatgpt.com/c/fixture');
  const { ir } = chatgpt.extract(doc);
  const s = irStats(ir);
  assert.equal(s.messages, 4);
  assert.equal(s.user, 2);
  assert.equal(s.assistant, 2);
  assert.ok(s.code >= 1 && s.tables >= 1 && s.images >= 2 && s.math >= 1);
});
