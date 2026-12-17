// 用户脚本壳（Tampermonkey / Violentmonkey）。
// 手机端第一条能跑真站点的路径：不需要签名、不需要商店审核。
import { findAdapter } from '../adapters/index.js';
import { buildShellHtml } from '../render/html.js';
import { inlineImages } from '../core/images.js';
import { mountFab } from './fab.js';
import { PRINT_CSS } from 'virtual:print-assets';
// 打印页运行时（src/assets/print.js）不能以 <script> 内联进新标签：
// ChatGPT 的 CSP（script-src nonce）会被 about:blank 继承，内联脚本全部被拦，
// 所以由本脚本直接调用 initPrint(win, ir) 在新标签的 document 上渲染。
import { initPrint } from 'virtual:print-runtime';

const NAME = 'ChatPager';
const VERSION = '0.4.3';
const NL = String.fromCharCode(10);

async function extract(adapter, doc) {
  if (typeof adapter.extractAsync === 'function') return adapter.extractAsync(doc);
  return adapter.extract(doc);
}

function short(obj, n) {
  let s;
  try { s = JSON.stringify(obj); } catch { s = String(obj); }
  return s.length > n ? s.slice(0, n) + '…' : s;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

async function openWorkbench(adapter, mode, setStatus) {
  setStatus('提取中…');
  // 在点击事件里同步开窗：await 之后 Chrome 可能丢了用户手势，弹窗会被拦
  const win = window.open('', '_blank');
  if (!win || !win.document) {
    setStatus('浏览器拦了新标签：请允许本站弹窗，再试一次', true);
    return;
  }
  try {
    win.document.write('<!doctype html><meta charset="utf-8"><title>ChatPager 提取中…</title>'
      + '<body style="font:14px -apple-system,sans-serif;padding:24px;color:#333">正在提取对话…</body>');
    win.document.close();
  } catch (e) {}
  const abort = (msg) => {
    try { win.close(); } catch (e) {}
    setStatus(msg, true);
  };

  let res;
  try {
    res = await extract(adapter, document);
  } catch (err) {
    abort('提取出错：' + (err && err.message ? err.message : err));
    return;
  }
  const { ir, probe } = res;
  if (!ir.messages.length) {
    abort('没找到消息（' + (probe.via || 'dom') + '）' + NL + short(probe, 180) + NL + '点“诊断”可复制完整信息');
    return;
  }
  const stats = { total: 0, failed: 0 };
  if (ir.messages.some((m) => m.blocks.some((b) => b.type === 'image'))) {
    setStatus('抓图片…');
    Object.assign(stats, await inlineImages(ir, {
      onProgress: (d, t) => setStatus('抓图片 ' + d + '/' + t),
    }));
  }

  // 写壳（无脚本），再由本脚本自己调用 initPrint 渲染——绕开页面 CSP
  try {
    const shell = buildShellHtml({ css: PRINT_CSS, title: ir.meta.title });
    win.document.open();
    win.document.write(shell);
    win.document.close();
    initPrint(win, ir, mode === 'print');
  } catch (err) {
    setStatus('渲染出错：' + (err && err.message ? err.message : err), true);
    return;
  }
  const note = stats.total ? '，图片 ' + (stats.total - stats.failed) + '/' + stats.total : '';
  setStatus('已打开工作台 · ' + (probe.via || 'dom') + ' · ' + ir.messages.length + ' 条' + note);
}

async function runDiag(adapter, setStatus) {
  const info = {
    v: VERSION,
    adapter: adapter.meta.id,
    diag: typeof adapter.diagnose === 'function' ? adapter.diagnose(document) : { note: '该平台没有诊断' },
  };
  const text = JSON.stringify(info, null, 1);
  const ok = await copyText(text);
  setStatus(ok ? '诊断信息已复制到剪贴板，发给我就行' : '复制失败，长按选中下面文字：' + NL + short(info, 300), !ok);
  console.log('[' + NAME + '] diag', info);
}

function mount() {
  const adapter = findAdapter(location);
  if (!adapter) return;
  mountFab({
    name: NAME,
    onOpen: async (mode, ctx) => {
      if (mode === 'diag') return runDiag(adapter, ctx.setStatus);
      return openWorkbench(adapter, mode, ctx.setStatus);
    },
  });
  console.log('[' + NAME + '] mounted on ' + adapter.meta.id + ' v' + VERSION);
}

mount();
let last = location.pathname;
setInterval(() => {
  if (location.pathname === last) return;
  last = location.pathname;
  if (document.getElementById('ce-fab-host')) return;
  mount();
}, 1500);
