// node tools/build.mjs <fixtureName>  → out/<name>.html + out/<name>.md
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { findAdapter } from '../src/adapters/index.js';
import { buildHtmlDoc } from '../src/render/html.js';
import { toMarkdown } from '../src/render/markdown.js';
import { irStats } from '../src/core/ir.js';

const name = process.argv[2] || 'chatgpt';
const URLS = {
  chatgpt: 'https://chatgpt.com/c/fixture',
  gemini: 'https://gemini.google.com/app/fixture',
  grok: 'https://grok.com/chat/fixture',
};
const url = URLS[name] || 'https://example.com/';
const html = fs.readFileSync(path.resolve('fixtures', name + '.html'), 'utf8');
const doc = new JSDOM(html, { url }).window.document;

const adapter = findAdapter({ hostname: new URL(url).hostname, pathname: new URL(url).pathname });
if (!adapter) throw new Error('没有适配器接管 ' + url);
const { ir, probe } = adapter.extract(doc);

// 离线夹具里的图片是远程 URL（真机上需要带着 cookie 去抓），
// 这里换成带尺寸的 SVG 占位图，只为了验证排版，不动 IR 里的原始 URL。
function stubImages(ir) {
  const copy = JSON.parse(JSON.stringify(ir));
  let n = 0;
  for (const m of copy.messages) {
    for (const b of m.blocks) {
      if (b.type !== 'image') continue;
      n += 1;
      const label = String(b.src || '').split('/').pop() || 'image';
      const w = 1200, h = 700;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#eef2f7" stroke="#c7d2de" stroke-width="6"/><text x="40" y="90" font-family="sans-serif" font-size="44" fill="#475569">IMAGE ${n}</text><text x="40" y="150" font-family="sans-serif" font-size="28" fill="#94a3b8">${label}</text></svg>`;
      b.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }
  }
  return copy;
}

const css = fs.readFileSync('src/assets/print.css', 'utf8');
const js = fs.readFileSync('src/assets/print.js', 'utf8');
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync(path.join('out', name + '.html'), buildHtmlDoc(stubImages(ir), { css, js }));
fs.writeFileSync(path.join('out', name + '.md'), toMarkdown(ir));
fs.writeFileSync(path.join('out', name + '.ir.json'), JSON.stringify(ir, null, 1));

console.log(name, '→', JSON.stringify(irStats(ir)), 'probe', JSON.stringify(probe));
