// node tools/build-userscript.mjs → out/chatexport.user.js
import esbuild from 'esbuild';
import fs from 'node:fs';

const NAME = 'ChatPager';
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;

const banner = `// ==UserScript==
// @name         ${NAME}
// @namespace    chatexport.local
// @version      ${VERSION}
// @description  导出 AI 对话为可排版的打印页（PDF / HTML / MD）— 全程本地
// @author       ximalu
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @match        https://gemini.google.com/*
// @match        https://grok.com/*
// @match        https://x.com/i/grok*
// @grant        GM.xmlHttpRequest
// @connect      *
// @updateURL    https://raw.githubusercontent.com/ximalu/ChatPager/main/chatexport.user.js
// @downloadURL  https://raw.githubusercontent.com/ximalu/ChatPager/main/chatexport.user.js
// @run-at       document-idle

// @noframes
// ==/UserScript==`;

const assets = {
  name: 'print-assets',
  setup(build) {
    build.onResolve({ filter: /^virtual:print-assets$/ }, () => ({ path: 'print-assets', namespace: 'vprint' }));
    build.onLoad({ filter: /.*/, namespace: 'vprint' }, () => ({
      contents: 'export const PRINT_CSS = ' + JSON.stringify(fs.readFileSync('src/assets/print.css', 'utf8')) + ';\n'
        + 'export const PRINT_JS = ' + JSON.stringify(fs.readFileSync('src/assets/print.js', 'utf8')) + ';\n',
      loader: 'js',
    }));
    // 打印运行时作为函数导出（不靠 <script> 内联，绕开页面 CSP）
    build.onResolve({ filter: /^virtual:print-runtime$/ }, () => ({ path: 'print-runtime', namespace: 'vprint-rt' }));
    build.onLoad({ filter: /.*/, namespace: 'vprint-rt' }, () => {
      const raw = fs.readFileSync('src/assets/print.js', 'utf8');
      const body = raw
        .replace(/^[\s\S]*?\(function\s*\(\s*\)\s*\{/, '')
        .replace(/\}\)\s*\(\s*\)\s*;?\s*$/, '');
      return {
        contents: 'export function initPrint(win, ir, autoprint) {\n'
          + '  var window = win;\n'
          + '  var document = win.document;\n'
          + '  var location = win.location;\n'
          + '  window.__CE_IR__ = ir;\n'
          + '  window.__CE_AUTOPRINT__ = !!autoprint;\n'
          + body + '\n}\n',
        loader: 'js',
      };
    });
  },
};

fs.mkdirSync('out', { recursive: true });
const res = await esbuild.build({
  entryPoints: ['src/shell/userscript.js'],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: 'out/chatexport.user.js',
  banner: { js: banner },
  plugins: [assets],
  legalComments: 'none',
  minify: false,
  metafile: true,
});
const size = fs.statSync('out/chatexport.user.js').size;
console.log('built out/chatexport.user.js', Math.round(size / 1024) + 'KB');
