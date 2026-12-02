// node tools/fromir.mjs <ir.json|m0的print.html> <输出名>
// 用来把已有 IR / M0 夹具页变成新渲染器的输入，验证大文档排版。
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { buildHtmlDoc } from '../src/render/html.js';
import { toMarkdown } from '../src/render/markdown.js';
import { normalize } from '../src/core/ir.js';

const src = process.argv[2];
const name = process.argv[3] || 'ir';
const raw = fs.readFileSync(src, 'utf8');
let ir;
if (src.endsWith('.json')) {
  ir = normalize(JSON.parse(raw));
} else {
  const doc = new JSDOM(raw).window.document;
  const el = doc.querySelector('script#ir, script[type="application/json"]');
  if (!el) throw new Error('页面里没有 IR');
  const parsed = JSON.parse(el.textContent);
  // M0 夹具的 block 形状和现在一致；meta 字段对齐一下
  ir = normalize({ meta: { version: 1, platform: parsed.meta.platform, url: parsed.meta.url || '', title: parsed.meta.title, model: parsed.meta.model, exportedAt: parsed.meta.exportedAt }, messages: parsed.messages });
}
const css = fs.readFileSync('src/assets/print.css', 'utf8');
const js = fs.readFileSync('src/assets/print.js', 'utf8');
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync(path.join('out', name + '.html'), buildHtmlDoc(ir, { css, js }));
fs.writeFileSync(path.join('out', name + '.md'), toMarkdown(ir));
console.log(name, 'messages', ir.messages.length);
